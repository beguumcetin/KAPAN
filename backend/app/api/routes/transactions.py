from __future__ import annotations

from datetime import datetime
from typing import Annotated
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.account import Account
from app.models.transaction import Transaction
from app.schemas.transaction import (
    TransactionCreate,
    TransactionListResponse,
    TransactionRead,
    TransactionScoreResponse,
)
from app.services.aml_engine import AnalysisResult, aml_engine
from app.services.account_graph import invalidate_account_graph

router = APIRouter(prefix="/transactions", tags=["transactions"])


@router.post(
    "/analyze",
    response_model=TransactionScoreResponse,
    status_code=status.HTTP_201_CREATED,
    summary="İşlem gönder ve gerçek zamanlı AML analizi yap",
)
async def analyze_transaction(
    payload: TransactionCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TransactionScoreResponse:
    """
    Bir işlemi sisteme gönderir; anında risk skoru, KPN tipolojileri ve
    SHAP açıklaması döndürür. Threshold aşılırsa otomatik Alert oluşturur.

    **Örnek curl:**
    ```bash
    curl -X POST http://localhost:8000/api/v1/transactions/analyze \\
      -H "Content-Type: application/json" \\
      -d '{
        "sender_iban": "TR330006200119000006672315",
        "receiver_iban": "TR320010009999901234567890",
        "amount": 49500.00,
        "currency": "TRY",
        "channel": "EFT",
        "timestamp": "2024-06-15T02:37:00"
      }'
    ```
    """
    # Auto-create accounts if not present
    for iban in [payload.sender_iban, payload.receiver_iban]:
        res = await db.execute(select(Account).where(Account.iban == iban))
        if not res.scalar_one_or_none():
            db.add(Account(iban=iban))
    await db.flush()

    tx = Transaction(
        sender_iban=payload.sender_iban,
        receiver_iban=payload.receiver_iban,
        amount=payload.amount,
        currency=payload.currency,
        channel=payload.channel,
        description=payload.description,
        timestamp=payload.timestamp,
    )
    db.add(tx)
    await db.flush()

    result: AnalysisResult = await aml_engine.analyze_transaction(tx, db)

    # Vaka dosyasındaki kısa TTL'li ego grafı yeni işlemden sonra bayat
    # kalmamalı. Commit öncesi temizlemek güvenlidir; hata olursa sonraki
    # istekte grafik yeniden kurulacaktır.
    invalidate_account_graph(payload.sender_iban)
    invalidate_account_graph(payload.receiver_iban)

    return TransactionScoreResponse(
        transaction_id=result.transaction_id,
        risk_score=result.risk_score,
        kpn_codes=result.kpn_codes,
        severity=result.alert_severity or result.risk_label,
        explanation=result.explanation,
        shap_values=result.shap_values,
        alert_created=result.alert_created,
        alert_id=result.alert_ids[0] if result.alert_ids else None,
    )


# Keep the original POST "/" as alias for backward compat
@router.post(
    "/",
    response_model=TransactionScoreResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
async def submit_transaction(
    payload: TransactionCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TransactionScoreResponse:
    return await analyze_transaction(payload, db)


@router.get("/", response_model=TransactionListResponse, summary="İşlemleri listele")
async def list_transactions(
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(default=1, ge=1),
    size: int = Query(default=50, ge=1, le=500),
    sender_iban: str | None = None,
    receiver_iban: str | None = None,
    account_iban: str | None = None,
    min_risk: float | None = Query(default=None, ge=0.0, le=1.0),
    start_time: datetime | None = None,
    end_time: datetime | None = None,
    include_demo_background: bool = False,
) -> TransactionListResponse:
    """
    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/transactions/?min_risk=0.75&size=20"
    ```
    """
    query = select(Transaction).order_by(desc(Transaction.timestamp))
    # Dashboard hacmi göstermek için demo normal trafiğini saklar; Canlı İzleme
    # ise varsayılan olarak analistin inceleyeceği ana senaryoyu gösterir.
    if not include_demo_background:
        query = query.where(or_(
            Transaction.description.is_(None),
            Transaction.description != "KAPAN_DEMO_NORMAL_BACKGROUND",
        ))
    if sender_iban:
        query = query.where(Transaction.sender_iban == sender_iban)
    if receiver_iban:
        query = query.where(Transaction.receiver_iban == receiver_iban)
    if account_iban:
        query = query.where(or_(Transaction.sender_iban == account_iban, Transaction.receiver_iban == account_iban))
    if min_risk is not None:
        query = query.where(Transaction.risk_score >= min_risk)
    if start_time:
        query = query.where(Transaction.timestamp >= start_time)
    if end_time:
        query = query.where(Transaction.timestamp <= end_time)

    total = int((await db.execute(select(func.count()).select_from(query.subquery()))).scalar_one())
    items = (await db.execute(query.offset((page - 1) * size).limit(size))).scalars().all()

    return TransactionListResponse(
        items=[TransactionRead.model_validate(t) for t in items],
        total=total, page=page, size=size,
    )


@router.get("/{transaction_id}", response_model=TransactionRead, summary="İşlem detayı")
async def get_transaction(
    transaction_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TransactionRead:
    res = await db.execute(select(Transaction).where(Transaction.id == transaction_id))
    tx = res.scalar_one_or_none()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return TransactionRead.model_validate(tx)
