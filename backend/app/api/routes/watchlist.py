"""İzleme listesi — IBAN bazlı iç liste (KPN-110).

Listedeki bir hesap gönderen ya da alıcı olarak işleme girdiğinde kural motoru
KPN-110'u tetikler ve alarm model skorundan bağımsız olarak açılır.
"""
from __future__ import annotations

import re
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.watchlist import WatchlistEntry

router = APIRouter(prefix="/watchlist", tags=["watchlist"])

DEFAULT_LIST = "İç izleme listesi"


class WatchlistCreate(BaseModel):
    iban: str
    list_name: str = Field(default=DEFAULT_LIST, min_length=1, max_length=120)
    # API geriye dönük uyumluluk için isteğe bağlı kalır; UI yeni kayıt formu
    # gerekçeyi zorunlu kılar. Profil içinden eklenen kayıtlar da açıklama taşır.
    reason: str | None = Field(default=None, max_length=500)
    added_by: str | None = Field(default=None, max_length=120)

    @field_validator("iban")
    @classmethod
    def validate_iban(cls, v: str) -> str:
        v = v.replace(" ", "").upper()
        if not re.fullmatch(r"TR\d{24}", v):
            raise ValueError("IBAN must be Turkish format: TR + 24 digits")
        return v



class WatchlistRead(BaseModel):
    model_config = {"from_attributes": True}

    iban: str
    list_name: str
    reason: str | None
    added_by: str | None
    created_at: datetime


class WatchlistResponse(BaseModel):
    items: list[WatchlistRead]
    total: int


@router.get("/", response_model=WatchlistResponse, summary="İzleme listesini getir")
async def list_watchlist(db: Annotated[AsyncSession, Depends(get_db)]) -> WatchlistResponse:
    rows = (await db.execute(
        select(WatchlistEntry).order_by(WatchlistEntry.created_at.desc())
    )).scalars().all()
    return WatchlistResponse(items=[WatchlistRead.model_validate(r) for r in rows], total=len(rows))


@router.get("/{iban}", response_model=WatchlistRead, summary="IBAN listede mi")
async def get_watchlist_entry(
    iban: str, db: Annotated[AsyncSession, Depends(get_db)]
) -> WatchlistRead:
    row = (await db.execute(
        select(WatchlistEntry).where(WatchlistEntry.iban == iban)
    )).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="IBAN izleme listesinde değil")
    return WatchlistRead.model_validate(row)


@router.post("/", response_model=WatchlistRead, status_code=201, summary="Listeye ekle")
async def add_to_watchlist(
    payload: WatchlistCreate, db: Annotated[AsyncSession, Depends(get_db)]
) -> WatchlistRead:
    exists = (await db.execute(
        select(WatchlistEntry.id).where(WatchlistEntry.iban == payload.iban)
    )).first()
    if exists:
        raise HTTPException(status_code=409, detail="IBAN zaten izleme listesinde")
    entry = WatchlistEntry(**payload.model_dump())
    db.add(entry)
    await db.flush()
    await db.refresh(entry)
    return WatchlistRead.model_validate(entry)


@router.delete("/{iban}", status_code=204, summary="Listeden çıkar")
async def remove_from_watchlist(
    iban: str, db: Annotated[AsyncSession, Depends(get_db)]
) -> None:
    row = (await db.execute(
        select(WatchlistEntry).where(WatchlistEntry.iban == iban)
    )).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="IBAN izleme listesinde değil")
    await db.delete(row)
