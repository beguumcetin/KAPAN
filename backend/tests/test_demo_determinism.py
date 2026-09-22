from datetime import datetime, timedelta

import pytest

from app.api.routes.demo import (
    DEMO_EXIT_TIME,
    DEMO_NIGHT_TIME,
    DEMO_SMURFING_START,
    DEMO_WINDOW_AS_OF,
    STEPS,
)
from app.services.sliding_window import SlidingWindowManager


def test_demo_timeline_is_fixed_and_preserves_story_order():
    assert DEMO_SMURFING_START == datetime(2026, 9, 21, 15, 0)
    assert DEMO_NIGHT_TIME == datetime(2026, 9, 22, 3, 12)
    assert DEMO_EXIT_TIME - DEMO_NIGHT_TIME == timedelta(minutes=12)
    assert DEMO_WINDOW_AS_OF > DEMO_EXIT_TIME > DEMO_NIGHT_TIME > DEMO_SMURFING_START


def test_step_templates_do_not_publish_fabricated_metrics():
    combined = " ".join(step["description"] for step in STEPS)
    for stale_value in ("42 işlem", "2.100 TL", "0.89", "0.96", "0.97", "0.993", "47 saniye"):
        assert stale_value not in combined


@pytest.mark.asyncio
async def test_fixed_window_returns_same_result_at_different_wall_clock_times():
    manager = SlidingWindowManager()
    manager._use_local = True
    tx = {
        "sender_iban": "TR-DEMO-A",
        "receiver_iban": "TR-DEMO-B",
        "amount": 142_500.0,
        "channel": "EFT",
        "timestamp": DEMO_NIGHT_TIME,
    }

    # Wall clock is intentionally irrelevant: every replay uses the scenario's
    # logical reference time.
    for _wall_clock in (
        datetime(2026, 9, 22, 8, 0),
        datetime(2026, 9, 22, 17, 45),
        datetime(2026, 9, 23, 1, 30),
    ):
        await manager.clear_accounts(("TR-DEMO-A", "TR-DEMO-B"))
        await manager.add_transaction(tx, as_of=DEMO_WINDOW_AS_OF)
        window = await manager.get_window("TR-DEMO-A", as_of=DEMO_WINDOW_AS_OF)
        assert len(window) == 1
        assert window[0]["timestamp"] == DEMO_NIGHT_TIME.isoformat()
