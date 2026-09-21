from pydantic import BaseModel, Field, field_validator
from datetime import datetime
from typing import Any
import uuid
import re

from app.models.transaction import TransactionChannel


class TransactionBase(BaseModel):
    sender_iban: str = Field(..., min_length=26, max_length=26, pattern=r"^TR\d{24}$")
    receiver_iban: str = Field(..., min_length=26, max_length=26, pattern=r"^TR\d{24}$")
    amount: float = Field(..., gt=0, le=1e9)
    currency: str = Field(default="TRY", pattern=r"^[A-Z]{3}$")
    channel: TransactionChannel
    description: str | None = Field(default=None, max_length=500)
    timestamp: datetime

    @field_validator("sender_iban", "receiver_iban")
    @classmethod
    def validate_iban(cls, v: str) -> str:
        v = v.replace(" ", "").upper()
        if not re.match(r"^TR\d{24}$", v):
            raise ValueError("IBAN must be Turkish format: TR + 24 digits")
        return v

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, v: float) -> float:
        return round(v, 2)

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, v: datetime) -> datetime:
        if v.year < 2000 or v.year > 2100:
            raise ValueError("Timestamp year must be between 2000 and 2100")
        return v


class TransactionCreate(TransactionBase):
    pass


class TransactionRead(TransactionBase):
    model_config = {"from_attributes": True}

    # Okurken IBAN biçimi zorlanmaz. Doğrulama giriş tarafının işi
    # (TransactionCreate); çıkışta tekrar dayatmak, veritabanındaki tek bir eski
    # kaydın bütün listeyi 500 ile düşürmesine yol açıyordu.
    sender_iban: str
    receiver_iban: str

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
