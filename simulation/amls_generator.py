"""
AMLSim-inspired synthetic transaction generator — Sprint 1.

Produces 100 000 transactions with ~3% fraud across 4 AML typologies.
Outputs: simulation/data/transactions.csv + transactions.parquet
"""

from __future__ import annotations

import random
import uuid
from dataclasses import dataclass, asdict
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd
from faker import Faker

fake = Faker("tr_TR")
rng = np.random.default_rng(42)
random.seed(42)

# ── Constants ────────────────────────────────────────────────────────────────

CHANNELS = ["EFT", "FAST", "ATM", "POS", "MOBILE", "INTERNET", "BRANCH"]
CHANNEL_W = [0.12, 0.38, 0.10, 0.13, 0.17, 0.06, 0.04]
TR_BANK_CODES = ["0001", "0004", "0006", "0010", "0012", "0015", "0046", "0062", "0067", "0111"]

THRESH_50K = 50_000.0
THRESH_10K = 10_000.0


# ── Helpers ──────────────────────────────────────────────────────────────────

def gen_iban(bank_code: str | None = None) -> str:
    code = bank_code or random.choice(TR_BANK_CODES)
    digits = "".join(str(random.randint(0, 9)) for _ in range(16))
    return f"TR{random.randint(10, 99)}{code}{digits}"


def rand_ts(start: datetime, end: datetime) -> datetime:
    span = int((end - start).total_seconds())
    return start + timedelta(seconds=random.randint(0, span))


def lognormal_amount(mu: float = 7.5, sigma: float = 1.5) -> float:
    v = float(np.exp(rng.normal(mu, sigma)))
    return round(min(max(v, 10.0), 2_000_000.0), 2)


# ── Transaction dataclass ────────────────────────────────────────────────────

@dataclass
class Tx:
    id: str
    sender_iban: str
    receiver_iban: str
    amount: float
    currency: str
    timestamp: str
    channel: str
    is_suspicious: int
    scenario: str


# ── Scenarios ────────────────────────────────────────────────────────────────

class _MoneyMuleScenario:
    """Many small inflows → single large outflow within hours."""

    def generate(self, pool: list[str], start: datetime, end: datetime, n: int) -> list[Tx]:
        txs: list[Tx] = []
        for _ in range(max(1, n // 12)):
            mule, dest = gen_iban(), gen_iban()
            t0 = rand_ts(start, end)
            n_senders = int(rng.integers(5, 16))
            collected = 0.0
            for _ in range(n_senders):
                amt = round(float(rng.uniform(500, 4_999)), 2)
                collected += amt
                txs.append(Tx(
                    id=str(uuid.uuid4()), sender_iban=random.choice(pool),
                    receiver_iban=mule, amount=amt, currency="TRY",
                    timestamp=(t0 + timedelta(minutes=int(rng.integers(1, 90)))).isoformat(),
                    channel=random.choices(["FAST", "MOBILE", "EFT"], weights=[5, 3, 2])[0],
                    is_suspicious=1, scenario="money_mule",
                ))
            txs.append(Tx(
                id=str(uuid.uuid4()), sender_iban=mule, receiver_iban=dest,
                amount=round(collected * float(rng.uniform(0.90, 0.99)), 2),
                currency="TRY",
                timestamp=(t0 + timedelta(minutes=int(rng.integers(15, 45)))).isoformat(),
                channel="EFT", is_suspicious=1, scenario="money_mule",
            ))
        return txs


class _SmurfingScenario:
    """Single source sends many sub-threshold amounts to different receivers."""

    def generate(self, pool: list[str], start: datetime, end: datetime, n: int) -> list[Tx]:
        txs: list[Tx] = []
        for _ in range(max(1, n // 20)):
            source = gen_iban()
            t0 = rand_ts(start, end)
            threshold = random.choice([THRESH_10K, THRESH_50K])
            remaining = round(float(rng.uniform(threshold * 2, threshold * 12)), 2)
            i = 0
            while remaining > threshold * 0.5 and i < 50:
                piece = round(min(float(rng.uniform(threshold * 0.85, threshold * 0.99)), remaining), 2)
                remaining -= piece
                txs.append(Tx(
                    id=str(uuid.uuid4()), sender_iban=source,
                    receiver_iban=gen_iban(), amount=piece, currency="TRY",
                    timestamp=(t0 + timedelta(minutes=i * int(rng.integers(2, 8)))).isoformat(),
                    channel=random.choices(["EFT", "FAST", "MOBILE"], weights=[4, 4, 2])[0],
                    is_suspicious=1, scenario="smurfing",
                ))
                i += 1
        return txs


class _StationAccountScenario:
    """Receives money then forwards ≥90% within 15 minutes."""

    def generate(self, pool: list[str], start: datetime, end: datetime, n: int) -> list[Tx]:
        txs: list[Tx] = []
        for _ in range(max(1, n // 10)):
            station = gen_iban()
            t0 = rand_ts(start, end)
            received = 0.0
            for _ in range(int(rng.integers(2, 8))):
                amt = lognormal_amount(9.0, 1.0)
                received += amt
                txs.append(Tx(
                    id=str(uuid.uuid4()), sender_iban=random.choice(pool),
                    receiver_iban=station, amount=amt, currency="TRY",
                    timestamp=(t0 + timedelta(minutes=int(rng.integers(0, 5)))).isoformat(),
                    channel=random.choices(["EFT", "FAST"], weights=[6, 4])[0],
                    is_suspicious=1, scenario="station_account",
                ))
            txs.append(Tx(
                id=str(uuid.uuid4()), sender_iban=station, receiver_iban=gen_iban(),
                amount=round(received * float(rng.uniform(0.90, 0.99)), 2),
                currency="TRY",
                timestamp=(t0 + timedelta(minutes=int(rng.integers(2, 15)))).isoformat(),
                channel="EFT", is_suspicious=1, scenario="station_account",
            ))
        return txs


class _StarTopologyScenario:
    """Many small inflows to a central hub (fan-in), then single large outflow."""

    def generate(self, pool: list[str], start: datetime, end: datetime, n: int) -> list[Tx]:
        txs: list[Tx] = []
        for _ in range(max(1, n // 25)):
            hub = gen_iban()
            t0 = rand_ts(start, end)
            n_spokes = int(rng.integers(10, 35))
            total_in = 0.0
            for _ in range(n_spokes):
                amt = round(float(rng.uniform(200, 4_000)), 2)
                total_in += amt
                txs.append(Tx(
                    id=str(uuid.uuid4()), sender_iban=gen_iban(),
                    receiver_iban=hub, amount=amt, currency="TRY",
                    timestamp=(t0 + timedelta(minutes=int(rng.integers(0, 120)))).isoformat(),
                    channel=random.choices(CHANNELS, weights=CHANNEL_W)[0],
                    is_suspicious=1, scenario="star_topology",
                ))
            txs.append(Tx(
                id=str(uuid.uuid4()), sender_iban=hub, receiver_iban=gen_iban(),
                amount=round(total_in * float(rng.uniform(0.85, 0.97)), 2),
                currency="TRY",
                timestamp=(t0 + timedelta(hours=int(rng.integers(1, 5)))).isoformat(),
                channel="EFT", is_suspicious=1, scenario="star_topology",
            ))
        return txs


# ── Main generator ────────────────────────────────────────────────────────────

class AMLSimGenerator:
    def __init__(
        self,
        n_accounts: int = 2_000,
        n_normal: int = 97_000,
        n_fraud: int = 3_000,
        start: datetime | None = None,
        end: datetime | None = None,
    ) -> None:
        self.n_accounts = n_accounts
        self.n_normal = n_normal
        self.n_fraud = n_fraud
        self.start = start or datetime(2024, 1, 1)
        self.end = end or datetime(2024, 12, 31)
        self.pool: list[str] = [gen_iban() for _ in range(n_accounts)]
        self._scenarios = [
            _MoneyMuleScenario(),
            _SmurfingScenario(),
            _StationAccountScenario(),
            _StarTopologyScenario(),
        ]

    def generate(self) -> pd.DataFrame:
        txs: list[Tx] = []

        print(f"[AMLSim] Generating {self.n_normal:,} normal transactions …")
        for _ in range(self.n_normal):
            sender, receiver = random.sample(self.pool, 2)
            txs.append(Tx(
                id=str(uuid.uuid4()),
                sender_iban=sender, receiver_iban=receiver,
                amount=lognormal_amount(),
                currency="TRY",
                timestamp=rand_ts(self.start, self.end).isoformat(),
                channel=random.choices(CHANNELS, weights=CHANNEL_W)[0],
                is_suspicious=0, scenario="normal",
            ))

        print(f"[AMLSim] Generating ~{self.n_fraud:,} suspicious transactions …")
        per = self.n_fraud // len(self._scenarios)
        for sc in self._scenarios:
            txs.extend(sc.generate(self.pool, self.start, self.end, per))

        df = pd.DataFrame([asdict(t) for t in txs])
        df["timestamp"] = pd.to_datetime(df["timestamp"])
        df = df.sort_values("timestamp").reset_index(drop=True)
        pct = df["is_suspicious"].mean() * 100
        print(f"[AMLSim] Total: {len(df):,} | Fraud: {df['is_suspicious'].sum():,} ({pct:.1f}%)")
        return df

    def save(self, output_dir: str = "simulation/data") -> None:
        Path(output_dir).mkdir(parents=True, exist_ok=True)
        df = self.generate()
        df.to_csv(f"{output_dir}/transactions.csv", index=False)
        df.to_parquet(f"{output_dir}/transactions.parquet", index=False)
        pd.DataFrame({"iban": pd.concat([df["sender_iban"], df["receiver_iban"]]).unique()}) \
            .to_csv(f"{output_dir}/accounts.csv", index=False)
        print(f"[AMLSim] Saved → {output_dir}/")


if __name__ == "__main__":
    AMLSimGenerator().save()
