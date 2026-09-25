"""İzleme listesi (KPN-110): kural, alarm kapısı ve API uçları."""
import asyncio
from datetime import datetime

import httpx
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.database import Base, get_db
from app.models.alert import Alert  # noqa: F401  (tabloları metadata'ya kaydeder)
from app.models.account import Account  # noqa: F401
from app.models.transaction import Transaction, TransactionChannel
from app.models.watchlist import WatchlistEntry
from app.services.explainer import evaluate_kpn_rules

LISTED = "TR780015000444555666777001"
SENDER = "TR120001000111222333444001"
CLEAN = "TR900046000555666777888001"


def _session_factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'test.db'}")

    async def setup():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    asyncio.run(setup())
    return engine, async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


# ── Kural ─────────────────────────────────────────────────────────────────────

def test_kpn110_fires_on_watchlist_hit_regardless_of_score():
    codes = [r.code for r in evaluate_kpn_rules({"watchlist_hit": 1.0}, risk_score=0.0)]
    assert "KPN-110" in codes


def test_kpn110_silent_without_hit():
    codes = [r.code for r in evaluate_kpn_rules({"watchlist_hit": 0.0}, risk_score=0.99)]
    assert "KPN-110" not in codes
    assert "KPN-110" not in [r.code for r in evaluate_kpn_rules({}, risk_score=0.99)]


# ── Alarm kapısı (gerçek motor, geçici veritabanı) ─────────────────────────────

def _analyze(tmp_path, receiver: str, watchlist: bool):
    from app.services.aml_engine import aml_engine
    from app.services.explainer import explainer
    from app.services.ml_engine import ml_engine
    from app.services.sliding_window import sliding_window

    engine, Session = _session_factory(tmp_path)

    async def run():
        await sliding_window.connect()
        if ml_engine.model is None:
            ml_engine.load_model()
            explainer.load(ml_engine.model)
        async with Session() as db:
            if watchlist:
                db.add(WatchlistEntry(iban=LISTED, list_name="İç izleme listesi"))
            tx = Transaction(
                sender_iban=SENDER, receiver_iban=receiver, amount=1_250.0, currency="TRY",
                channel=TransactionChannel.FAST, timestamp=datetime(2024, 6, 3, 14, 0),
            )
            db.add(tx)
            await db.flush()
            result = await aml_engine.analyze_transaction(tx, db)
            alerts = [await db.get(Alert, aid) for aid in result.alert_ids]
            await db.commit()
        await engine.dispose()
        return result, alerts

    return asyncio.run(run())


def test_watchlist_hit_opens_critical_alert_even_below_threshold(tmp_path):
    from app.core.config import settings

    result, alerts = _analyze(tmp_path, receiver=LISTED, watchlist=True)
    assert "KPN-110" in result.kpn_codes
    assert result.risk_score < settings.MODEL_THRESHOLD, "senaryo eşiğin altında olmalı"
    assert len(alerts) == 1
    assert alerts[0].kpn_code == "KPN-110"
    assert alerts[0].severity.value == "CRITICAL"


def test_no_watchlist_no_kpn110_and_no_alert_below_threshold(tmp_path):
    result, alerts = _analyze(tmp_path, receiver=CLEAN, watchlist=False)
    assert "KPN-110" not in result.kpn_codes
    assert alerts == []


# ── API ───────────────────────────────────────────────────────────────────────

def test_watchlist_endpoints(tmp_path):
    from app.main import app

    engine, Session = _session_factory(tmp_path)

    async def override_db():
        async with Session() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    async def run():
        from app.services.explainer import explainer
        from app.services.ml_engine import ml_engine
        from app.services.sliding_window import sliding_window

        sliding_window._use_local = True  # uygulama başlangıcı çalışmıyor; Redis yok
        if ml_engine.model is None:
            ml_engine.load_model()
            explainer.load(ml_engine.model)
        app.dependency_overrides[get_db] = override_db
        try:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
                r = await c.post("/api/v1/watchlist/", json={"iban": LISTED, "reason": "test"})
                assert r.status_code == 201, r.text
                assert r.json()["list_name"] == "İç izleme listesi"

                assert (await c.post("/api/v1/watchlist/", json={"iban": LISTED})).status_code == 409
                assert (await c.post("/api/v1/watchlist/", json={"iban": "TR123"})).status_code == 422

                listed = (await c.get("/api/v1/watchlist/")).json()
                assert listed["total"] == 1 and listed["items"][0]["iban"] == LISTED
                assert (await c.get(f"/api/v1/watchlist/{LISTED}")).status_code == 200
                assert (await c.get(f"/api/v1/watchlist/{CLEAN}")).status_code == 404

                assert (await c.delete(f"/api/v1/watchlist/{LISTED}")).status_code == 204
                assert (await c.delete(f"/api/v1/watchlist/{LISTED}")).status_code == 404

                rules = (await c.get("/api/v1/kpn/rules")).json()["items"]
                watchlist_rule = next(r for r in rules if r["code"] == "KPN-110")
                assert "zorunlu inceleme" in watchlist_rule["description"]
                assert watchlist_rule["trigger_summary"]
                assert watchlist_rule["analyst_action"]

                # Canlı skorlama yanıtı, düşük skorlu işlemde bile KPN-110 alarmını
                # KRİTİK olarak bildirmeli (veritabanındaki alarmla aynı).
                assert (await c.post("/api/v1/watchlist/", json={"iban": LISTED})).status_code == 201
                scored = await c.post("/api/v1/transactions/analyze", json={
                    "sender_iban": SENDER, "receiver_iban": LISTED, "amount": 1250.0,
                    "channel": "FAST", "timestamp": "2026-01-14T11:00:00",
                })
                assert scored.status_code == 201, scored.text
                body = scored.json()
                assert "KPN-110" in body["kpn_codes"] and body["alert_created"]
                assert body["severity"] == "CRITICAL"
        finally:
            app.dependency_overrides.clear()
            await engine.dispose()

    asyncio.run(run())
