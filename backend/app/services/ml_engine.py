"""
ML Engine — Sprint 1.

XGBoost inference with sklearn HistGradientBoosting fallback.
predict(features: dict) -> {"risk_score": float, "risk_label": str, "confidence": float}
"""

from __future__ import annotations

import json
import logging
import pickle
from pathlib import Path
from typing import Any, Literal

import numpy as np

from app.core.config import settings
from app.services.graph_engine import GRAPH_FEATURE_NAMES

logger = logging.getLogger(__name__)

RiskLabel = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


def _score_to_label(score: float) -> RiskLabel:
    if score >= 0.85:
        return "CRITICAL"
    if score >= 0.60:
        return "HIGH"
    if score >= 0.30:
        return "MEDIUM"
    return "LOW"


class MLEngine:
    def __init__(self) -> None:
        self.model: Any = None
        self._model_loaded = False
        self._backend: str = "heuristic"
        self._feature_names: list[str] = list(GRAPH_FEATURE_NAMES)

    # ── Loading ───────────────────────────────────────────────────────────────

    def load_model(self) -> None:
        model_path = Path(settings.MODEL_PATH)
        pkl_path = model_path.with_suffix(".pkl")

        if model_path.exists():
            try:
                import xgboost as xgb
                self.model = xgb.XGBClassifier()
                self.model.load_model(str(model_path))
                self._backend = "xgboost"
                self._model_loaded = True
                logger.info("XGBoost model loaded from %s.", model_path)
                return
            except Exception as exc:
                logger.warning("XGBoost load failed (%s), trying pkl …", exc)

        if pkl_path.exists():
            try:
                with open(pkl_path, "rb") as f:
                    self.model = pickle.load(f)
                self._backend = "sklearn"
                self._model_loaded = True
                logger.info("Sklearn model loaded from %s.", pkl_path)
                return
            except Exception as exc:
                logger.warning("PKL load failed: %s", exc)

        feat_path = Path("model/artifacts/feature_names.json")
        if feat_path.exists():
            with open(feat_path) as f:
                self._feature_names = json.load(f)

        logger.warning("No model artifact found — using heuristic scoring.")

    # ── Inference ─────────────────────────────────────────────────────────────

    def predict(self, features: dict[str, float]) -> dict[str, Any]:
        x = np.array([features.get(f, 0.0) for f in self._feature_names], dtype=np.float32)

        if not self._model_loaded:
            score = self._heuristic(features)
            return {"risk_score": score, "risk_label": _score_to_label(score), "confidence": 0.5}

        try:
            proba = self.model.predict_proba(x.reshape(1, -1))[0]
            pos_prob = float(proba[1])
            return {
                "risk_score": pos_prob,
                "risk_label": _score_to_label(pos_prob),
                "confidence": float(abs(proba[1] - proba[0])),
            }
        except Exception as exc:
            logger.error("Model inference failed: %s — falling back.", exc)
            score = self._heuristic(features)
            return {"risk_score": score, "risk_label": _score_to_label(score), "confidence": 0.4}

    def predict_batch(self, X: np.ndarray) -> np.ndarray:
        if not self._model_loaded:
            return np.array([self._heuristic(dict(zip(self._feature_names, row))) for row in X])
        try:
            return self.model.predict_proba(X)[:, 1]
        except Exception as exc:
            logger.error("Batch inference failed: %s", exc)
            return np.array([self._heuristic(dict(zip(self._feature_names, row))) for row in X])

    # ── Heuristic fallback ────────────────────────────────────────────────────

    def _heuristic(self, f: dict[str, float]) -> float:
        s = 0.0
        s += min(f.get("tx_velocity_1h", 0) / 10.0, 1.0) * 0.20
        s += min(f.get("tx_velocity_24h", 0) / 30.0, 1.0) * 0.10
        s += f.get("structuring_score", 0.0) * 0.20
        s += f.get("station_score", 0.0) * 0.18
        s += f.get("star_topology_score", 0.0) * 0.15
        ratio = f.get("amount_vs_baseline_ratio", 1.0)
        s += float(np.clip((ratio - 1.0) / 9.0, 0, 1)) * 0.10
        s += f.get("night_tx_ratio", 0.0) * 0.05
        s += f.get("betweenness_centrality", 0.0) * 0.08
        s += f.get("sender_historical_risk", 0.0) * 0.10
        s += f.get("receiver_historical_risk", 0.0) * 0.04
        return float(min(s, 1.0))

    @property
    def feature_names(self) -> list[str]:
        return self._feature_names


# Module singleton
ml_engine = MLEngine()
