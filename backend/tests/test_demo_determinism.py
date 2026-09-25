from datetime import datetime, timedelta

import pytest

from app.api.routes.demo import (
    STEPS,
    get_demo_timeline,
)
from app.services.sliding_window import SlidingWindowManager


def test_demo_timeline_is_fixed_and_preserves_story_order():
    timeline = get_demo_timeline(datetime(2026, 9, 24, 12, 0))
    assert timeline.smurfing_start == datetime(2026, 9, 24, 15, 0)
    assert timeline.night_time == datetime(2026, 9, 25, 3, 12)
    assert timeline.exit_time - timeline.night_time == timedelta(minutes=12)
    assert timeline.window_as_of > timeline.exit_time > timeline.night_time > timeline.smurfing_start


def test_step_templates_do_not_publish_fabricated_metrics():
    combined = " ".join(step["description"] for step in STEPS)
    for stale_value in ("42 işlem", "2.100 TL", "0.89", "0.96", "0.97", "0.993", "47 saniye"):
        assert stale_value not in combined


@pytest.mark.asyncio
async def test_fixed_window_returns_same_result_at_different_wall_clock_times():
    manager = SlidingWindowManager()
    manager._use_local = True
    timeline = get_demo_timeline(datetime(2026, 9, 24, 12, 0))
    tx = {
        "sender_iban": "TR-DEMO-A",
        "receiver_iban": "TR-DEMO-B",
        "amount": 142_500.0,
        "channel": "EFT",
        "timestamp": timeline.night_time,
    }

    # Wall clock is intentionally irrelevant: every replay uses the scenario's
    # logical reference time.
    for _wall_clock in (
        datetime(2026, 9, 29, 8, 0),
        datetime(2026, 9, 29, 17, 45),
        datetime(2026, 9, 30, 1, 30),
    ):
        await manager.clear_accounts(("TR-DEMO-A", "TR-DEMO-B"))
        await manager.add_transaction(tx, as_of=timeline.window_as_of)
        window = await manager.get_window("TR-DEMO-A", as_of=timeline.window_as_of)
        assert len(window) == 1
        assert window[0]["timestamp"] == timeline.night_time.isoformat()
