"""
WebSocket bağlantı yöneticisi — demo adımlarını tarayıcıya yayınlar.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import WebSocket
from fastapi.encoders import jsonable_encoder

logger = logging.getLogger(__name__)


class DemoManager:
    def __init__(self) -> None:
        self._connections: list[WebSocket] = []
        self._lock = asyncio.Lock()
        # Demo senaryosu takvimini Dashboard'un gerçek saat filtresiyle
        # senkronlamak için kısa ömürlü mantıksal referans zamanı.
        self._reference_time: datetime | None = None
        self._reference_expires_at: datetime | None = None

    def set_reference_time(self, reference_time: datetime, *, ttl_minutes: int = 120) -> None:
        """Dashboard'un demo boyunca kullanacağı logical_as_of zamanını ayarla."""
        self._reference_time = reference_time
        self._reference_expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=ttl_minutes)

    def get_reference_time(self) -> datetime | None:
        """Aktif demo referansını döndür; süresi dolduysa gerçek saate geri dön."""
        if self._reference_time is None:
            return None
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        if self._reference_expires_at and now >= self._reference_expires_at:
            self._reference_time = None
            self._reference_expires_at = None
            return None
        return self._reference_time

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        async with self._lock:
            self._connections.append(ws)
        logger.info("Demo WS bağlantısı açıldı — toplam: %d", len(self._connections))

    async def disconnect(self, ws: WebSocket) -> None:
        async with self._lock:
            if ws in self._connections:
                self._connections.remove(ws)
        logger.info("Demo WS bağlantısı kapandı — toplam: %d", len(self._connections))

    async def broadcast(self, data: dict[str, Any]) -> None:
        """Tüm açık bağlantılara mesaj gönder; ölü bağlantıları temizle."""
        # SQLAlchemy model alanları Decimal/datetime gibi json.dumps'ın doğrudan
        # işleyemediği değerler taşıyabilir. İlk adımlar salt float iken sonraki
        # adımlarda bağlantının sessizce düşmesini önlemek için tüm payload'ı
        # FastAPI'nin standart encoder'ından geçiriyoruz.
        payload = jsonable_encoder(data)
        dead: list[WebSocket] = []
        async with self._lock:
            targets = list(self._connections)
        for ws in targets:
            try:
                await ws.send_json(payload)
            except Exception:
                logger.exception(
                    "Demo WS yayını başarısız — step=%s type=%s",
                    data.get("step"),
                    data.get("type"),
                )
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    if ws in self._connections:
                        self._connections.remove(ws)


# Singleton
demo_manager = DemoManager()
