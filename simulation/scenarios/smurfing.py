"""
Smurfing scenario: A single source breaks a large amount into many small
transactions (each below reporting thresholds) to multiple receivers.
Also known as "structuring."
"""

import random
import uuid
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from simulation.amls_generator import SyntheticTransaction


class SmurfingScenario:
    KPN_CODES = ["KPN-01", "KPN-09", "KPN-02"]

    def __init__(self, account_pool: list[str]) -> None:
        self.accounts = account_pool

    def generate(
        self,
        n: int,
        start_date: datetime,
        end_date: datetime,
    ) -> list["SyntheticTransaction"]:
        from simulation.amls_generator import SyntheticTransaction, generate_iban

        transactions: list[SyntheticTransaction] = []
        n_events = max(1, n // 20)

        for _ in range(n_events):
            source = generate_iban()
            event_time = self._random_time(start_date, end_date)

            # Total amount between 100k and 1M TRY, broken into sub-threshold pieces
            total = round(random.uniform(100_000, 1_000_000), 2)
            # Piece size: just below 50k or 10k threshold
            threshold = random.choice([49_999, 9_999])
            n_pieces = int(total / threshold) + 1

            for i in range(n_pieces):
                amount = min(
                    round(random.uniform(threshold * 0.85, threshold), 2),
                    total,
                )
                total -= amount
                receiver = generate_iban()
                offset = timedelta(minutes=random.randint(i * 2, i * 2 + 10))
                transactions.append(
                    SyntheticTransaction(
                        id=str(uuid.uuid4()),
                        sender_iban=source,
                        receiver_iban=receiver,
                        amount=amount,
                        currency="TRY",
                        timestamp=(event_time + offset).isoformat(),
                        channel=random.choice(["EFT", "FAST", "MOBILE"]),
                        is_suspicious=True,
                        scenario="smurfing",
                        kpn_codes=self.KPN_CODES,
                    )
                )
                if total <= 0:
                    break

        return transactions

    def _random_time(self, start: datetime, end: datetime) -> datetime:
        delta = (end - start).total_seconds()
        return start + timedelta(seconds=random.randint(0, int(delta)))
