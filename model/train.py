"""
KAPAN — Model Training Pipeline (Sprint 1).

Kullanım:
  cd /Users/begumcetin/Documents/kapan
  PYTHONPATH=backend ./venv/bin/python -u -m model.train

Pipeline:
  1. Sentetik veri yükle (simulation/data/transactions.csv)
  2. Transaction graph'ı kur, 35 feature çıkar (vektörize, ~2 dk)
  3. SMOTE-Tomek ile dengeleyici uygula
  4. XGBoost + GridSearchCV 5-fold CV
  5. Precision / Recall / F1 / AUC raporla
  6. model/artifacts/ altına kaydet
"""

from __future__ import annotations

import argparse
import json
import pickle
import sys
import time
from pathlib import Path

import networkx as nx
import numpy as np
import pandas as pd
from sklearn.metrics import (
    average_precision_score,
    classification_report,
    roc_auc_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.services.graph_engine import CHANNEL_ENC, GRAPH_FEATURE_NAMES, GraphEngine

ARTIFACTS_DIR = Path("model/artifacts")
DATA_PATH = Path("simulation/data/transactions.csv")


# ── Vectorized feature extraction ─────────────────────────────────────────────

def build_feature_matrix(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    """
    Vectorized — pandas/numpy batch ops instead of per-row Python loop.
    99k satır için ~2 dakika (eski yöntem: 60+ dakika).
    """
    t0 = time.perf_counter()

    # ── 1. Graph + centrality (tek seferlik hesaplama) ────────────────────
    print(f"[Train] Graph kuruluyor ({len(df):,} satır) …")
    engine = GraphEngine()
    engine.update_graph([
        {"sender_iban": r["sender_iban"], "receiver_iban": r["receiver_iban"],
         "amount": float(r["amount"])}
        for r in df.to_dict("records")
    ])
    g = engine.graph
    print(f"[Train] Graph: {g.number_of_nodes()} node, {g.number_of_edges()} edge")

    print("[Train] Centrality hesaplanıyor (tek seferlik) …")
    engine._maybe_recompute_centrality()
    engine._maybe_recompute_communities()

    # ── 2. Node-level özellikler → tek seferde tüm node'lar ──────────────
    print("[Train] Node özellikleri batch çıkarılıyor …")
    nodes = list(g.nodes())
    ug = g.to_undirected()

    # triangles ve clustering: tüm graph için O(m√m) tek çağrı
    tri_dict   = nx.triangles(ug)
    clust_dict = nx.clustering(ug)

    # Edge weight'lerden in/out flow — edge DataFrame ile tek geçiş
    if g.number_of_edges() > 0:
        edges_df = pd.DataFrame(
            [(u, v, d["weight"]) for u, v, d in g.edges(data=True)],
            columns=["src", "dst", "weight"],
        )
        in_w  = edges_df.groupby("dst")["weight"].sum()
        out_w = edges_df.groupby("src")["weight"].sum()
    else:
        in_w  = pd.Series(dtype=float)
        out_w = pd.Series(dtype=float)

    in_deg  = pd.Series(dict(g.in_degree()),  dtype=float)
    out_deg = pd.Series(dict(g.out_degree()), dtype=float)

    node_df = pd.DataFrame({
        "degree_centrality":      pd.Series(engine._dc).reindex(nodes, fill_value=0.0),
        "betweenness_centrality": pd.Series(engine._bc).reindex(nodes, fill_value=0.0),
        "closeness_centrality":   pd.Series(engine._cc).reindex(nodes, fill_value=0.0),
        "pagerank":               pd.Series(engine._pr).reindex(nodes, fill_value=0.0),
        "eigenvector_centrality": pd.Series(engine._ec).reindex(nodes, fill_value=0.0),
        "triangle_count":         pd.Series(tri_dict).reindex(nodes, fill_value=0).astype(float),
        "clustering_coefficient": pd.Series(clust_dict).reindex(nodes, fill_value=0.0),
        "community_id":           pd.Series(engine._communities).reindex(nodes, fill_value=0).astype(float),
    }, index=nodes)

    _in  = in_w.reindex(nodes, fill_value=0.0)
    _out = out_w.reindex(nodes, fill_value=0.0)
    _tot = (_in + _out).replace(0.0, 1.0)
    node_df["incoming_ratio"] = _in / _tot
    node_df["outgoing_ratio"] = _out / _tot
    node_df["net_flow"]       = (_in - _out) / _tot

    _ind  = in_deg.reindex(nodes,  fill_value=0.0)
    _outd = out_deg.reindex(nodes, fill_value=0.0).replace(0.0, 1.0)
    node_df["fan_in_score"]        = np.clip(_ind  / 30.0, 0.0, 1.0)
    node_df["fan_out_score"]       = np.clip(_outd / 30.0, 0.0, 1.0)
    node_df["star_topology_score"] = np.clip(_ind / _outd / 20.0, 0.0, 1.0)

    node_df.index.name = "iban"

    # ── 3. Transaction DataFrame'ine node özelliklerini join et ──────────
    print("[Train] Node özellikleri transaction'lara join ediliyor …")
    feat_df = df[["sender_iban", "receiver_iban", "amount",
                  "channel", "timestamp", "is_suspicious"]].copy()
    feat_df = feat_df.join(node_df, on="sender_iban", how="left")
    for col in node_df.columns:
        feat_df[col] = feat_df[col].fillna(0.0)

    # ── 4. Transaction-level özellikler (tam vektörize) ──────────────────
    print("[Train] Transaction özellikleri vektörize hesaplanıyor …")
    amt = feat_df["amount"].astype(float)

    feat_df["log_amount"] = np.log1p(amt)

    prox_50k  = np.maximum(0.0, 1.0 - np.abs(amt - 50_000) / 50_000)
    prox_10k  = np.maximum(0.0, 1.0 - np.abs(amt - 10_000) / 10_000)
    under_50k = ((amt >= 45_000) & (amt < 50_000)).astype(float)
    under_10k = ((amt >= 9_000)  & (amt < 10_000)).astype(float)
    feat_df["structuring_score"] = (
        np.maximum(prox_50k, prox_10k) * 0.5
        + np.maximum(under_50k, under_10k) * 0.5
    )

    feat_df["round_amount_flag"] = ((amt % 1_000 == 0) | (amt % 500 == 0)).astype(float)

    sender_mean = feat_df.groupby("sender_iban")["amount"].transform("mean")
    sender_std  = (
        feat_df.groupby("sender_iban")["amount"].transform("std")
        .fillna(1.0).replace(0.0, 1.0)
    )
    feat_df["amount_normalized"] = np.clip((amt - sender_mean) / sender_std, -10.0, 10.0)

    feat_df["channel_encoded"] = feat_df["channel"].map(CHANNEL_ENC).fillna(0.0)

    s_code = feat_df["sender_iban"].astype(str).str[4:8]
    r_code = feat_df["receiver_iban"].astype(str).str[4:8]
    feat_df["cross_bank_flag"] = (
        (s_code.str.len() == 4) & (r_code.str.len() == 4) & (s_code != r_code)
    ).astype(float)

    # ── 5. Temporal özellikler (groupby) ─────────────────────────────────
    print("[Train] Temporal özellikler (groupby) hesaplanıyor …")
    ts = pd.to_datetime(feat_df["timestamp"], errors="coerce")

    feat_df["_is_night"]   = ((ts.dt.hour >= 2) & (ts.dt.hour <= 5)).astype(float)
    feat_df["_is_weekend"] = (ts.dt.weekday >= 5).astype(float)
    feat_df["night_tx_ratio"]  = feat_df.groupby("sender_iban")["_is_night"].transform("mean")
    feat_df["weekend_ratio"]   = feat_df.groupby("sender_iban")["_is_weekend"].transform("mean")

    feat_df["_ts_epoch"] = ts.astype(np.int64) // 10**9
    feat_df = feat_df.sort_values(["sender_iban", "_ts_epoch"])
    feat_df["_ts_diff"] = feat_df.groupby("sender_iban")["_ts_epoch"].diff()
    feat_df["inter_tx_variance"] = (
        feat_df.groupby("sender_iban")["_ts_diff"].transform("var").fillna(0.0)
    )

    # ── 6. Real-time pencere gerektiren özellikler → batch modda sabit ───
    feat_df["tx_velocity_1h"]        = 0.0
    feat_df["tx_velocity_24h"]       = 0.0
    feat_df["avg_incoming_interval"] = 0.0
    feat_df["burst_score"]           = 0.0
    feat_df["max_single_tx_ratio"]   = 0.0
    feat_df["station_score"]         = 0.0
    feat_df["amount_vs_baseline_ratio"] = 1.0
    feat_df["new_counterparty_ratio"]   = 0.0
    feat_df["geo_dispersion_score"]     = 0.0
    feat_df["sender_historical_risk"]   = 0.0
    feat_df["receiver_historical_risk"] = 0.0
    feat_df["counterparty_alert_count"] = 0.0

    # ── 7. Sütunları GRAPH_FEATURE_NAMES sırasıyla al ────────────────────
    X = feat_df[GRAPH_FEATURE_NAMES].values.astype(np.float32)
    y = feat_df["is_suspicious"].values.astype(int)

    elapsed = round(time.perf_counter() - t0, 1)
    print(f"[Train] Feature extraction tamamlandı — {elapsed}s")
    print(f"[Train] X: {X.shape} | fraud: {y.sum()} ({y.mean():.1%})")
    return X, y


# ── SMOTE balancing ───────────────────────────────────────────────────────────

def balance(X: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    print("[Train] SMOTE-Tomek uygulanıyor …")
    try:
        from imblearn.combine import SMOTETomek
        sampler = SMOTETomek(sampling_strategy=0.20, random_state=42)
        X_r, y_r = sampler.fit_resample(X, y)
        print(f"[Train] Dengeleme sonrası: {np.bincount(y_r)}")
        return X_r, y_r
    except Exception as exc:
        print(f"[Train] SMOTE başarısız ({exc}), ham veriyle devam ediliyor.")
        return X, y


# ── Model training ────────────────────────────────────────────────────────────

def train(data_path: str = str(DATA_PATH), output_dir: str = str(ARTIFACTS_DIR)) -> None:
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    t_total = time.perf_counter()

    print(f"[Train] Veri yükleniyor: {data_path} …")
    df = pd.read_csv(data_path)
    df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
    print(f"[Train] {len(df):,} satır | fraud oranı: {df['is_suspicious'].mean():.2%}")

    X, y = build_feature_matrix(df)
    X_bal, y_bal = balance(X, y)

    X_train, X_val, y_train, y_val = train_test_split(
        X_bal, y_bal, test_size=0.15, stratify=y_bal, random_state=42
    )

    # ── GridSearchCV ──────────────────────────────────────────────────────
    import xgboost as xgb

    param_grid = {
        "max_depth":         [4, 6],
        "learning_rate":     [0.05, 0.10],
        "n_estimators":      [300],
        "subsample":         [0.8],
        "colsample_bytree":  [0.8],
        "min_child_weight":  [3, 5],
        "scale_pos_weight":  [int((y_bal == 0).sum() / max((y_bal == 1).sum(), 1))],
    }

    base_model = xgb.XGBClassifier(
        eval_metric="aucpr", random_state=42, n_jobs=-1, tree_method="hist",
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    print("[Train] GridSearchCV (5-fold) başlatılıyor …")
    t_gs = time.perf_counter()
    gs = GridSearchCV(
        base_model, param_grid, cv=cv,
        scoring="average_precision", n_jobs=-1, verbose=1,
        refit=True,
    )
    gs.fit(X_train, y_train, eval_set=[(X_val, y_val)], verbose=False)
    elapsed_gs = round(time.perf_counter() - t_gs, 1)

    print(f"\n[Train] En iyi parametreler ({elapsed_gs}s): {gs.best_params_}")
    print(f"[Train] En iyi CV avg-precision: {gs.best_score_:.4f}")

    # ── Değerlendirme ─────────────────────────────────────────────────────
    best_model = gs.best_estimator_
    y_prob = best_model.predict_proba(X_val)[:, 1]
    y_pred = (y_prob >= 0.5).astype(int)

    roc_auc  = roc_auc_score(y_val, y_prob)
    avg_prec = average_precision_score(y_val, y_prob)

    print(f"\n[Train] Validation ROC-AUC  : {roc_auc:.4f}")
    print(f"[Train] Validation Avg-Prec : {avg_prec:.4f}")
    print(classification_report(y_val, y_pred, target_names=["normal", "suspicious"]))

    # ── Artifact kaydetme ─────────────────────────────────────────────────
    model_json = out / "xgboost_model.json"
    best_model.save_model(str(model_json))
    with open(out / "xgboost_model.pkl", "wb") as f:
        pickle.dump(best_model, f)
    print(f"[Train] Model → {model_json}")

    try:
        import shap
        shap_exp = shap.TreeExplainer(best_model)
        with open(out / "shap_explainer.pkl", "wb") as f:
            pickle.dump(shap_exp, f)
        print("[Train] SHAP explainer kaydedildi.")
    except Exception as exc:
        print(f"[Train] SHAP atlandı: {exc}")

    with open(out / "feature_names.json", "w") as f:
        json.dump(GRAPH_FEATURE_NAMES, f)

    metrics = {
        "mode": "full",
        "roc_auc":          round(roc_auc, 4),
        "avg_precision":    round(avg_prec, 4),
        "cv_avg_precision": round(float(gs.best_score_), 4),
        "best_params":      gs.best_params_,
        "n_train":          len(X_train),
        "n_val":            len(X_val),
        "positive_rate_train": float(y_train.mean()),
        "elapsed_sec":      round(time.perf_counter() - t_total, 1),
    }
    with open(out / "metrics.json", "w") as f:
        json.dump(metrics, f, indent=2)

    print(f"\n[Train] Tamamlandı — toplam {metrics['elapsed_sec']}s")
    print(f"[Train] Metrics: {metrics}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train KAPAN AML model")
    parser.add_argument("--data",   default=str(DATA_PATH))
    parser.add_argument("--output", default=str(ARTIFACTS_DIR))
    args = parser.parse_args()
    train(args.data, args.output)
