"""
Star Topology scenario: A central hub account receives from many spokes
and/or sends to many spokes simultaneously. Indicates coordinated collection
or distribution — common in organized money laundering networks.
"""

import random
import uuid
from datetime import datetime, timedelta
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from simulation.amls_generator import SyntheticTransaction


class StarTopologyScenario:
    KPN_CODES = ["KPN-03", "KPN-08", "KPN-07"]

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
        n_hubs = max(1, n // 25)

        for _ in range(n_hubs):
            hub = generate_iban()
            event_time = self._random_time(start_date, end_date)

            # Incoming spokes
            n_in = random.randint(10, 30)
            spoke_amount = round(random.uniform(1_000, 15_000), 2)
            for j in range(n_in):
                spoke = generate_iban()
                offset = timedelta(minutes=random.randint(0, 60))
                transactions.append(
                    SyntheticTransaction(
                        id=str(uuid.uuid4()),
                        sender_iban=spoke,
                        receiver_iban=hub,
                        amount=round(spoke_amount * random.uniform(0.8, 1.2), 2),
                        currency="TRY",
                        timestamp=(event_time + offset).isoformat(),
                        channel=random.choice(["FAST", "MOBILE", "EFT"]),
                        is_suspicious=True,
                        scenario="star_topology",
                        kpn_codes=self.KPN_CODES,
                    )
                )

            # Single outgoing transfer (layering step)
            total_collected = spoke_amount * n_in
            out_offset = timedelta(hours=random.randint(1, 4))
            transactions.append(
                SyntheticTransaction(
                    id=str(uuid.uuid4()),
                    sender_iban=hub,
                    receiver_iban=generate_iban(),
                    amount=round(total_collected * random.uniform(0.85, 0.97), 2),
                    currency="TRY",
                    timestamp=(event_time + out_offset).isoformat(),
                    channel="EFT",
                    is_suspicious=True,
                    scenario="star_topology",
                    kpn_codes=self.KPN_CODES,
                )
            )

        return transactions

    def _random_time(self, start: datetime, end: datetime) -> datetime:
        delta = (end - start).total_seconds()
        return start + timedelta(seconds=random.randint(0, int(delta)))
