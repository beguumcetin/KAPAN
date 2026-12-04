"""
Vaka toplayıcı — analistin tek ekranda inceleme yapması için.

Case ORM'i, CaseCreate/CaseRead/CaseNoteAdd şemaları ve vaka açma/not ekleme
uçları accounts.py'de zaten var; burası onların ÜSTÜNE okuma katmanı ekler.
"""

from __future__ import annotations

from collections import deque
from datetime import datetime
from typing import Annotated, Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.account import Account
from app.models.alert import Alert, AlertStatus, Case
from app.models.audit_event import AuditEvent  # Model metadata'sına kaydolur.
from app.models.transaction import Transaction
from app.models.watchlist import WatchlistEntry
from app.schemas.alert import AlertRead
from app.services.account_graph import get_cached_account_graph
from app.services.case_narrative import build_primary_reason, build_shap_reasons
from app.services.explainer import _ALL_RULES
from app.services.audit import record_audit_event

router = APIRouter(prefix="/cases", tags=["cases"])

# KPN kodu → kural tanımı. Kaynak kural motorunun kendisi; frontend'deki
# kpnData.ts kopyası KAYNAK DEĞİLDİR.
_RULE_BY_CODE = {rule.code: rule for rule in _ALL_RULES}


# ── Şemalar ───────────────────────────────────────────────────────────────────

class KpnCodeDetail(BaseModel):
    code: str
    name: str
    description: str
    severity: str
    triggered_at: datetime | None = None


class ShapReason(BaseModel):
    feature: str
    label: str
    shap: float
    value: float
    # "increases" = pozitif SHAP, riski artırır · "decreases" = negatif SHAP
    direction: str
    sentence: str


class TimelineEntry(BaseModel):
    timestamp: datetime
    counterparty_iban: str
    amount: float
    currency: str
    direction: str          # "in" | "out"
    channel: str
    flagged: bool
    risk_score: float


class AnalystNote(BaseModel):
    author: str | None = None
    timestamp: datetime | None = None
    verdict: str | None = None
    text: str


class SanctionsScreening(BaseModel):
    """
    İzleme listesi taraması DETERMİNİSTİK kural katmanıdır; XGBoost skoruna
    özellik olarak girmez. Kaynak: IBAN bazlı iç izleme listesi (watchlist
    tablosu). "hit": vakanın hesabı listede; "review": vaka ağında listede bir
    hesap var; "clean": ikisi de yok.
    """
    status: str = "clean"           # "clean" | "hit" | "review"
    checked_lists: list[str] = Field(default_factory=list)
    matches: list[dict[str, Any]] = Field(default_factory=list)


class CaseSubgraph(BaseModel):
    account_iban: str
    hops: int
    nodes: list[dict]
    links: list[dict]


class CaseDetailResponse(BaseModel):
    case_id: uuid.UUID
    account_iban: str
    status: str
    analyst_id: str | None
    summary: str | None
    created_at: datetime

    # Hesap düzeyi üstel hareketli ortalama (aml_engine._update_account_risk,
    # alpha=0.3). Tek bir yüksek işlem bunu hızlı yukarı çekmez — vaka rozeti
    # olarak KULLANILMAZ, ikincil bilgidir.
    account_risk_score: float
    account_risk_level: str
    # Vaka rozeti bunlardan okunur.
    max_alert_risk_score: float
    max_alert_severity: str | None
    open_alert_count: int

    kpn_codes: list[KpnCodeDetail]
    # Riski artıran en büyük katkı; hiç pozitif katkı yoksa null.
    primary_reason: str | None
    shap_reasons: list[ShapReason]

    subgraph: CaseSubgraph
    transaction_timeline: list[TimelineEntry]
    alerts: list[AlertRead]
    analyst_notes: list[AnalystNote]

    sanctions_screening: SanctionsScreening
    str_export_ready: bool


class CaseListItem(BaseModel):
    case_id: uuid.UUID
    account_iban: str
    status: str
    analyst_id: str | None
    summary: str | None
    # EMA — ikincil bilgi.
    account_risk_score: float
    account_risk_level: str
    # Kanban rozeti bunlardan okunur.
    max_alert_risk_score: float
    max_alert_severity: str | None
    open_alert_count: int
    created_at: datetime
    updated_at: datetime


class CaseListResponse(BaseModel):
    items: list[CaseListItem]
    total: int
    page: int
    size: int


class CaseUpdate(BaseModel):
    status: str | None = Field(default=None, max_length=50)
    analyst_id: str | None = Field(default=None, max_length=255)
    summary: str | None = Field(default=None, max_length=5000)
    verdict: str | None = Field(default=None, max_length=50)
    note: str | None = Field(default=None, max_length=5000)


# ── Yardımcılar ───────────────────────────────────────────────────────────────

def _risk_level(score: float) -> str:
    """aml_engine._severity() ile aynı eşikler."""
    if score >= 0.85:
        return "CRITICAL"
    if score >= 0.60:
        return "HIGH"
    if score >= 0.30:
        return "MEDIUM"
    return "LOW"


def _alert_read(alert: Alert, account_iban: str, risk_score: float) -> AlertRead:
    return AlertRead(
        id=alert.id,
        transaction_id=alert.transaction_id,
        account_iban=account_iban,
        risk_score=float(risk_score or 0.0),
        kpn_code=alert.kpn_code,
        kpn_description=alert.kpn_description,
        severity=alert.severity,
        shap_values=alert.shap_values,
        explanation=alert.explanation,
        analyst_note=alert.analyst_note,
        status=alert.status,
        assigned_to=alert.assigned_to,
        created_at=alert.created_at,
        updated_at=alert.updated_at,
        closed_at=alert.closed_at,
    )


def _parse_notes(raw: list | None) -> list[AnalystNote]:
    notes: list[AnalystNote] = []
    for entry in raw or []:
        if not isinstance(entry, dict):
            continue
        ts = entry.get("timestamp")
        parsed: datetime | None = None
        if isinstance(ts, str):
            try:
                parsed = datetime.fromisoformat(ts)
            except ValueError:
                parsed = None
        notes.append(AnalystNote(
            author=entry.get("author"),
            timestamp=parsed,
            verdict=entry.get("verdict"),
            text=str(entry.get("text", "")),
        ))
    return notes


async def _load_case(case_id: uuid.UUID, db: AsyncSession) -> tuple[Case, Account]:
    row = (await db.execute(
        select(Case, Account).join(Account, Case.account_id == Account.id)
        .where(Case.id == case_id)
    )).first()
    if row is None:
        raise HTTPException(status_code=404, detail="Case not found")
    return row[0], row[1]


async def _screen_watchlist(iban: str, graph: dict, db: AsyncSession) -> SanctionsScreening:
    node_ids = {n["id"] for n in graph.get("nodes", [])} | {iban}
    rows = (await db.execute(
        select(WatchlistEntry).where(WatchlistEntry.iban.in_(node_ids))
    )).scalars().all()
    lists = (await db.execute(select(WatchlistEntry.list_name).distinct())).scalars().all()

    # Vakanın hesabından her listeli hesaba kaç adım var (yönsüz).
    adj: dict[str, set[str]] = {}
    for link in graph.get("links", []):
        adj.setdefault(link["source"], set()).add(link["target"])
        adj.setdefault(link["target"], set()).add(link["source"])
    dist = {iban: 0}
    queue = deque([iban])
    while queue:
        cur = queue.popleft()
        for nxt in adj.get(cur, ()):
            if nxt not in dist:
                dist[nxt] = dist[cur] + 1
                queue.append(nxt)

    matches = sorted(
        (
            {
                "iban": r.iban,
                "list_name": r.list_name,
                "reason": r.reason,
                "hops": dist.get(r.iban),
                "relation": "hesabın kendisi" if r.iban == iban
                else f"ağda, {dist[r.iban]} adım uzaklıkta" if r.iban in dist
                else "ağda",
                "added_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ),
        key=lambda m: (m["hops"] is None, m["hops"] or 0),
    )
    status = "hit" if any(m["iban"] == iban for m in matches) else "review" if matches else "clean"
    return SanctionsScreening(status=status, checked_lists=sorted(lists), matches=matches)


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/", response_model=CaseListResponse, summary="Vaka listesi (kanban)")
async def list_cases(
    db: Annotated[AsyncSession, Depends(get_db)],
    page: int = Query(default=1, ge=1),
    size: int = Query(default=50, ge=1, le=200),
    status: str | None = None,
    analyst_id: str | None = None,
    min_risk: float | None = Query(default=None, ge=0.0, le=1.0),
) -> CaseListResponse:
    """
    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/cases/?status=OPEN&min_risk=0.6"
    ```
    """
    conditions = []
    if status:
        conditions.append(Case.status == status)
    if analyst_id:
        conditions.append(Case.analyst_id == analyst_id)
    if min_risk is not None:
        conditions.append(Account.risk_score >= min_risk)

    base = select(Case, Account).join(Account, Case.account_id == Account.id).where(*conditions)
    total = int((await db.execute(
        select(func.count(Case.id)).join(Account, Case.account_id == Account.id).where(*conditions)
    )).scalar_one())

    rows = (await db.execute(
        base.order_by(desc(Case.created_at)).offset((page - 1) * size).limit(size)
    )).all()

    ibans = [account.iban for _, account in rows]
    open_counts: dict[str, int] = {}
    max_risks: dict[str, float] = {}
    if ibans:
        # Same scope as the case detail: the account as sender OR receiver.
        wanted = set(ibans)
        res = await db.execute(
            select(Transaction.sender_iban, Transaction.receiver_iban,
                   Transaction.risk_score, Alert.status)
            .join(Alert, Alert.transaction_id == Transaction.id)
            .where(or_(Transaction.sender_iban.in_(ibans), Transaction.receiver_iban.in_(ibans)))
        )
        for sender, receiver, tx_risk, status in res.fetchall():
            for iban in {sender, receiver} & wanted:
                if status == AlertStatus.OPEN:
                    open_counts[iban] = open_counts.get(iban, 0) + 1
                max_risks[iban] = max(max_risks.get(iban, 0.0), float(tx_risk or 0.0))

    return CaseListResponse(
        items=[
            CaseListItem(
                case_id=case.id,
                account_iban=account.iban,
                status=case.status,
                analyst_id=case.analyst_id,
                summary=case.summary,
                account_risk_score=float(account.risk_score or 0.0),
                account_risk_level=_risk_level(float(account.risk_score or 0.0)),
                max_alert_risk_score=round(max_risks.get(account.iban, 0.0), 4),
                # Alert severity'si oluşturulurken _severity(risk) ile atanıyor;
                # aynı eşiklerle türetmek stored değerle birebir örtüşür.
                max_alert_severity=(
                    _risk_level(max_risks[account.iban])
                    if account.iban in max_risks else None
                ),
                open_alert_count=open_counts.get(account.iban, 0),
                created_at=case.created_at,
                updated_at=case.updated_at,
            )
            for case, account in rows
        ],
        total=total, page=page, size=size,
    )


@router.get(
    "/{case_id}",
    response_model=CaseDetailResponse,
    summary="Vaka toplayıcı — analistin tek ekranda ihtiyaç duyduğu her şey",
)
async def get_case_detail(
    case_id: uuid.UUID,
    db: Annotated[AsyncSession, Depends(get_db)],
    hops: int = Query(default=2, ge=1, le=3, description="Alt graf yarıçapı"),
    timeline_limit: int = Query(default=50, ge=1, le=500),
) -> CaseDetailResponse:
    """
    Risk skoru, tetiklenen KPN tipolojileri, Türkçe SHAP gerekçeleri, ego-ağı,
    işlem zaman çizelgesi, alert'ler ve analist notlarını tek yanıtta toplar.

    **Örnek curl:**
    ```bash
    curl "http://localhost:8000/api/v1/cases/<case_id>?hops=2"
    ```
    """
    case, account = await _load_case(case_id, db)
    iban = account.iban
    risk_score = float(account.risk_score or 0.0)

    # ── Alert'ler (hesabın işlemleri üzerinden) ───────────────────────────
    alert_rows = (await db.execute(
        select(Alert, Transaction.sender_iban, Transaction.risk_score, Transaction.feature_vector)
        .join(Transaction, Alert.transaction_id == Transaction.id)
        .where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban))
        .order_by(desc(Alert.created_at))
    )).all()

    alerts = [_alert_read(a, sender, tx_risk) for a, sender, tx_risk, _ in alert_rows]

    # Vaka rozeti: alert'lerin en yükseği. Hesap EMA'sı bunun yerine geçemez —
    # EMA yavaş hareket ettiği için kritik alert'li bir vaka LOW görünebilir.
    _SEVERITY_RANK = {"LOW": 0, "MEDIUM": 1, "HIGH": 2, "CRITICAL": 3}
    max_alert_risk = max(
        (float(tx_risk or 0.0) for _, _, tx_risk, _ in alert_rows), default=0.0
    )
    max_severity: str | None = None
    for alert, _, _, _ in alert_rows:
        value = alert.severity.value if hasattr(alert.severity, "value") else str(alert.severity)
        if max_severity is None or _SEVERITY_RANK.get(value, 0) > _SEVERITY_RANK.get(max_severity, 0):
            max_severity = value
    open_alert_count = sum(
        1 for a, _, _, _ in alert_rows
        if (a.status.value if hasattr(a.status, "value") else str(a.status)) == "OPEN"
    )

    # ── KPN tipolojileri — kaynak explainer._ALL_RULES ────────────────────
    first_seen: dict[str, datetime] = {}
    for alert, _, _, _ in alert_rows:
        first_seen.setdefault(alert.kpn_code, alert.created_at)

    kpn_codes = [
        KpnCodeDetail(
            code=code,
            name=_RULE_BY_CODE[code].name if code in _RULE_BY_CODE else code,
            description=(
                _RULE_BY_CODE[code].description if code in _RULE_BY_CODE
                else "Kural motorunda tanımı bulunamadı."
            ),
            severity=(
                _RULE_BY_CODE[code].severity if code in _RULE_BY_CODE else "MEDIUM"
            ),
            triggered_at=triggered_at,
        )
        for code, triggered_at in first_seen.items()
    ]
    kpn_codes.sort(key=lambda k: k.code)

    # ── SHAP gerekçeleri — en riskli alert'in işlemi ──────────────────────
    shap_source = max(
        alert_rows, key=lambda r: float(r[2] or 0.0), default=None
    )
    shap_reasons_raw = build_shap_reasons(
        shap_source[0].shap_values if shap_source else None,
        shap_source[3] if shap_source else None,
        top_n=10,
    )
    shap_reasons = [ShapReason(**r) for r in shap_reasons_raw]
    # Skor, SHAP'in çıkarıldığı işlemin riski — hesap EMA'sı değil.
    shap_source_risk = float(shap_source[2] or 0.0) if shap_source else risk_score
    primary_reason = build_primary_reason(shap_reasons_raw, shap_source_risk)

    # ── Alt graf — TTL önbellekli, her istekte yeniden kurulmuyor ─────────
    graph = await get_cached_account_graph(iban, hops, db)

    # ── İşlem zaman çizelgesi ─────────────────────────────────────────────
    tx_rows = (await db.execute(
        select(Transaction)
        .where(or_(Transaction.sender_iban == iban, Transaction.receiver_iban == iban))
        .order_by(desc(Transaction.timestamp))
        .limit(timeline_limit)
    )).scalars().all()

    # flagged, işlemin kendi alert'i var mı demek — alert karşı tarafın
    # işlemine bağlıysa da gelen bacakta işaretlenmeli.
    tx_ids = [tx.id for tx in tx_rows]
    flagged_tx_ids: set[uuid.UUID] = set()
    if tx_ids:
        flagged_tx_ids = {
            row[0] for row in (await db.execute(
                select(Alert.transaction_id).where(Alert.transaction_id.in_(tx_ids))
            )).all()
        }
    timeline = [
        TimelineEntry(
            timestamp=tx.timestamp,
            counterparty_iban=(
                tx.receiver_iban if tx.sender_iban == iban else tx.sender_iban
            ),
            amount=tx.amount,
            currency=tx.currency,
            direction="out" if tx.sender_iban == iban else "in",
            channel=tx.channel.value if hasattr(tx.channel, "value") else str(tx.channel),
            flagged=tx.id in flagged_tx_ids,
            risk_score=float(tx.risk_score or 0.0),
        )
        for tx in tx_rows
    ]

    return CaseDetailResponse(
        case_id=case.id,
        account_iban=iban,
        status=case.status,
        analyst_id=case.analyst_id,
        summary=case.summary,
        created_at=case.created_at,
        account_risk_score=round(risk_score, 4),
        account_risk_level=_risk_level(risk_score),
        max_alert_risk_score=round(max_alert_risk, 4),
        max_alert_severity=max_severity,
        open_alert_count=open_alert_count,
        kpn_codes=kpn_codes,
        primary_reason=primary_reason,
        shap_reasons=shap_reasons,
        subgraph=CaseSubgraph(
            account_iban=iban, hops=hops,
            nodes=graph["nodes"], links=graph["links"],
        ),
        transaction_timeline=timeline,
        alerts=alerts,
        analyst_notes=_parse_notes(case.notes),
        sanctions_screening=await _screen_watchlist(iban, graph, db),
        str_export_ready=False,
    )


@router.patch(
    "/{case_id}",
    response_model=CaseDetailResponse,
    summary="Vaka durumu ve analist kararı güncelle",
)
async def update_case(
    case_id: uuid.UUID,
    payload: CaseUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CaseDetailResponse:
    """
    **Örnek curl:**
    ```bash
    curl -X PATCH http://localhost:8000/api/v1/cases/<case_id> \\
      -H "Content-Type: application/json" \\
      -d '{"status": "ESCALATED", "verdict": "MASAK", "note": "Bildirim yapıldı", "analyst_id": "analyst01"}'
    ```
    """
    case, _ = await _load_case(case_id, db)

    if payload.status is not None:
        case.status = payload.status
    if payload.analyst_id is not None:
        case.analyst_id = payload.analyst_id
    if payload.summary is not None:
        case.summary = payload.summary

    # Karar ve/veya not verildiyse not listesine işlenir.
    if payload.note is not None or payload.verdict is not None:
        notes = list(case.notes or [])
        notes.append({
            "text": payload.note or "",
            "author": payload.analyst_id or case.analyst_id or "system",
            "verdict": payload.verdict,
            "timestamp": datetime.utcnow().isoformat(),
        })
        case.notes = notes

    if any(value is not None for value in (
        payload.status, payload.analyst_id, payload.summary, payload.verdict, payload.note,
    )):
        await record_audit_event(
            db,
            entity_type="case",
            entity_id=str(case.id),
            action="case_decision_updated",
            actor=payload.analyst_id or case.analyst_id or "analyst",
            detail={
                "status": case.status,
                "verdict": payload.verdict,
                "has_note": payload.note is not None,
            },
        )

    await db.flush()
    # Query(...) varsayılanları yalnızca HTTP katmanında çözülür; doğrudan
    # çağrıda açık değer vermek gerekiyor.
    return await get_case_detail(case_id, db, hops=2, timeline_limit=50)
