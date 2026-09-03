from __future__ import annotations

from datetime import datetime
from typing import Annotated
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.alert import Alert, AlertSeverity, AlertStatus
from app.schemas.alert import (
    AlertListResponse,
    AlertRead,
    AlertStatsResponse,
    AlertUpdate,
)

router = APIRouter(prefix="/alerts", tags=["alerts"])


@router.get(
    "/",
    response_model=AlertListResponse,
    summary="Alert listesi — filtreleme: status, severity, kpn_code",
)
async def list_alerts(
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(default=1, ge=1),
    size: int = Query(default=50, ge=1, le=200),
    status: AlertStatus | None = None,
    severity: AlertSeverity | None = None,
    kpn_code: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
) -> AlertListResponse:
    """
    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/alerts/?status=OPEN&severity=CRITICAL"
    curl "http://localhost:8000/api/v1/alerts/?kpn_code=KPN-103&size=10"
    ```
    """
    q = select(Alert).order_by(desc(Alert.created_at))
    if status:
        q = q.where(Alert.status == status)
    if severity:
        q = q.where(Alert.severity == severity)
    if kpn_code:
        q = q.where(Alert.kpn_code == kpn_code)
    if start_date:
        q = q.where(Alert.created_at >= start_date)
    if end_date:
        q = q.where(Alert.created_at <= end_date)

    total = int((await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one())
    items = (await db.execute(q.offset((page - 1) * size).limit(size))).scalars().all()

    return AlertListResponse(
        items=[AlertRead.model_validate(a) for a in items],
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
    res = await db.execute(select(Alert).where(Alert.id == alert_id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    return AlertRead.model_validate(alert)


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

    await db.flush()
    return AlertRead.model_validate(alert)


# PATCH /{id} alias (legacy)
@router.patch("/{alert_id}", response_model=AlertRead, include_in_schema=False)
async def update_alert(
    alert_id: uuid.UUID,
    payload: AlertUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AlertRead:
    return await update_alert_status(alert_id, payload, db)
