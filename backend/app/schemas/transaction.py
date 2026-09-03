from pydantic import BaseModel, Field, field_validator
from datetime import datetime
from typing import Any
import uuid

from app.models.transaction import TransactionChannel


class TransactionBase(BaseModel):
    sender_iban: str = Field(..., min_length=15, max_length=34)
    receiver_iban: str = Field(..., min_length=15, max_length=34)
    amount: float = Field(..., gt=0)
    currency: str = Field(default="TRY", pattern=r"^[A-Z]{3}$")
    channel: TransactionChannel
    description: str | None = Field(default=None, max_length=500)
    timestamp: datetime

    @field_validator("sender_iban", "receiver_iban")
    @classmethod
    def validate_iban(cls, v: str) -> str:
        v = v.replace(" ", "").upper()
        if not v.startswith("TR") and not v[0].isalpha():
            raise ValueError("IBAN must start with country code")
        return v

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, v: float) -> float:
        return round(v, 2)


class TransactionCreate(TransactionBase):
    pass


class TransactionRead(TransactionBase):
    model_config = {"from_attributes": True}

    id: uuid.UUID
    risk_score: float
    kpn_codes: list[str] | None = None
    feature_vector: dict[str, Any] | None = None
    created_at: datetime


class TransactionScoreResponse(BaseModel):
    transaction_id: uuid.UUID
    risk_score: float
    kpn_codes: list[str]
    severity: str
    explanation: str
    shap_values: dict[str, float]
    alert_created: bool
    alert_id: uuid.UUID | None = None


class TransactionListResponse(BaseModel):
    items: list[TransactionRead]
    total: int
    page: int
    size: int
