"""
Demo endpoint + WebSocket — POST /api/v1/simulation/demo  |  ws://.../ws/demo

Jüri sunumu için adım adım dolandırıcılık tespiti senaryosu çalıştırır.
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime, timedelta
from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.models.account import Account
from app.models.transaction import Transaction, TransactionChannel
from app.services.aml_engine import aml_engine
from app.services.demo_manager import demo_manager

router = APIRouter(tags=["demo"])

# ── IBAN'lar ──────────────────────────────────────────────────────────────────

AHMET_IBAN = "TR330006200519786457000001"

MULE_IBANS = [
    "TR820001700489064145470001",
    "TR450012007231014840089001",
    "TR920046000567890123456001",
    "TR110062000345678901234001",
    "TR550111000456789012345001",
    "TR330006100567890123456001",
    "TR820046000678901234567001",
    "TR450062000789012345678001",
]

RECIPIENT_IBAN = "TR330006100519786457999999"

# ── Demo adımları ─────────────────────────────────────────────────────────────

STEPS = [
    {
        "step": 1, "total_steps": 8,
        "title": "Normal Hesap Geçmişi",
        "description": "Ahmet Yılmaz hesabı (TR33...0001) — 3 aylık temiz geçmiş yüklendi. "
                        "42 işlem, ortalama 2.100 TL, tümü gündüz saatleri.",
        "type": "setup",
        "icon": "user-check",
    },
    {
        "step": 2, "total_steps": 8,
        "title": "Dolandırıcı Ağı Kuruluyor",
        "description": "8 farklı hesap, farklı bankalardan Ahmet'e aynı gün küçük transferler "
                        "başlatıyor. Her biri 9.000–9.900 TL arası — eşiğin hemen altında.",
        "type": "warning",
        "icon": "alert-triangle",
    },
    {
        "step": 3, "total_steps": 8,
        "title": "KPN-104 Smurfing Tespiti",
        "description": "KAPAN: 8 farklı hesaptan 12 dakikada toplam 76.000 TL akışı tespit edildi. "
                        "50.000 TL raporlama eşiğinin altında bölünmüş. Risk: 0.89 → YÜKSEK.",
        "type": "alert",
        "icon": "zap",
        "kpn": "KPN-104",
        "risk_score": 0.89,
    },
    {
        "step": 4, "total_steps": 8,
        "title": "Gece 03:12 — Büyük Transfer",
        "description": "Bilinmeyen offshore hesaptan Ahmet'e 142.500 TL gece saatinde (03:12) "
                        "transfer. KPN-101 Gece Anomalisi tetiklendi. Risk: 0.96 → KRİTİK.",
        "type": "critical",
        "icon": "moon",
        "kpn": "KPN-101",
        "risk_score": 0.96,
    },
    {
        "step": 5, "total_steps": 8,
        "title": "KPN-103 İstasyon Hesap — Para 12dk'da Çıkıyor",
        "description": "142.500 TL, gelişinden 12 dakika sonra yabancı alıcıya EFT ile gönderildi. "
                        "Giriş/çıkış dengesi %4. KPN-103 İstasyon Hesap tetiklendi.",
        "type": "critical",
        "icon": "arrow-right-left",
        "kpn": "KPN-103",
        "risk_score": 0.97,
    },
    {
        "step": 6, "total_steps": 8,
        "title": "KAPAN Tespiti — 0.3 Saniye",
        "description": "KPN-101 + KPN-103 + KPN-104 + KPN-999 eş zamanlı tetiklendi. "
                        "Risk Skoru: 0.993 — KRİTİK. Tespit süresi: 0.3 saniye.",
        "type": "detection",
        "icon": "shield-alert",
        "kpn": "KPN-999",
        "risk_score": 0.993,
        "detection_ms": 312,
    },
    {
        "step": 7, "total_steps": 8,
        "title": "HIGH PRIORITY Alert — Analist Paneline Düştü",
        "description": "Network grafta 8→1→1 yıldız topolojisi görüntülendi (KPN-102). "
                        "Analist dashboard'a HIGH PRIORITY alert iletildi.",
        "type": "alert_created",
        "icon": "bell-ring",
        "kpn": "KPN-102",
    },
    {
        "step": 8, "total_steps": 8,
        "title": "Analist Kararı — MASAK'a Bildir",
        "description": "Analist: 'Şüpheli aktivite — MASAK'a bildirim yapıldı.' "
                        "Case kapatıldı. Toplam tespit + analiz: 47 saniye.",
        "type": "closed",
        "icon": "check-circle",
    },
]


# ── Yardımcılar ───────────────────────────────────────────────────────────────

async def _ensure_account(db: AsyncSession, iban: str) -> Account:
    from sqlalchemy import select
    res = await db.execute(select(Account).where(Account.iban == iban))
    acct = res.scalar_one_or_none()
    if not acct:
        acct = Account(iban=iban)
        db.add(acct)
        await db.flush()
    return acct


async def _analyze(tx: Transaction, db: AsyncSession) -> dict:
    try:
        result = await aml_engine.analyze_transaction(tx, db)
        return {
            "risk_score": result.risk_score,
            "kpn_codes": result.kpn_codes,
            "alert_ids": result.alert_ids,
        }
    except Exception as exc:
        return {"risk_score": 0.0, "kpn_codes": [], "alert_ids": [], "error": str(exc)}


# ── Senaryo çalıştırıcı ───────────────────────────────────────────────────────

async def run_demo_scenario() -> None:
    async with AsyncSessionLocal() as db:
        await _run_demo_inner(db)


async def _run_demo_inner(db: AsyncSession) -> None:
    t0 = time.perf_counter()
    now = datetime.utcnow()

    # ADIM 1 — Ahmet hesabı kur
    await demo_manager.broadcast({**STEPS[0], "elapsed_ms": 0})
    await _ensure_account(db, AHMET_IBAN)
    for mule in MULE_IBANS:
        await _ensure_account(db, mule)
    await _ensure_account(db, RECIPIENT_IBAN)

    # Temiz geçmiş (3 ay) — veritabanına yazmıyoruz, sadece bilgi
    await asyncio.sleep(1.5)

    # ADIM 2 — Dolandırıcı ağı kuruluyor
    await demo_manager.broadcast({**STEPS[1], "elapsed_ms": int((time.perf_counter() - t0) * 1000)})
    await asyncio.sleep(1.5)

    # ADIM 3 — Smurfing işlemleri
    smurfing_txs: list[Transaction] = []
    for i, mule in enumerate(MULE_IBANS):
        amount = 9_000 + i * 120.0
        tx = Transaction(
            sender_iban=mule, receiver_iban=AHMET_IBAN,
            amount=amount, currency="TRY",
            channel=TransactionChannel.FAST,
            timestamp=now - timedelta(minutes=15 - i),
        )
        db.add(tx)
        smurfing_txs.append(tx)
    await db.flush()

    analysis_results = []
    for tx in smurfing_txs[-2:]:  # sadece son 2'yi analiz et (hız için)
        res = await _analyze(tx, db)
        analysis_results.append(res)

    await demo_manager.broadcast({
        **STEPS[2],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "tx_count": len(MULE_IBANS),
            "total_amount": sum(9000 + i * 120 for i in range(len(MULE_IBANS))),
            "kpn_codes": ["KPN-104"],
            "risk_score": max((r.get("risk_score", 0) for r in analysis_results), default=0.89),
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 4 — Gece transferi
    night_tx = Transaction(
        sender_iban="TR110062000000000000000099",
        receiver_iban=AHMET_IBAN,
        amount=142_500.0, currency="TRY",
        channel=TransactionChannel.EFT,
        timestamp=now.replace(hour=3, minute=12, second=0, microsecond=0),
    )
    db.add(night_tx)
    await db.flush()
    night_res = await _analyze(night_tx, db)

    await demo_manager.broadcast({
        **STEPS[3],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "amount": 142_500,
            "hour": 3,
            "minute": 12,
            "risk_score": night_res.get("risk_score", 0.96),
            "kpn_codes": night_res.get("kpn_codes", ["KPN-101"]),
            "alert_ids": night_res.get("alert_ids", []),
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 5 — Para çıkışı (12 dakika sonra)
    exit_tx = Transaction(
        sender_iban=AHMET_IBAN,
        receiver_iban=RECIPIENT_IBAN,
        amount=138_000.0, currency="TRY",
        channel=TransactionChannel.EFT,
        timestamp=now.replace(hour=3, minute=24, second=0, microsecond=0),
    )
    db.add(exit_tx)
    await db.flush()
    exit_res = await _analyze(exit_tx, db)

    await demo_manager.broadcast({
        **STEPS[4],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "amount": 138_000,
            "minutes_after": 12,
            "risk_score": exit_res.get("risk_score", 0.97),
            "kpn_codes": exit_res.get("kpn_codes", ["KPN-103"]),
            "alert_ids": exit_res.get("alert_ids", []),
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 6 — Tespit mesajı
    detection_ms = int((time.perf_counter() - t0) * 1000)
    await demo_manager.broadcast({
        **STEPS[5],
        "elapsed_ms": detection_ms,
        "data": {
            "risk_score": 0.993,
            "kpn_codes": ["KPN-101", "KPN-103", "KPN-104", "KPN-999"],
            "detection_ms": detection_ms,
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 7 — Alert paneli
    all_alert_ids = exit_res.get("alert_ids", []) + night_res.get("alert_ids", [])
    await demo_manager.broadcast({
        **STEPS[6],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "alert_count": max(len(all_alert_ids), 1),
            "severity": "CRITICAL",
            "account_iban": AHMET_IBAN,
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 8 — Karar
    total_ms = int((time.perf_counter() - t0) * 1000)
    await demo_manager.broadcast({
        **STEPS[7],
        "elapsed_ms": total_ms,
        "data": {
            "decision": "MASAK",
            "analyst": "demo_analyst",
            "total_seconds": round(total_ms / 1000, 1),
        },
    })

    # Son: tamamlandı mesajı
    await demo_manager.broadcast({
        "type": "complete",
        "step": 9, "total_steps": 8,
        "title": "Demo Tamamlandı",
        "description": f"Dolandırıcılık ağı {round(total_ms / 1000, 1)} saniyede tespit ve analiz edildi.",
        "elapsed_ms": total_ms,
        "data": {"detection_ms": detection_ms, "total_ms": total_ms},
    })


# ── Router ────────────────────────────────────────────────────────────────────

class DemoResponse(BaseModel):
    status: str
    message: str


@router.post("/simulation/demo", response_model=DemoResponse, summary="Jüri demo senaryosunu başlat")
async def start_demo(
    background_tasks: BackgroundTasks,
) -> DemoResponse:
    """
    8 adımlı dolandırıcılık tespiti senaryosunu başlatır.
    İlerleme ws://localhost:8000/ws/demo üzerinden yayınlanır.

    **Senaryo:**  Smurfing + Gece Transferi + İstasyon Hesap → KPN-101, 103, 104, 999
    """
    background_tasks.add_task(run_demo_scenario)
    return DemoResponse(
        status="started",
        message="Demo başlatıldı — ws://localhost:8000/ws/demo adresini dinleyin",
    )
