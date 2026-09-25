from __future__ import annotations

from datetime import datetime
from typing import Annotated, Sequence
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import Select, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.alert import Alert, AlertSeverity, AlertStatus
from app.models.audit_event import AuditEvent  # Model metadata'sına kaydolur.
from app.models.transaction import Transaction
from app.schemas.alert import (
    AlertListResponse,
    AlertRead,
    AlertStatsResponse,
    AlertUpdate,
)
from app.services.audit import record_audit_event

router = APIRouter(prefix="/alerts", tags=["alerts"])


# ── Join yardımcıları ─────────────────────────────────────────────────────────
#
# AlertRead artık account_iban ve risk_score taşıyor. Bu iki alan alerts
# tablosunda yok; ilgili işlemden tek bir join ile gelir (N+1 yok).

_JOIN_ON = Alert.transaction_id == Transaction.id


def _alert_select() -> Select:
    return (
        select(Alert, Transaction.sender_iban, Transaction.risk_score)
        .join(Transaction, _JOIN_ON)
    )


def _to_alert_read(alert: Alert, account_iban: str, risk_score: float) -> AlertRead:
    return AlertRead(
        id=alert.id,
        transaction_id=alert.transaction_id,
        account_iban=account_iban,
        risk_score=float(risk_score or 0.0),
        kpn_code=alert.kpn_code,
        kpn_description=alert.kpn_description,
        severity=alert.severity,
        shap_values=alert.shap_values,
        explanation=alert.explanation,
        analyst_note=alert.analyst_note,
        status=alert.status,
        assigned_to=alert.assigned_to,
        created_at=alert.created_at,
        updated_at=alert.updated_at,
        closed_at=alert.closed_at,
    )


async def _load_alert_read(alert_id: uuid.UUID, db: AsyncSession) -> AlertRead | None:
    row = (await db.execute(_alert_select().where(Alert.id == alert_id))).first()
    if row is None:
        return None
    alert, iban, risk = row
    return _to_alert_read(alert, iban, risk)


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get(
    "/",
    response_model=AlertListResponse,
    summary="Alert listesi — filtre: status, severity, kpn_code, account_iban, transaction_id",
)
async def list_alerts(
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(default=1, ge=1),
    size: int = Query(default=50, ge=1, le=200),
    status: AlertStatus | None = None,
    severity: AlertSeverity | None = None,
    kpn_code: str | None = None,
    account_iban: str | None = None,
    transaction_id: uuid.UUID | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> AlertListResponse:
    """
    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/alerts/?status=OPEN&severity=CRITICAL"
    curl "http://localhost:8000/api/v1/alerts/?kpn_code=KPN-103&size=10"
    curl "http://localhost:8000/api/v1/alerts/?account_iban=TR33...0001"
    ```
    """
    conditions = []
    if status:
        conditions.append(Alert.status == status)
    if severity:
        conditions.append(Alert.severity == severity)
    if kpn_code:
        conditions.append(Alert.kpn_code == kpn_code)
    if account_iban:
        conditions.append(Transaction.sender_iban == account_iban)
    if transaction_id:
        conditions.append(Alert.transaction_id == transaction_id)
    if start_date:
        conditions.append(Alert.created_at >= start_date)
    if end_date:
        conditions.append(Alert.created_at <= end_date)

    total = int((await db.execute(
        select(func.count(Alert.id)).join(Transaction, _JOIN_ON).where(*conditions)
    )).scalar_one())

    rows: Sequence = (await db.execute(
        _alert_select()
        .where(*conditions)
        .order_by(desc(Alert.created_at))
        .offset((page - 1) * size)
        .limit(size)
    )).all()

    return AlertListResponse(
        items=[_to_alert_read(a, iban, risk) for a, iban, risk in rows],
        total=total, page=page, size=size,
    )


@router.get("/stats", response_model=AlertStatsResponse, summary="Dashboard istatistikleri")
async def get_alert_stats(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertStatsResponse:
    """
    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/alerts/stats
    ```
    """
    alerts = (await db.execute(select(Alert))).scalars().all()

    by_status: dict[str, int] = {}
    by_severity: dict[str, int] = {}
    by_kpn: dict[str, int] = {}
    for a in alerts:
        by_status[a.status.value]   = by_status.get(a.status.value, 0) + 1
        by_severity[a.severity.value] = by_severity.get(a.severity.value, 0) + 1
        by_kpn[a.kpn_code]          = by_kpn.get(a.kpn_code, 0) + 1

    return AlertStatsResponse(
        total=len(alerts),
        open=by_status.get("OPEN", 0),
        investigating=by_status.get("INVESTIGATING", 0),
        escalated=by_status.get("ESCALATED", 0),
        closed=by_status.get("CLOSED", 0),
        false_positive=by_status.get("FALSE_POSITIVE", 0),
        by_severity=by_severity,
        by_kpn=by_kpn,
    )


@router.get(
    "/{alert_id}",
    response_model=AlertRead,
    summary="Alert detayı + SHAP değerleri + KPN açıklaması",
)
async def get_alert(
    alert_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRead:
    """
    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/alerts/<alert_id>
    ```
    """
    alert_read = await _load_alert_read(alert_id, db)
    if not alert_read:
        raise HTTPException(status_code=404, detail="Alert not found")
    return alert_read


@router.patch(
    "/{alert_id}/status",
    response_model=AlertRead,
    summary="Analist karar güncelleme — status / not / atama",
)
async def update_alert_status(
    alert_id: uuid.UUID,
    payload: AlertUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRead:
    """
    **Örnek curl:**
    ```bash
    curl -X PATCH http://localhost:8000/api/v1/alerts/<alert_id>/status \\
      -H "Content-Type: application/json" \\
      -d '{"status": "INVESTIGATING", "analyst_note": "İncelemeye alındı", "assigned_to": "analyst01"}'
    ```
    """
    res = await db.execute(select(Alert).where(Alert.id == alert_id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    if payload.status is not None:
        alert.status = payload.status
        if payload.status in (AlertStatus.CLOSED, AlertStatus.FALSE_POSITIVE):
            alert.closed_at = datetime.utcnow()
    if payload.analyst_note is not None:
        alert.analyst_note = payload.analyst_note
    if payload.assigned_to is not None:
        alert.assigned_to = payload.assigned_to

    if any(value is not None for value in (payload.status, payload.analyst_note, payload.assigned_to)):
        await record_audit_event(
            db,
            entity_type="alert",
            entity_id=str(alert.id),
            action="alert_updated",
            actor=payload.assigned_to or "analyst",
            detail={
                "status": alert.status.value if hasattr(alert.status, "value") else str(alert.status),
                "has_note": payload.analyst_note is not None,
            },
        )

    await db.flush()

    alert_read = await _load_alert_read(alert_id, db)
    if not alert_read:
        raise HTTPException(status_code=404, detail="Alert not found")
    return alert_read


# PATCH /{id} alias (legacy)
@router.patch("/{alert_id}", response_model=AlertRead, include_in_schema=False)
async def update_alert(
    alert_id: uuid.UUID,
    payload: AlertUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRead:
    return await update_alert_status(alert_id, payload, db)
