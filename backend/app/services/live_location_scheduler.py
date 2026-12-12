"""Expire ephemeral GPS points and notify currently authorized friends."""
import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy import or_, select

from app.core.database import SessionLocal
from app.models import Friendship
from app.services.live_location_service import live_locations
from app.websockets.manager import manager
from uuid import UUID

logger = logging.getLogger(__name__)
SWEEP_INTERVAL_SECONDS = 5


async def notify_expired_locations(expired: list[UUID], db) -> None:
    for owner_id in expired:
        if await live_locations.has_location(owner_id):
            continue
        friend_rows = db.scalars(select(Friendship).where(
            Friendship.status == "ACCEPTED",
            or_(Friendship.user_low_id == owner_id, Friendship.user_high_id == owner_id),
        )).all()
        for relation in friend_rows:
            recipient_id = relation.user_high_id if relation.user_low_id == owner_id else relation.user_low_id
            await manager.send_user(recipient_id, {
                "type": "friend.location.offline",
                "data": {"user_id": str(owner_id), "updated_at": datetime.now(timezone.utc).isoformat()},
            })


async def live_location_expiration_loop() -> None:
    while True:
        try:
            expired = await live_locations.expire()
            if expired:
                with SessionLocal() as db:
                    await notify_expired_locations(expired, db)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Live GPS expiration sweep failed")
        await asyncio.sleep(SWEEP_INTERVAL_SECONDS)
