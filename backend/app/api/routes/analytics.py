from __future__ import annotations

from datetime import datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.account import Account
from app.models.alert import Alert, AlertSeverity
from app.models.transaction import Transaction

router = APIRouter(prefix="/analytics", tags=["analytics"])


# ── Response schemas ──────────────────────────────────────────────────────────

class DashboardStats(BaseModel):
    total_transactions_24h: int
    total_volume_24h: float
    alerts_open: int
    alerts_critical: int
    flagged_accounts: int
    avg_risk_score: float
    top_kpn_codes: list[dict]
    risk_distribution: dict[str, int]


class TimeSeriesPoint(BaseModel):
    timestamp: str
    transaction_count: int
    flagged_count: int
    total_volume: float
    avg_risk: float


class ShadowComparison(BaseModel):
    total_compared: int
    agreement_rate: float
    ml_only_flagged: int
    rule_only_flagged: int
    both_flagged: int
    neither_flagged: int
    discrepancies: list[dict]


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/dashboard", response_model=DashboardStats, summary="Özet dashboard metrikleri")
async def get_dashboard(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DashboardStats:
    """
    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/analytics/dashboard
    ```
    """
    cutoff = datetime.utcnow() - timedelta(hours=24)

    tx_res = await db.execute(
        select(
            func.count(Transaction.id),
            func.coalesce(func.sum(Transaction.amount), 0),
            func.coalesce(func.avg(Transaction.risk_score), 0),
        ).where(Transaction.timestamp >= cutoff)
    )
    tx_count, tx_volume, avg_risk = tx_res.one()

    alert_res = await db.execute(
        select(
            func.count(Alert.id).filter(Alert.status == "OPEN"),
            func.count(Alert.id).filter(Alert.severity == AlertSeverity.CRITICAL),
        )
    )
    open_alerts, crit_alerts = alert_res.one()

    flagged = int((await db.execute(
        select(func.count(Account.id)).where(Account.is_flagged == True)
    )).scalar_one())

    # Risk distribution buckets
    scores_res = await db.execute(
        select(Transaction.risk_score).where(Transaction.timestamp >= cutoff)
    )
    scores = [r[0] for r in scores_res.fetchall()]
    risk_dist = {
        "low":      sum(1 for s in scores if s < 0.30),
        "medium":   sum(1 for s in scores if 0.30 <= s < 0.60),
        "high":     sum(1 for s in scores if 0.60 <= s < 0.85),
        "critical": sum(1 for s in scores if s >= 0.85),
    }

    kpn_res = await db.execute(
        select(Alert.kpn_code, func.count(Alert.id).label("cnt"))
        .group_by(Alert.kpn_code)
        .order_by(desc("cnt"))
        .limit(5)
    )
    top_kpn = [{"code": row[0], "count": row[1]} for row in kpn_res.fetchall()]

    return DashboardStats(
        total_transactions_24h=int(tx_count),
        total_volume_24h=float(tx_volume),
        alerts_open=int(open_alerts),
        alerts_critical=int(crit_alerts),
        flagged_accounts=flagged,
        avg_risk_score=float(avg_risk),
        top_kpn_codes=top_kpn,
        risk_distribution=risk_dist,
    )


@router.get("/timeseries", response_model=list[TimeSeriesPoint], summary="Zaman serisi (hacim & risk)")
async def get_timeseries(
    db: Annotated[AsyncSession, Depends(get_db)],
    hours: int = Query(default=24, ge=1, le=168),
    bucket_minutes: int = Query(default=60, ge=5, le=1440),
) -> list[TimeSeriesPoint]:
    cutoff = datetime.utcnow() - timedelta(hours=hours)
    res = await db.execute(
        select(Transaction.timestamp, Transaction.risk_score, Transaction.amount)
        .where(Transaction.timestamp >= cutoff)
        .order_by(Transaction.timestamp)
    )
    rows = res.fetchall()

    buckets: dict[str, dict] = {}
    for ts, risk, amount in rows:
        key = ts.replace(
            minute=(ts.minute // bucket_minutes) * bucket_minutes,
            second=0, microsecond=0,
        ).isoformat()
        b = buckets.setdefault(key, {"count": 0, "flagged": 0, "volume": 0.0, "risk_sum": 0.0})
        b["count"] += 1
        b["volume"] += amount
        b["risk_sum"] += risk
        if risk >= 0.75:
            b["flagged"] += 1

    return [
        TimeSeriesPoint(
            timestamp=k,
            transaction_count=v["count"],
            flagged_count=v["flagged"],
            total_volume=round(v["volume"], 2),
            avg_risk=round(v["risk_sum"] / v["count"], 4),
        )
        for k, v in sorted(buckets.items())
    ]


@router.get(
    "/shadow-comparison",
    response_model=ShadowComparison,
    summary="Shadow mode — ML vs kural motoru karşılaştırması",
)
async def get_shadow_comparison(
    db: Annotated[AsyncSession, Depends(get_db)],
    hours: int = Query(default=24, ge=1, le=168),
    threshold: float = Query(default=0.75, ge=0.0, le=1.0),
) -> ShadowComparison:
    """
    ML modelinin kararlarını deterministik kural motoruyla karşılaştırır.
    Kural motoru: amount > 50k VEYA gece saati yüksek tutar → suspicious.

    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/analytics/shadow-comparison?hours=24&threshold=0.75"
    ```
    """
    cutoff = datetime.utcnow() - timedelta(hours=hours)
    res = await db.execute(
        select(Transaction.id, Transaction.amount, Transaction.timestamp,
               Transaction.risk_score, Transaction.kpn_codes)
        .where(Transaction.timestamp >= cutoff)
        .limit(2000)
    )
    rows = res.fetchall()

    ml_flagged = rule_flagged = both = neither = 0
    discrepancies: list[dict] = []

    for tx_id, amount, ts, risk, kpn_codes in rows:
        ml_flag  = risk >= threshold
        # Simple legacy rule: any amount > 50k OR night-time > 10k
        hour = ts.hour if ts else 12
        rule_flag = amount > 50_000 or (2 <= hour <= 5 and amount > 10_000)

        if ml_flag and rule_flag:
            both += 1
        elif ml_flag and not rule_flag:
            ml_flagged += 1
            if len(discrepancies) < 20:
                discrepancies.append({
                    "transaction_id": str(tx_id),
                    "amount": amount,
                    "risk_score": round(risk, 4),
                    "kpn_codes": kpn_codes or [],
                    "ml_flagged": True,
                    "rule_flagged": False,
                })
        elif rule_flag and not ml_flag:
            rule_flagged += 1
            if len(discrepancies) < 20:
                discrepancies.append({
                    "transaction_id": str(tx_id),
                    "amount": amount,
                    "risk_score": round(risk, 4),
                    "kpn_codes": [],
                    "ml_flagged": False,
                    "rule_flagged": True,
                })
        else:
            neither += 1

    total = len(rows)
    agree = both + neither
    agreement_rate = float(agree / total) if total else 0.0

    return ShadowComparison(
        total_compared=total,
        agreement_rate=round(agreement_rate, 4),
        ml_only_flagged=ml_flagged,
        rule_only_flagged=rule_flagged,
        both_flagged=both,
        neither_flagged=neither,
        discrepancies=discrepancies,
    )
