"""Hata yanıtları sunucu iç bilgisini (dosya yolları) istemciye sızdırmamalı."""
import asyncio
import logging

import httpx

from app.core.config import settings
from app.main import app


def test_missing_metrics_file_hides_server_path(tmp_path, caplog):
    missing = tmp_path / "yok" / "metrics.json"
    original = settings.MODEL_METRICS_PATH
    settings.MODEL_METRICS_PATH = str(missing)

    async def run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://t") as c:
            return await c.get("/api/v1/analytics/model-metrics")

    try:
        with caplog.at_level(logging.ERROR, logger="app.api.routes.analytics"):
            r = asyncio.run(run())
    finally:
        settings.MODEL_METRICS_PATH = original

    assert r.status_code == 503
    detail = r.json()["detail"]
    assert str(tmp_path) not in detail and "/" not in detail
    assert str(missing) in caplog.text
