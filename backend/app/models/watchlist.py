from datetime import datetime
import uuid

from sqlalchemy import DateTime, String, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class WatchlistEntry(Base):
    """Hesap (IBAN) bazlı iç izleme listesi.

    Gerçek yaptırım listeleri isim üzerinden eşleşir; sentetik veride hesap
    sahibi adı olmadığı için liste IBAN tutar. `list_name` kaydın hangi
    listeden geldiğini (ör. "İç izleme listesi") saklar.
    """

    __tablename__ = "watchlist"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True, native_uuid=False), primary_key=True, default=uuid.uuid4
    )
    iban: Mapped[str] = mapped_column(String(34), unique=True, nullable=False, index=True)
    list_name: Mapped[str] = mapped_column(String(120), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    added_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
