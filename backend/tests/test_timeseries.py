"""/analytics/timeseries: pencerenin her dilimi döner, boş dilimler sıfırdır."""
import asyncio
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base, get_db
from app.models.account import Account  # noqa: F401  (tabloları metadata'ya kaydeder)
from app.models.alert import Alert  # noqa: F401
from app.models.transaction import Transaction, TransactionChannel
from app.models.watchlist import WatchlistEntry  # noqa: F401


def _series(tmp_path, stamps_and_risks, **params):
    from app.main import app

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'ts.db'}")
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def override_db():
        async with Session() as session:
            yield session

    async def run():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with Session() as db:
            for i, (ts, risk) in enumerate(stamps_and_risks):
                db.add(Transaction(
                    sender_iban="TR120001000111222333444001",
                    receiver_iban=f"TR90004600055566677788800{i}",
                    amount=100.0, currency="TRY", channel=TransactionChannel.FAST,
                    timestamp=ts, risk_score=risk,
                ))
            await db.commit()
        app.dependency_overrides[get_db] = override_db
        try:
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as c:
                r = await c.get("/api/v1/analytics/timeseries", params=params)
        finally:
            app.dependency_overrides.clear()
            await engine.dispose()
        return r

    return asyncio.run(run())


def test_every_hour_of_the_window_is_returned_with_empty_hours_zeroed(tmp_path):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    r = _series(tmp_path, [(now - timedelta(hours=5), 0.9), (now - timedelta(minutes=10), 0.2)], hours=24)
    assert r.status_code == 200
    points = r.json()
    assert len(points) == 25  # 24 saat + başlangıç dilimi
    stamps = [datetime.fromisoformat(p["timestamp"]) for p in points]
    assert stamps == sorted(stamps)
    assert all(b - a == timedelta(hours=1) for a, b in zip(stamps, stamps[1:]))
    assert sum(p["transaction_count"] for p in points) == 2
    empty = [p for p in points if p["transaction_count"] == 0]
    assert len(empty) == 23 and all(
        p["avg_risk"] == 0.0 and p["max_risk"] == 0.0 and p["flagged_count"] == 0
        for p in empty
    )
    assert max(p["max_risk"] for p in points) == 0.9


def test_wide_buckets_are_aligned_to_the_day(tmp_path):
    r = _series(tmp_path, [], hours=24, bucket_minutes=120)
    points = r.json()
    assert points and all(datetime.fromisoformat(p["timestamp"]).hour % 2 == 0 for p in points)
    assert all(datetime.fromisoformat(p["timestamp"]).minute == 0 for p in points)
