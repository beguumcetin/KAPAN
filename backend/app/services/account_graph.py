"""
Hesap ego-ağının kurulması ve UI için zenginleştirilmesi.

accounts.py bu mantığı satır içi taşıyordu; vaka toplayıcısı da aynı şeye
ihtiyaç duyduğu için servise alındı. Davranış değişmedi.

İki giriş noktası var:
  build_account_graph()      — her çağrıda yeniden kurar (mevcut davranış)
  get_cached_account_graph() — kısa TTL'li önbellek, toplayıcı endpoint için
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.account import Account
from app.models.alert import Alert, AlertStatus
from app.models.transaction import Transaction
from app.services.graph_engine import GraphEngine
from app.services.demo_manager import demo_manager

# SQLite bağlı parametre sınırı; geniş ego-ağlar bunu aşabilir.
_IN_CHUNK = 500

# Toplayıcı endpoint aynı grafı arka arkaya isteyebilir (detay + alt graf).
_CACHE_TTL_SECONDS = 30.0
_cache: dict[tuple[str, int, int], tuple[float, dict[str, Any]]] = {}


def _chunks(items: list[str]) -> list[list[str]]:
    return [items[i:i + _IN_CHUNK] for i in range(0, len(items), _IN_CHUNK)]


async def _fetch_risk_scores(ibans: list[str], db: AsyncSession) -> dict[str, float]:
    scores: dict[str, float] = {}
    for chunk in _chunks(ibans):
        res = await db.execute(
            select(Account.iban, Account.risk_score).where(Account.iban.in_(chunk))
        )
        for account_iban, risk in res.fetchall():
            scores[account_iban] = float(risk or 0.0)
    return scores


async def _fetch_open_alert_counts(ibans: list[str], db: AsyncSession) -> dict[str, int]:
    """Hesap başına açık alert — gönderen ve alıcı tarafı birlikte sayılır."""
    counts: dict[str, int] = {}
    for side in (Transaction.sender_iban, Transaction.receiver_iban):
        for chunk in _chunks(ibans):
            res = await db.execute(
                select(side, func.count(Alert.id))
                .join(Transaction, Alert.transaction_id == Transaction.id)
                .where(side.in_(chunk), Alert.status == AlertStatus.OPEN)
                .group_by(side)
            )
            for account_iban, cnt in res.fetchall():
                counts[account_iban] = counts.get(account_iban, 0) + int(cnt or 0)
    return counts


def classify_node(
    engine: GraphEngine,
    iban: str,
    window_txs: list[dict],
    risk_score: float,
    open_alert_count: int,
) -> str:
    """UI paleti için düğüm etiketi — station > suspicious > high_risk > fan_out."""
    scores = engine.topology_scores(iban, window_txs)
    if scores["station_score"] > 0.6:            # KPN-103 eşiği
        return "station"
    if open_alert_count > 0 or risk_score >= 0.85:
        return "suspicious"
    if risk_score >= 0.60:
        return "high_risk"
    if scores["fan_out_score"] > 0.5:
        return "fan_out"
    return "normal"


async def build_account_graph(
    iban: str, radius: int, db: AsyncSession, limit: int = 1000, hours: int = 24
) -> dict[str, Any]:
    """
    D3 formatında {nodes, links}. Kayıt yoksa boş graf döner.

    Komşuluk HOP HOP genişletilir. Eskiden yalnızca odak hesabın kendi
    işlemleri çekiliyordu; bu, yerel grafı yapısı gereği yıldıza çeviriyor ve
    ego_graph yarıçap 1'i hiçbir zaman aşamıyordu — radius=2 ve 3 aynı sonucu
    döndürüyordu. Şimdi her turda yeni bulunan karşı tarafların işlemleri de
    yükleniyor.
    """
    seen: set[str] = {iban}
    frontier: set[str] = {iban}
    rows_by_key: dict[tuple, Any] = {}
    reference = demo_manager.get_reference_time() or datetime.now(timezone.utc).replace(tzinfo=None)
    if reference.tzinfo is not None:
        reference = reference.astimezone(timezone.utc).replace(tzinfo=None)
    if demo_manager.get_reference_time() is None:
        latest = (await db.execute(select(func.max(Transaction.timestamp)))).scalar_one_or_none()
        if latest is not None:
            latest_naive = latest.astimezone(timezone.utc).replace(tzinfo=None) if latest.tzinfo else latest
            if latest_naive > reference + timedelta(hours=1):
                reference = latest_naive
    cutoff = reference - timedelta(hours=hours)

    for _ in range(radius):
        if not frontier:
            break
        hop_rows: list[Any] = []
        for chunk in _chunks(sorted(frontier)):
            res = await db.execute(
                select(Transaction.sender_iban, Transaction.receiver_iban,
                       Transaction.amount, Transaction.timestamp)
                .where(or_(
                    Transaction.sender_iban.in_(chunk),
                    Transaction.receiver_iban.in_(chunk),
                ), Transaction.timestamp >= cutoff)
                .order_by(desc(Transaction.timestamp))
                .limit(limit)
            )
            hop_rows.extend(res.fetchall())

        discovered: set[str] = set()
        for row in hop_rows:
            key = (row.sender_iban, row.receiver_iban, row.amount, row.timestamp)
            rows_by_key.setdefault(key, row)
            for side in (row.sender_iban, row.receiver_iban):
                if side not in seen:
                    discovered.add(side)

        seen |= discovered
        frontier = discovered
        # Toplam satır bütçesi aşıldıysa genişlemeyi durdur.
        if len(rows_by_key) >= limit * radius:
            break

    rows = list(rows_by_key.values())
    if not rows:
        return {"nodes": [], "links": []}

    local_graph = GraphEngine()
    window_txs: list[dict] = []
    for row in rows:
        local_graph.add_transaction(
            row.sender_iban, row.receiver_iban, row.amount, row.timestamp
        )
        window_txs.append({
            "sender_iban": row.sender_iban,
            "receiver_iban": row.receiver_iban,
            "amount": row.amount,
            "timestamp": row.timestamp,
        })

    subgraph = local_graph.get_subgraph(iban, radius=radius)
    node_ibans = list(subgraph.nodes())

    risk_scores = await _fetch_risk_scores(node_ibans, db)
    open_alerts = await _fetch_open_alert_counts(node_ibans, db)
    node_types = {
        n: classify_node(
            local_graph, n, window_txs, risk_scores.get(n, 0.0), open_alerts.get(n, 0)
        )
        for n in node_ibans
    }

    return local_graph.to_d3(subgraph, risk_scores=risk_scores, node_types=node_types)


async def build_global_graph(
    scope: str, db: AsyncSession, hours: int = 24, limit: int = 500
) -> dict[str, Any]:
    """Son pencerenin tamamını veya riskli hesap alt kümesini D3 grafiğine çevirir."""
    reference = demo_manager.get_reference_time() or datetime.now(timezone.utc).replace(tzinfo=None)
    if reference.tzinfo is not None:
        reference = reference.astimezone(timezone.utc).replace(tzinfo=None)
    if demo_manager.get_reference_time() is None:
        latest = (await db.execute(select(func.max(Transaction.timestamp)))).scalar_one_or_none()
        if latest is not None:
            latest_naive = latest.astimezone(timezone.utc).replace(tzinfo=None) if latest.tzinfo else latest
            if latest_naive > reference + timedelta(hours=1):
                reference = latest_naive
    cutoff = reference - timedelta(hours=hours)
    query = select(
        Transaction.sender_iban, Transaction.receiver_iban,
        Transaction.amount, Transaction.timestamp,
    ).where(Transaction.timestamp >= cutoff).order_by(desc(Transaction.timestamp)).limit(limit)
    if scope == "risky":
        risky = select(Account.iban).where((Account.risk_score >= 0.6) | (Account.is_flagged.is_(True)))
        query = query.where(or_(Transaction.sender_iban.in_(risky), Transaction.receiver_iban.in_(risky)))
    rows = (await db.execute(query)).fetchall()
    if not rows:
        return {"nodes": [], "links": []}
    engine = GraphEngine()
    window_txs: list[dict] = []
    for row in rows:
        engine.add_transaction(row.sender_iban, row.receiver_iban, row.amount, row.timestamp)
        window_txs.append({"sender_iban": row.sender_iban, "receiver_iban": row.receiver_iban, "amount": row.amount, "timestamp": row.timestamp})
    nodes = list(engine.graph.nodes())
    risks = await _fetch_risk_scores(nodes, db)
    open_alerts = await _fetch_open_alert_counts(nodes, db)
    types = {n: classify_node(engine, n, window_txs, risks.get(n, 0.0), open_alerts.get(n, 0)) for n in nodes}
    return engine.to_d3(engine.graph, risk_scores=risks, node_types=types, now=reference)


async def get_cached_account_graph(
    iban: str, radius: int, db: AsyncSession, hours: int = 24
) -> dict[str, Any]:
    """TTL'li sarmalayıcı — aynı hesabın grafı kısa aralıkta yeniden kurulmaz."""
    key = (iban, radius, hours)
    hit = _cache.get(key)
    now = time.monotonic()
    if hit and now - hit[0] < _CACHE_TTL_SECONDS:
        return hit[1]

    graph = await build_account_graph(iban, radius, db, hours=hours)
    _cache[key] = (now, graph)

    # Sınırsız büyümesin: TTL'i geçmiş kayıtları temizle.
    if len(_cache) > 256:
        for k, (ts, _) in list(_cache.items()):
            if now - ts >= _CACHE_TTL_SECONDS:
                _cache.pop(k, None)
    return graph


def invalidate_account_graph(iban: str | None = None) -> None:
    if iban is None:
        _cache.clear()
        return
    for key in [k for k in _cache if k[0] == iban]:
        _cache.pop(key, None)
