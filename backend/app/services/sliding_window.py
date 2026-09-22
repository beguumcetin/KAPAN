"""
Sliding Window — Sprint 1.

Redis sorted-set backed 24-hour rolling window per account.
Score = UNIX timestamp (float). get_window() uses ZRANGEBYSCORE for O(log N + M) retrieval.
Falls back to in-process dict when Redis is unavailable.
"""

from __future__ import annotations

import json
import logging
import time
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from app.core.config import settings

logger = logging.getLogger(__name__)

WINDOW_TTL = settings.SLIDING_WINDOW_HOURS * 3600
KEY_PREFIX = "kapan:win:"


class SlidingWindowManager:
    def __init__(self) -> None:
        self._redis: Any = None
        self._local: dict[str, list[dict]] = defaultdict(list)
        self._use_local = False

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    async def connect(self) -> None:
        try:
            import redis.asyncio as aioredis
            self._redis = aioredis.from_url(
                settings.REDIS_URL,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=2,
            )
            await self._redis.ping()
            logger.info("SlidingWindow connected to Redis at %s.", settings.REDIS_URL)
        except Exception as exc:
            logger.warning("Redis unavailable (%s) — using in-process fallback.", exc)
            self._use_local = True

    async def disconnect(self) -> None:
        if self._redis:
            try:
                await self._redis.aclose()
            except Exception:
                pass

    # ── Write ─────────────────────────────────────────────────────────────────

    async def add_transaction(
        self, tx: dict[str, Any], *, as_of: datetime | None = None
    ) -> None:
        ts = tx.get("timestamp")
        if isinstance(ts, datetime):
            score = ts.timestamp()
            ts_str = ts.isoformat()
        else:
            try:
                dt = datetime.fromisoformat(str(ts))
                score = dt.timestamp()
                ts_str = dt.isoformat()
            except Exception:
                score = time.time()
                ts_str = datetime.utcnow().isoformat()

        entry = {**tx, "timestamp": ts_str}

        # Kayıt HEM gönderen HEM alıcı anahtarına yazılır. Yalnızca gönderen
        # bazında indekslenirse get_window() gelen bacağı hiç göremez ve
        # station_score gibi giriş/çıkış eşleştiren özellikler her zaman 0 kalır.
        ibans = {
            str(tx.get("sender_iban", "")),
            str(tx.get("receiver_iban", "")),
        }
        ibans.discard("")

        if self._use_local:
            for iban in ibans:
                self._local[iban].append(entry)
                self._evict_local(iban, as_of=as_of)
            return

        payload = json.dumps(entry)
        reference = as_of or datetime.utcnow()
        cutoff = reference.timestamp() - WINDOW_TTL
        for iban in ibans:
            key = f"{KEY_PREFIX}{iban}"
            try:
                # member = JSON blob, score = epoch seconds
                await self._redis.zadd(key, {payload: score})
                # Expire whole key after window + 1h buffer
                await self._redis.expire(key, WINDOW_TTL + 3600)
                # Remove old entries outside window
                await self._redis.zremrangebyscore(key, "-inf", cutoff)
            except Exception as exc:
                logger.error("Redis write failed: %s — buffering locally.", exc)
                self._local[iban].append(entry)
                self._evict_local(iban, as_of=as_of)

    # ── Read ──────────────────────────────────────────────────────────────────

    async def get_window(
        self,
        account_id: str,
        hours: int = settings.SLIDING_WINDOW_HOURS,
        *,
        as_of: datetime | None = None,
    ) -> list[dict[str, Any]]:
        reference = as_of or datetime.utcnow()
        cutoff_score = reference.timestamp() - hours * 3600

        if self._use_local:
            cutoff_dt = reference - timedelta(hours=hours)
            return [
                e for e in self._local.get(account_id, [])
                if cutoff_dt <= self._parse_dt(e["timestamp"]) <= reference
            ]

        key = f"{KEY_PREFIX}{account_id}"
        try:
            members = await self._redis.zrangebyscore(
                key, cutoff_score, reference.timestamp()
            )
            results: list[dict] = []
            for m in members:
                try:
                    entry = json.loads(m)
                    entry["timestamp"] = datetime.fromisoformat(entry["timestamp"])
                    results.append(entry)
                except Exception:
                    continue
            return results
        except Exception as exc:
            logger.error("Redis read failed: %s", exc)
            cutoff_dt = reference - timedelta(hours=hours)
            return [
                e for e in self._local.get(account_id, [])
                if cutoff_dt <= self._parse_dt(e["timestamp"]) <= reference
            ]

    async def get_all_recent(
        self,
        hours: int = settings.SLIDING_WINDOW_HOURS,
        *,
        as_of: datetime | None = None,
    ) -> list[dict[str, Any]]:
        """
        All transactions across all accounts in the window — for graph rebuild.
        Kayıtlar iki anahtara birden yazıldığı için burada tekilleştirilir.
        """
        reference = as_of or datetime.utcnow()
        cutoff_score = reference.timestamp() - hours * 3600

        if self._use_local:
            cutoff_dt = reference - timedelta(hours=hours)
            return _dedupe([
                {**e, "timestamp": self._parse_dt(e["timestamp"])}
                for entries in self._local.values()
                for e in entries
                if cutoff_dt <= self._parse_dt(e["timestamp"]) <= reference
            ])

        try:
            keys = await self._redis.keys(f"{KEY_PREFIX}*")
            results: list[dict] = []
            for key in keys:
                members = await self._redis.zrangebyscore(
                    key, cutoff_score, reference.timestamp()
                )
                for m in members:
                    try:
                        entry = json.loads(m)
                        entry["timestamp"] = datetime.fromisoformat(entry["timestamp"])
                        results.append(entry)
                    except Exception:
                        continue
            return _dedupe(results)
        except Exception as exc:
            logger.error("Redis scan failed: %s", exc)
            return []

    # ── Cleanup ───────────────────────────────────────────────────────────────

    async def clear_accounts(self, account_ids: list[str] | tuple[str, ...]) -> None:
        """Clear only selected rolling-window keys for deterministic replays."""
        for account_id in account_ids:
            self._local.pop(account_id, None)
        if self._redis and not self._use_local:
            keys = [f"{KEY_PREFIX}{account_id}" for account_id in account_ids]
            if keys:
                await self._redis.delete(*keys)

    def _evict_local(self, iban: str, *, as_of: datetime | None = None) -> None:
        reference = as_of or datetime.utcnow()
        cutoff = reference - timedelta(hours=settings.SLIDING_WINDOW_HOURS + 1)
        # Temizleme bellek içindir: yalnız eskiler atılır. Üst sınır burada
        # olursa, sırası karışık gelen eski tarihli bir işlem daha yeni kayıtları
        # silerdi. Pencere sınırları okuma sırasında uygulanıyor.
        self._local[iban] = [
            e for e in self._local[iban]
            if self._parse_dt(e["timestamp"]) >= cutoff
        ]

    @staticmethod
    def _parse_dt(ts: Any) -> datetime:
        if isinstance(ts, datetime):
            return ts
        try:
            return datetime.fromisoformat(str(ts))
        except Exception:
            return datetime.utcnow()


def _dedupe(entries: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aynı işlem iki anahtara yazıldığı için graf kurulumunda tekilleştir."""
    seen: set[tuple] = set()
    unique: list[dict[str, Any]] = []
    for e in entries:
        key = (
            e.get("sender_iban"), e.get("receiver_iban"),
            e.get("amount"), str(e.get("timestamp")),
        )
        if key in seen:
            continue
        seen.add(key)
        unique.append(e)
    return unique


# Module singleton
sliding_window = SlidingWindowManager()
