"""Single-process authenticated user WebSocket connection manager."""

import asyncio
from collections import defaultdict
from uuid import UUID

from fastapi import WebSocket


class WebSocketManager:
    def __init__(self) -> None:
        self._connections: dict[UUID, set[WebSocket]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect(self, user_id: UUID, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections[user_id].add(websocket)

    async def disconnect(self, user_id: UUID, websocket: WebSocket) -> None:
        async with self._lock:
            connections = self._connections.get(user_id)
            if connections is None:
                return
            connections.discard(websocket)
            if not connections:
                self._connections.pop(user_id, None)

    async def has_connections(self, user_id: UUID) -> bool:
        async with self._lock:
            return bool(self._connections.get(user_id))

    async def send_user(self, user_id: UUID, event: dict) -> None:
        async with self._lock:
            sockets = tuple(self._connections.get(user_id, ()))
        for websocket in sockets:
            try:
                await websocket.send_json(event)
            except Exception:
                await self.disconnect(user_id, websocket)

    async def broadcast(self, event: dict) -> None:
        """Send lineup events to currently connected, ticket-authenticated users."""
        async with self._lock:
            sockets = tuple((user_id, websocket) for user_id, group in self._connections.items() for websocket in group)
        for user_id, websocket in sockets:
            try:
                await websocket.send_json(event)
            except Exception:
                await self.disconnect(user_id, websocket)


manager = WebSocketManager()
