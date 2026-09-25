"""KPN'lerin kullandığı bağlamsal özellikler canlı çıkarıcıdan dönmelidir."""
from datetime import datetime

from app.services.explainer import evaluate_kpn_rules
from app.services.graph_engine import GraphEngine, RULE_ONLY_FEATURE_NAMES
from app.services import account_graph


def test_rule_only_features_are_exposed_without_changing_model_schema():
    engine = GraphEngine()
    tx = {
        "sender_iban": "TR120001000111222333444001",
        "receiver_iban": "TR900046000555666777888001",
        "amount": 12_500.0,
        "channel": "FAST",
        "timestamp": datetime(2026, 9, 29, 3, 12),
    }
    engine.update_graph([tx])

    features = engine.extract_features(
        account_id=tx["sender_iban"],
        window_transactions=[tx],
        current_tx=tx,
        baseline={"avg_tx_amount": 1_000.0, "known_receivers": []},
        historical_risk={tx["sender_iban"]: 0.7, tx["receiver_iban"]: 0.1},
        counterparty_alert_count=3,
    )

    assert all(name in features for name in RULE_ONLY_FEATURE_NAMES)
    assert features["sender_historical_risk"] == 0.7
    assert features["counterparty_alert_count"] == 3.0


def test_rule_context_uses_the_analysis_time_and_requires_a_real_profile():
    engine = GraphEngine()
    tx = {
        "sender_iban": "TR120001000111222333444001",
        "receiver_iban": "TR900046000555666777888001",
        "amount": 12_500.0,
        "channel": "FAST",
        "timestamp": datetime(2026, 9, 28, 15, 0),
    }
    engine.update_graph([tx])

    features = engine.extract_features(
        account_id=tx["sender_iban"],
        window_transactions=[tx],
        current_tx=tx,
        baseline=None,
        reference_time=datetime(2026, 9, 29, 4, 15),
    )

    # İşlem, analizin referans anından 13 saat önce: son 1 saatte değildir.
    assert features["tx_velocity_1h"] == 0.0
    # Profil yoksa "tüm karşı taraflar yeni" diye sapma alarmı üretilmez.
    assert features["new_counterparty_ratio"] == 0.0
    assert features["amount_vs_baseline_ratio"] == 1.0


def test_contextual_kpn_rules_can_trigger_when_their_signals_are_present():
    codes = {
        rule.code
        for rule in evaluate_kpn_rules(
            {
                "tx_velocity_1h": 9.0,
                "amount_vs_baseline_ratio": 5.1,
                "receiver_historical_risk": 0.61,
            },
            risk_score=0.2,
        )
    }

    assert {"KPN-105", "KPN-106", "KPN-107"}.issubset(codes)


def test_contextual_kpn_rules_respect_documented_boundaries():
    boundary = {
        "structuring_score": 0.5,
        "tx_velocity_24h": 10.0,
        "max_single_tx_ratio": 0.3,
        "burst_score": 0.6,
        "tx_velocity_1h": 8.0,
        "amount_vs_baseline_ratio": 5.0,
        "new_counterparty_ratio": 0.8,
        "sender_historical_risk": 0.6,
        "receiver_historical_risk": 0.6,
        "counterparty_alert_count": 2,
    }
    boundary_codes = {rule.code for rule in evaluate_kpn_rules(boundary, 0.2)}
    assert not boundary_codes.intersection({"KPN-104", "KPN-105", "KPN-106", "KPN-107"})

    just_over = {
        **boundary,
        "tx_velocity_24h": 11.0,
        "max_single_tx_ratio": 0.29,
        "burst_score": 0.61,
        "tx_velocity_1h": 9.0,
        "amount_vs_baseline_ratio": 5.01,
        "new_counterparty_ratio": 0.81,
        "sender_historical_risk": 0.61,
        "counterparty_alert_count": 3,
    }
    over_codes = {rule.code for rule in evaluate_kpn_rules(just_over, 0.2)}
    assert {"KPN-104", "KPN-105", "KPN-106", "KPN-107"}.issubset(over_codes)


def test_account_graph_cache_can_be_invalidated_per_account():
    account_graph._cache.clear()
    account_graph._cache.update({
        ("TR-A", 1): (0.0, {"nodes": []}),
        ("TR-A", 2): (0.0, {"nodes": []}),
        ("TR-B", 1): (0.0, {"nodes": []}),
    })

    account_graph.invalidate_account_graph("TR-A")

    assert ("TR-A", 1) not in account_graph._cache
    assert ("TR-A", 2) not in account_graph._cache
    assert ("TR-B", 1) in account_graph._cache
    account_graph._cache.clear()
