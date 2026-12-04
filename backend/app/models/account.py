from sqlalchemy import String, Float, Boolean, DateTime, JSON, func, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship
from datetime import datetime
import uuid

from app.core.database import Base


class Account(Base):
    __tablename__ = "accounts"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True, native_uuid=False), primary_key=True, default=uuid.uuid4
    )
    iban: Mapped[str] = mapped_column(String(34), unique=True, nullable=False, index=True)
    owner_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    bank_code: Mapped[str | None] = mapped_column(String(10), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )
    risk_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    # Baseline behavioral profile: avg_tx_amount, avg_daily_volume, typical_channels, etc.
    baseline_profile: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    is_flagged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    flagged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    flag_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Relationships
    sent_transactions: Mapped[list["Transaction"]] = relationship(
        "Transaction",
        foreign_keys="Transaction.sender_iban",
        primaryjoin="Account.iban == Transaction.sender_iban",
        back_populates="sender_account",
    )
    received_transactions: Mapped[list["Transaction"]] = relationship(
        "Transaction",
        foreign_keys="Transaction.receiver_iban",
        primaryjoin="Account.iban == Transaction.receiver_iban",
        back_populates="receiver_account",
    )
    cases: Mapped[list["Case"]] = relationship("Case", back_populates="account")

    def __repr__(self) -> str:
        return f"<Account iban={self.iban} risk={self.risk_score:.2f} flagged={self.is_flagged}>"
