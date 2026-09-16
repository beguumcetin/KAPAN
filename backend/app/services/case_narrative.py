"""
SHAP katkılarını analistin okuyabileceği Türkçe cümlelere çevirir.

Model özelliklerinin her biri için bir şablon tanımlıdır. Karşılaştırma
değerleri (normal seviye) model/artifacts/feature_baselines.json dosyasından
gelir — eğitim verisindeki etiketsiz (is_suspicious == 0) işlemlerin medyanı.
Uydurma referans değeri KULLANILMAZ; baz dosyası yoksa cümle karşılaştırmasız
üretilir.
"""

from __future__ import annotations

import json
import logging
import math
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable

from app.core.config import settings
from app.services.graph_engine import GRAPH_FEATURE_NAMES

logger = logging.getLogger(__name__)

# ── Baz değerler ──────────────────────────────────────────────────────────────

@lru_cache(maxsize=1)
def _baselines() -> dict[str, dict[str, float]]:
    path = Path(settings.MODEL_METRICS_PATH).with_name("feature_baselines.json")
    try:
        with open(path) as f:
            return json.load(f).get("features", {})
    except Exception as exc:
        logger.warning("feature_baselines.json okunamadı (%s) — karşılaştırmasız cümleler.", exc)
        return {}


def _baseline(feature: str) -> float | None:
    entry = _baselines().get(feature)
    return entry.get("median") if entry else None


# ── Biçimlendiriciler ─────────────────────────────────────────────────────────

def _pct(v: float) -> str:
    return f"%{v * 100:.0f}"


def _num(v: float) -> str:
    return f"{v:,.0f}".replace(",", ".")


def _dec(v: float) -> str:
    return f"{v:.3f}".replace(".", ",")


def _seconds(v: float) -> str:
    if v <= 0:
        return "—"
    if v < 3600:
        return f"{v / 60:.0f} dakika"
    if v < 86_400:
        return f"{v / 3600:.1f} saat"
    return f"{v / 86_400:.1f} gün"


CHANNEL_BY_CODE = {
    0.0: "EFT", 1.0: "FAST", 2.0: "ATM", 3.0: "POS",
    4.0: "MOBİL", 5.0: "İNTERNET", 6.0: "ŞUBE",
}

# ── Özellik şablonları ────────────────────────────────────────────────────────
#
# Her kayıt: (kısa etiket, cümle üreticisi). Cümle üreticisi (değer, baz) alır.
# Baz None ise karşılaştırma cümleye eklenmez.

def _cmp(baseline: float | None, fmt: Callable[[float], str]) -> str:
    return f" (normal seviye {fmt(baseline)})" if baseline is not None else ""


def _above(value: float, baseline: float | None) -> bool:
    """Değer baz seviyenin belirgin üstünde mi? Baz yoksa iddia edilmez."""
    return baseline is not None and value > baseline * 1.10


def _claim(value: float, baseline: float | None, yes: str, no: str) -> str:
    """
    Nitel iddia yalnızca değer bazın üstündeyse kurulur. Altındaysa bunu
    söyler; iddiayı sessizce tekrar etmez — analist tersini okumamalı.
    """
    if baseline is None:
        return ""
    if value > baseline * 1.10:
        return f" — {yes}"
    if value < baseline * 0.90:
        return " — normalin altında."
    return f" — {no}" if no else ""


FEATURE_TEMPLATES: dict[str, tuple[str, Callable[[float, float | None], str]]] = {
    "degree_centrality": (
        "Derece Merkeziliği",
        lambda v, b: f"Hesabın ağdaki bağlantı yoğunluğu {_dec(v)}{_cmp(b, _dec)}.",
    ),
    "betweenness_centrality": (
        "Arasındalık",
        lambda v, b: (
            f"Hesap, ağdaki para akışının {_dec(v)} oranında köprü noktasında"
            f"{_cmp(b, _dec)}"
            + _claim(v, b, "transit hesap göstergesi.", "olağan seviyede.")
        ),
    ),
    "closeness_centrality": (
        "Yakınlık Merkeziliği",
        lambda v, b: f"Ağdaki diğer hesaplara ortalama erişim yakınlığı {_dec(v)}{_cmp(b, _dec)}.",
    ),
    "pagerank": (
        "PageRank",
        lambda v, b: f"Ağ içindeki nüfuz skoru {_dec(v)}{_cmp(b, _dec)}.",
    ),
    "eigenvector_centrality": (
        "Özvektör Merkeziliği",
        lambda v, b: (
            f"Hesap, kendisi de merkezi olan hesaplarla bağlantılı (skor {_dec(v)})"
            f"{_cmp(b, _dec)}."
        ),
    ),
    "triangle_count": (
        "Üçgen Sayısı",
        lambda v, b: (
            f"Hesabın dahil olduğu kapalı üçlü bağlantı sayısı {_num(v)}"
            f"{_cmp(b, _num)}"
            + _claim(v, b, "kapalı devre para dolaşımı işareti.", "olağan seviyede.")
        ),
    ),
    "clustering_coefficient": (
        "Kümelenme Katsayısı",
        lambda v, b: (
            f"Karşı taraflarının {_pct(v)}'i birbiriyle de işlem yapıyor{_cmp(b, _pct)}."
        ),
    ),
    "community_id": (
        "Topluluk",
        lambda v, b: f"Hesap {int(v)} numaralı ağ topluluğuna ait.",
    ),
    "incoming_ratio": (
        "Gelen Oranı",
        lambda v, b: f"Toplam hacmin {_pct(v)}'i hesaba giriş yönünde{_cmp(b, _pct)}.",
    ),
    "outgoing_ratio": (
        "Giden Oranı",
        lambda v, b: f"Toplam hacmin {_pct(v)}'i hesaptan çıkış yönünde{_cmp(b, _pct)}.",
    ),
    "net_flow": (
        "Net Akış",
        lambda v, b: (
            f"Giriş ve çıkış dengesi {_dec(v)}{_cmp(b, _dec)} — "
            + ("para hesapta birikiyor." if v > 0 else "gelen para hesapta kalmıyor.")
        ),
    ),
    "max_single_tx_ratio": (
        "Tek İşlem Payı",
        lambda v, b: (
            f"Gönderilen toplam tutarın {_pct(v)}'i tek bir işlemden geliyor{_cmp(b, _pct)}"
            + _claim(v, b, "tek büyük transfer baskın.", "")  + "."
        ),
    ),
    "night_tx_ratio": (
        "Gece İşlem Oranı",
        lambda v, b: (
            f"Gece 02:00–05:00 arası işlem oranı {_pct(v)}{_cmp(b, _pct)}."
        ),
    ),
    "weekend_ratio": (
        "Hafta Sonu Oranı",
        lambda v, b: f"İşlemlerin {_pct(v)}'i hafta sonuna denk geliyor{_cmp(b, _pct)}.",
    ),
    "inter_tx_variance": (
        "İşlem Aralığı Değişkenliği",
        lambda v, b: (
            f"İşlemler arası süre değişkenliği {_seconds(math.sqrt(max(v, 0)))} "
            "standart sapma — düzensiz zamanlama deseni."
        ),
    ),
    "fan_in_score": (
        "Fan-In (Toplama)",
        lambda v, b: (
            f"Hesaba para gönderen farklı hesap yoğunluğu {_dec(v)}{_cmp(b, _dec)}"
            + _claim(v, b, "çok sayıda kaynaktan toplama.", "olağan seviyede.")
        ),
    ),
    "fan_out_score": (
        "Fan-Out (Dağıtma)",
        lambda v, b: (
            f"Hesabın para gönderdiği farklı hesap yoğunluğu {_dec(v)}{_cmp(b, _dec)}"
            + _claim(v, b, "çok sayıda hedefe dağıtma.", "olağan seviyede.")
        ),
    ),
    "star_topology_score": (
        "Yıldız Topolojisi",
        lambda v, b: (
            f"Gelen/giden bağlantı dengesizliği {_dec(v)}{_cmp(b, _dec)}"
            + _claim(v, b, "merkezde toplayıcı hesap deseni.", "olağan seviyede.")
        ),
    ),
    "station_score": (
        "İstasyon Hesap",
        lambda v, b: (
            f"Gelen fonun {_pct(v)}'i 15 dakika içinde hesaptan çıkmış{_cmp(b, _pct)}."
        ),
    ),
    "log_amount": (
        "İşlem Tutarı",
        lambda v, b: f"İşlem tutarı {_num(math.expm1(v))} TL.",
    ),
    "structuring_score": (
        "Yapılandırma (Smurfing)",
        lambda v, b: (
            (
                f"Tutar, raporlama eşiğinin hemen altına konumlanmış (skor {_dec(v)})"
                if _above(v, b) else
                f"Tutar raporlama eşiğinden uzak (skor {_dec(v)})"
            ) + f"{_cmp(b, _dec)}."
        ),
    ),
    "round_amount_flag": (
        "Yuvarlak Tutar",
        lambda v, b: (
            "İşlem tutarı yuvarlak bir rakam — planlı transfer göstergesi."
            if v >= 0.5 else "İşlem tutarı yuvarlak bir rakam değil."
        ),
    ),
    "amount_normalized": (
        "Tutar Sapması",
        lambda v, b: (
            f"Tutar, hesabın kendi ortalamasından {_dec(abs(v))} standart sapma "
            + ("yüksek." if v >= 0 else "düşük.")
        ),
    ),
    "channel_encoded": (
        "Kanal",
        lambda v, b: f"İşlem {CHANNEL_BY_CODE.get(float(v), 'bilinmeyen')} kanalından yapılmış.",
    ),
    "cross_bank_flag": (
        "Bankalararası",
        lambda v, b: (
            "Gönderen ve alıcı farklı bankalarda — bankalararası transfer."
            if v >= 0.5 else "Gönderen ve alıcı aynı bankada."
        ),
    ),
}


def feature_label(feature: str) -> str:
    entry = FEATURE_TEMPLATES.get(feature)
    return entry[0] if entry else feature


def feature_sentence(feature: str, value: float) -> str:
    entry = FEATURE_TEMPLATES.get(feature)
    if not entry:
        return f"{feature} = {_dec(value)}"
    try:
        return entry[1](float(value), _baseline(feature))
    except Exception as exc:  # şablon hatası analizi bloklamasın
        logger.warning("Cümle üretilemedi (%s): %s", feature, exc)
        return f"{feature_label(feature)} = {_dec(value)}"


def build_shap_reasons(
    shap_values: dict[str, float] | None,
    feature_vector: dict[str, Any] | None,
    top_n: int = 10,
) -> list[dict[str, Any]]:
    """|SHAP| değerine göre sıralı ilk N sebep, Türkçe cümleleriyle."""
    if not shap_values:
        return []
    # Yalnızca modele giren özellikler; kural-özel alanlar SHAP taşımaz.
    scored = [
        (name, float(val))
        for name, val in shap_values.items()
        if name in GRAPH_FEATURE_NAMES
    ]
    scored.sort(key=lambda kv: abs(kv[1]), reverse=True)

    features = feature_vector or {}
    reasons: list[dict[str, Any]] = []
    for name, shap in scored[:top_n]:
        value = float(features.get(name, 0.0) or 0.0)
        reasons.append({
            "feature": name,
            "label": feature_label(name),
            "shap": round(shap, 5),
            "value": round(value, 5),
            # Pozitif SHAP modeli şüpheli sınıfa iter (riski ARTIRIR),
            # negatif SHAP normal sınıfa iter (riski AZALTIR).
            "direction": "increases" if shap > 0 else "decreases",
            "sentence": feature_sentence(name, value),
        })
    return reasons


def build_primary_reason(
    reasons: list[dict[str, Any]], risk_score: float
) -> str | None:
    """
    Riski ARTIRAN en büyük katkı — tek satır, ör. 'Yapılandırma (Smurfing) — 94'.

    Yalnızca pozitif SHAP katkıları arasından seçilir: negatif katkı modeli
    normal sınıfa iter, analiste "birincil sebep" diye gösterilemez. Hiç pozitif
    katkı yoksa None döner — uydurma sebep üretilmez.

    Skor, SHAP'in çıkarıldığı İŞLEMİN riskidir; vakanın hesap düzeyi EMA'sı
    (account_risk_score) ayrı bir alandır ve farklı olabilir.
    """
    positive = [r for r in reasons if r["shap"] > 0]
    if not positive:
        return None
    top = max(positive, key=lambda r: r["shap"])
    return f"{top['label']} — {round(risk_score * 100)}"
