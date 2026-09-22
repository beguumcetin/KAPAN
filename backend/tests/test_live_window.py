"""Canlı skorlama penceresi: işlemin kendi zamanına bağlı, saat diliminden bağımsız."""
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import app.services.aml_engine as ae
from app.core.database import Base
from app.models.account import Account  # noqa: F401  (tabloları metadata'ya kaydeder)
from app.models.alert import Alert  # noqa: F401
from app.models.transaction import Transaction, TransactionChannel
from app.models.watchlist import WatchlistEntry  # noqa: F401
from app.services.sliding_window import SlidingWindowManager

SENDER = "TR120001000111222333444001"
# Geçmişte, sabit bir çarşamba öğlesi (UTC). Sunucu saatinden bağımsız olmalı.
T = datetime(2026, 1, 14, 11, 0)


def _score(tmp_path, stamps: list[datetime], name: str):
    """stamps[:-1] aynı gönderenin önceki işlemleri, stamps[-1] skorlanan işlem."""
    from app.services.explainer import explainer
    from app.services.ml_engine import ml_engine

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / name}.db")
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def run():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        window = SlidingWindowManager()
        window._use_local = True
        original, ae.sliding_window = ae.sliding_window, window
        try:
            if ml_engine.model is None:
                ml_engine.load_model()
                explainer.load(ml_engine.model)
            async with Session() as db:
                result = None
                for i, ts in enumerate(stamps):
                    last = i == len(stamps) - 1
                    tx = Transaction(
                        sender_iban=SENDER,
                        receiver_iban=f"TR90004600055566677788800{i}",
                        amount=48_000.0 if last else 9_000.0, currency="TRY",
                        channel=TransactionChannel.EFT if last else TransactionChannel.FAST,
                        timestamp=ts,
                    )
                    db.add(tx)
                    await db.flush()
                    result = await ae.aml_engine.analyze_transaction(tx, db)
            return result
        finally:
            ae.sliding_window = original
            await engine.dispose()

    return asyncio.run(run())


def _history(t: datetime) -> list[datetime]:
    return [t - timedelta(minutes=50), t - timedelta(minutes=40), t - timedelta(minutes=30), t]


def test_window_is_anchored_to_the_transaction_not_the_server_clock(tmp_path):
    # İşlemler aylar önce: pencere sunucu saatine bağlı olsaydı geçmiş boş kalırdı.
    with_history = _score(tmp_path, _history(T), "hist")
    alone = _score(tmp_path, [T], "alone")
    assert with_history.features["fan_out_score"] != alone.features["fan_out_score"]


def test_client_clock_ahead_of_utc_scores_like_utc(tmp_path):
    # Aynı gündüz saatleri, istemci 3 saat ileri: sonuç değişmemeli.
    utc = _score(tmp_path, _history(T), "utc")
    ahead = _score(tmp_path, _history(T + timedelta(hours=3)), "ahead")
    assert ahead.risk_score == utc.risk_score
    assert ahead.kpn_codes == utc.kpn_codes


def test_timezone_aware_timestamps_match_their_utc_instant(tmp_path):
    tr = timezone(timedelta(hours=3))
    naive_utc = _score(tmp_path, _history(T), "naive")
    aware_tr = _score(tmp_path, [t.replace(tzinfo=timezone.utc).astimezone(tr) for t in _history(T)], "aware")
    assert aware_tr.risk_score == naive_utc.risk_score
    assert aware_tr.features == naive_utc.features


def test_out_of_order_arrival_keeps_newer_entries():
    async def run():
        w = SlidingWindowManager()
        w._use_local = True
        base = {"sender_iban": SENDER, "receiver_iban": "TR900046000555666777888001",
                "amount": 100.0, "channel": "FAST"}
        await w.add_transaction({**base, "timestamp": T}, as_of=T)
        # Daha eski tarihli bir işlem sonradan geliyor.
        late = T - timedelta(hours=2)
        await w.add_transaction({**base, "amount": 200.0, "timestamp": late}, as_of=late)
        return await w.get_window(SENDER, as_of=T)

    amounts = sorted(e["amount"] for e in asyncio.run(run()))
    assert amounts == [100.0, 200.0]
