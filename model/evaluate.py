"""
Model evaluation: threshold analysis, curves, SHAP summary plots.

metrics.json'a şu alanları EKLER (train.py'nin yazdıklarını korur):
  roc_curve, pr_curve, threshold_metrics, evaluation_set

Usage:
  python -m model.evaluate --data simulation/data/transactions.csv
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
import shap

# Grafikler opsiyonel: metrics.json üretimi matplotlib olmadan da çalışmalı.
try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    _PLOTS_AVAILABLE = True
except ImportError:
    _PLOTS_AVAILABLE = False

from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    confusion_matrix,
    precision_recall_curve,
    roc_curve,
)

from app.services.graph_engine import GRAPH_FEATURE_NAMES
from model.train import build_live_feature_matrix

ARTIFACTS_DIR = Path("model/artifacts")

# Analytics ekranına gidecek eşikler. Seçilen eşik (train.py, validation
# üzerinde) her zaman tabloya eklenir; test katı eşik SEÇİMİNDE kullanılmaz,
# yalnızca seçilmiş eşiğin test karşılığı raporlanır.
REPORT_THRESHOLDS = [0.50, 0.60, 0.75, 0.85, 0.95]


def _selected_threshold() -> float | None:
    path = ARTIFACTS_DIR / "metrics.json"
    if not path.exists():
        return None
    try:
        with open(path) as f:
            return float(json.load(f)["threshold_selection"]["selected"]["threshold"])
    except (KeyError, TypeError, ValueError):
        return None
CURVE_POINTS = 200


def _downsample(*arrays: np.ndarray, n: int = CURVE_POINTS) -> list[np.ndarray]:
    """Eğriyi n noktaya indir; ilk ve son nokta her zaman korunur."""
    length = len(arrays[0])
    if length <= n:
        idx = np.arange(length)
    else:
        idx = np.unique(np.linspace(0, length - 1, n).astype(int))
    return [a[idx] for a in arrays]


def _threshold_row(y_true: np.ndarray, y_prob: np.ndarray, t: float) -> dict:
    y_pred = (y_prob >= t).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) else 0.0
    # FP / (FP + TN) — eşiğe bağlı bir değer, bu yüzden kaydın içinde duruyor.
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    alerts_per_10k = (tp + fp) / len(y_true) * 10_000 if len(y_true) else 0.0
    return {
        "threshold": round(float(t), 2),
        "precision": round(float(precision), 4),
        "recall": round(float(recall), 4),
        "f1": round(float(f1), 4),
        "false_positive_rate": round(float(fpr), 6),
        "true_positive_count": int(tp),
        "false_positive_count": int(fp),
        "false_negative_count": int(fn),
        "true_negative_count": int(tn),
        "alerts_per_10k_transactions": round(float(alerts_per_10k), 1),
    }


def evaluate(csv_path: str) -> None:
    print("Loading model and data...")
    model = xgb.XGBClassifier()
    model.load_model(str(ARTIFACTS_DIR / "xgboost_model.json"))

    df = pd.read_csv(csv_path)
    df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
    X, y, row_index = build_live_feature_matrix(str(csv_path))

    # train.py'nin ayırdığı test katı — DENGELENMEMİŞ, gerçek sınıf dağılımı.
    split_path = ARTIFACTS_DIR / "split_indices.json"
    if not split_path.exists():
        raise SystemExit(
            f"{split_path} yok. Önce `python -m model.train` çalıştırın — "
            "test katı orada belirleniyor."
        )
    with open(split_path) as f:
        splits = json.load(f)

    # Split işlem id'si ile saklanır; X satır sırasına konumsal olarak çevir.
    row_ids = df["id"].values[row_index]
    pos_by_id = {tx_id: i for i, tx_id in enumerate(row_ids)}
    missing = [i for i in splits["test"] if i not in pos_by_id]
    if missing:
        raise SystemExit(
            f"{len(missing)} test id'si veri setinde bulunamadı — "
            "split_indices.json ile CSV uyuşmuyor."
        )
    idx_test = np.array([pos_by_id[i] for i in splits["test"]], dtype=int)

    X_test, y_test = X[idx_test], y[idx_test]
    print(
        f"Test kümesi: {len(y_test):,} örnek | pozitif oranı "
        f"{y_test.mean():.4f} | SMOTE uygulanmadı"
    )

    y_prob = model.predict_proba(X_test)[:, 1]

    # Dengesiz veride ana metrik average precision (PR-AUC).
    avg_prec = average_precision_score(y_test, y_prob)
    roc_auc = roc_auc_score(y_test, y_prob)
    print(f"Average Precision (ANA): {avg_prec:.4f} | ROC-AUC (ikincil): {roc_auc:.4f}")

    # ── Eşik tablosu ──────────────────────────────────────────────────────
    selected = _selected_threshold()
    report_at = sorted(set(REPORT_THRESHOLDS) | ({selected} if selected else set()))
    threshold_metrics = [_threshold_row(y_test, y_prob, t) for t in report_at]
    for row in threshold_metrics:
        row["selected"] = selected is not None and row["threshold"] == round(selected, 2)

    print("\n(Dengelenmemiş test kümesi — alert/10k gerçek operasyonel yük)")
    print("\nThreshold | Precision | Recall | F1     | FPR      | Alert/10k")
    print("-" * 66)
    for row in threshold_metrics:
        print(
            f"  {row['threshold']:.2f}    |  {row['precision']:.3f}    "
            f"| {row['recall']:.3f}  | {row['f1']:.4f} | {row['false_positive_rate']:.6f} "
            f"| {row['alerts_per_10k_transactions']:.1f}"
            f"{'   ← seçilen eşik' if row['selected'] else ''}"
        )

    # ── Eğriler ───────────────────────────────────────────────────────────
    fpr_arr, tpr_arr, _ = roc_curve(y_test, y_prob)
    fpr_ds, tpr_ds = _downsample(fpr_arr, tpr_arr)

    prec_arr, rec_arr, _ = precision_recall_curve(y_test, y_prob)
    prec_ds, rec_ds = _downsample(prec_arr, rec_arr)

    # ── metrics.json'ı güncelle (train.py alanlarını koru) ────────────────
    metrics_path = ARTIFACTS_DIR / "metrics.json"
    existing: dict = {}
    if metrics_path.exists():
        with open(metrics_path) as f:
            existing = json.load(f)

    existing.update({
        # Dengesiz veride ana metrik AP; ROC-AUC ikincil olarak işaretli.
        "avg_precision": round(float(avg_prec), 4),
        "roc_auc": round(float(roc_auc), 4),
        "primary_metric": "avg_precision",
        "roc_auc_note": (
            "Dengesiz veride ROC-AUC iyimser görünür; birincil metrik "
            "average precision'dır."
        ),
        "roc_curve": {
            "fpr": [round(float(v), 5) for v in fpr_ds],
            "tpr": [round(float(v), 5) for v in tpr_ds],
        },
        "pr_curve": {
            "precision": [round(float(v), 5) for v in prec_ds],
            "recall": [round(float(v), 5) for v in rec_ds],
        },
        "threshold_metrics": threshold_metrics,
        "evaluation_set": {
            "n_samples": int(len(y_test)),
            "positive_rate": round(float(np.mean(y_test)), 6),
            "smote_applied": False,
            "split_before_resampling": True,
            "evaluated_at": datetime.now(timezone.utc).isoformat(),
            "note": (
                "Ham veriden ayrılmış %15 test katı (seed 42). Yeniden "
                "örnekleme uygulanmadı; gerçek sınıf dağılımını taşır."
            ),
        },
    })

    # Sızıntılı ölçümü karşılaştırma için taşı.
    leaked_path = ARTIFACTS_DIR / "metrics_leaked.json"
    if leaked_path.exists():
        with open(leaked_path) as f:
            leaked = json.load(f)
        existing["previous_evaluation"] = {
            "avg_precision": leaked.get("avg_precision"),
            "roc_auc": leaked.get("roc_auc"),
            "evaluated_at": (leaked.get("evaluation_set") or {}).get("evaluated_at"),
            "note": (
                "Önceki ölçüm sızıntılıydı: SMOTE-Tomek tüm veriye uygulanıp "
                "SONRA bölündüğü için doğrulama kümesi sentetik örnekler "
                "içeriyordu ve pozitif oranı %16,3'e şişmişti. Yeni ölçüm ham "
                "veriden ayrılmış, yeniden örneklenmemiş test katında yapıldı."
            ),
        }

    with open(metrics_path, "w") as f:
        json.dump(existing, f, indent=2)
    print(f"\nmetrics.json güncellendi: {metrics_path}")

    # ── Grafikler ─────────────────────────────────────────────────────────
    if not _PLOTS_AVAILABLE:
        print("matplotlib kurulu değil — PNG grafikleri atlandı "
              "(pip install matplotlib ile etkinleşir).")
        return

    out = ARTIFACTS_DIR / "plots"
    out.mkdir(exist_ok=True)

    plt.figure(figsize=(8, 5))
    plt.plot(rec_arr, prec_arr, label=f"AP={avg_prec:.3f}")
    plt.xlabel("Recall")
    plt.ylabel("Precision")
    plt.title("Precision-Recall Curve")
    plt.legend()
    plt.tight_layout()
    plt.savefig(out / "pr_curve.png", dpi=150)
    plt.close()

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
    sample_size = min(500, len(X_test))
    idx = np.random.choice(len(X_test), sample_size, replace=False)
    explainer = shap.TreeExplainer(model)
    shap_values = explainer.shap_values(X_test[idx])

    plt.figure(figsize=(10, 8))
    shap.summary_plot(
        shap_values if not isinstance(shap_values, list) else shap_values[1],
        X_test[idx],
        feature_names=GRAPH_FEATURE_NAMES,
        show=False,
        max_display=20,
    )
    plt.tight_layout()
    plt.savefig(out / "shap_summary.png", dpi=150, bbox_inches="tight")
    plt.close()

    print(f"Plots saved to {out}/")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate KAPAN AML model")
    parser.add_argument("--data", default="simulation/data/transactions.csv")
    args = parser.parse_args()
    evaluate(args.data)
