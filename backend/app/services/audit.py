"""Tek noktadan, hassas veriyi kaydetmeden denetim olayı üretir."""
from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_event import AuditEvent


async def record_audit_event(
    db: AsyncSession, *, entity_type: str, entity_id: str, action: str,
    actor: str = "system", detail: dict | None = None,
) -> None:
    db.add(AuditEvent(
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor=actor,
        detail=detail,
    ))
