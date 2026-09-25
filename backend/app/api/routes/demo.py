"""
Demo endpoint + WebSocket — POST /api/v1/simulation/demo  |  ws://.../ws/demo

Jüri sunumu için adım adım dolandırıcılık tespiti senaryosu çalıştırır.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.services.sliding_window import sliding_window
from app.models.account import Account
from app.models.alert import Alert, AlertStatus
from app.models.transaction import Transaction, TransactionChannel
from app.models.watchlist import WatchlistEntry
from app.services.aml_engine import aml_engine
from app.services.account_graph import invalidate_account_graph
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
DEMO_BACKGROUND_MARKER = "KAPAN_DEMO_NORMAL_BACKGROUND"


def _demo_display_iban(iban: str) -> str:
    """Eski sentetik CSV'deki kısa IBAN'ları yalnız demo görünümü için normalize et."""
    digits = "".join(char for char in iban.upper() if char.isdigit())
    return "TR" + digits.zfill(24)[-24:]

@dataclass(frozen=True)
class DemoTimeline:
    smurfing_start: datetime
    night_time: datetime
    exit_time: datetime
    window_as_of: datetime


def get_demo_timeline(now: datetime | None = None) -> DemoTimeline:
    """Her demo için taze ama deterministik göreli zaman çizelgesi üretir.

    Gece transferi KPN-101'in literal 02:00–05:00 kontrolü için daima 03:12'de
    kalır. Takvim günü ise her çalıştırmada yeniden hesaplanır; böylece son 24
    saat ekranları sabit tarih yüzünden boşalmaz.
    """
    now = now or datetime.utcnow()
    night_date = (now + timedelta(days=1)).date()
    night_time = datetime.combine(night_date, datetime.min.time()).replace(hour=3, minute=12)
    return DemoTimeline(
        smurfing_start=(night_time - timedelta(days=1)).replace(hour=15, minute=0),
        night_time=night_time,
        exit_time=night_time + timedelta(minutes=12),
        window_as_of=night_time.replace(hour=4, minute=15),
    )

# ── Demo adımları ─────────────────────────────────────────────────────────────

STEPS = [
    {
        "step": 1, "total_steps": 8,
        "title": "Normal Hesap Geçmişi",
        "description": "Hesap profili ve başlangıç risk bilgisi API'den okunuyor.",
        "type": "setup",
        "icon": "user-check",
    },
    {
        "step": 2, "total_steps": 8,
        "title": "Dolandırıcı Ağı Kuruluyor",
        "description": "Senaryo işlemleri oluşturuluyor; adet ve tutarlar kayıtlardan hesaplanacak.",
        "type": "warning",
        "icon": "alert-triangle",
    },
    {
        "step": 3, "total_steps": 8,
        "title": "KPN-104 Smurfing Tespiti",
        "description": "Smurfing işlemleri model ve KPN motoru tarafından analiz ediliyor.",
        "type": "alert",
        "icon": "zap",
        "kpn": "KPN-104",
    },
    {
        "step": 4, "total_steps": 8,
        "title": "Gece 03:12 — Büyük Transfer",
        "description": "Gece transferi model ve KPN motoru tarafından analiz ediliyor.",
        "type": "critical",
        "icon": "moon",
        "kpn": "KPN-101",
    },
    {
        "step": 5, "total_steps": 8,
        "title": "KPN-103 İstasyon Hesap — Para 12dk'da Çıkıyor",
        "description": "Çıkış ve katmanlama işlemleri analiz ediliyor.",
        "type": "critical",
        "icon": "arrow-right-left",
        "kpn": "KPN-103",
    },
    {
        "step": 6, "total_steps": 8,
        "title": "KAPAN Tespiti — Zincirin Tamamı",
        "description": "Tetiklenen kurallar ve en yüksek risk model çıktısından birleştiriliyor.",
        "type": "detection",
        "icon": "shield-alert",
        # Sabit skor yerine adım verisi çalışma anında dolduruluyor.
        "kpn": "KPN-103",
    },
    {
        "step": 7, "total_steps": 8,
        "title": "HIGH PRIORITY Alert — Analist Paneline Düştü",
        "description": "Oluşturulan alert kayıtları analist paneline iletiliyor.",
        "type": "alert_created",
        "icon": "bell-ring",
        "kpn": "KPN-102",
    },
    {
        "step": 8, "total_steps": 8,
        "title": "Analist Kararı — MASAK'a Bildir",
        "description": "Analist kararı kaydediliyor; toplam süre çalışma anında ölçülecek.",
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


async def _clear_previous_demo_records(
    db: AsyncSession, account_ids: tuple[str, ...]
) -> None:
    """Remove only records created by an earlier replay of this demo."""
    from sqlalchemy import delete, or_, select

    demo_transactions = select(Transaction.id).where(
        or_(
            Transaction.sender_iban.in_(account_ids),
            Transaction.receiver_iban.in_(account_ids),
        )
    )
    await db.execute(delete(Alert).where(Alert.transaction_id.in_(demo_transactions)))
    await db.execute(
        delete(Transaction).where(
            or_(
                Transaction.sender_iban.in_(account_ids),
                Transaction.receiver_iban.in_(account_ids),
            )
        )
    )


async def _seed_background_traffic(as_of: datetime, db: AsyncSession) -> int:
    """Senaryodan önce 24 saatlik pencereye normal banka trafiği yükler.

    Model, içinde gerçek trafik olan 24 saatlik pencerelerle eğitildi. Demo boş
    bir veritabanında başladığında pencerede yalnız senaryonun kendi 16 işlemi
    oluyor; bu, modelin hiç görmediği bir dağılım üretip skorları anlamsız
    kılıyordu. İşlemler yalnızca kayan pencereye yazılır, veritabanına değil:
    amaç skorlamayı gerçekçi kılmak, analist ekranını doldurmak değil.

    Ayrıca son 96 saatteki normal örnekler deterministik biçimde 24 saatlik
    gösterim penceresine sıkıştırılarak veritabanına yazılır. Bu kayıtlar açıkça
    etiketlidir; Dashboard'da hacmi gerçekçi gösterir fakat demo alarmlarına,
    model değerlendirme metriklerine veya KPN sonuçlarına dahil edilmez.
    """
    import csv

    path = Path(settings.MODEL_PATH).parents[2] / "simulation" / "data" / "transactions.csv"
    if not path.exists():
        logger.warning("Demo: arka plan trafiği bulunamadı (%s)", path)
        return 0

    with open(path, newline="") as f:
        rows = [r for r in csv.DictReader(f) if r["is_suspicious"] == "0"]

    from sqlalchemy import delete

    await db.execute(delete(Transaction).where(Transaction.description == DEMO_BACKGROUND_MARKER))

    last = datetime.fromisoformat(rows[-1]["timestamp"])
    shift = as_of - last
    window_start = last - timedelta(hours=24)
    visual_start = last - timedelta(hours=96)
    visual_rows = [r for r in rows if datetime.fromisoformat(r["timestamp"]) > visual_start]
    visual_span = (last - visual_start).total_seconds()
    visual_accounts = {
        _demo_display_iban(iban)
        for r in visual_rows
        for iban in (r["sender_iban"], r["receiver_iban"])
    }
    for iban in visual_accounts:
        await _ensure_account(db, iban)
    for r in visual_rows:
        source_ts = datetime.fromisoformat(r["timestamp"])
        display_ts = as_of - timedelta(hours=24) + timedelta(
            seconds=(source_ts - visual_start).total_seconds() / visual_span * 24 * 3600
        )
        db.add(Transaction(
            sender_iban=_demo_display_iban(r["sender_iban"]),
            receiver_iban=_demo_display_iban(r["receiver_iban"]),
            amount=float(r["amount"]), currency="TRY", channel=TransactionChannel(r["channel"]),
            timestamp=display_ts, description=DEMO_BACKGROUND_MARKER,
            risk_score=0.0, kpn_codes=[], feature_vector={},
        ))
    await db.flush()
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
        }, as_of=as_of)
        seeded += 1
    logger.info("Demo: %d arka plan işlemi kayan pencereye yüklendi", seeded)
    return seeded


async def _analyze(tx: Transaction, db: AsyncSession, *, window_as_of: datetime) -> dict:
    # Süre yalnız motorun kendisi: animasyon için konan sleep'ler dahil değil.
    started = time.perf_counter()
    try:
        result = await aml_engine.analyze_transaction(
            tx, db, window_as_of=window_as_of
        )
        return {
            "risk_score": result.risk_score,
            "kpn_codes": result.kpn_codes,
            "alert_ids": result.alert_ids,
            "analysis_ms": (time.perf_counter() - started) * 1000,
        }
    except Exception as exc:
        # Demo akışı kesilmesin ama hata görünmez kalmasın — bu işlem risk 0.00
        # ile kayda geçer ve ekranda fark edilir.
        logger.exception("Demo: işlem analizi başarısız (%s → %s)",
                         tx.sender_iban, tx.receiver_iban)
        return {"risk_score": 0.0, "kpn_codes": [], "alert_ids": [], "error": str(exc),
                "analysis_ms": (time.perf_counter() - started) * 1000}


async def _stage_demo_alerts(alert_ids: list, db: AsyncSession) -> None:
    """Kanban'ın demo başlangıç görünümünü gerçekçi iş akışıyla kurar.

    Motor her yeni alarmı OPEN üretir. Sunum senaryosunda yalnız demo kayıtları,
    analistin zaten başlattığı incelemeleri de gösterecek şekilde dağıtılır;
    üretim alarm oluşturma davranışı değişmez.
    """
    from sqlalchemy import select

    unique_ids = list(dict.fromkeys(alert_ids))
    if not unique_ids:
        return
    alerts = list((await db.execute(
        select(Alert).where(Alert.id.in_(unique_ids)).order_by(Alert.created_at.desc())
    )).scalars())
    statuses = (
        [AlertStatus.OPEN] * 4
        + [AlertStatus.INVESTIGATING] * 2
        + [AlertStatus.ESCALATED, AlertStatus.CLOSED, AlertStatus.FALSE_POSITIVE]
    )
    for alert, status in zip(alerts, statuses):
        alert.status = status
        if status == AlertStatus.INVESTIGATING:
            alert.assigned_to = "demo_analyst"
            alert.analyst_note = "İlk inceleme başlatıldı."
        elif status == AlertStatus.ESCALATED:
            alert.assigned_to = "uyum_ekibi"
            alert.analyst_note = "Uyum birimine eskale edildi; karar bekleniyor."
        elif status == AlertStatus.CLOSED:
            alert.assigned_to = "demo_analyst"
            alert.analyst_note = "İnceleme tamamlandı; vaka kaydı kapatıldı."
            alert.closed_at = datetime.utcnow()
        elif status == AlertStatus.FALSE_POSITIVE:
            alert.assigned_to = "demo_analyst"
            alert.analyst_note = "Belge ve müşteri profiliyle doğrulandı; yanlış pozitif."
            alert.closed_at = datetime.utcnow()


def _try(amount: float) -> str:
    return f"{amount:,.0f}".replace(",", ".") + " TL"


def _risk_label(score: float) -> str:
    if score >= 0.85:
        return "KRİTİK"
    if score >= 0.60:
        return "YÜKSEK"
    if score >= 0.30:
        return "ORTA"
    return "DÜŞÜK"


def _codes(results: list[dict] | tuple[dict, ...]) -> list[str]:
    return sorted({code for result in results for code in result.get("kpn_codes", [])})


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
    timeline = get_demo_timeline()
    # Demo kayıtları mantıksal senaryo saatinde tutulur. Dashboard'un 24 saat
    # filtresi de aynı referansı kullanır; böylece geleceğe/ geçmişe düşen demo
    # kayıtları grafikte kaybolmaz.
    demo_manager.set_reference_time(timeline.window_as_of)
    demo_ibans = (
        AHMET_IBAN,
        *MULE_IBANS,
        RECIPIENT_IBAN,
        *LAYER2_IBANS,
        *EXIT_IBANS,
        "TR110062000000000000000099",
    )
    await sliding_window.clear_accounts(demo_ibans)
    await _clear_previous_demo_records(db, demo_ibans)

    # ADIM 1 — Ahmet hesabı kur
    ahmet = await _ensure_account(db, AHMET_IBAN)
    # Tekrar oynatmalarda önceki çalışmanın EMA değeri yeni sonucu etkilemesin.
    ahmet.risk_score = 0.0
    ahmet.is_flagged = False
    ahmet.flagged_at = None
    ahmet.flag_reason = None
    for mule in MULE_IBANS:
        await _ensure_account(db, mule)
    await _ensure_account(db, RECIPIENT_IBAN)
    for iban in (*LAYER2_IBANS, *EXIT_IBANS):
        await _ensure_account(db, iban)
    await _ensure_account(db, "TR110062000000000000000099")
    await _ensure_watchlisted(db, WATCHLISTED_EXIT_IBAN)

    baseline = ahmet.baseline_profile or {}
    baseline_fields = len([value for value in baseline.values() if value is not None])
    await demo_manager.broadcast({
        **STEPS[0],
        "description": (
            f"Ahmet Yılmaz hesabı ({AHMET_IBAN[:4]}...{AHMET_IBAN[-4:]}) API'den yüklendi. "
            f"Başlangıç risk skoru {ahmet.risk_score:.3f}; "
            f"baseline profilinde {baseline_fields} dolu alan var."
        ),
        "risk_score": float(ahmet.risk_score),
        "elapsed_ms": 0,
        "data": {
            "account_iban": AHMET_IBAN,
            "baseline_field_count": baseline_fields,
            "initial_risk_score": float(ahmet.risk_score),
        },
    })

    background_count = await _seed_background_traffic(timeline.window_as_of, db)
    await asyncio.sleep(1.5)

    # ADIM 2 — Dolandırıcı ağı kuruluyor
    smurf_amounts = [9_000 + i * 120.0 for i in range(len(MULE_IBANS))]
    await demo_manager.broadcast({
        **STEPS[1],
        "description": (
            f"{len(MULE_IBANS)} farklı gönderen için {_try(min(smurf_amounts))}–"
            f"{_try(max(smurf_amounts))} aralığında {len(smurf_amounts)} FAST kaydı "
            f"oluşturuldu; model penceresine {background_count} normal işlem eklendi."
        ),
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "sender_count": len(MULE_IBANS),
            "transaction_count": len(smurf_amounts),
            "min_amount": min(smurf_amounts),
            "max_amount": max(smurf_amounts),
            "background_count": background_count,
        },
    })
    await asyncio.sleep(1.5)

    # ADIM 3 — Smurfing işlemleri
    smurfing_txs: list[Transaction] = []
    for i, (mule, amount) in enumerate(zip(MULE_IBANS, smurf_amounts)):
        tx = Transaction(
            sender_iban=mule, receiver_iban=AHMET_IBAN,
            amount=amount, currency="TRY",
            channel=TransactionChannel.FAST,
            timestamp=timeline.smurfing_start + timedelta(minutes=i),
        )
        db.add(tx)
        smurfing_txs.append(tx)
    await db.flush()

    # 8 işlemin tamamı analiz edilir. Eskiden yalnızca son 2'si analiz ediliyordu;
    # bu hem tabloda 6 işlemi risk 0.00 ile bırakıyor hem de kalan 6 kenar grafa
    # girmediği için Ahmet'in in-degree'sini 3'e düşürüp KPN-102'yi susturuyordu.
    analysis_results = []
    for tx in smurfing_txs:
        res = await _analyze(tx, db, window_as_of=timeline.window_as_of)
        analysis_results.append(res)

    smurf_total = sum(tx.amount for tx in smurfing_txs)
    smurf_minutes = int(
        (smurfing_txs[-1].timestamp - smurfing_txs[0].timestamp).total_seconds() / 60
    )
    smurf_peak = max((r.get("risk_score", 0.0) for r in analysis_results), default=0.0)
    smurf_codes = _codes(analysis_results)
    await demo_manager.broadcast({
        **STEPS[2],
        "description": (
            f"{len(smurfing_txs)} hesaptan {smurf_minutes} dakikada {_try(smurf_total)} aktı. "
            f"Model tepe riski {smurf_peak:.3f} ({_risk_label(smurf_peak)}); "
            f"KPN motoru: {', '.join(smurf_codes) if smurf_codes else 'kural tetiklenmedi'}."
        ),
        "risk_score": smurf_peak,
        "kpn": smurf_codes[0] if smurf_codes else None,
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "tx_count": len(smurfing_txs),
            "minutes": smurf_minutes,
            "total_amount": smurf_total,
            "kpn_codes": smurf_codes,
            "risk_score": smurf_peak,
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 4 — Gece transferi
    night_tx = Transaction(
        sender_iban="TR110062000000000000000099",
        receiver_iban=AHMET_IBAN,
        amount=142_500.0, currency="TRY",
        channel=TransactionChannel.EFT,
        timestamp=timeline.night_time,
    )
    db.add(night_tx)
    await db.flush()
    night_res = await _analyze(night_tx, db, window_as_of=timeline.window_as_of)

    night_score = float(night_res.get("risk_score", 0.0))
    night_codes = night_res.get("kpn_codes", [])
    await demo_manager.broadcast({
        **STEPS[3],
        "description": (
            f"Offshore hesaptan {_try(night_tx.amount)} saat "
            f"{night_tx.timestamp:%H:%M}'te geldi. Model riski {night_score:.3f} "
            f"({_risk_label(night_score)}); KPN motoru: "
            f"{', '.join(night_codes) if night_codes else 'kural tetiklenmedi'}."
        ),
        "risk_score": night_score,
        "kpn": night_codes[0] if night_codes else None,
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "amount": 142_500,
            "hour": 3,
            "minute": 12,
            "risk_score": night_score,
            "kpn_codes": night_codes,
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
        timestamp=timeline.exit_time,
    )
    db.add(exit_tx)
    await db.flush()
    exit_res = await _analyze(exit_tx, db, window_as_of=timeline.window_as_of)

    # ── Katmanlı dağıtım: ARA-1 → 3 dağıtım hesabı → 2 çıkış ──────────────
    # Zincir aynı pencerede kalıyor ki her kademede station_score tetiklensin.
    layer_txs: list[Transaction] = []

    split_amounts = [52_000.0, 47_000.0, 39_000.0]
    for i, (dest, amount) in enumerate(zip(LAYER2_IBANS, split_amounts)):
        layer_txs.append(Transaction(
            sender_iban=RECIPIENT_IBAN, receiver_iban=dest,
            amount=amount, currency="TRY",
            channel=TransactionChannel.FAST,
            timestamp=timeline.exit_time + timedelta(minutes=7 + i * 3),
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
            timestamp=timeline.night_time.replace(minute=minute),
        ))

    for tx in layer_txs:
        db.add(tx)
    await db.flush()

    # Hepsi analiz edilir — risk 0.00 kalan işlem bırakmıyoruz.
    layer_results = [await _analyze(tx, db, window_as_of=timeline.window_as_of) for tx in layer_txs]

    exit_score = float(exit_res.get("risk_score", 0.0))
    exit_codes = exit_res.get("kpn_codes", [])
    minutes_after = int((exit_tx.timestamp - night_tx.timestamp).total_seconds() / 60)
    forwarded_ratio = exit_tx.amount / night_tx.amount
    await demo_manager.broadcast({
        **STEPS[4],
        "description": (
            f"Gelen {_try(night_tx.amount)} tutarın {_try(exit_tx.amount)} kısmı "
            f"{minutes_after} dakika sonra çıktı (%{forwarded_ratio * 100:.1f}). "
            f"Model riski {exit_score:.3f} ({_risk_label(exit_score)}); KPN motoru: "
            f"{', '.join(exit_codes) if exit_codes else 'kural tetiklenmedi'}. "
            f"Devamında {len(layer_txs)} katmanlama işlemi oluştu."
        ),
        "risk_score": exit_score,
        "kpn": exit_codes[0] if exit_codes else None,
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "amount": 138_000,
            "minutes_after": minutes_after,
            "forwarded_ratio": forwarded_ratio,
            "risk_score": exit_score,
            "kpn_codes": exit_codes,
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
    all_results = (*analysis_results, night_res, exit_res, *layer_results)
    detection_ms = int(sum(r.get("analysis_ms", 0.0) for r in all_results))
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
        "title": f"KAPAN Tespiti — {len(all_results)} işlem, {detection_ms / 1000:.2f} sn analiz",
        "description": (
            f"Gerçek analiz sonuçlarında {len(triggered)} farklı KPN kodu tetiklendi: "
            f"{', '.join(sorted(triggered)) if triggered else 'yok'}. "
            f"En yüksek model riski {peak_risk:.3f} ({_risk_label(peak_risk)})."
        ),
        "risk_score": round(peak_risk, 3),
        "kpn": sorted(triggered)[0] if triggered else None,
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
    await _stage_demo_alerts(all_alert_ids, db)
    # Demo yeni işlemlerle vaka grafını güncelledi; önceki provadan kalan
    # 30 saniyelik account-graph cache'i sunum ekranına taşınmasın.
    invalidate_account_graph()
    # Ahmet'in dahil olduğu işlemler: smurfing girişleri, gece girişi, çıkış.
    ahmet_alerted = [r for r in (*analysis_results, night_res, exit_res) if r.get("alert_ids")]
    ahmet_peak = max((r["risk_score"] for r in ahmet_alerted), default=0.0)
    await demo_manager.broadcast({
        **STEPS[6],
        "description": (
            f"Analiz motoru {len(all_alert_ids)} alert kaydı oluşturdu; "
            f"{len(ahmet_alerted)} tanesi {AHMET_IBAN[:4]}...{AHMET_IBAN[-4:]} hesabında "
            f"(en yüksek {ahmet_peak:.3f}, {_risk_label(ahmet_peak)}). "
            f"Zincirdeki en yüksek risk {peak_risk:.3f} ({_risk_label(peak_risk)})."
        ),
        "risk_score": round(peak_risk, 3),
        "elapsed_ms": int((time.perf_counter() - t0) * 1000),
        "data": {
            "alert_count": len(all_alert_ids),
            "severity": _risk_label(ahmet_peak),
            "account_iban": AHMET_IBAN,
        },
    })
    await asyncio.sleep(2.0)

    # ADIM 8 — Karar
    total_ms = int((time.perf_counter() - t0) * 1000)
    await demo_manager.broadcast({
        **STEPS[7],
        "description": (
            f"Önerilen karar: MASAK'a bildirim. Karar vaka dosyasından kaydedilir. "
            f"{len(all_results)} işlemin model, KPN ve graf analizi toplam "
            f"{detection_ms / 1000:.2f} saniye sürdü (sunum beklemeleri hariç)."
        ),
        "elapsed_ms": total_ms,
        "data": {
            "decision": "MASAK",
            "analyst": "demo_analyst",
            "total_seconds": round(total_ms / 1000, 1),
            "analysis_seconds": round(detection_ms / 1000, 2),
        },
    })

    # Son: tamamlandı mesajı
    await demo_manager.broadcast({
        "type": "complete",
        "step": 9, "total_steps": 8,
        "title": "Demo Tamamlandı",
        "description": (
            f"{len(all_results)} işlem {detection_ms / 1000:.2f} saniyede analiz edildi "
            f"(sunum beklemeleri hariç; ekrandaki toplam akış {total_ms / 1000:.1f} sn)."
        ),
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
