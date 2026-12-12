"""Ephemeral GPS locations for the single-process Friends WebSocket."""
import asyncio
from datetime import datetime, timezone
from uuid import UUID

LOCATION_TTL_SECONDS = 90
MIN_UPDATE_INTERVAL_SECONDS = 2


class LiveLocationService:
    def __init__(self) -> None:
        self._locations: dict[UUID, dict] = {}
        self._sharing: set[UUID] = set()
        self._pending_expired: set[UUID] = set()
        self._lock = asyncio.Lock()

    async def update(self, user_id: UUID, latitude: float, longitude: float, accuracy: float) -> dict | None:
        now = datetime.now(timezone.utc)
        async with self._lock:
            if user_id not in self._sharing:
                return None
            previous = self._locations.get(user_id)
            if previous and (now - previous["_updated_at"]).total_seconds() < MIN_UPDATE_INTERVAL_SECONDS:
                return None
            data = {"user_id": str(user_id), "latitude": latitude, "longitude": longitude,
                    "accuracy": accuracy, "updated_at": now.isoformat(), "_updated_at": now}
            self._locations[user_id] = data
            self._pending_expired.discard(user_id)
            self._expire_locked(now)
            return self._public(data)

    async def remove(self, user_id: UUID) -> bool:
        async with self._lock:
            self._expire_locked(datetime.now(timezone.utc))
            self._sharing.discard(user_id)
            return self._locations.pop(user_id, None) is not None

    async def start(self, user_id: UUID) -> None:
        async with self._lock:
            self._sharing.add(user_id)

    async def is_sharing(self, user_id: UUID) -> bool:
        async with self._lock:
            return user_id in self._sharing

    async def snapshot(self, user_ids: set[UUID]) -> list[dict]:
        now = datetime.now(timezone.utc)
        async with self._lock:
            self._expire_locked(now)
            return [self._public(row) for uid, row in self._locations.items() if uid in user_ids]

    async def expire(self) -> list[UUID]:
        """Remove stale points once and return owners for offline notifications."""
        async with self._lock:
            self._expire_locked(datetime.now(timezone.utc))
            expired = list(self._pending_expired)
            self._pending_expired.clear()
            return expired

    async def has_location(self, user_id: UUID) -> bool:
        async with self._lock:
            self._expire_locked(datetime.now(timezone.utc))
            return user_id in self._locations

    def _expire_locked(self, now: datetime) -> list[UUID]:
        expired = [uid for uid, row in self._locations.items()
                   if (now - row["_updated_at"]).total_seconds() > LOCATION_TTL_SECONDS]
        for uid in expired:
            self._locations.pop(uid, None)
        self._pending_expired.update(expired)
        return expired

    @staticmethod
    def _public(row: dict) -> dict:
        return {key: value for key, value in row.items() if not key.startswith("_")}


live_locations = LiveLocationService()
