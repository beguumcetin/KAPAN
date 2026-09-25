"""
Simulation endpoint — POST /api/v1/simulation/run

Demo için n işlem üretir ve AML pipeline'ından geçirir.
Frontend'de gerçekçi alert göstermek için kullanılır.
"""

from __future__ import annotations

import random
import uuid
from datetime import datetime, timedelta
from typing import Annotated

import logging

from fastapi import APIRouter, BackgroundTasks, Depends, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.models.account import Account
from app.models.transaction import Transaction, TransactionChannel
from app.services.aml_engine import aml_engine
from app.services.account_graph import invalidate_account_graph

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/simulation", tags=["simulation"])

CHANNELS = list(TransactionChannel)
CHANNEL_W = [0.12, 0.38, 0.10, 0.13, 0.17, 0.06, 0.04]

TR_BANKS = ["0001", "0004", "0006", "0010", "0012", "0015", "0046"]


def _gen_iban() -> str:
    code = random.choice(TR_BANKS)
    return f"TR{random.randint(10,99)}{code}{''.join(str(random.randint(0,9)) for _ in range(16))}"


class SimulationRequest(BaseModel):
    n_transactions: int = Query(default=1000, ge=10, le=10_000)
    fraud_ratio: float = Query(default=0.05, ge=0.0, le=0.5)
    scenario: str = "mixed"  # "mixed" | "smurfing" | "star" | "station"


class SimulationResult(BaseModel):
    transactions_created: int
    alerts_created: int
    flagged_accounts: int
    avg_risk_score: float
    scenario: str
    duration_seconds: float


@router.post("/run", response_model=SimulationResult, summary="Demo için işlem simüle et")
async def run_simulation(
    payload: SimulationRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> SimulationResult:
    """
    Gerçekçi sentetik işlemler üretir ve AML pipeline'ından geçirir.
    Sonuçlar /alerts ve /analytics/dashboard'a yansır.

    **Örnek curl:**
    ```bash
    curl -X POST http://localhost:8000/api/v1/simulation/run \\
      -H "Content-Type: application/json" \\
      -d '{"n_transactions": 500, "fraud_ratio": 0.08, "scenario": "mixed"}'
    ```
    """
    import time
    t_start = time.perf_counter()

    # Create a pool of accounts
    n_accounts = max(20, payload.n_transactions // 10)
    pool = [_gen_iban() for _ in range(n_accounts)]

    for iban in pool:
        from sqlalchemy import select
        res = await db.execute(select(Account).where(Account.iban == iban))
        if not res.scalar_one_or_none():
            db.add(Account(iban=iban))
    await db.flush()

    n_fraud = int(payload.n_transactions * payload.fraud_ratio)
    n_normal = payload.n_transactions - n_fraud

    txs_to_analyze: list[Transaction] = []

    # Normal transactions
    now = datetime.utcnow()
    for _ in range(n_normal):
        s, r = random.sample(pool, 2)
        import numpy as np
        amount = round(float(np.exp(random.gauss(7.5, 1.5))), 2)
        amount = min(max(amount, 10.0), 500_000.0)
        tx = Transaction(
            sender_iban=s, receiver_iban=r,
            amount=amount, currency="TRY",
            channel=random.choices(CHANNELS, weights=CHANNEL_W)[0],
            timestamp=now - timedelta(minutes=random.randint(0, 1440)),
        )
        db.add(tx)
        txs_to_analyze.append(tx)

    # Fraud transactions — inject typology patterns
    scenario = payload.scenario
    hub = _gen_iban()
    db.add(Account(iban=hub))
    await db.flush()

    for i in range(n_fraud):
        if scenario in ("mixed", "smurfing"):
            # Structuring pattern
            threshold = random.choice([9_500, 49_500])
            tx = Transaction(
                sender_iban=random.choice(pool), receiver_iban=_gen_iban(),
                amount=round(random.uniform(threshold * 0.9, threshold * 0.99), 2),
                currency="TRY",
                channel=random.choice([TransactionChannel.EFT, TransactionChannel.FAST]),
                timestamp=now - timedelta(minutes=random.randint(0, 60)),
            )
        elif scenario in ("mixed", "star") and i % 3 == 0:
            # Fan-in to hub
            tx = Transaction(
                sender_iban=random.choice(pool), receiver_iban=hub,
                amount=round(random.uniform(500, 3_000), 2),
                currency="TRY",
                channel=TransactionChannel.FAST,
                timestamp=now - timedelta(minutes=random.randint(0, 120)),
            )
        else:
            # Station account / night transfer
            tx = Transaction(
                sender_iban=hub, receiver_iban=_gen_iban(),
                amount=round(random.uniform(50_000, 300_000), 2),
                currency="TRY",
                channel=TransactionChannel.EFT,
                timestamp=now.replace(hour=3, minute=random.randint(0, 59)),
            )

        db.add(tx)
        txs_to_analyze.append(tx)

    await db.flush()

    # Run AML pipeline on each transaction
    total_risk = 0.0
    alerts_created = 0
    failed = 0
    flagged_ibans: set[str] = set()

    for tx in txs_to_analyze:
        try:
            result = await aml_engine.analyze_transaction(tx, db)
            total_risk += result.risk_score
            alerts_created += len(result.alert_ids)
            if result.risk_score >= settings.MODEL_THRESHOLD:
                flagged_ibans.add(tx.sender_iban)
        except Exception as exc:
            # Tek bir işlemin analizi simülasyonun tamamını durdurmasın, ama
            # sessizce yutulmasın — kaç işlemin atlandığı görünür olmalı.
            failed += 1
            logger.warning("Simülasyon: işlem analizi başarısız (%s): %s", tx.id, exc)

    if failed:
        logger.warning(
            "Simülasyon tamamlandı — %d/%d işlem analiz edilemedi.",
            failed, len(txs_to_analyze),
        )

    # Simülasyon birden fazla hesabın işlem grafını değiştirdi; vaka
    # ekranlarında önceki çalışmadan kalmış cache kullanılmasın.
    invalidate_account_graph()
    duration = round(time.perf_counter() - t_start, 2)
    n = len(txs_to_analyze) or 1

    return SimulationResult(
        transactions_created=len(txs_to_analyze),
        alerts_created=alerts_created,
        flagged_accounts=len(flagged_ibans),
        avg_risk_score=round(total_risk / n, 4),
        scenario=scenario,
        duration_seconds=duration,
    )
