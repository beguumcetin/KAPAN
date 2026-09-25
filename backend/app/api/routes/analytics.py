from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.account import Account
from app.models.alert import Alert, AlertSeverity
from app.models.transaction import Transaction
from app.services.demo_manager import demo_manager

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/analytics", tags=["analytics"])


def _reference_time() -> datetime:
    """Use the active demo's logical clock, otherwise wall-clock UTC."""
    return demo_manager.get_reference_time() or datetime.now(timezone.utc).replace(tzinfo=None)


async def _data_reference_time(db: AsyncSession) -> datetime:
    """Demo servisi yeniden başlatılırsa geleceğe taşınmış replay'i görünür tut."""
    active = demo_manager.get_reference_time()
    if active is not None:
        return active
    wall = _reference_time()
    latest = (await db.execute(select(func.max(Transaction.timestamp)))).scalar_one_or_none()
    if latest is not None:
        latest_naive = latest.astimezone(timezone.utc).replace(tzinfo=None) if latest.tzinfo else latest
        # Demo takvimi duvar saatinden ilerideyse kayıtların kendi referansını kullan.
        if latest_naive > wall + timedelta(hours=1):
            return latest_naive
    return wall


# ── Response schemas ──────────────────────────────────────────────────────────

class DashboardStats(BaseModel):
    total_transactions_24h: int
    total_volume_24h: float
    alerts_total: int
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
    max_risk: float


class RocCurve(BaseModel):
    fpr: list[float]
    tpr: list[float]


class PrCurve(BaseModel):
    precision: list[float]
    recall: list[float]


class ThresholdMetric(BaseModel):
    threshold: float
    precision: float
    recall: float
    f1: float
    # FP/(FP+TN) — yalnızca bu kaydın eşiğiyle birlikte anlamlı.
    false_positive_rate: float
    true_positive_count: int
    false_positive_count: int
    false_negative_count: int
    true_negative_count: int | None = None
    alerts_per_10k_transactions: float
    # train.py'nin validation üzerinde seçtiği eşik mi?
    selected: bool | None = None


class ThresholdCurvePoint(BaseModel):
    threshold: float
    precision: float
    recall: float
    f1: float
    alerts_per_10k: float


class ThresholdSelection(BaseModel):
    """Eşik seçimi — yalnız validation katında, test'e bakılmadan yapılır."""
    criterion: str
    min_precision: float | None = None
    selected_on: str
    n_val: int
    selected: ThresholdCurvePoint
    curve: list[ThresholdCurvePoint]


class EvaluationSet(BaseModel):
    n_samples: int
    positive_rate: float
    smote_applied: bool | None = None
    split_before_resampling: bool | None = None
    evaluated_at: datetime
    note: str | None = None


class PreviousEvaluation(BaseModel):
    """Sızıntılı önceki ölçüm — sunumda önce/sonra göstermek için saklanır."""
    avg_precision: float | None = None
    roc_auc: float | None = None
    evaluated_at: datetime | None = None
    note: str


class ModelMetricsResponse(BaseModel):
    """
    Eğitim/değerlendirme çıktısı — model/artifacts/metrics.json'dan okunur.
    Eğriler ve eşik tablosu `python -m model.evaluate` çalıştırıldığında dolar;
    dosyada yoksa None döner — uydurma nokta üretilmez.
    """
    mode: str | None
    roc_auc: float
    avg_precision: float
    cv_avg_precision: float | None
    # Canlı alarm kapısının kullandığı eşik (settings.MODEL_THRESHOLD). Normalde
    # threshold_selection'daki seçilen eşiktir; ortam değişkeniyle ezilebilir.
    model_threshold: float
    cv_avg_precision_std: float | None = None
    cv_strategy: str | None = None
    cv_fold_scores: list[float] | None = None
    n_train: int
    n_val: int
    positive_rate_train: float | None
    best_params: dict[str, Any]
    elapsed_sec: float | None
    trained_at: datetime
    source_file: str
    roc_curve: RocCurve | None
    pr_curve: PrCurve | None
    threshold_metrics: list[ThresholdMetric] | None
    threshold_selection: ThresholdSelection | None
    evaluation_set: EvaluationSet | None
    primary_metric: str | None = None
    roc_auc_note: str | None = None
    previous_evaluation: PreviousEvaluation | None = None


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
    cutoff = (await _data_reference_time(db)) - timedelta(hours=24)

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
            func.count(Alert.id),
            func.count(Alert.id).filter(Alert.status == "OPEN"),
            func.count(Alert.id).filter(Alert.severity == AlertSeverity.CRITICAL),
        )
    )
    total_alerts, open_alerts, crit_alerts = alert_res.one()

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
        alerts_total=int(total_alerts),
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
    now = await _data_reference_time(db)
    cutoff = now - timedelta(hours=hours)
    res = await db.execute(
        select(Transaction.timestamp, Transaction.risk_score, Transaction.amount)
        .where(Transaction.timestamp >= cutoff)
        .order_by(Transaction.timestamp)
    )
    rows = res.fetchall()

    def bucket_start(ts: datetime) -> datetime:
        if ts.tzinfo is not None:
            ts = ts.astimezone(timezone.utc).replace(tzinfo=None)
        # Dilimler günün başından hizalanır; 60 dk'dan büyük dilimler de doğru etiketlenir.
        minutes = ts.hour * 60 + ts.minute
        minutes -= minutes % bucket_minutes
        return ts.replace(hour=minutes // 60, minute=minutes % 60, second=0, microsecond=0)

    # Pencere boyunca her dilim döner; işlem olmayan dilimler sıfırdır. Yalnız
    # dolu dilimleri döndürmek, grafiğin aradaki saatleri düz bir çizgiyle
    # birleştirip hiç olmayan bir eğilim çizmesine yol açıyordu.
    buckets: dict[datetime, dict] = {}
    step = timedelta(minutes=bucket_minutes)
    t = bucket_start(cutoff)
    while t <= now:
        buckets[t] = {"count": 0, "flagged": 0, "volume": 0.0, "risk_sum": 0.0, "max_risk": 0.0}
        t += step

    for ts, risk, amount in rows:
        b = buckets.setdefault(
            bucket_start(ts), {"count": 0, "flagged": 0, "volume": 0.0, "risk_sum": 0.0, "max_risk": 0.0}
        )
        b["count"] += 1
        b["volume"] += amount
        b["risk_sum"] += risk
        b["max_risk"] = max(b["max_risk"], risk)
        if risk >= settings.MODEL_THRESHOLD:
            b["flagged"] += 1

    return [
        TimeSeriesPoint(
            timestamp=k.isoformat(),
            transaction_count=v["count"],
            flagged_count=v["flagged"],
            total_volume=round(v["volume"], 2),
            avg_risk=round(v["risk_sum"] / v["count"], 4) if v["count"] else 0.0,
            max_risk=round(v["max_risk"], 4),
        )
        for k, v in sorted(buckets.items())
    ]


@router.get(
    "/model-metrics",
    response_model=ModelMetricsResponse,
    summary="Offline model değerlendirme metrikleri (etiketli set)",
)
async def get_model_metrics() -> ModelMetricsResponse:
    """
    Eğitim sırasında üretilen metrics.json dosyasını servis eder.
    Dosya yoksa 503 döner — sahte metrik üretmez.

    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/analytics/model-metrics
    ```
    """
    path = Path(settings.MODEL_METRICS_PATH)
    if not path.exists():
        # Sunucudaki dosya yolu yalnız log'a yazılır, istemciye gönderilmez.
        logger.error("Model metrik dosyası bulunamadı: %s", path)
        raise HTTPException(
            status_code=503,
            detail="Model metrikleri henüz üretilmemiş. Önce model eğitimi çalıştırılmalı.",
        )

    try:
        with open(path) as f:
            raw = json.load(f)
    except Exception as exc:
        logger.exception("Model metrik dosyası okunamadı: %s", path)
        raise HTTPException(
            status_code=503, detail="Model metriklerine erişilemedi. Lütfen daha sonra tekrar deneyin."
        ) from exc

    return ModelMetricsResponse(
        mode=raw.get("mode"),
        roc_auc=float(raw["roc_auc"]),
        avg_precision=float(raw["avg_precision"]),
        cv_avg_precision=raw.get("cv_avg_precision"),
        model_threshold=settings.MODEL_THRESHOLD,
        cv_avg_precision_std=raw.get("cv_avg_precision_std"),
        cv_strategy=raw.get("cv_strategy"),
        cv_fold_scores=raw.get("cv_fold_scores"),
        n_train=int(raw["n_train"]),
        n_val=int(raw["n_val"]),
        positive_rate_train=raw.get("positive_rate_train"),
        best_params=raw.get("best_params", {}),
        elapsed_sec=raw.get("elapsed_sec"),
        # Dosya yazılma zamanı — metrics.json eğitim tarihi alanı taşımıyor.
        trained_at=datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc),
        source_file=str(path),
        roc_curve=raw.get("roc_curve"),
        pr_curve=raw.get("pr_curve"),
        threshold_metrics=raw.get("threshold_metrics"),
        threshold_selection=raw.get("threshold_selection"),
        evaluation_set=raw.get("evaluation_set"),
        primary_metric=raw.get("primary_metric"),
        roc_auc_note=raw.get("roc_auc_note"),
        previous_evaluation=raw.get("previous_evaluation"),
    )


@router.get(
    "/shadow-comparison",
    response_model=ShadowComparison,
    summary="Shadow mode — ML vs kural motoru karşılaştırması",
)
async def get_shadow_comparison(
    db: Annotated[AsyncSession, Depends(get_db)],
    hours: int = Query(default=24, ge=1, le=168),
    threshold: float | None = Query(
        default=None, ge=0.0, le=1.0,
        description="Boş bırakılırsa üretim eşiği (settings.MODEL_THRESHOLD) kullanılır.",
    ),
) -> ShadowComparison:
    """
    ML modelinin kararlarını deterministik kural motoruyla karşılaştırır.
    Kural motoru: amount > 50k VEYA gece saati yüksek tutar → suspicious.

    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/analytics/shadow-comparison?hours=24"
    ```
    """
    if threshold is None:
        threshold = settings.MODEL_THRESHOLD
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
