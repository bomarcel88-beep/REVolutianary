"""Recoverable in-process scheduler backed by MySQL notification state."""

import asyncio
import logging

from app.core.config import settings
from app.services.notification_service import process_due_notifications
from app.websockets.manager import manager

logger = logging.getLogger(__name__)


async def notification_scheduler_loop() -> None:
    """Poll durable due work; startup immediately retries work missed during downtime."""
    while True:
        try:
            outgoing = await asyncio.to_thread(process_due_notifications)
            for user_id, event in outgoing:
                try:
                    await manager.send_user(user_id, event)
                except Exception:
                    # The delivery record is committed. User can recover it through REST.
                    logger.warning("Notification WebSocket send failed; persisted delivery remains available")
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Notification scheduler cycle failed; the next cycle will retry")
        await asyncio.sleep(settings.notification_scheduler_interval_seconds)
