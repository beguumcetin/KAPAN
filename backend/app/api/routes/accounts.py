from __future__ import annotations

from datetime import datetime
from typing import Annotated
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.account import Account
from app.models.alert import Alert, Case
from app.models.transaction import Transaction
from app.schemas.alert import CaseCreate, CaseNoteAdd, CaseRead
from app.services.account_graph import build_account_graph, build_global_graph
from app.services.graph_engine import graph_engine
from app.services.sliding_window import sliding_window

router = APIRouter(prefix="/accounts", tags=["accounts"])


# ── Response schemas ──────────────────────────────────────────────────────────

class AccountRead(BaseModel):
    model_config = {"from_attributes": True}
    id: uuid.UUID
    iban: str
    owner_name: str | None
    bank_code: str | None
    risk_score: float
    is_flagged: bool
    flagged_at: datetime | None
    flag_reason: str | None
    created_at: datetime


class AccountListResponse(BaseModel):
    items: list[AccountRead]
    total: int
    page: int
    size: int


class AccountProfileResponse(BaseModel):
    account: AccountRead
    baseline_profile: dict | None
    total_sent: float
    total_received: float
    tx_count: int
    alert_count: int
    open_alert_count: int
    risk_history: list[dict]


class NetworkResponse(BaseModel):
    account_iban: str
    radius: int
    nodes: list[dict]
    links: list[dict]


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/", response_model=AccountListResponse, summary="Hesapları listele")
async def list_accounts(
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(default=1, ge=1),
    size: int = Query(default=50, ge=1, le=200),
    is_flagged: bool | None = None,
    min_risk: float | None = Query(default=None, ge=0.0, le=1.0),
) -> AccountListResponse:
    """
    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/accounts/?is_flagged=true&min_risk=0.6"
    ```
    """
    q = select(Account).order_by(desc(Account.risk_score))
    if is_flagged is not None:
        q = q.where(Account.is_flagged == is_flagged)
    if min_risk is not None:
        q = q.where(Account.risk_score >= min_risk)

    total = int((await db.execute(select(func.count()).select_from(q.subquery()))).scalar_one())
    items = (await db.execute(q.offset((page - 1) * size).limit(size))).scalars().all()

    return AccountListResponse(
        items=[AccountRead.model_validate(a) for a in items],
        total=total, page=page, size=size,
    )


@router.get("/{iban}/profile", response_model=AccountProfileResponse, summary="Hesap profili + risk geçmişi")
async def get_account_profile(
    iban: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountProfileResponse:
    """
    Baseline profil, toplam hacim, alert sayısı ve risk geçmişini döndürür.

    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/accounts/TR330006200119000006672315/profile
    ```
    """
    res = await db.execute(select(Account).where(Account.iban == iban))
    account = res.scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    # Aggregated transaction stats
    sent_res = await db.execute(
        select(func.coalesce(func.sum(Transaction.amount), 0), func.count(Transaction.id))
        .where(Transaction.sender_iban == iban)
    )
    total_sent, _sent_count = sent_res.one()

    recv_res = await db.execute(
        select(func.coalesce(func.sum(Transaction.amount), 0))
        .where(Transaction.receiver_iban == iban)
    )
    total_received = float(recv_res.scalar_one() or 0)

    activity_count = await db.execute(
        select(func.count(Transaction.id)).where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban))
    )

    # Alert counts
    alert_res = await db.execute(
        select(func.count(Alert.id))
        .join(Transaction, Alert.transaction_id == Transaction.id)
        .where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban))
    )
    alert_count = int(alert_res.scalar_one() or 0)

    open_res = await db.execute(
        select(func.count(Alert.id))
        .join(Transaction, Alert.transaction_id == Transaction.id)
        .where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban), Alert.status == "OPEN")
    )
    open_alert_count = int(open_res.scalar_one() or 0)

    # Recent risk scores from transactions (as risk history proxy)
    hist_res = await db.execute(
        select(Transaction.timestamp, Transaction.risk_score)
        .where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban))
        .order_by(desc(Transaction.timestamp))
        .limit(30)
    )
    risk_history = [
        {"timestamp": ts.isoformat(), "risk_score": round(score, 4)}
        for ts, score in hist_res.fetchall()
    ]

    return AccountProfileResponse(
        account=AccountRead.model_validate(account),
        baseline_profile=account.baseline_profile,
        total_sent=float(total_sent),
        total_received=total_received,
        tx_count=int(activity_count.scalar_one() or 0),
        alert_count=alert_count,
        open_alert_count=open_alert_count,
        risk_history=risk_history,
    )


@router.get("/graph/global", response_model=NetworkResponse, summary="Genel işlem ağı (son pencere)")
async def get_global_graph(
    db: Annotated[AsyncSession, Depends(get_db)],
    scope: str = Query(default="all", pattern="^(all|risky)$"),
    hours: int = Query(default=24, ge=1, le=168),
) -> NetworkResponse:
    d3 = await build_global_graph(scope, db, hours=hours)
    return NetworkResponse(account_iban=scope.upper(), radius=0, nodes=d3["nodes"], links=d3["links"])


@router.get("/{iban}/graph", response_model=NetworkResponse, summary="Hesap ağ grafiği (D3 formatı)")
async def get_account_graph(
    iban: str,
    db: Annotated[AsyncSession, Depends(get_db)],
    radius: int = Query(default=2, ge=1, le=4),
    hours: int = Query(default=24, ge=1, le=168),
) -> NetworkResponse:
    """
    D3.js force-directed graph formatında hesabın işlem ağını döndürür.

    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/accounts/TR330006200119000006672315/graph?radius=2&hours=48"
    ```
    """
    # Graf kurulumu ve düğüm zenginleştirmesi services/account_graph.py'de.
    d3 = await build_account_graph(iban, radius, db, hours=hours)
    if not d3["nodes"]:
        return NetworkResponse(account_iban=iban, radius=radius, nodes=[], links=[])

    return NetworkResponse(
        account_iban=iban,
        radius=radius,
        nodes=d3["nodes"],
        links=d3["links"],
    )


@router.get("/{iban}", response_model=AccountRead, summary="Hesap detayı")
async def get_account(
    iban: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountRead:
    res = await db.execute(select(Account).where(Account.iban == iban))
    account = res.scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    return AccountRead.model_validate(account)


@router.post("/{iban}/cases", response_model=CaseRead, status_code=201, summary="Vaka aç")
async def create_case(
    iban: str,
    payload: CaseCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseRead:
    res = await db.execute(select(Account).where(Account.iban == iban))
    account = res.scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    case = Case(account_id=account.id, analyst_id=payload.analyst_id, summary=payload.summary, notes=[])
    db.add(case)
    await db.flush()
    return CaseRead.model_validate(case)


@router.post("/{iban}/cases/{case_id}/notes", response_model=CaseRead, summary="Vaka notu ekle")
async def add_case_note(
    iban: str,
    case_id: uuid.UUID,
    payload: CaseNoteAdd,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseRead:
    res = await db.execute(select(Case).where(Case.id == case_id))
    case = res.scalar_one_or_none()
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")

    notes = list(case.notes or [])
    notes.append({"text": payload.text, "author": payload.author, "timestamp": datetime.utcnow().isoformat()})
    case.notes = notes
    await db.flush()
    return CaseRead.model_validate(case)
