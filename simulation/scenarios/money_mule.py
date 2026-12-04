"""
Money Mule scenario: A "mule" account receives funds from multiple sources
then rapidly forwards the aggregated amount to a single destination.
Pattern: many-to-one collection followed by immediate one-to-one transfer.
"""

import random
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from simulation.amls_generator import SyntheticTransaction


class MoneyMuleScenario:
    KPN_CODES = ["KPN-03", "KPN-02", "KPN-06"]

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
        n_mules = max(1, n // 15)

        for _ in range(n_mules):
            mule_iban = generate_iban()
            destination = generate_iban()

            # Collection phase: 5-15 small deposits within a few hours
            event_time = self._random_time(start_date, end_date)
            n_senders = random.randint(5, 15)
            collection_amount = 0.0

            for _ in range(n_senders):
                amount = round(random.uniform(500, 4_999), 2)
                collection_amount += amount
                sender = random.choice(self.accounts)
                offset = timedelta(minutes=random.randint(1, 120))
                transactions.append(
                    SyntheticTransaction(
                        id=str(uuid.uuid4()),
                        sender_iban=sender,
                        receiver_iban=mule_iban,
                        amount=amount,
                        currency="TRY",
                        timestamp=(event_time + offset).isoformat(),
                        channel=random.choice(["FAST", "EFT", "MOBILE"]),
                        is_suspicious=True,
                        scenario="money_mule",
                        kpn_codes=self.KPN_CODES,
                    )
                )

            # Forwarding phase: single large transfer shortly after
            forward_offset = timedelta(minutes=random.randint(5, 30))
            transactions.append(
                SyntheticTransaction(
                    id=str(uuid.uuid4()),
                    sender_iban=mule_iban,
                    receiver_iban=destination,
                    amount=round(collection_amount * random.uniform(0.90, 0.99), 2),
                    currency="TRY",
                    timestamp=(event_time + forward_offset + timedelta(hours=1)).isoformat(),
                    channel="EFT",
                    is_suspicious=True,
                    scenario="money_mule",
                    kpn_codes=self.KPN_CODES,
                )
            )

        return transactions

    def _random_time(self, start: datetime, end: datetime) -> datetime:
        delta = (end - start).total_seconds()
        return start + timedelta(seconds=random.randint(0, int(delta)))
