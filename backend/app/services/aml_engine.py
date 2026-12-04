"""
AML Engine — Sprint 1 orchestrator.

Pipeline per transaction:
  1. Add to sliding window
  2. Rebuild/update transaction graph
  3. Extract 35+ features (GraphEngine)
  4. XGBoost predict (MLEngine)
  5. SHAP explain (Explainer)
  6. KPN rule evaluation
  7. Create Alert when risk ≥ threshold, or unconditionally on a watchlist hit
  8. Persist to DB
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.account import Account
from app.models.alert import Alert, AlertSeverity, AlertStatus, Case
from app.models.transaction import Transaction
from app.models.watchlist import WatchlistEntry
from app.services.explainer import KPNRule, evaluate_kpn_rules, explainer
from app.services.graph_engine import graph_engine
from app.services.ml_engine import RiskLabel, ml_engine
from app.services.sliding_window import sliding_window

logger = logging.getLogger(__name__)


# ── Result schema ──────────────────────────────────────────────────────────────

class AnalysisResult(BaseModel):
    transaction_id: uuid.UUID
    risk_score: float
    risk_label: RiskLabel
    confidence: float
    kpn_codes: list[str]
    kpn_rules: list[dict]
    explanation: str
    shap_values: dict[str, float]
    top_features: list[dict]
    alert_created: bool
    alert_ids: list[uuid.UUID]
    # Oluşturulan alarmın seviyesi; risk etiketinden farklı olabilir (KPN-110
    # skor ne olursa olsun KRİTİK açılır).
    alert_severity: str | None = None
    features: dict[str, float]

    model_config = ConfigDict(arbitrary_types_allowed=True)


def _severity(risk_score: float) -> AlertSeverity:
    if risk_score >= 0.85:
        return AlertSeverity.CRITICAL
    if risk_score >= 0.60:
        return AlertSeverity.HIGH
    if risk_score >= 0.30:
        return AlertSeverity.MEDIUM
    return AlertSeverity.LOW


def _utc_naive(ts: datetime) -> datetime:
    """Kayan pencere saat dilimsiz UTC ile çalışır; +03:00 gibi zamanları çevir."""
    if ts.tzinfo is None:
        return ts
    return ts.astimezone(timezone.utc).replace(tzinfo=None)


# ── Orchestrator ───────────────────────────────────────────────────────────────

class AMLEngine:
    async def analyze_transaction(
        self,
        tx: Transaction,
        db: AsyncSession,
        *,
        window_as_of: datetime | None = None,
    ) -> AnalysisResult:
        tx_ts = _utc_naive(tx.timestamp)
        # Pencere işlemin kendi zamanında biter — eğitimdeki tanımla aynı. Sunucu
        # saatine bağlı olduğunda, saati UTC'nin ilerisindeki bir istemcinin
        # gönderdiği işlemlerde hesabın bütün geçmişi pencereden düşüyordu.
        window_as_of = window_as_of or tx_ts
        tx_dict = {
            "sender_iban": tx.sender_iban,
            "receiver_iban": tx.receiver_iban,
            "amount": tx.amount,
            "channel": tx.channel.value if hasattr(tx.channel, "value") else tx.channel,
            "timestamp": tx_ts,
        }

        # 1. Add to sliding window
        await sliding_window.add_transaction(tx_dict, as_of=window_as_of)

        # 2. Fetch window & rebuild graph
        window = await sliding_window.get_window(tx.sender_iban, as_of=window_as_of)
        all_recent = await sliding_window.get_all_recent(as_of=window_as_of)
        graph_engine.update_graph(all_recent)

        # 3. Fetch account baselines & risk context
        sender_bl, recv_bl = await self._fetch_baselines(tx.sender_iban, tx.receiver_iban, db)
        hist_risk = {
            tx.sender_iban: float((sender_bl or {}).get("risk_score", 0.0)),
            tx.receiver_iban: float((recv_bl or {}).get("risk_score", 0.0)),
        }
        alert_count = await self._counterparty_alert_count(tx.sender_iban, tx.receiver_iban, db)

        # 4. Extract features
        features = graph_engine.extract_features(
            account_id=tx.sender_iban,
            window_transactions=window,
            current_tx=tx_dict,
            baseline=sender_bl,
            historical_risk=hist_risk,
            counterparty_alert_count=alert_count,
            reference_time=window_as_of,
        )

        # 5. ML predict
        ml_result = ml_engine.predict(features)
        risk_score: float = ml_result["risk_score"]
        risk_label: RiskLabel = ml_result["risk_label"]
        confidence: float = ml_result["confidence"]

        # 6. SHAP explain
        shap_result = explainer.shap_explain(features, ml_engine.feature_names)
        shap_values: dict[str, float] = shap_result["shap_values"]
        top_features: list[dict] = shap_result["top_features"]

        # 7. KPN rules — izleme listesi girdisi kural motoruna özel, modele girmez.
        features["watchlist_hit"] = float(
            await self._watchlist_hit(tx.sender_iban, tx.receiver_iban, db)
        )
        triggered_rules: list[KPNRule] = evaluate_kpn_rules(features, risk_score)
        explanation = explainer.generate_explanation(shap_values, triggered_rules, risk_score)

        # 8. Persist risk score & features on transaction
        tx.risk_score = risk_score
        tx.kpn_codes = [r.code for r in triggered_rules]
        tx.feature_vector = features

        # 9. Update sender account risk (EMA)
        await self._update_account_risk(tx.sender_iban, risk_score, db)

        # 10. Create single alert per transaction (primary KPN only)
        alert_ids: list[uuid.UUID] = []
        alert_severity: str | None = None
        # İzleme listesi eşleşmesi model kapısını bilerek atlar: listedeki bir
        # hesapla işlem, skor ne olursa olsun zorunlu incelemedir.
        watchlist_rule = next((r for r in triggered_rules if r.code == "KPN-110"), None)
        if triggered_rules and (risk_score >= settings.MODEL_THRESHOLD or watchlist_rule):
            # KPN-999 only restates the score; prefer the typology rule that explains why.
            primary_rule = watchlist_rule or next(
                (r for r in triggered_rules if r.code != "KPN-999"), triggered_rules[0]
            )
            alert = Alert(
                transaction_id=tx.id,
                kpn_code=primary_rule.code,
                kpn_description=primary_rule.description,
                severity=AlertSeverity.CRITICAL if watchlist_rule else _severity(risk_score),
                shap_values=shap_values,
                explanation=explanation,
                status=AlertStatus.OPEN,
            )
            db.add(alert)
            await db.flush()
            alert_ids.append(alert.id)
            alert_severity = alert.severity.value

        logger.info(
            "tx=%s score=%.3f label=%s kpn=%s alerts=%d",
            tx.id, risk_score, risk_label, [r.code for r in triggered_rules], len(alert_ids),
        )

        return AnalysisResult(
            transaction_id=tx.id,
            risk_score=risk_score,
            risk_label=risk_label,
            confidence=confidence,
            kpn_codes=[r.code for r in triggered_rules],
            kpn_rules=[r.model_dump() for r in triggered_rules],
            explanation=explanation,
            shap_values=shap_values,
            top_features=top_features,
            alert_created=len(alert_ids) > 0,
            alert_ids=alert_ids,
            alert_severity=alert_severity,
            features=features,
        )

    # ── DB helpers ─────────────────────────────────────────────────────────────

    async def _fetch_baselines(
        self, sender: str, receiver: str, db: AsyncSession
    ) -> tuple[dict | None, dict | None]:
        res = await db.execute(
            select(Account.iban, Account.baseline_profile, Account.risk_score)
            .where(Account.iban.in_([sender, receiver]))
        )
        s_bl = r_bl = None
        for iban, profile, risk in res.fetchall():
            merged = {**(profile or {}), "risk_score": float(risk or 0.0)}
            if iban == sender:
                s_bl = merged
            else:
                r_bl = merged
        return s_bl, r_bl

    async def _watchlist_hit(self, sender: str, receiver: str, db: AsyncSession) -> bool:
        res = await db.execute(
            select(WatchlistEntry.id).where(WatchlistEntry.iban.in_([sender, receiver])).limit(1)
        )
        return res.first() is not None

    async def _counterparty_alert_count(
        self, sender: str, receiver: str, db: AsyncSession
    ) -> int:
        from sqlalchemy import func as sqlfunc
        res = await db.execute(
            select(sqlfunc.count(Alert.id))
            .join(Transaction, Alert.transaction_id == Transaction.id)
            .where(
                Transaction.sender_iban.in_([sender, receiver])
                | Transaction.receiver_iban.in_([sender, receiver])
            )
        )
        return int(res.scalar_one_or_none() or 0)

    async def _update_account_risk(
        self, iban: str, new_score: float, db: AsyncSession, alpha: float = 0.3
    ) -> None:
        res = await db.execute(select(Account).where(Account.iban == iban))
        acct = res.scalar_one_or_none()
        if not acct:
            return
        acct.risk_score = alpha * new_score + (1 - alpha) * acct.risk_score
        if acct.risk_score >= settings.RISK_HIGH_THRESHOLD and not acct.is_flagged:
            acct.is_flagged = True
            acct.flagged_at = datetime.utcnow()
            acct.flag_reason = "Otomatik risk eşiği aşımı"


# Module singleton
aml_engine = AMLEngine()
