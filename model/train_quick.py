"""
Hızlı eğitim — 5000 satır, GridSearchCV yok, sabit XGBoost parametreleri.
Tam eğitim için: python -m model.train  (gece çalıştır)

Kullanım:
  cd /Users/begumcetin/Documents/kapan
  PYTHONPATH=backend ./venv/bin/python model/train_quick.py
"""

from __future__ import annotations

import json
import pickle
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import (
    average_precision_score,
    classification_report,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from app.services.graph_engine import GRAPH_FEATURE_NAMES, GraphEngine

ARTIFACTS_DIR = Path("model/artifacts")
DATA_PATH     = Path("simulation/data/transactions.csv")
N_SAMPLE      = 5_000


def build_features(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    print(f"[Quick] Graph kurуluyor ({len(df):,} satır) …")
    engine = GraphEngine()
    txs = df.to_dict("records")
    engine.update_graph([
        {"sender_iban": r["sender_iban"], "receiver_iban": r["receiver_iban"],
         "amount": float(r["amount"])}
        for r in txs
    ])

    print("[Quick] Centrality hesaplanıyor …")
    engine._maybe_recompute_centrality()
    engine._maybe_recompute_communities()

    print(f"[Quick] Feature çıkarımı ({len(df):,} işlem) …")
    rows: list[list[float]] = []
    for r in txs:
        feat = engine.extract_features(
            account_id=str(r["sender_iban"]),
            window_transactions=[],
            current_tx={
                "sender_iban": str(r["sender_iban"]),
                "receiver_iban": str(r["receiver_iban"]),
                "amount": float(r["amount"]),
                "channel": str(r.get("channel", "EFT")),
                "timestamp": r.get("timestamp"),
            },
        )
        rows.append([feat.get(f, 0.0) for f in GRAPH_FEATURE_NAMES])

    X = np.array(rows, dtype=np.float32)
    y = df["is_suspicious"].values.astype(int)
    print(f"[Quick] X: {X.shape} | fraud: {y.sum()} ({y.mean():.1%})")
    return X, y


def train_quick() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()

    # 5000 satır stratified sample
    print(f"[Quick] {DATA_PATH} okunuyor, {N_SAMPLE} satır örnekleniyor …")
    df_full = pd.read_csv(DATA_PATH)
    df_full["timestamp"] = pd.to_datetime(df_full["timestamp"], errors="coerce")

    # Stratified sample: fraud oranını koru
    fraud = df_full[df_full["is_suspicious"] == 1]
    normal = df_full[df_full["is_suspicious"] == 0]
    n_fraud  = min(len(fraud), int(N_SAMPLE * 0.10))   # %10 fraud
    n_normal = N_SAMPLE - n_fraud
    df = pd.concat([
        fraud.sample(n_fraud, random_state=42),
        normal.sample(n_normal, random_state=42),
    ]).sample(frac=1, random_state=42).reset_index(drop=True)

    print(f"[Quick] Sample: {len(df):,} | fraud: {df['is_suspicious'].sum()} ({df['is_suspicious'].mean():.1%})")

    X, y = build_features(df)

    X_train, X_val, y_train, y_val = train_test_split(
        X, y, test_size=0.20, stratify=y, random_state=42
    )

    # ── XGBoost — sabit parametreler, GridSearch yok ─────────────────────
    import xgboost as xgb

    pos_weight = int((y_train == 0).sum() / max((y_train == 1).sum(), 1))
    model = xgb.XGBClassifier(
        n_estimators=200,
        max_depth=6,
        learning_rate=0.10,
        subsample=0.8,
        colsample_bytree=0.8,
        min_child_weight=3,
        scale_pos_weight=pos_weight,
        eval_metric="aucpr",
        early_stopping_rounds=15,
        random_state=42,
        n_jobs=-1,
        tree_method="hist",
    )

    print(f"[Quick] XGBoost eğitimi (scale_pos_weight={pos_weight}) …")
    model.fit(
        X_train, y_train,
        eval_set=[(X_val, y_val)],
        verbose=25,
    )

    # ── 5-fold CV (hızlı versiyon, erken durdurma yok) ───────────────────
    cv_model = xgb.XGBClassifier(
        n_estimators=100, max_depth=6, learning_rate=0.10,
        subsample=0.8, colsample_bytree=0.8, scale_pos_weight=pos_weight,
        random_state=42, n_jobs=-1, tree_method="hist",
    )
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    cv_scores = cross_val_score(cv_model, X, y, cv=cv, scoring="roc_auc", n_jobs=-1)
    print(f"[Quick] 5-Fold ROC-AUC: {cv_scores.mean():.4f} ± {cv_scores.std():.4f}")

    # ── Değerlendirme ─────────────────────────────────────────────────────
    y_prob = model.predict_proba(X_val)[:, 1]
    y_pred = (y_prob >= 0.5).astype(int)
    roc_auc  = roc_auc_score(y_val, y_prob)
    avg_prec = average_precision_score(y_val, y_prob)

    print(f"\n{'='*50}")
    print(f"  ROC-AUC        : {roc_auc:.4f}")
    print(f"  Avg Precision  : {avg_prec:.4f}")
    print(f"  5-Fold AUC     : {cv_scores.mean():.4f} ± {cv_scores.std():.4f}")
    print(f"{'='*50}")
    print(classification_report(y_val, y_pred, target_names=["normal", "suspicious"]))

    # ── Artifact kaydetme ─────────────────────────────────────────────────
    model.save_model(str(ARTIFACTS_DIR / "xgboost_model.json"))
    with open(ARTIFACTS_DIR / "xgboost_model.pkl", "wb") as f:
        pickle.dump(model, f)
    print(f"[Quick] Model → {ARTIFACTS_DIR}/xgboost_model.json + .pkl")

    try:
        import shap
        exp = shap.TreeExplainer(model)
        with open(ARTIFACTS_DIR / "shap_explainer.pkl", "wb") as f:
            pickle.dump(exp, f)
        print(f"[Quick] SHAP explainer kaydedildi.")
    except Exception as e:
        print(f"[Quick] SHAP atlandı: {e}")

    with open(ARTIFACTS_DIR / "feature_names.json", "w") as f:
        json.dump(GRAPH_FEATURE_NAMES, f)

    metrics = {
        "mode": "quick",
        "n_sample": N_SAMPLE,
        "roc_auc": round(roc_auc, 4),
        "avg_precision": round(avg_prec, 4),
        "cv_roc_auc_mean": round(float(cv_scores.mean()), 4),
        "cv_roc_auc_std":  round(float(cv_scores.std()), 4),
        "n_train": len(X_train),
        "n_val": len(X_val),
        "elapsed_sec": round(time.perf_counter() - t0, 1),
    }
    with open(ARTIFACTS_DIR / "metrics.json", "w") as f:
        json.dump(metrics, f, indent=2)

    print(f"\n[Quick] Tamamlandı — {metrics['elapsed_sec']}s")
    print(f"[Quick] Artifacts → {ARTIFACTS_DIR}/")


if __name__ == "__main__":
    train_quick()
