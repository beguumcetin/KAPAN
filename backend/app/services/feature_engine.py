"""
Feature extraction engine producing 30+ AML-relevant signals per transaction.

Feature groups:
  - Velocity (V): transaction counts and sums over sliding windows
  - Behavioral (B): deviation from account's baseline profile
  - Network (N): graph-derived structural features
  - Temporal (T): time-of-day and day-of-week patterns
  - Amount (A): round-amount, threshold proximity, structuring signals
"""

import numpy as np
import pandas as pd
from datetime import datetime, timedelta
from typing import Any

from app.core.config import settings


FEATURE_NAMES: list[str] = [
    # Velocity (24h window)
    "V_tx_count_24h",
    "V_tx_sum_24h",
    "V_tx_avg_24h",
    "V_unique_receivers_24h",
    "V_unique_senders_24h",
    # Velocity (1h window — rapid burst detection)
    "V_tx_count_1h",
    "V_tx_sum_1h",
    # Behavioral deviation
    "B_amount_zscore",
    "B_daily_volume_ratio",
    "B_channel_frequency_ratio",
    "B_receiver_novelty",
    # Amount signals
    "A_is_round_amount",
    "A_proximity_to_threshold_50k",
    "A_proximity_to_threshold_10k",
    "A_structuring_flag",
    "A_log_amount",
    # Temporal signals
    "T_hour_of_day",
    "T_day_of_week",
    "T_is_weekend",
    "T_is_night",
    "T_is_business_hours",
    # Network (graph) signals
    "N_sender_out_degree",
    "N_sender_in_degree",
    "N_receiver_out_degree",
    "N_receiver_in_degree",
    "N_sender_betweenness",
    "N_receiver_betweenness",
    "N_shared_counterparties",
    "N_hop_2_reachability",
    # Channel signals
    "C_channel_encoded",
    "C_cross_bank_flag",
    # Aggregated risk context
    "R_sender_historical_risk",
    "R_receiver_historical_risk",
    "R_counterparty_alert_count",
]

CHANNEL_ENCODING: dict[str, int] = {
    "EFT": 0,
    "FAST": 1,
    "ATM": 2,
    "POS": 3,
    "MOBILE": 4,
    "INTERNET": 5,
    "BRANCH": 6,
}

THRESHOLD_50K = 50_000.0
THRESHOLD_10K = 10_000.0


class FeatureEngine:
    def extract(
        self,
        transaction: dict[str, Any],
        sender_baseline: dict[str, Any] | None,
        window_transactions: list[dict[str, Any]],
        graph_features: dict[str, Any],
        historical_risk: dict[str, float],
        counterparty_alert_count: int,
    ) -> dict[str, float]:
        ts: datetime = transaction["timestamp"]
        amount: float = transaction["amount"]
        channel: str = transaction["channel"]
        sender_iban: str = transaction["sender_iban"]
        receiver_iban: str = transaction["receiver_iban"]

        velocity_24h = self._compute_velocity(window_transactions, sender_iban, hours=24)
        velocity_1h = self._compute_velocity(window_transactions, sender_iban, hours=1)
        behavioral = self._compute_behavioral(amount, channel, receiver_iban, sender_baseline)
        amount_feats = self._compute_amount_features(amount)
        temporal = self._compute_temporal_features(ts)
        channel_feats = self._compute_channel_features(channel, sender_iban, receiver_iban)

        return {
            # Velocity 24h
            "V_tx_count_24h": velocity_24h["count"],
            "V_tx_sum_24h": velocity_24h["sum"],
            "V_tx_avg_24h": velocity_24h["avg"],
            "V_unique_receivers_24h": velocity_24h["unique_receivers"],
            "V_unique_senders_24h": velocity_24h["unique_senders"],
            # Velocity 1h
            "V_tx_count_1h": velocity_1h["count"],
            "V_tx_sum_1h": velocity_1h["sum"],
            # Behavioral
            "B_amount_zscore": behavioral["amount_zscore"],
            "B_daily_volume_ratio": behavioral["daily_volume_ratio"],
            "B_channel_frequency_ratio": behavioral["channel_freq_ratio"],
            "B_receiver_novelty": behavioral["receiver_novelty"],
            # Amount
            "A_is_round_amount": amount_feats["is_round"],
            "A_proximity_to_threshold_50k": amount_feats["prox_50k"],
            "A_proximity_to_threshold_10k": amount_feats["prox_10k"],
            "A_structuring_flag": amount_feats["structuring_flag"],
            "A_log_amount": amount_feats["log_amount"],
            # Temporal
            "T_hour_of_day": temporal["hour"],
            "T_day_of_week": temporal["dow"],
            "T_is_weekend": temporal["is_weekend"],
            "T_is_night": temporal["is_night"],
            "T_is_business_hours": temporal["is_business"],
            # Network
            "N_sender_out_degree": graph_features.get("sender_out_degree", 0),
            "N_sender_in_degree": graph_features.get("sender_in_degree", 0),
            "N_receiver_out_degree": graph_features.get("receiver_out_degree", 0),
            "N_receiver_in_degree": graph_features.get("receiver_in_degree", 0),
            "N_sender_betweenness": graph_features.get("sender_betweenness", 0.0),
            "N_receiver_betweenness": graph_features.get("receiver_betweenness", 0.0),
            "N_shared_counterparties": graph_features.get("shared_counterparties", 0),
            "N_hop_2_reachability": graph_features.get("hop2_reachability", 0),
            # Channel
            "C_channel_encoded": channel_feats["encoded"],
            "C_cross_bank_flag": channel_feats["cross_bank"],
            # Risk context
            "R_sender_historical_risk": historical_risk.get(sender_iban, 0.0),
            "R_receiver_historical_risk": historical_risk.get(receiver_iban, 0.0),
            "R_counterparty_alert_count": float(counterparty_alert_count),
        }

    def _compute_velocity(
        self, window_txs: list[dict[str, Any]], iban: str, hours: int
    ) -> dict[str, float]:
        cutoff = datetime.utcnow() - timedelta(hours=hours)
        relevant = [
            t for t in window_txs
            if t["sender_iban"] == iban and t["timestamp"] >= cutoff
        ]
        amounts = [t["amount"] for t in relevant]
        receivers = {t["receiver_iban"] for t in relevant}
        senders = {t["sender_iban"] for t in relevant}
        return {
            "count": float(len(relevant)),
            "sum": float(sum(amounts)),
            "avg": float(np.mean(amounts)) if amounts else 0.0,
            "unique_receivers": float(len(receivers)),
            "unique_senders": float(len(senders)),
        }

    def _compute_behavioral(
        self,
        amount: float,
        channel: str,
        receiver_iban: str,
        baseline: dict[str, Any] | None,
    ) -> dict[str, float]:
        if not baseline:
            return {
                "amount_zscore": 0.0,
                "daily_volume_ratio": 1.0,
                "channel_freq_ratio": 0.5,
                "receiver_novelty": 1.0,
            }

        avg_amt = baseline.get("avg_tx_amount", amount)
        std_amt = baseline.get("std_tx_amount", 1.0) or 1.0
        avg_daily = baseline.get("avg_daily_volume", amount) or amount
        channel_dist: dict[str, float] = baseline.get("channel_distribution", {})
        known_receivers: list[str] = baseline.get("known_receivers", [])

        zscore = (amount - avg_amt) / std_amt
        daily_ratio = amount / avg_daily
        channel_ratio = channel_dist.get(channel, 0.0)
        novelty = 0.0 if receiver_iban in known_receivers else 1.0

        return {
            "amount_zscore": float(np.clip(zscore, -10, 10)),
            "daily_volume_ratio": float(np.clip(daily_ratio, 0, 100)),
            "channel_freq_ratio": float(channel_ratio),
            "receiver_novelty": novelty,
        }

    def _compute_amount_features(self, amount: float) -> dict[str, float]:
        is_round = float(amount % 1000 == 0 or amount % 500 == 0)
        prox_50k = float(max(0, 1 - abs(amount - THRESHOLD_50K) / THRESHOLD_50K))
        prox_10k = float(max(0, 1 - abs(amount - THRESHOLD_10K) / THRESHOLD_10K))
        # Structuring: amount just below a reporting threshold
        structuring = float(
            (THRESHOLD_50K * 0.9 < amount < THRESHOLD_50K)
            or (THRESHOLD_10K * 0.9 < amount < THRESHOLD_10K)
        )
        return {
            "is_round": is_round,
            "prox_50k": prox_50k,
            "prox_10k": prox_10k,
            "structuring_flag": structuring,
            "log_amount": float(np.log1p(amount)),
        }

    def _compute_temporal_features(self, ts: datetime) -> dict[str, float]:
        hour = ts.hour
        dow = ts.weekday()
        is_weekend = float(dow >= 5)
        is_night = float(hour < 6 or hour >= 23)
        is_business = float(9 <= hour < 17 and dow < 5)
        return {
            "hour": float(hour),
            "dow": float(dow),
            "is_weekend": is_weekend,
            "is_night": is_night,
            "is_business": is_business,
        }

    def _compute_channel_features(
        self, channel: str, sender_iban: str, receiver_iban: str
    ) -> dict[str, float]:
        encoded = float(CHANNEL_ENCODING.get(channel, -1))
        sender_bank = sender_iban[4:8] if len(sender_iban) >= 8 else ""
        receiver_bank = receiver_iban[4:8] if len(receiver_iban) >= 8 else ""
        cross_bank = float(sender_bank != receiver_bank)
        return {"encoded": encoded, "cross_bank": cross_bank}

    def to_array(self, feature_dict: dict[str, float]) -> np.ndarray:
        return np.array([feature_dict.get(f, 0.0) for f in FEATURE_NAMES], dtype=np.float32)
