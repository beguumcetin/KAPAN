"""
Station Account (İstasyon Hesap) scenario: An account acts as a transit
node — receives money and almost immediately passes it on. Very low
net balance change, high throughput. Classic layering technique.
"""

import random
import uuid
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from simulation.amls_generator import SyntheticTransaction


class StationAccountScenario:
    KPN_CODES = ["KPN-04", "KPN-08", "KPN-02"]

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
        n_stations = max(1, n // 10)

        for _ in range(n_stations):
            station = generate_iban()
            event_time = self._random_time(start_date, end_date)

            # Chain depth: 3-6 hops
            depth = random.randint(3, 6)
            chain = [generate_iban() for _ in range(depth + 1)]
            chain.insert(random.randint(1, depth - 1), station)

            base_amount = round(random.uniform(20_000, 200_000), 2)
            for i in range(len(chain) - 1):
                fee = round(random.uniform(0, base_amount * 0.02), 2)
                amount = round(base_amount - fee, 2)
                offset = timedelta(minutes=random.randint(i * 3, i * 3 + 15))
                transactions.append(
                    SyntheticTransaction(
                        id=str(uuid.uuid4()),
                        sender_iban=chain[i],
                        receiver_iban=chain[i + 1],
                        amount=amount,
                        currency="TRY",
                        timestamp=(event_time + offset).isoformat(),
                        channel=random.choice(["EFT", "FAST"]),
                        is_suspicious=True,
                        scenario="station_account",
                        kpn_codes=self.KPN_CODES,
                    )
                )
                base_amount = amount

        return transactions

    def _random_time(self, start: datetime, end: datetime) -> datetime:
        delta = (end - start).total_seconds()
        return start + timedelta(seconds=random.randint(0, int(delta)))
