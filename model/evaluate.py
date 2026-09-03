"""
Model evaluation: threshold analysis, confusion matrix, SHAP summary plots.

Usage:
  python -m model.evaluate --data simulation/data/transactions.csv
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
import shap
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    confusion_matrix,
    precision_recall_curve,
    roc_curve,
)

from model.train import load_feature_matrix

ARTIFACTS_DIR = Path("model/artifacts")


def evaluate(csv_path: str) -> None:
    print("Loading model and data...")
    model = xgb.XGBClassifier()
    model.load_model(str(ARTIFACTS_DIR / "xgboost_model.json"))

    X, y, feature_names = load_feature_matrix(csv_path)
    y_prob = model.predict_proba(X)[:, 1]

    roc_auc = roc_auc_score(y, y_prob)
    avg_prec = average_precision_score(y, y_prob)
    print(f"ROC-AUC: {roc_auc:.4f} | Avg Precision: {avg_prec:.4f}")

    # Threshold sweep
    thresholds = np.arange(0.3, 0.95, 0.05)
    print("\nThreshold | Precision | Recall | F1    | FPR")
    print("-" * 55)
    for t in thresholds:
        y_pred = (y_prob >= t).astype(int)
        tn, fp, fn, tp = confusion_matrix(y, y_pred, labels=[0, 1]).ravel()
        prec = tp / (tp + fp) if (tp + fp) else 0
        rec = tp / (tp + fn) if (tp + fn) else 0
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) else 0
        fpr = fp / (fp + tn) if (fp + tn) else 0
        print(f"  {t:.2f}    |  {prec:.3f}    | {rec:.3f}  | {f1:.3f} | {fpr:.4f}")

    # Plots
    out = ARTIFACTS_DIR / "plots"
    out.mkdir(exist_ok=True)

    # PR curve
    prec_arr, rec_arr, _ = precision_recall_curve(y, y_prob)
    plt.figure(figsize=(8, 5))
    plt.plot(rec_arr, prec_arr, label=f"AP={avg_prec:.3f}")
    plt.xlabel("Recall")
    plt.ylabel("Precision")
    plt.title("Precision-Recall Curve")
    plt.legend()
    plt.tight_layout()
    plt.savefig(out / "pr_curve.png", dpi=150)
    plt.close()

    # ROC curve
    fpr_arr, tpr_arr, _ = roc_curve(y, y_prob)
    plt.figure(figsize=(8, 5))
    plt.plot(fpr_arr, tpr_arr, label=f"AUC={roc_auc:.3f}")
    plt.plot([0, 1], [0, 1], "--", color="gray")
    plt.xlabel("FPR")
    plt.ylabel("TPR")
    plt.title("ROC Curve")
    plt.legend()
    plt.tight_layout()
    plt.savefig(out / "roc_curve.png", dpi=150)
    plt.close()

    # SHAP summary
    sample_size = min(500, len(X))
    idx = np.random.choice(len(X), sample_size, replace=False)
    explainer = shap.TreeExplainer(model)
    shap_values = explainer.shap_values(X[idx])

    plt.figure(figsize=(10, 8))
    shap.summary_plot(
        shap_values if not isinstance(shap_values, list) else shap_values[1],
        X[idx],
        feature_names=feature_names,
        show=False,
        max_display=20,
    )
    plt.tight_layout()
    plt.savefig(out / "shap_summary.png", dpi=150, bbox_inches="tight")
    plt.close()

    print(f"\nPlots saved to {out}/")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate KAPAN AML model")
    parser.add_argument("--data", default="simulation/data/transactions.csv")
    args = parser.parse_args()
    evaluate(args.data)
