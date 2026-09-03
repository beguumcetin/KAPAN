"""
WebSocket bağlantı yöneticisi — demo adımlarını tarayıcıya yayınlar.
"""
from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


class DemoManager:
    def __init__(self) -> None:
        self._connections: list[WebSocket] = []
        self._lock = asyncio.Lock()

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
        dead: list[WebSocket] = []
        async with self._lock:
            targets = list(self._connections)
        for ws in targets:
            try:
                await ws.send_json(data)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    if ws in self._connections:
                        self._connections.remove(ws)


# Singleton
demo_manager = DemoManager()
