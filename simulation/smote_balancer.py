"""
SMOTE-based class balancing for the AML training dataset.

AML datasets are severely imbalanced (suspicious << normal). This module
applies SMOTE (Synthetic Minority Over-sampling Technique) with optional
Tomek link cleaning for cleaner decision boundaries.
"""

import numpy as np
import pandas as pd
from pathlib import Path
from typing import Literal

from imblearn.combine import SMOTETomek
from imblearn.over_sampling import SMOTE, BorderlineSMOTE
from imblearn.under_sampling import TomekLinks
from sklearn.preprocessing import StandardScaler


BalancingStrategy = Literal["smote", "borderline_smote", "smote_tomek"]


class SMOTEBalancer:
    def __init__(
        self,
        strategy: BalancingStrategy = "smote_tomek",
        target_ratio: float = 0.2,
        random_state: int = 42,
    ) -> None:
        self.strategy = strategy
        self.target_ratio = target_ratio
        self.random_state = random_state
        self.scaler = StandardScaler()

    def balance(
        self, X: np.ndarray, y: np.ndarray, feature_names: list[str] | None = None
    ) -> tuple[np.ndarray, np.ndarray]:
        print(f"Before balancing: {np.bincount(y.astype(int))} (normal, suspicious)")

        sampler = self._get_sampler()
        X_resampled, y_resampled = sampler.fit_resample(X, y)

        print(f"After balancing:  {np.bincount(y_resampled.astype(int))} (normal, suspicious)")
        return X_resampled, y_resampled

    def balance_dataframe(
        self, df: pd.DataFrame, feature_cols: list[str], label_col: str = "is_suspicious"
    ) -> pd.DataFrame:
        X = df[feature_cols].values.astype(np.float32)
        y = df[label_col].values.astype(int)

        X_res, y_res = self.balance(X, y, feature_names=feature_cols)

        result = pd.DataFrame(X_res, columns=feature_cols)
        result[label_col] = y_res
        return result

    def _get_sampler(self):
        ratio = {1: int(self._estimate_minority_count() * (1 / self.target_ratio - 1))}

        if self.strategy == "smote":
            return SMOTE(
                sampling_strategy=self.target_ratio,
                random_state=self.random_state,
                k_neighbors=5,
            )
        elif self.strategy == "borderline_smote":
            return BorderlineSMOTE(
                sampling_strategy=self.target_ratio,
                random_state=self.random_state,
                kind="borderline-1",
            )
        elif self.strategy == "smote_tomek":
            return SMOTETomek(
                sampling_strategy=self.target_ratio,
                random_state=self.random_state,
                tomek=TomekLinks(sampling_strategy="majority"),
            )
        else:
            raise ValueError(f"Unknown strategy: {self.strategy}")

    def _estimate_minority_count(self) -> int:
        return 1000  # placeholder; actual count comes from data


if __name__ == "__main__":
    from model.train import load_feature_matrix

    X, y, feature_names = load_feature_matrix("simulation/data/transactions.csv")
    balancer = SMOTEBalancer(strategy="smote_tomek", target_ratio=0.2)
    X_bal, y_bal = balancer.balance(X, y, feature_names)

    out_dir = Path("simulation/data")
    np.save(out_dir / "X_balanced.npy", X_bal)
    np.save(out_dir / "y_balanced.npy", y_bal)
    print("Balanced dataset saved.")
