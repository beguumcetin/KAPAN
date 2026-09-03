from sqlalchemy import String, Float, DateTime, JSON, ForeignKey, Enum, func, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship
from datetime import datetime
from enum import Enum as PyEnum
import uuid

from app.core.database import Base


class TransactionChannel(str, PyEnum):
    EFT = "EFT"
    FAST = "FAST"
    ATM = "ATM"
    POS = "POS"
    MOBILE = "MOBILE"
    INTERNET = "INTERNET"
    BRANCH = "BRANCH"


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True, native_uuid=False), primary_key=True, default=uuid.uuid4
    )
    sender_iban: Mapped[str] = mapped_column(
        String(34),
        ForeignKey("accounts.iban", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    receiver_iban: Mapped[str] = mapped_column(
        String(34),
        ForeignKey("accounts.iban", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    amount: Mapped[float] = mapped_column(Float, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="TRY", nullable=False)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    channel: Mapped[TransactionChannel] = mapped_column(
        Enum(TransactionChannel), nullable=False
    )
    description: Mapped[str | None] = mapped_column(String(500), nullable=True)

    # Risk & AML outputs
    risk_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    # KPN: Kara Para Nitelendirme codes (e.g., ["KPN-01", "KPN-07"])
    kpn_codes: Mapped[list | None] = mapped_column(JSON, nullable=True, default=list)
    # Raw feature vector used for scoring
    feature_vector: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    # Relationships
    sender_account: Mapped["Account"] = relationship(
        "Account",
        foreign_keys=[sender_iban],
        back_populates="sent_transactions",
    )
    receiver_account: Mapped["Account"] = relationship(
        "Account",
        foreign_keys=[receiver_iban],
        back_populates="received_transactions",
    )
    alerts: Mapped[list["Alert"]] = relationship("Alert", back_populates="transaction")

    def __repr__(self) -> str:
        return (
            f"<Transaction {self.id} {self.sender_iban}→{self.receiver_iban} "
            f"amount={self.amount} risk={self.risk_score:.2f}>"
        )
