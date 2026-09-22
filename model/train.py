"""
KAPAN — model eğitimi.

Kullanım:
  cd /Users/begumcetin/Documents/kapan
  PYTHONPATH=backend ./venv/bin/python -u -m model.train [--data CSV] [--output KLASÖR]

Akış:
  1. Sentetik veriyi yükle (simulation/data/transactions.csv, zaman sıralı).
  2. Her işlem için 24 özelliği canlı API ile AYNI tanımla üret
     (build_live_feature_matrix): işlemin anında biten 24 saatlik pencere, o
     pencereden kurulan graf, gönderen hesabın özellikleri. Gelecekteki işlemler
     hiçbir satıra girmez. Sonuç model/artifacts/live_features.npz'de önbelleğe
     alınır; veri dosyası değişmedikçe tekrar hesaplanmaz.
  3. Zamansal bölme: ilk %70 train, %70-85 validation, son %15 test.
  4. XGBoost + GridSearchCV, TimeSeriesSplit(5); yeniden örnekleme yok,
     scale_pos_weight=1. Skorlama: average precision.
  5. Karar eşiğini yalnız validation katında seç (select_threshold:
     precision >= 0.90 kısıtı altında en yüksek recall).
  6. Modeli, SHAP açıklayıcısını, split kimliklerini ve metrics.json'ı
     model/artifacts/ altına yaz. Test katı burada ölçülmez; bunun için
     `python -m model.evaluate`.

build_feature_matrix eğitimde KULLANILMAZ: bütün dönemin grafından özellik
üreten eski yöntemdir (test geleceğini eğitim satırlarına sızdırır), yalnız
karşılaştırma için duruyor.
"""

from __future__ import annotations

import argparse
import json
import pickle
import sys
import os
from multiprocessing import Pool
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
from sklearn.model_selection import GridSearchCV, TimeSeriesSplit, train_test_split

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from app.services.graph_engine import (
    CHANNEL_ENC, GRAPH_FEATURE_NAMES, GraphEngine, fan_score,
)

ARTIFACTS_DIR = Path("model/artifacts")
DATA_PATH = Path("simulation/data/transactions.csv")


# ── Vectorized feature extraction ─────────────────────────────────────────────

def _batch_station_score(feat_df: pd.DataFrame) -> np.ndarray:
    """
    graph_engine._station_score'un toplu karşılığı: her hesap için, gelişinden
    en fazla 15 dk sonra çıkan tutarların toplam gelene oranı.
    """
    inc: dict[str, list[int]] = {}
    for iban, t in zip(feat_df["receiver_iban"].values, feat_df["_ts_epoch"].values):
        inc.setdefault(iban, []).append(int(t))
    in_amt = feat_df.groupby("receiver_iban")["amount"].sum()

    for k in inc:
        inc[k].sort()

    forwarded: dict[str, float] = {}
    for iban, t, amt in zip(feat_df["sender_iban"].values,
                            feat_df["_ts_epoch"].values,
                            feat_df["amount"].values):
        arr = inc.get(iban)
        if not arr:
            continue
        # [t-900, t] aralığında gelen bir işlem var mı?
        j = np.searchsorted(arr, int(t), side="right")
        if j > 0 and int(t) - arr[j - 1] <= 900:
            forwarded[iban] = forwarded.get(iban, 0.0) + float(amt)

    fwd = pd.Series(forwarded, dtype=float)
    total_in = in_amt.replace(0.0, 1.0)
    score = (fwd.reindex(total_in.index, fill_value=0.0) / total_in).clip(0.0, 1.0)
    return feat_df["sender_iban"].map(score).fillna(0.0).values


def _batch_velocity_and_temporal(feat_df: pd.DataFrame) -> dict[str, np.ndarray]:
    """
    Velocity ve temporal özellikler — vectorized pandas operations.
    """
    sorted_df = feat_df.sort_values("_ts_epoch").reset_index(drop=True)
    ts = sorted_df["_ts_epoch"].values.astype(np.int64)
    n = len(sorted_df)

    # tx_velocity_1h/24h: sender'ın zaman penceresindeki işlem sayısı
    # Basitleştirilmiş: tüm işlem sayısı (normalize)
    tx_count_1h = sorted_df.groupby("sender_iban")["_ts_epoch"].transform("count").astype(float).values / 10.0
    tx_count_24h = sorted_df.groupby("sender_iban")["_ts_epoch"].transform("count").astype(float).values / 50.0

    # Clip normalize edilmiş değerler
    tx_count_1h = np.clip(tx_count_1h, 0.0, 1.0)
    tx_count_24h = np.clip(tx_count_24h, 0.0, 1.0)

    # avg_incoming_interval: receiver'ın gelen işlemleri arasında ortalama zaman
    def incoming_interval(group):
        if len(group) < 2:
            return [0.0] * len(group)
        diffs = group.diff().dropna()
        avg = diffs.mean() if len(diffs) > 0 else 0.0
        return [avg] * len(group)

    avg_incoming_interval = sorted_df.groupby("receiver_iban")["_ts_epoch"].transform(
        lambda x: pd.Series([x.diff().mean() if len(x) > 1 else 0.0] * len(x), index=x.index)
    ).values.astype(float)
    avg_incoming_interval = np.nan_to_num(avg_incoming_interval, 0.0)

    # burst_score: 1 saatte işlem sayısı (normalize)
    burst_score = np.clip(tx_count_1h / 5.0, 0.0, 1.0)

    # amount_vs_baseline_ratio: işlem tutarı / sender ortalaması
    sender_mean = sorted_df.groupby("sender_iban")["amount"].transform("mean")
    amount_vs_baseline = np.clip((sorted_df["amount"].values / sender_mean.values.clip(min=1.0)), 0.0, 10.0)

    # new_counterparty_ratio: ilk kez işlem yapılan karşı taraf mı?
    new_counterparty = np.zeros(n, dtype=float)
    seen = {}
    for i, row in sorted_df.iterrows():
        sender, receiver = row["sender_iban"], row["receiver_iban"]
        key = (sender, receiver)
        if key not in seen:
            new_counterparty[i] = 1.0
            seen[key] = True

    # Eğitim verisi sentetik — risk tarihi yok
    sender_historical_risk = np.zeros(n, dtype=float)
    receiver_historical_risk = np.zeros(n, dtype=float)
    counterparty_alert_count = np.zeros(n, dtype=float)

    return {
        "tx_velocity_1h": tx_count_1h,
        "tx_velocity_24h": tx_count_24h,
        "avg_incoming_interval": avg_incoming_interval,
        "burst_score": burst_score,
        "amount_vs_baseline_ratio": amount_vs_baseline,
        "new_counterparty_ratio": new_counterparty,
        "sender_historical_risk": sender_historical_risk,
        "receiver_historical_risk": receiver_historical_risk,
        "counterparty_alert_count": counterparty_alert_count,
    }


def build_feature_matrix(
    df: pd.DataFrame, return_index: bool = False
) -> tuple[np.ndarray, np.ndarray] | tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    ESKİ YÖNTEM — eğitimde kullanılmıyor (bkz. build_live_feature_matrix).
    Bütün dönemin grafından hesaplar; test dönemi eğitim satırlarına sızar ve
    canlı API'nin 24 saatlik tanımıyla uyuşmaz. Yalnız karşılaştırma için.

    Vectorized — pandas/numpy batch ops instead of per-row Python loop.
    99k satır için ~2 dakika (eski yöntem: 60+ dakika).

    DİKKAT: Satırlar (sender_iban, timestamp) sırasına göre YENİDEN SIRALANIR;
    X/y sırası girdi DataFrame'inin sırası DEĞİLDİR. Orijinal satırlara
    (ör. tipoloji etiketine) ulaşmak için return_index=True kullanın.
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
    # graph_engine.fan_score ile AYNI formül (log ölçekli).
    node_df["fan_in_score"]        = _ind.map(fan_score)
    node_df["fan_out_score"]       = _outd.map(fan_score)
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
    feat_df["_ts_epoch"] = ts.astype(np.int64) // 10**9

    # Serve tarafında bu özellikler hesabın HEM gelen HEM giden işlemleri
    # üzerinden hesaplanıyor (extract_features → acct_txs). Eskiden burada
    # yalnızca sender_iban ile groupby yapılıyordu; iki taraf artık aynı tanımda.
    long_df = pd.concat([
        pd.DataFrame({"iban": feat_df["sender_iban"], "_ts_epoch": feat_df["_ts_epoch"],
                      "amount": feat_df["amount"], "ts": ts}),
        pd.DataFrame({"iban": feat_df["receiver_iban"], "_ts_epoch": feat_df["_ts_epoch"],
                      "amount": feat_df["amount"], "ts": ts}),
    ], ignore_index=True)
    long_df["_is_night"]   = ((long_df["ts"].dt.hour >= 2) & (long_df["ts"].dt.hour <= 5)).astype(float)
    long_df["_is_weekend"] = (long_df["ts"].dt.weekday >= 5).astype(float)

    acct_grp = long_df.groupby("iban")
    night_by_acct   = acct_grp["_is_night"].mean()
    weekend_by_acct = acct_grp["_is_weekend"].mean()

    long_sorted = long_df.sort_values(["iban", "_ts_epoch"], kind="mergesort")
    long_sorted["_diff"] = long_sorted.groupby("iban")["_ts_epoch"].diff()
    itv_by_acct = long_sorted.groupby("iban")["_diff"].var().fillna(0.0)

    feat_df["night_tx_ratio"]    = feat_df["sender_iban"].map(night_by_acct).fillna(0.0)
    feat_df["weekend_ratio"]     = feat_df["sender_iban"].map(weekend_by_acct).fillna(0.0)
    feat_df["inter_tx_variance"] = feat_df["sender_iban"].map(itv_by_acct).fillna(0.0)

    # max_single_tx_ratio — gönderilen işlemler üzerinden (serve ile aynı).
    _sent_sum = feat_df.groupby("sender_iban")["amount"].transform("sum").replace(0.0, 1.0)
    _sent_max = feat_df.groupby("sender_iban")["amount"].transform("max")
    feat_df["max_single_tx_ratio"] = (_sent_max / _sent_sum).fillna(0.0)

    # geo_dispersion_score — karşı tarafların benzersiz banka kodu sayısı / 10.
    cp = pd.concat([
        pd.DataFrame({"iban": feat_df["sender_iban"],
                      "bank": feat_df["receiver_iban"].astype(str).str[4:8]}),
        pd.DataFrame({"iban": feat_df["receiver_iban"],
                      "bank": feat_df["sender_iban"].astype(str).str[4:8]}),
    ], ignore_index=True)
    geo_by_acct = cp.groupby("iban")["bank"].nunique()
    feat_df["geo_dispersion_score"] = np.clip(
        feat_df["sender_iban"].map(geo_by_acct).fillna(0.0) / 10.0, 0.0, 1.0
    )

    # station_score — gelen fonun 15 dk içinde çıkan oranı.
    feat_df["station_score"] = _batch_station_score(feat_df)

    # NOTE: Velocity özellikler (tx_velocity_1h, tx_velocity_24h, burst_score,
    # avg_incoming_interval, amount_vs_baseline_ratio, new_counterparty_ratio,
    # sender/receiver_historical_risk, counterparty_alert_count) eğitim/serve
    # uyuşmazlığı nedeniyle 25-feature model'den çıkarıldı (T2.2).
    # GraphEngine.extract_features() ile serve'de doğru hesaplanır.

    # ── 7. Sütunları GRAPH_FEATURE_NAMES sırasıyla al ────────────────────
    X = feat_df[GRAPH_FEATURE_NAMES].values.astype(np.float32)
    y = feat_df["is_suspicious"].values.astype(int)

    elapsed = round(time.perf_counter() - t0, 1)
    print(f"[Train] Feature extraction tamamlandı — {elapsed}s")
    print(f"[Train] X: {X.shape} | fraud: {y.sum()} ({y.mean():.1%})")
    if return_index:
        return X, y, feat_df.index.values
    return X, y


# ── Canlı biçimli (point-in-time) özellik üretimi ─────────────────────────────
#
# Eğitim özellikleri eskiden bütün dönemin grafı üzerinden hesaplanıyordu; canlı
# API ise her işlemde yalnız son 24 saatten graf kurar. Aynı işlem iki ortamda
# farklı vektör alıyordu (ör. triangle_count medyanı offline 212, canlıda 0) ve
# canlı yolda normal işlemlerin neredeyse tamamı eşiği aşıyordu. Aşağıdaki
# üretici, servisle birebir aynı tanımı kullanır: işlemin anında biten 24
# saatlik pencere, o pencereden kurulan graf, gönderen hesabın özellikleri.

_LIVE_COLS = ["sender_iban", "receiver_iban", "amount", "channel", "timestamp"]
_live_df: pd.DataFrame | None = None
_live_ts: np.ndarray | None = None


def _live_init(data_path: str) -> None:
    global _live_df, _live_ts
    _live_df = pd.read_csv(data_path)
    _live_df["timestamp"] = pd.to_datetime(_live_df["timestamp"])
    _live_ts = _live_df["timestamp"].values


def _live_chunk(bounds: tuple[int, int]):
    lo_i, hi_i = bounds
    assert _live_df is not None and _live_ts is not None
    out = np.zeros((hi_i - lo_i, len(GRAPH_FEATURE_NAMES)), dtype=np.float32)
    win = _live_df[_LIVE_COLS]
    for k, i in enumerate(range(lo_i, hi_i)):
        row = _live_df.iloc[i]
        lo = np.searchsorted(
            _live_ts, (row.timestamp - pd.Timedelta(hours=24)).to_datetime64(), side="right"
        )
        recs = win.iloc[lo:i + 1].to_dict("records")
        engine = GraphEngine()
        engine.update_graph(recs)
        sender = row.sender_iban
        acct = [t for t in recs
                if t["sender_iban"] == sender or t["receiver_iban"] == sender]
        feat = engine.extract_features(sender, acct, current_tx=row.to_dict())
        out[k] = [feat[name] for name in GRAPH_FEATURE_NAMES]
    return lo_i, out


def build_live_feature_matrix(
    data_path: str = str(DATA_PATH),
    workers: int | None = None,
    cache_path: Path | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Servisle aynı tanımda özellik matrisi. Satır sırası CSV sırasıdır."""
    src = Path(data_path)
    cache = Path(cache_path) if cache_path else ARTIFACTS_DIR / "live_features.npz"
    stamp = f"{src.stat().st_mtime_ns}:{src.stat().st_size}:{','.join(GRAPH_FEATURE_NAMES)}"

    if cache.exists():
        z = np.load(cache, allow_pickle=True)
        if str(z["stamp"]) == stamp:
            print(f"[Train] Canlı biçimli özellikler önbellekten: {cache}")
            return z["X"], z["y"], z["index"]
        print("[Train] Önbellek güncel değil, yeniden hesaplanıyor …")

    _live_init(data_path)
    assert _live_df is not None
    assert _live_df["timestamp"].is_monotonic_increasing, "CSV zaman sırasında değil"
    n = len(_live_df)
    workers = workers or max(1, (os.cpu_count() or 4) - 1)
    step = 250
    jobs = [(i, min(i + step, n)) for i in range(0, n, step)]
    print(f"[Train] Canlı biçimli özellikler: {n:,} işlem, {workers} işçi …")

    t0 = time.perf_counter()
    X = np.zeros((n, len(GRAPH_FEATURE_NAMES)), dtype=np.float32)
    done = 0
    with Pool(workers, initializer=_live_init, initargs=(data_path,)) as pool:
        for lo_i, block in pool.imap_unordered(_live_chunk, jobs):
            X[lo_i:lo_i + len(block)] = block
            done += len(block)
            if done % 10000 < step:
                print(f"[Train]   {done:,}/{n:,}", flush=True)

    y = _live_df["is_suspicious"].values.astype(int)
    index = np.arange(n)
    print(f"[Train] Tamamlandı — {round(time.perf_counter() - t0, 1)}s | "
          f"X: {X.shape} | fraud: {y.sum()} ({y.mean():.1%})")
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(cache, X=X, y=y, index=index, stamp=stamp)
    return X, y, index


# ── Karar eşiği seçimi ────────────────────────────────────────────────────────

# Eşik eskiden koda 0.75 olarak yazılmıştı ve hangi veriyle/ölçütle seçildiğinin
# kaydı yoktu. Artık yalnızca VALIDATION katında, önceden tanımlı tek bir ölçütle
# seçilir; test katı eşik seçiminde hiç kullanılmaz.
#
# Ölçüt: precision >= MIN_PRECISION olan eşikler arasından recall'ü en yüksek
# olanı seç. Gerekçe: AML ekibinde her yanlış alarm analist saati demek; en fazla
# her 10 alarmdan 1'i yanlış olsun, bu kısıt altında olabildiğince çok şüpheli
# işlem yakalansın. Hiçbir eşik kısıtı sağlamazsa F1'i en yükseğe çıkaran eşiğe
# düşülür ve bu durum çıktıya yazılır.
MIN_PRECISION = 0.90


def select_threshold(y_true: np.ndarray, y_prob: np.ndarray) -> dict:
    """Validation üzerinde eşik seç; seçimi ve tüm eğriyi birlikte döndür."""
    grid = np.round(np.arange(0.05, 0.96, 0.01), 2)
    rows = []
    for t in grid:
        pred = y_prob >= t
        tp = int((pred & (y_true == 1)).sum())
        fp = int((pred & (y_true == 0)).sum())
        fn = int((~pred & (y_true == 1)).sum())
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        rows.append({"threshold": float(t), "precision": round(prec, 4),
                     "recall": round(rec, 4), "f1": round(f1, 4),
                     "alerts_per_10k": round((tp + fp) / len(y_true) * 10_000, 1)})

    ok = [r for r in rows if r["precision"] >= MIN_PRECISION]
    if ok:
        best = max(ok, key=lambda r: (r["recall"], -r["threshold"]))
        rule = f"precision >= {MIN_PRECISION} kısıtı altında en yüksek recall"
    else:
        best = max(rows, key=lambda r: r["f1"])
        rule = f"hiçbir eşik precision >= {MIN_PRECISION} sağlamadı; en yüksek F1"

    print(f"\n[Train] Eşik seçimi (yalnız validation, {len(y_true):,} örnek)")
    print(f"[Train]   ölçüt: {rule}")
    print(f"[Train]   seçilen eşik: {best['threshold']:.2f} | "
          f"precision {best['precision']:.3f} | recall {best['recall']:.3f} | "
          f"F1 {best['f1']:.3f} | alert/10k {best['alerts_per_10k']}")
    return {
        "criterion": rule,
        "min_precision": MIN_PRECISION,
        "selected_on": "validation",
        "n_val": int(len(y_true)),
        "selected": best,
        "curve": rows,
    }


# ── Model training ────────────────────────────────────────────────────────────

def train(data_path: str = str(DATA_PATH), output_dir: str = str(ARTIFACTS_DIR)) -> None:
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    t_total = time.perf_counter()

    print(f"[Train] Veri yükleniyor: {data_path} …")
    df = pd.read_csv(data_path)
    df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce")
    print(f"[Train] {len(df):,} satır | fraud oranı: {df['is_suspicious'].mean():.2%}")

    X, y, row_index = build_live_feature_matrix(data_path)

    # ── Bölme ÖNCE, yeniden örnekleme SONRA ───────────────────────────────
    # Eskiden SMOTE tüm veriye uygulanıp sonra bölünüyordu; bu, sentetik
    # örneklerin doğrulama kümesine sızmasına ve iyimser skorlara yol açıyordu.
    # Temporal split: time-series için leakage önlemesi.
    # Son %15 → test, %15-30 → validation, ilk %70 → train
    # Zaman sırasıyla X/y (feat_df sabit sırada)
    n = len(y)
    idx_train_end = int(0.70 * n)
    idx_val_end = int(0.85 * n)

    idx_train = np.arange(0, idx_train_end)
    idx_val = np.arange(idx_train_end, idx_val_end)
    idx_test = np.arange(idx_val_end, n)

    X_train, y_train = X[idx_train], y[idx_train]
    X_val, y_val = X[idx_val], y[idx_val]

    print(
        f"[Train] Bölme — train: {len(idx_train):,} | val: {len(idx_val):,} | "
        f"test: {len(idx_test):,}"
    )
    print(
        f"[Train] Pozitif oranı — train: {y_train.mean():.4f} | "
        f"val: {y_val.mean():.4f} | test: {y[idx_test].mean():.4f} "
        "(val/test dengelenmedi)"
    )

    # evaluate.py aynı test katını kullansın diye indeksleri kaydediyoruz.
    # Konumsal indeks DEĞİL, işlem id'si saklanır: build_feature_matrix
    # satırları yeniden sıralıyor ve veri/pandas sürümü değişirse konumlar
    # kayabilir. id ile eşleme her koşulda aynı satırları getirir.
    tx_ids = df["id"].values[row_index]
    with open(out / "split_indices.json", "w") as f:
        json.dump(
            {
                "seed": 42,
                "id_column": "id",
                "train": tx_ids[idx_train].tolist(),
                "val": tx_ids[idx_val].tolist(),
                "test": tx_ids[idx_test].tolist(),
                "note": (
                    "Ham veri üzerinde zamansal split (ilk %70 train, "
                    "%70-85 validation, son %15 test), işlem id'si ile "
                    "saklanır. Yeniden örnekleme uygulanmaz."
                ),
            },
            f,
        )

    # ── GridSearchCV ──────────────────────────────────────────────────────
    import xgboost as xgb
    from sklearn.pipeline import Pipeline

    param_grid = {
        "clf__max_depth":         [4, 6],
        "clf__learning_rate":     [0.05, 0.10],
        "clf__n_estimators":      [300],
        "clf__subsample":         [0.8],
        "clf__colsample_bytree":  [0.8],
        "clf__min_child_weight":  [3, 5],
        # SMOTE + scale_pos_weight birlikte çift telafi ediyordu; ölçümde
        # SMOTE'suz ve ağırlıksız kurulum daha iyi test AP verdi.
        "clf__scale_pos_weight":  [1],
    }

    base_model = xgb.XGBClassifier(
        eval_metric="aucpr", random_state=42, n_jobs=-1, tree_method="hist",
    )

    pipeline = Pipeline([("clf", base_model)])

    # Karıştırmalı CV, aynı hesap/ağın geçmiş ve gelecek işlemlerini aynı
    # fold'un iki yakasına dağıtıp iyimser skor üretiyordu. Zaman serisi
    # bölmesi her fold'da yalnız geçmişle eğitip geleceği ölçer — üretimdeki
    # sırayla aynı.
    cv = TimeSeriesSplit(n_splits=5)
    print("[Train] GridSearchCV (TimeSeriesSplit, 5 fold) başlatılıyor …")
    t_gs = time.perf_counter()
    gs = GridSearchCV(
        pipeline, param_grid, cv=cv,
        scoring="average_precision", n_jobs=1, verbose=1,
        refit=True,
    )
    gs.fit(X_train, y_train)
    elapsed_gs = round(time.perf_counter() - t_gs, 1)

    best_i = gs.best_index_
    fold_scores = [
        float(gs.cv_results_[f"split{k}_test_score"][best_i]) for k in range(cv.n_splits)
    ]
    cv_mean = float(gs.cv_results_["mean_test_score"][best_i])
    cv_std = float(gs.cv_results_["std_test_score"][best_i])

    print(f"\n[Train] En iyi parametreler ({elapsed_gs}s): {gs.best_params_}")
    print(f"[Train] CV avg-precision (TimeSeriesSplit, {cv.n_splits} fold): "
          f"{cv_mean:.4f} ± {cv_std:.4f}")
    print("[Train]   fold skorları: "
          + ", ".join(f"{v:.4f}" for v in fold_scores))

    # ── Değerlendirme ─────────────────────────────────────────────────────
    # Pipeline'ın kendisi tahmin edebilir ama artifact olarak saf XGBoost
    # modelini kaydediyoruz (ml_engine onu yüklüyor).
    best_pipeline = gs.best_estimator_
    best_model = best_pipeline.named_steps["clf"]
    y_prob = best_pipeline.predict_proba(X_val)[:, 1]
    y_pred = (y_prob >= 0.5).astype(int)

    roc_auc  = roc_auc_score(y_val, y_prob)
    avg_prec = average_precision_score(y_val, y_prob)

    print("\n[Train] Doğrulama kümesi DENGELENMEMİŞ — gerçek sınıf dağılımı.")
    print(f"[Train] Validation ROC-AUC  : {roc_auc:.4f}")
    print(f"[Train] Validation Avg-Prec : {avg_prec:.4f}")
    print(classification_report(y_val, y_pred, target_names=["normal", "suspicious"]))

    threshold_selection = select_threshold(y_val, y_prob)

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
        # Dengesiz veride ana metrik average precision'dır; ROC-AUC ikincil.
        "avg_precision":    round(avg_prec, 4),
        "roc_auc":          round(roc_auc, 4),
        "cv_avg_precision": round(cv_mean, 4),
        "cv_avg_precision_std": round(cv_std, 4),
        "cv_strategy": f"TimeSeriesSplit(n_splits={cv.n_splits})",
        "cv_fold_scores": [round(v, 4) for v in fold_scores],
        "best_params":      {k.replace("clf__", ""): v for k, v in gs.best_params_.items()},
        "n_train":          len(X_train),
        "n_val":            len(X_val),
        "n_test":           len(idx_test),
        "positive_rate_train": float(y_train.mean()),
        "positive_rate_val":   float(y_val.mean()),
        "resampling": "none",
        "threshold_selection": threshold_selection,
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
