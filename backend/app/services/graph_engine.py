"""
Graph Engine.

Builds a directed weighted transaction graph (NetworkX DiGraph) from a 24h
window and extracts per-account features.

extract_features() returns 25 fields: the 24 model features in
GRAPH_FEATURE_NAMES plus community_id (narrative and graph screen only).

Model feature groups:
  Centrality  : degree, betweenness, closeness, pagerank, eigenvector
  Structural  : triangles, clustering
  Money flow  : incoming/outgoing ratio, net_flow, max_single_tx_ratio
  Temporal    : night_tx_ratio, weekend_ratio, inter_tx_variance
  Topology    : fan_in/out score, star_topology_score, station_score
  Amount      : log_amount, structuring_score, round_amount_flag
  Tx-level    : amount_normalized, channel_encoded, cross_bank_flag
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta
from functools import wraps
from threading import RLock
from typing import Any

import networkx as nx
import numpy as np

logger = logging.getLogger(__name__)

# ── Feature registry ──────────────────────────────────────────────────────────

# MODELE GİREN özellikler. extract_features() bunlara ek olarak yalnız
# community_id döndürür.
#
# Aşağıdaki alanlar modelden çıkarılmıştır; eğitim verisinde sabit veya
# gelecek bilgisi sızdıran değerler oldukları için model bu sinyalleri güvenle
# öğrenemezdi. Buna karşılık bunlar KPN kuralları için, analiz anındaki pencere
# ve mevcut profil kullanılarak hesaplanır; model girişine eklenmez.
#
# Çıkarılanlar ve nedeni:
#   geo_dispersion_score          → tüm veri seti üzerinden hesaplandığı için
#                                   tek işlem açısından geleceği görüyordu
#   tx_velocity_1h/24h,
#   burst_score,
#   avg_incoming_interval,
#   amount_vs_baseline_ratio,
#   new_counterparty_ratio,
#   sender/receiver_historical_risk,
#   counterparty_alert_count      → eğitimde sabit yazılıyordu, serve'de canlı:
#                                   model bunları kullanmayı öğrenemezdi
GRAPH_FEATURE_NAMES: list[str] = [
    "degree_centrality", "betweenness_centrality", "closeness_centrality",
    "pagerank", "eigenvector_centrality",
    # community_id: Louvain'in keyfi etiket numarası, sıralı bir büyüklük değil;
    # modele sayısal olarak verilince anlamsız eşikler öğreniliyordu. Hesaplanmaya
    # devam ediyor (anlatı ve graf ekranı kullanıyor), modele girmiyor.
    "triangle_count", "clustering_coefficient",
    "incoming_ratio", "outgoing_ratio", "net_flow", "max_single_tx_ratio",
    "night_tx_ratio", "weekend_ratio", "inter_tx_variance",
    "fan_in_score", "fan_out_score", "star_topology_score", "station_score",
    "log_amount", "structuring_score", "round_amount_flag",
    "amount_normalized", "channel_encoded", "cross_bank_flag",
]

# Kural motorunun okuduğu, model vektörüne girmeyen bağlamsal alanlar.
RULE_ONLY_FEATURE_NAMES: list[str] = [
    "tx_velocity_1h", "tx_velocity_24h", "avg_incoming_interval", "burst_score",
    "amount_vs_baseline_ratio", "new_counterparty_ratio", "geo_dispersion_score",
    "sender_historical_risk", "receiver_historical_risk", "counterparty_alert_count",
]

# Fan skorları log ölçekli: doğrusal clip(deg/30) 30 ve üstü tüm dereceleri
# 1.0'a eziyordu, yüksek dereceli hub hesaplar birbirinden ayrışamıyordu.
FAN_LOG_SCALE: float = 500.0


def fan_score(degree: float) -> float:
    return float(np.clip(math.log1p(degree) / math.log1p(FAN_LOG_SCALE), 0.0, 1.0))


CHANNEL_ENC: dict[str, float] = {
    "EFT": 0, "FAST": 1, "ATM": 2, "POS": 3, "MOBILE": 4, "INTERNET": 5, "BRANCH": 6,
}


def _synchronized(method):
    """GraphEngine'ın paylaşılan singleton'ında state erişimini serileştir."""
    @wraps(method)
    def wrapped(self, *args, **kwargs):
        with self._lock:
            return method(self, *args, **kwargs)
    return wrapped


class GraphEngine:
    def __init__(self) -> None:
        self._lock = RLock()
        self.graph: nx.DiGraph = nx.DiGraph()
        self._pr: dict[str, float] = {}
        self._bc: dict[str, float] = {}
        self._cc: dict[str, float] = {}
        self._dc: dict[str, float] = {}
        self._ec: dict[str, float] = {}
        self._communities: dict[str, int] = {}
        self._dirty = True

    # ── Graph mutation ────────────────────────────────────────────────────────

    @_synchronized
    def update_graph(self, transactions: list[dict[str, Any]]) -> None:
        self.graph.clear()
        for tx in transactions:
            self._add_edge(
                tx["sender_iban"], tx["receiver_iban"], tx["amount"], tx.get("timestamp")
            )
        self._dirty = True

    @_synchronized
    def add_transaction(
        self, sender: str, receiver: str, amount: float, timestamp: Any = None
    ) -> None:
        self._add_edge(sender, receiver, amount, timestamp)
        self._dirty = True

    def _add_edge(self, src: str, dst: str, amt: float, timestamp: Any = None) -> None:
        ts = _naive(timestamp) if timestamp is not None else None
        if self.graph.has_edge(src, dst):
            edge = self.graph[src][dst]
            edge["weight"] += amt
            edge["count"] += 1
            # Keep the most recent leg — edge age is drawn from it.
            prev = edge.get("last_timestamp")
            if ts is not None and (prev is None or ts > prev):
                edge["last_timestamp"] = ts
        else:
            self.graph.add_edge(src, dst, weight=amt, count=1, last_timestamp=ts)

    # ── Main feature extractor ────────────────────────────────────────────────

    @_synchronized
    def extract_features(
        self,
        account_id: str,
        window_transactions: list[dict[str, Any]],
        current_tx: dict[str, Any] | None = None,
        baseline: dict[str, Any] | None = None,
        historical_risk: dict[str, float] | None = None,
        counterparty_alert_count: int = 0,
        reference_time: datetime | None = None,
    ) -> dict[str, float]:
        self._maybe_recompute_centrality()
        self._maybe_recompute_communities()

        acct_txs = [
            t for t in window_transactions
            if t.get("sender_iban") == account_id or t.get("receiver_iban") == account_id
        ]

        # --- Centrality ---
        dc   = self._dc.get(account_id, 0.0)
        bc   = self._bc.get(account_id, 0.0)
        cc   = self._cc.get(account_id, 0.0)
        pr   = self._pr.get(account_id, 0.0)
        ec   = self._ec.get(account_id, 0.0)

        # --- Structural ---
        tri   = self._triangle_count(account_id)
        clust = self._clustering(account_id)
        comm  = float(self._communities.get(account_id, 0))

        # --- Velocity ---
        # Referans anı analiz penceresinden gelir. `datetime.utcnow()` kullanmak
        # geçmiş/future tarihli replay'lerde her işlemi yanlışlıkla "son saat"
        # sayabiliyordu.
        reference_time = _naive(reference_time) if reference_time is not None else (
            _parse_ts(current_tx["timestamp"]) if current_tx else datetime.utcnow()
        )
        v1h   = self._velocity(acct_txs, account_id, hours=1, reference_time=reference_time)
        v24h  = self._velocity(acct_txs, account_id, hours=24, reference_time=reference_time)
        aii   = self._avg_incoming_interval(acct_txs, account_id)
        burst = self._burst_score(v1h, v24h)

        # --- Money flow ---
        in_r, out_r, net_f = self._flow_ratios(account_id)
        max_s = self._max_single_tx_ratio(acct_txs, account_id)

        # --- Temporal ---
        night_r = self._night_tx_ratio(acct_txs)
        wknd_r  = self._weekend_ratio(acct_txs)
        itv     = self._inter_tx_variance(acct_txs)

        # --- Topology ---
        fan_in  = self._fan_in_score(account_id)
        fan_out = self._fan_out_score(account_id)
        star    = self._star_topology_score(account_id)
        station = self._station_score(acct_txs, account_id)

        # --- Behavioral ---
        amt_bl  = self._amount_vs_baseline(acct_txs, account_id, baseline)
        new_cpty = self._new_counterparty_ratio(acct_txs, account_id, baseline)
        geo_disp = self._geo_dispersion(acct_txs, account_id)

        # --- Transaction-level ---
        log_amt = struct_s = round_f = amt_norm = ch_enc = cross_b = 0.0
        if current_tx:
            amt = float(current_tx.get("amount", 0.0))
            log_amt  = math.log1p(amt)
            struct_s = self._structuring_score(amt)
            round_f  = float(amt % 1_000 == 0 or amt % 500 == 0)
            amts     = [t["amount"] for t in acct_txs] or [amt]
            std_a    = float(np.std(amts)) or 1.0
            amt_norm = float(np.clip((amt - float(np.mean(amts))) / std_a, -10, 10))
            ch_enc   = CHANNEL_ENC.get(str(current_tx.get("channel", "")), 0.0)
            s = str(current_tx.get("sender_iban", ""))
            r = str(current_tx.get("receiver_iban", ""))
            cross_b = float(len(s) >= 8 and len(r) >= 8 and s[4:8] != r[4:8])

        hr = historical_risk or {}
        s_risk = hr.get(current_tx.get("sender_iban", "") if current_tx else "", 0.0)
        r_risk = hr.get(current_tx.get("receiver_iban", "") if current_tx else "", 0.0)

        return {
            "degree_centrality": dc,
            "betweenness_centrality": bc,
            "closeness_centrality": cc,
            "pagerank": pr,
            "eigenvector_centrality": ec,
            "triangle_count": float(tri),
            "clustering_coefficient": clust,
            "community_id": comm,
            "incoming_ratio": in_r,
            "outgoing_ratio": out_r,
            "net_flow": net_f,
            "max_single_tx_ratio": max_s,
            "night_tx_ratio": night_r,
            "weekend_ratio": wknd_r,
            "inter_tx_variance": itv,
            "fan_in_score": fan_in,
            "fan_out_score": fan_out,
            "star_topology_score": star,
            "station_score": station,
            "log_amount": log_amt,
            "structuring_score": struct_s,
            "round_amount_flag": round_f,
            "amount_normalized": amt_norm,
            "channel_encoded": ch_enc,
            "cross_bank_flag": cross_b,
            # Kural motoru için bağlamsal sinyaller. Bunlar eğitim artefaktının
            # girişinde değildir (GRAPH_FEATURE_NAMES), bu nedenle modeli
            # yeniden eğitmeden KPN-104/105/106/107'nin canlı çalışmasını sağlar.
            "tx_velocity_1h": v1h,
            "tx_velocity_24h": v24h,
            "avg_incoming_interval": aii,
            "burst_score": burst,
            "amount_vs_baseline_ratio": amt_bl,
            "new_counterparty_ratio": new_cpty,
            "geo_dispersion_score": geo_disp,
            "sender_historical_risk": s_risk,
            "receiver_historical_risk": r_risk,
            "counterparty_alert_count": float(counterparty_alert_count),
        }

    def to_array(self, feat: dict[str, float]) -> np.ndarray:
        return np.array([feat.get(f, 0.0) for f in GRAPH_FEATURE_NAMES], dtype=np.float32)

    # ── Centrality recomputation ──────────────────────────────────────────────

    def _maybe_recompute_centrality(self) -> None:
        if not self._dirty or len(self.graph) == 0:
            return
        g = self.graph
        n = len(g)

        self._dc = nx.degree_centrality(g)
        self._pr = nx.pagerank(g, weight="weight", max_iter=150)

        k = min(n, 200)
        self._bc = nx.betweenness_centrality(g, k=k, weight="weight", normalized=True, seed=42)
        self._cc = nx.closeness_centrality(g.to_undirected())

        try:
            self._ec = nx.eigenvector_centrality(g, max_iter=300, weight="weight")
        except Exception:
            total = sum(d for _, d in g.degree()) or 1
            self._ec = {node: g.degree(node) / total for node in g.nodes()}

        self._dirty = False

    def _maybe_recompute_communities(self) -> None:
        if self._communities and not self._dirty:
            return
        if len(self.graph) == 0:
            return
        try:
            ug = self.graph.to_undirected()
            comms = nx.algorithms.community.louvain_communities(ug, seed=42)
            self._communities = {n: i for i, c in enumerate(comms) for n in c}
        except Exception as exc:
            logger.debug("Community detection skipped: %s", exc)

    def _triangle_count(self, node: str) -> int:
        if node not in self.graph:
            return 0
        return int(nx.triangles(self.graph.to_undirected(), node))

    def _clustering(self, node: str) -> float:
        if node not in self.graph:
            return 0.0
        return float(nx.clustering(self.graph.to_undirected(), node))

    # ── Velocity ──────────────────────────────────────────────────────────────

    def _velocity(
        self, txs: list[dict], account_id: str, hours: int, reference_time: datetime
    ) -> float:
        cutoff = reference_time - timedelta(hours=hours)
        return float(sum(
            1 for t in txs
            if t.get("sender_iban") == account_id
            and cutoff <= _parse_ts(t["timestamp"]) <= reference_time
        ))

    def _avg_incoming_interval(self, txs: list[dict], account_id: str) -> float:
        times = sorted(_parse_ts(t["timestamp"]) for t in txs if t.get("receiver_iban") == account_id)
        if len(times) < 2:
            return 0.0
        diffs = [(times[i] - times[i - 1]).total_seconds() for i in range(1, len(times))]
        return float(np.mean(diffs))

    @staticmethod
    def _burst_score(v1h: float, v24h: float) -> float:
        # Tek işlem hem 1 saat hem 24 saat sayıldığında oran 1.0 çıkar; bu bir
        # burst değildir. Oranı anlamlı kılmak için asgari işlem tabanı gerekir.
        if v24h < 3:
            return 0.0
        return float(np.clip(v1h / (v24h or 1.0), 0, 1))

    # ── Money flow ────────────────────────────────────────────────────────────

    def _flow_ratios(self, account_id: str) -> tuple[float, float, float]:
        if account_id not in self.graph:
            return 0.0, 0.0, 0.0
        in_w  = sum(d["weight"] for _, _, d in self.graph.in_edges(account_id, data=True))
        out_w = sum(d["weight"] for _, _, d in self.graph.out_edges(account_id, data=True))
        total = (in_w + out_w) or 1.0
        return float(in_w / total), float(out_w / total), float((in_w - out_w) / total)

    def _max_single_tx_ratio(self, txs: list[dict], account_id: str) -> float:
        amts = [t["amount"] for t in txs if t.get("sender_iban") == account_id]
        if not amts:
            return 0.0
        return float(max(amts) / (sum(amts) or 1.0))

    # ── Temporal ──────────────────────────────────────────────────────────────

    @staticmethod
    def _night_tx_ratio(txs: list[dict]) -> float:
        if not txs:
            return 0.0
        night = sum(1 for t in txs if 2 <= _parse_ts(t["timestamp"]).hour <= 5)
        return float(night / len(txs))

    @staticmethod
    def _weekend_ratio(txs: list[dict]) -> float:
        if not txs:
            return 0.0
        wknd = sum(1 for t in txs if _parse_ts(t["timestamp"]).weekday() >= 5)
        return float(wknd / len(txs))

    @staticmethod
    def _inter_tx_variance(txs: list[dict]) -> float:
        if len(txs) < 2:
            return 0.0
        times = sorted(_parse_ts(t["timestamp"]) for t in txs)
        diffs = [(times[i] - times[i - 1]).total_seconds() for i in range(1, len(times))]
        return float(np.var(diffs))

    # ── Topology ──────────────────────────────────────────────────────────────

    def _fan_in_score(self, iban: str) -> float:
        return fan_score(self.graph.in_degree(iban)) if iban in self.graph else 0.0

    def _fan_out_score(self, iban: str) -> float:
        return fan_score(self.graph.out_degree(iban)) if iban in self.graph else 0.0

    def _star_topology_score(self, iban: str) -> float:
        if iban not in self.graph:
            return 0.0
        in_d  = self.graph.in_degree(iban)
        out_d = self.graph.out_degree(iban) or 1
        return float(np.clip(in_d / out_d / 20.0, 0, 1))

    @staticmethod
    def _station_score(txs: list[dict], account_id: str) -> float:
        in_txs  = [(t["amount"], _parse_ts(t["timestamp"])) for t in txs if t.get("receiver_iban") == account_id]
        out_txs = [(t["amount"], _parse_ts(t["timestamp"])) for t in txs if t.get("sender_iban") == account_id]
        if not in_txs or not out_txs:
            return 0.0
        total_in = sum(a for a, _ in in_txs)
        forwarded = 0.0
        for out_amt, out_ts in out_txs:
            for _, in_ts in in_txs:
                if 0 <= (out_ts - in_ts).total_seconds() <= 900:
                    forwarded += out_amt
                    break
        return float(np.clip(forwarded / (total_in or 1.0), 0, 1))

    @_synchronized
    def topology_scores(self, iban: str, txs: list[dict[str, Any]]) -> dict[str, float]:
        """Topology signals for one account — used to label nodes for the UI."""
        return {
            "station_score": self._station_score(txs, iban),
            "fan_in_score": self._fan_in_score(iban),
            "fan_out_score": self._fan_out_score(iban),
            "star_topology_score": self._star_topology_score(iban),
        }

    # ── Behavioral ────────────────────────────────────────────────────────────

    @staticmethod
    def _amount_vs_baseline(txs: list[dict], account_id: str, baseline: dict | None) -> float:
        # Risk bağlamı tek başına baz çizgisi değildir; ortalama tutar profili
        # yoksa bölme için 1 TL varsayımı sahte davranışsal sapma üretir.
        if not baseline or not baseline.get("avg_tx_amount"):
            return 1.0
        avg_bl = float(baseline.get("avg_tx_amount", 0.0)) or 1.0
        amts = [t["amount"] for t in txs if t.get("sender_iban") == account_id]
        if not amts:
            return 1.0
        return float(np.clip(float(np.mean(amts)) / avg_bl, 0, 100))

    @staticmethod
    def _new_counterparty_ratio(txs: list[dict], account_id: str, baseline: dict | None) -> float:
        # Profil yoksa "yeni" karşı taraf hakkında kanıt yoktur. Boş listeyi
        # tüm karşı tarafların yeni olduğu şeklinde yorumlamak sistematik yanlış
        # pozitif üretiyordu.
        if not baseline or not baseline.get("known_receivers"):
            return 0.0
        receivers = [t["receiver_iban"] for t in txs if t.get("sender_iban") == account_id]
        if not receivers:
            return 0.0
        known: list[str] = (baseline or {}).get("known_receivers", [])
        return float(sum(1 for r in receivers if r not in known) / len(receivers))

    @staticmethod
    def _geo_dispersion(txs: list[dict], account_id: str) -> float:
        cptys = (
            [t["receiver_iban"] for t in txs if t.get("sender_iban") == account_id]
            + [t["sender_iban"]   for t in txs if t.get("receiver_iban") == account_id]
        )
        if not cptys:
            return 0.0
        bank_codes = {iban[4:8] for iban in cptys if len(iban) >= 8}
        return float(np.clip(len(bank_codes) / 10.0, 0, 1))

    # ── Amount helpers ────────────────────────────────────────────────────────

    @staticmethod
    def _structuring_score(amount: float) -> float:
        prox_50k = max(0.0, 1.0 - abs(amount - 50_000) / 50_000)
        prox_10k = max(0.0, 1.0 - abs(amount - 10_000) / 10_000)
        under_50k = float(45_000 <= amount < 50_000)
        under_10k = float(9_000  <= amount < 10_000)
        return float(max(prox_50k, prox_10k) * 0.5 + max(under_50k, under_10k) * 0.5)

    # ── Graph export ──────────────────────────────────────────────────────────

    @_synchronized
    def get_subgraph(self, iban: str, radius: int = 2) -> nx.DiGraph:
        if iban not in self.graph:
            return nx.DiGraph()
        nodes = nx.ego_graph(self.graph, iban, radius=radius, undirected=True).nodes()
        return self.graph.subgraph(nodes).copy()

    @_synchronized
    def to_d3(
        self,
        subgraph: nx.DiGraph,
        *,
        risk_scores: dict[str, float] | None = None,
        node_types: dict[str, str] | None = None,
        now: datetime | None = None,
    ) -> dict:
        """
        D3 force-directed payload.

        `source`/`target` are node ids so d3.forceLink().id() resolves them
        directly; `source_index`/`target_index` keep the positional form for
        callers that still address nodes by index.
        """
        # Centrality lives in the engine-level cache and is computed lazily —
        # without this, pagerank/betweenness serialise as 0 on a fresh engine.
        self._maybe_recompute_centrality()
        self._maybe_recompute_communities()

        risk_scores = risk_scores or {}
        node_types = node_types or {}
        reference_time = _naive(now) if now is not None else datetime.utcnow()

        node_list = list(subgraph.nodes())
        idx = {n: i for i, n in enumerate(node_list)}
        return {
            "nodes": [
                {"id": n, "index": i, "label": n[-8:],
                 "pagerank": self._pr.get(n, 0.0),
                 "betweenness": self._bc.get(n, 0.0),
                 "community": self._communities.get(n, 0),
                 "risk_score": float(risk_scores.get(n, 0.0)),
                 "type": node_types.get(n, "normal")}
                for i, n in enumerate(node_list)
            ],
            "links": [
                {"source": u, "target": v,
                 "source_index": idx[u], "target_index": idx[v],
                 "weight": d.get("weight", 0), "count": d.get("count", 0),
                 "age_hours": self._edge_age_hours(d, reference_time)}
                for u, v, d in subgraph.edges(data=True)
                if u in idx and v in idx
            ],
        }

    @staticmethod
    def _edge_age_hours(edge_data: dict[str, Any], now: datetime) -> float:
        last_ts = edge_data.get("last_timestamp")
        if not isinstance(last_ts, datetime):
            return 0.0
        return max(0.0, round((now - _naive(last_ts)).total_seconds() / 3600.0, 3))

    @_synchronized
    def to_cytoscape(self, subgraph: nx.DiGraph) -> dict:
        return {
            "nodes": [{"data": {"id": n, "label": n[-8:]}} for n in subgraph.nodes()],
            "edges": [
                {"data": {"id": f"{u}_{v}", "source": u, "target": v,
                           "weight": d.get("weight", 0), "count": d.get("count", 0)}}
                for u, v, d in subgraph.edges(data=True)
            ],
        }


# ── Utility ───────────────────────────────────────────────────────────────────

def _naive(ts: Any) -> datetime:
    """Drop tzinfo so DB-sourced aware timestamps stay comparable with utcnow()."""
    dt = _parse_ts(ts)
    return dt.replace(tzinfo=None) if dt.tzinfo is not None else dt


def _parse_ts(ts: Any) -> datetime:
    if isinstance(ts, datetime):
        return ts
    try:
        return datetime.fromisoformat(str(ts))
    except Exception:
        return datetime.utcnow()


# Module singleton
graph_engine = GraphEngine()
