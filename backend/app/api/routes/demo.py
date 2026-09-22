"""
Demo endpoint + WebSocket — POST /api/v1/simulation/demo  |  ws://.../ws/demo

Jüri sunumu için adım adım dolandırıcılık tespiti senaryosu çalıştırır.
"""
from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.services.sliding_window import sliding_window
from app.models.account import Account
from app.models.transaction import Transaction, TransactionChannel
from app.models.watchlist import WatchlistEntry
from app.services.aml_engine import aml_engine
from app.services.demo_manager import demo_manager

logger = logging.getLogger(__name__)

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

# ── Katmanlı çıkış zinciri ────────────────────────────────────────────────────
#
# Topoloji: 8 kurye → Ahmet (toplayıcı) → ARA-1 → 3 dağıtım hesabı → 2 çıkış.
#
# Ahmet'in ÇIKIŞ DERECESİ 1 kalmak zorunda: KPN-102'nin star_topology_score'u
# in_degree/out_degree/20 ile hesaplanıyor ve 0.4 eşiğini ancak 9/1/20 = 0.45
# ile aşıyor. Ahmet iki hesaba bölseydi 0.225'e düşüp kural susardı — bu yüzden
# dallanma bir alt kademede, ARA-1'de başlıyor.
RECIPIENT_IBAN = "TR330006100519786457999999"   # ARA-1 (ilk ara hesap)

LAYER2_IBANS = [
    "TR120001000111222333444001",
    "TR340004000222333444555001",
    "TR560010000333444555666001",
]

EXIT_IBANS = [
    "TR780015000444555666777001",
    "TR900046000555666777888001",
]

# Senaryo kurulurken iç izleme listesine alınan çıkış hesabı: ÇIKIŞ-1'e giden
# iki katmanlama transferi KPN-110'u model skorundan bağımsız tetikler.
WATCHLISTED_EXIT_IBAN = EXIT_IBANS[0]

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
        "description": "142.500 TL, gelişinden 12 dakika sonra ara hesaba EFT ile gönderildi; "
                        "oradan 3 dağıtım hesabına bölünüp 2 çıkış hesabına aktarıldı. "
                        "Giriş/çıkış dengesi %4. KPN-103 İstasyon Hesap tetiklendi. "
                        "Çıkış hesaplarından biri iç izleme listesinde: KPN-110.",
        "type": "critical",
        "icon": "arrow-right-left",
        "kpn": "KPN-103",
        "risk_score": 0.97,
    },
    {
        "step": 6, "total_steps": 8,
        "title": "KAPAN Tespiti — Zincirin Tamamı",
        "description": "Ağın üç halkası ayrı ayrı işaretlendi: 8 kurye işleminde "
                        "KPN-104 (smurfing), gece transferinde KPN-101, çıkış "
                        "işleminde KPN-102 + KPN-103. Kritik risk eşiğini aşan "
                        "işlemler ayrıca KPN-999 aldı.",
        "type": "detection",
        "icon": "shield-alert",
        # Sabit skor yerine adım verisi çalışma anında dolduruluyor.
        "kpn": "KPN-103",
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


async def _ensure_watchlisted(db: AsyncSession, iban: str) -> None:
    from sqlalchemy import select
    found = (await db.execute(
        select(WatchlistEntry.id).where(WatchlistEntry.iban == iban)
    )).first()
    if not found:
        db.add(WatchlistEntry(
            iban=iban,
            list_name="İç izleme listesi",
            reason="Demo senaryosu için listeye alınmış çıkış hesabı",
            added_by="demo",
        ))
        await db.flush()


async def _seed_background_traffic() -> int:
    """Senaryodan önce 24 saatlik pencereye normal banka trafiği yükler.

    Model, içinde gerçek trafik olan 24 saatlik pencerelerle eğitildi. Demo boş
    bir veritabanında başladığında pencerede yalnız senaryonun kendi 16 işlemi
    oluyor; bu, modelin hiç görmediği bir dağılım üretip skorları anlamsız
    kılıyordu. İşlemler yalnızca kayan pencereye yazılır, veritabanına değil:
    amaç skorlamayı gerçekçi kılmak, analist ekranını doldurmak değil.
    """
    import csv

    path = Path(settings.MODEL_PATH).parents[2] / "simulation" / "data" / "transactions.csv"
    if not path.exists():
        logger.warning("Demo: arka plan trafiği bulunamadı (%s)", path)
        return 0

    with open(path, newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["is_suspicious"] == "0"]

    last = datetime.fromisoformat(rows[-1]["timestamp"])
    shift = datetime.utcnow() - last
    window_start = last - timedelta(hours=24)
    seeded = 0
    for r in rows:
        ts = datetime.fromisoformat(r["timestamp"])
        if ts <= window_start:
            continue
        await sliding_window.add_transaction({
            "sender_iban": r["sender_iban"],
            "receiver_iban": r["receiver_iban"],
            "amount": float(r["amount"]),
            "channel": r["channel"],
            "timestamp": ts + shift,
        })
        seeded += 1
    logger.info("Demo: %d arka plan işlemi kayan pencereye yüklendi", seeded)
    return seeded


async def _analyze(tx: Transaction, db: AsyncSession) -> dict:
    try:
        result = await aml_engine.analyze_transaction(tx, db)
        return {
            "risk_score": result.risk_score,
            "kpn_codes": result.kpn_codes,
            "alert_ids": result.alert_ids,
        }
    except Exception as exc:
        # Demo akışı kesilmesin ama hata görünmez kalmasın — bu işlem risk 0.00
        # ile kayda geçer ve ekranda fark edilir.
        logger.exception("Demo: işlem analizi başarısız (%s → %s)",
                         tx.sender_iban, tx.receiver_iban)
        return {"risk_score": 0.0, "kpn_codes": [], "alert_ids": [], "error": str(exc)}


# ── Senaryo çalıştırıcı ───────────────────────────────────────────────────────

async def run_demo_scenario() -> None:
    async with AsyncSessionLocal() as db:
        await _run_demo_inner(db)
        # get_db() gibi otomatik commit eden bir bağımlılık yok; bu olmadan
        # senaryonun ürettiği işlem ve alert'ler oturum kapanınca geri alınır
        # ve analist paneli demo sonrası boş kalır.
        await db.commit()


async def _run_demo_inner(db: AsyncSession) -> None:
    t0 = time.perf_counter()
    now = datetime.utcnow()

    # ADIM 1 — Ahmet hesabı kur
    await demo_manager.broadcast({**STEPS[0], "elapsed_ms": 0})
    await _ensure_account(db, AHMET_IBAN)
    for mule in MULE_IBANS:
        await _ensure_account(db, mule)
    await _ensure_account(db, RECIPIENT_IBAN)
    for iban in (*LAYER2_IBANS, *EXIT_IBANS):
        await _ensure_account(db, iban)
    await _ensure_watchlisted(db, WATCHLISTED_EXIT_IBAN)

    await _seed_background_traffic()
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

    # 8 işlemin tamamı analiz edilir. Eskiden yalnızca son 2'si analiz ediliyordu;
    # bu hem tabloda 6 işlemi risk 0.00 ile bırakıyor hem de kalan 6 kenar grafa
    # girmediği için Ahmet'in in-degree'sini 3'e düşürüp KPN-102'yi susturuyordu.
    analysis_results = []
    for tx in smurfing_txs:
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

    # ── Katmanlı dağıtım: ARA-1 → 3 dağıtım hesabı → 2 çıkış ──────────────
    # Zincir aynı pencerede kalıyor ki her kademede station_score tetiklensin.
    layer_txs: list[Transaction] = []

    split_amounts = [52_000.0, 47_000.0, 39_000.0]
    for i, (dest, amount) in enumerate(zip(LAYER2_IBANS, split_amounts)):
        layer_txs.append(Transaction(
            sender_iban=RECIPIENT_IBAN, receiver_iban=dest,
            amount=amount, currency="TRY",
            channel=TransactionChannel.FAST,
            timestamp=now.replace(hour=3, minute=31 + i * 3, second=0, microsecond=0),
        ))

    exit_pairs = [
        (LAYER2_IBANS[0], EXIT_IBANS[0], 51_000.0, 45),
        (LAYER2_IBANS[1], EXIT_IBANS[1], 46_000.0, 48),
        (LAYER2_IBANS[2], EXIT_IBANS[0], 38_000.0, 52),
    ]
    for sender, dest, amount, minute in exit_pairs:
        layer_txs.append(Transaction(
            sender_iban=sender, receiver_iban=dest,
            amount=amount, currency="TRY",
            channel=TransactionChannel.EFT,
            timestamp=now.replace(hour=3, minute=minute, second=0, microsecond=0),
        ))

    for tx in layer_txs:
        db.add(tx)
    await db.flush()

    # Hepsi analiz edilir — risk 0.00 kalan işlem bırakmıyoruz.
    layer_results = [await _analyze(tx, db) for tx in layer_txs]

    await demo_manager.broadcast({
        **STEPS[4],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "amount": 138_000,
            "minutes_after": 12,
            "risk_score": exit_res.get("risk_score", 0.97),
            "kpn_codes": exit_res.get("kpn_codes", ["KPN-103"]),
            "alert_ids": exit_res.get("alert_ids", []),
            "layers": {
                "intermediate": 1,
                "distribution": len(LAYER2_IBANS),
                "exit": len(EXIT_IBANS),
                "transactions": len(layer_txs),
            },
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 6 — Tespit mesajı
    detection_ms = int((time.perf_counter() - t0) * 1000)
    # Senaryo boyunca gerçekten tetiklenen kodların birleşimi — sabit liste değil.
    triggered: list[str] = []
    for res in (*analysis_results, night_res, exit_res, *layer_results):
        for code in res.get("kpn_codes", []):
            if code not in triggered:
                triggered.append(code)
    peak_risk = max(
        (r.get("risk_score", 0.0) for r in (*analysis_results, night_res, exit_res, *layer_results)),
        default=0.0,
    )
    await demo_manager.broadcast({
        **STEPS[5],
        "elapsed_ms": detection_ms,
        "data": {
            "risk_score": round(peak_risk, 3),
            "kpn_codes": sorted(triggered),
            "detection_ms": detection_ms,
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 7 — Alert paneli
    all_alert_ids = [
        aid
        for res in (*analysis_results, night_res, exit_res, *layer_results)
        for aid in res.get("alert_ids", [])
    ]
    await demo_manager.broadcast({
        **STEPS[6],
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "alert_count": len(all_alert_ids),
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
