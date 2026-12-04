from pydantic import BaseModel, Field
from datetime import datetime
from typing import Any
import uuid

from app.models.alert import AlertSeverity, AlertStatus


class AlertRead(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    transaction_id: uuid.UUID
    # Alert tablosunda yok — ilgili işlemden join ile gelir.
    account_iban: str
    risk_score: float
    kpn_code: str
    kpn_description: str | None
    severity: AlertSeverity
    shap_values: dict[str, float] | None
    explanation: str | None
    analyst_note: str | None
    status: AlertStatus
    assigned_to: str | None
    created_at: datetime
    updated_at: datetime
    closed_at: datetime | None


class AlertUpdate(BaseModel):
    status: AlertStatus | None = None
    analyst_note: str | None = Field(default=None, max_length=5000)
    assigned_to: str | None = Field(default=None, max_length=255)


class AlertListResponse(BaseModel):
    items: list[AlertRead]
    total: int
    page: int
    size: int


class AlertStatsResponse(BaseModel):
    total: int
    open: int
    investigating: int
    escalated: int
    closed: int
    false_positive: int
    by_severity: dict[str, int]
    by_kpn: dict[str, int]


class CaseCreate(BaseModel):
    account_id: uuid.UUID
    analyst_id: str | None = Field(default=None, max_length=255)
    summary: str | None = Field(default=None, max_length=5000)


class CaseRead(BaseModel):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    account_id: uuid.UUID
    analyst_id: str | None
    status: str = Field(..., max_length=50)
    notes: list[dict[str, Any]]
    summary: str | None
    created_at: datetime
    updated_at: datetime


class CaseNoteAdd(BaseModel):
    text: str = Field(..., min_length=1, max_length=5000)
    author: str = Field(..., min_length=1, max_length=255)
