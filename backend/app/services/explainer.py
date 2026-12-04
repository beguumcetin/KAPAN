"""
Explainer — Sprint 1.

SHAP-based feature importance + KPN (Kara Para Nitelendirme) rule engine.
KPN rules are proper Pydantic model classes, not if-else chains.
"""

from __future__ import annotations

import logging
import pickle
from pathlib import Path
from typing import Any, Literal

import numpy as np
from pydantic import BaseModel

from app.core.config import settings
from app.services.graph_engine import GRAPH_FEATURE_NAMES

logger = logging.getLogger(__name__)

# ── KPN Rule models ────────────────────────────────────────────────────────────

Severity = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class KPNRule(BaseModel):
    code: str
    name: str
    description: str
    severity: Severity
    threshold: float = 0.0          # feature threshold that triggers this rule
    trigger_summary: str = ""
    analyst_action: str = "İşlem ve karşı taraf bağlamını inceleyin."

    def evaluate(self, features: dict[str, float], risk_score: float) -> bool:
        raise NotImplementedError


class _NightAnomaly(KPNRule):
    code: str = "KPN-101"
    name: str = "Gece Yarısı Anomalisi"
    description: str = "02:00-05:00 saatleri arasında gerçekleşen yüksek tutarlı transfer"
    severity: Severity = "MEDIUM"
    trigger_summary: str = "Gece işlem oranı %30'u ve işlem tutarının log ölçeği 9.0'ı aşar."
    analyst_action: str = "İşlem saatini, tutarı ve hesap sahibinin olağan davranışını doğrulayın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("night_tx_ratio", 0) > 0.3 and f.get("log_amount", 0) > 9.0


class _StarTopologyFanIn(KPNRule):
    code: str = "KPN-102"
    name: str = "Yıldız Topolojisi / Fan-In"
    description: str = "Merkezi hesaba çok sayıda küçük transfer — olası kara para aracı hesabı"
    severity: Severity = "HIGH"
    trigger_summary: str = "Fan-in veya yıldız topolojisi skoru, merkezi hesapta yoğunlaşmayı gösterir."
    analyst_action: str = "Gönderenlerin ortak sahiplik ve işlem gerekçesi ilişkisini inceleyin."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("star_topology_score", 0) > 0.4 or f.get("fan_in_score", 0) > 0.5


class _StationAccount(KPNRule):
    code: str = "KPN-103"
    name: str = "İstasyon Hesap"
    description: str = "Gelen fonun ≥90'ı 15 dakika içinde çıkıyor — transit hesap"
    severity: Severity = "HIGH"
    trigger_summary: str = "İstasyon skoru 0.60'ı aşar; gelen fon kısa sürede çıkışa yönelir."
    analyst_action: str = "Giriş-çıkış tutarlarını, süreyi ve nihai alıcıları vaka dosyasında doğrulayın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("station_score", 0) > 0.6


class _SmurfingPattern(KPNRule):
    code: str = "KPN-104"
    name: str = "Smurfing Deseni"
    description: str = "BDDK eşiği altında parçalanmış transferler — yapısal parçalama"
    severity: Severity = "HIGH"
    trigger_summary: str = "Yapılandırma skoru 0.50'yi veya yüksek hız-düşük tekil tutar örüntüsünü aşar."
    analyst_action: str = "Parçalanmış tutarları aynı alıcı, zaman penceresi ve ilişki ağıyla birlikte değerlendirin."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("structuring_score", 0) > 0.5 or (
            f.get("tx_velocity_24h", 0) > 10 and f.get("max_single_tx_ratio", 0) < 0.3
        )


class _VelocityBurst(KPNRule):
    code: str = "KPN-105"
    name: str = "Hız Anomalisi"
    description: str = "Kısa sürede yoğun işlem hareketi — burst pattern"
    severity: Severity = "MEDIUM"
    trigger_summary: str = "Burst skoru 0.60'ı ya da son bir saatteki gönderim sayısı 8'i aşar."
    analyst_action: str = "Hızlanmanın maaş, fatura veya kampanya gibi meşru bir açıklaması olup olmadığını kontrol edin."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("burst_score", 0) > 0.6 or f.get("tx_velocity_1h", 0) > 8


class _BehavioralDeviation(KPNRule):
    code: str = "KPN-106"
    name: str = "Davranışsal Sapma"
    description: str = "Hesabın geçmiş profiliyle tutarsız tutar veya kanal kullanımı"
    severity: Severity = "MEDIUM"
    trigger_summary: str = "Tutar hesap baz çizgisinin 5 katını aşar veya yeni karşı taraf oranı %80'in üzerindedir."
    analyst_action: str = "Hesabın geçmiş tutar, kanal ve karşı taraf profilini müşteri bilgisiyle karşılaştırın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return (
            f.get("amount_vs_baseline_ratio", 1.0) > 5.0
            or f.get("new_counterparty_ratio", 0) > 0.8
        )


class _HighRiskCounterparty(KPNRule):
    code: str = "KPN-107"
    name: str = "Yüksek Riskli Karşı Taraf"
    description: str = "Daha önce uyarı almış hesapla işlem"
    severity: Severity = "HIGH"
    trigger_summary: str = "Taraflardan birinin geçmiş riski 0.60'ı aşar veya karşı tarafın en az 3 alarmı vardır."
    analyst_action: str = "Karşı tarafın açık vakalarını, önceki alarmlarını ve ağdaki rolünü inceleyin."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return (
            f.get("sender_historical_risk", 0) > 0.6
            or f.get("receiver_historical_risk", 0) > 0.6
            or f.get("counterparty_alert_count", 0) >= 3
        )


class _NetworkHub(KPNRule):
    code: str = "KPN-108"
    name: str = "Ağ Merkeziliği — Transit Hub"
    description: str = "Yüksek betweenness centrality — ağda kritik köprü konumu"
    severity: Severity = "MEDIUM"
    trigger_summary: str = "Normalize betweenness centrality 0.10'u aşar; hesap ağda köprü rolündedir."
    analyst_action: str = "Hesaptan geçen farklı para akışlarının kaynak ve hedeflerini ayrı kollarda doğrulayın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("betweenness_centrality", 0) > 0.10


class _WatchlistMatch(KPNRule):
    code: str = "KPN-110"
    name: str = "İzleme Listesi Eşleşmesi"
    description: str = (
        "Gönderen veya alıcı IBAN iç izleme listesinde — model skorundan "
        "bağımsız zorunlu inceleme"
    )
    severity: Severity = "CRITICAL"
    trigger_summary: str = "Gönderen veya alıcı, kurumun IBAN tabanlı iç izleme listesinde yer alır."
    analyst_action: str = "Zorunlu inceleme başlatın; kurum politikasındaki yaptırım ve eskalasyon prosedürünü uygulayın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return f.get("watchlist_hit", 0) >= 1


class _CriticalRisk(KPNRule):
    code: str = "KPN-999"
    name: str = "Kritik Risk Skoru"
    description: str = "Model risk skoru 0.95 eşiğini aştı — acil inceleme gerekli"
    severity: Severity = "CRITICAL"
    trigger_summary: str = "Makine öğrenmesi risk skoru 0.95 veya üzerindedir."
    analyst_action: str = "SHAP gerekçelerini ve tetiklenen diğer KPN kodlarını analist incelemesine alın."

    def evaluate(self, f: dict[str, float], risk_score: float) -> bool:
        return risk_score >= 0.95


# All active rules — evaluated in priority order
_ALL_RULES: list[KPNRule] = [
    _WatchlistMatch(),
    _CriticalRisk(),
    _StarTopologyFanIn(),
    _StationAccount(),
    _SmurfingPattern(),
    _HighRiskCounterparty(),
    _VelocityBurst(),
    _NetworkHub(),
    _NightAnomaly(),
    _BehavioralDeviation(),
]


def evaluate_kpn_rules(features: dict[str, float], risk_score: float) -> list[KPNRule]:
    """Return list of triggered KPN rules for a transaction."""
    triggered = [rule for rule in _ALL_RULES if rule.evaluate(features, risk_score)]
    return triggered


# ── SHAP Explainer ────────────────────────────────────────────────────────────

class Explainer:
    def __init__(self) -> None:
        self._shap_explainer: Any = None
        self._shap_loaded = False

    def load(self, model: Any) -> None:
        try:
            import shap as _shap
            if model is not None:
                self._shap_explainer = _shap.TreeExplainer(model)
                logger.info("SHAP TreeExplainer created from model.")
                self._shap_loaded = True
            else:
                logger.warning("No model available — SHAP disabled.")
        except Exception as exc:
            logger.error("SHAP init failed: %s", exc)

    def shap_explain(
        self, features: dict[str, float], feature_names: list[str] | None = None
    ) -> dict[str, Any]:
        """
        Returns:
            shap_values  : dict[feature_name → shap_value]
            top_features : list[{"feature": str, "shap": float, "value": float}]
        """
        names = feature_names or GRAPH_FEATURE_NAMES
        x = np.array([features.get(f, 0.0) for f in names], dtype=np.float32)

        if not self._shap_loaded:
            return self._fallback_explain(features, names)

        try:
            import shap as _shap
            shap_vals = self._shap_explainer.shap_values(x.reshape(1, -1))
            if isinstance(shap_vals, list):
                vals = shap_vals[1][0]
            else:
                vals = shap_vals[0]
            shap_dict = {n: float(v) for n, v in zip(names, vals)}
        except Exception as exc:
            logger.error("SHAP computation failed: %s", exc)
            return self._fallback_explain(features, names)

        top = sorted(shap_dict.items(), key=lambda kv: abs(kv[1]), reverse=True)[:10]
        top_features = [
            {"feature": k, "shap": round(v, 5), "value": round(features.get(k, 0.0), 5)}
            for k, v in top
        ]
        return {"shap_values": shap_dict, "top_features": top_features}

    def generate_explanation(
        self,
        shap_values: dict[str, float],
        kpn_rules: list[KPNRule],
        risk_score: float,
    ) -> str:
        top = sorted(shap_values.items(), key=lambda kv: abs(kv[1]), reverse=True)[:5]
        feat_text = "; ".join(f"{k.replace('_', ' ')}={v:+.3f}" for k, v in top)
        rule_text = ", ".join(f"{r.code} ({r.name})" for r in kpn_rules) or "Genel anomali"
        return (
            f"Risk skoru: {risk_score:.3f}. "
            f"Öne çıkan özellikler: {feat_text}. "
            f"Tespit edilen KPN tipolojileri: {rule_text}."
        )

    def _fallback_explain(
        self, features: dict[str, float], names: list[str]
    ) -> dict[str, Any]:
        vals = np.abs(np.array([features.get(f, 0.0) for f in names]))
        total = vals.sum() or 1.0
        shap_dict = {n: float(v / total) for n, v in zip(names, vals)}
        top = sorted(shap_dict.items(), key=lambda kv: kv[1], reverse=True)[:10]
        return {
            "shap_values": shap_dict,
            "top_features": [
                {"feature": k, "shap": round(v, 5), "value": round(features.get(k, 0.0), 5)}
                for k, v in top
            ],
        }


# Module singletons
explainer = Explainer()
