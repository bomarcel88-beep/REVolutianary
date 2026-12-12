"""Friend search, relationship requests, and ticket-authenticated realtime events."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import require_user
from app.models import Friendship, ParticipantProfile, User, UserRole, WebSocketTicket
from app.models.user import utc_now_naive
from app.schemas.features import FriendRequestOut, FriendSearchOut, WebSocketTicketOut
from app.services.friend_service import remove_friendship, request_friendship, transition_request
from app.websockets.manager import manager
from app.services.live_location_service import live_locations

router = APIRouter(tags=["friends"])
TICKET_TTL_SECONDS = 60


def _envelope(data):
    return {"success": True, "data": data, "meta": {}}


def _friend_ids(db: Session, user_id: UUID) -> set[UUID]:
    rows = db.scalars(select(Friendship).where(Friendship.status == "ACCEPTED",
        or_(Friendship.user_low_id == user_id, Friendship.user_high_id == user_id))).all()
    return {r.user_high_id if r.user_low_id == user_id else r.user_low_id for r in rows}


async def _location_recipients(db: Session, user_id: UUID) -> set[UUID]:
    return _friend_ids(db, user_id)


async def _send_location_event(db: Session, sender_id: UUID, kind: str, data: dict) -> None:
    for recipient_id in await _location_recipients(db, sender_id):
        await manager.send_user(recipient_id, {"type": kind, "data": data})


def _offline_location(user_id: UUID) -> dict:
    return {"user_id": str(user_id), "updated_at": datetime.now(timezone.utc).isoformat()}


@router.get("/friends/locations")
async def friends_locations(user: User = Depends(require_user), db: Session = Depends(get_db)):
    ids = _friend_ids(db, user.id)
    rows = await live_locations.snapshot(ids)
    if not rows:
        return _envelope({"items": []})
    ids_by_string = {str(uid): uid for uid in ids}
    profiles = {p.user_id: p for p in db.scalars(select(ParticipantProfile).where(
        ParticipantProfile.user_id.in_(ids_by_string.values()))).all()}
    items = []
    for row in rows:
        uid = ids_by_string.get(row["user_id"])
        profile = profiles.get(uid)
        items.append({**row, "username": profile.username if profile else None,
                      "display_name": (profile.full_name or profile.username) if profile else None})
    return _envelope({"items": items})


def _page(db: Session, query, page: int, limit: int, serializer):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.offset((page - 1) * limit).limit(limit)).all()
    return _envelope({"items": [serializer(row) for row in rows], "total": total,
                      "page": page, "limit": limit, "total_pages": (total + limit - 1) // limit})


def _participant(db: Session, user_id: UUID) -> dict:
    profile = db.get(ParticipantProfile, user_id)
    return FriendSearchOut(id=user_id, username=profile.username if profile else None,
                           display_name=(profile.full_name or profile.username) if profile else None).model_dump(mode="json")


def _request_data(db: Session, row: Friendship, viewer_id: UUID) -> dict:
    other_id = row.recipient_id if row.requester_id == viewer_id else row.requester_id
    created_at = row.created_at.replace(tzinfo=timezone.utc) if row.created_at.tzinfo is None else row.created_at
    updated_at = row.updated_at.replace(tzinfo=timezone.utc) if row.updated_at.tzinfo is None else row.updated_at
    return FriendRequestOut(id=row.id, status=row.status, requester_id=row.requester_id,
                            recipient_id=row.recipient_id, created_at=created_at,
                            updated_at=updated_at, participant=_participant(db, other_id)).model_dump(mode="json")


async def _emit(event_type: str, row: Friendship, target_id: UUID) -> None:
    await manager.send_user(target_id, {"type": event_type, "data": {
        "request_id": str(row.id), "requester_id": str(row.requester_id),
        "recipient_id": str(row.recipient_id), "status": row.status,
        "updated_at": row.updated_at.replace(tzinfo=timezone.utc).isoformat(),
    }})


@router.get("/friends/search")
def search_users(q: str = Query(min_length=2, max_length=80), page: int = Query(1, ge=1),
                 limit: int = Query(20, ge=1, le=100), user: User = Depends(require_user),
                 db: Session = Depends(get_db)):
    pattern = f"%{q.strip()}%"
    query = select(User, ParticipantProfile).outerjoin(
        ParticipantProfile, ParticipantProfile.user_id == User.id
    ).where(User.role == UserRole.USER, User.is_active.is_(True), User.id != user.id,
            or_(ParticipantProfile.username.ilike(pattern), ParticipantProfile.full_name.ilike(pattern)))
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.execute(query.order_by(ParticipantProfile.username, User.id).offset((page-1)*limit).limit(limit)).all()
    items = [FriendSearchOut(id=person.id, username=profile.username if profile else None,
                             display_name=(profile.full_name or profile.username) if profile else None).model_dump(mode="json")
             for person, profile in rows]
    return _envelope({"items": items, "total": total, "page": page, "limit": limit,
                      "total_pages": (total + limit - 1) // limit})


@router.post("/friends/requests/{user_id}", status_code=status.HTTP_201_CREATED)
async def send_request(user_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = request_friendship(db, user, user_id)
    await _emit("friends.request_received", row, row.recipient_id)
    return _envelope(_request_data(db, row, user.id))


@router.get("/friends/requests/incoming")
def incoming(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
             user: User = Depends(require_user), db: Session = Depends(get_db)):
    query = select(Friendship).where(Friendship.recipient_id == user.id, Friendship.status == "PENDING").order_by(Friendship.created_at.desc())
    return _page(db, query, page, limit, lambda row: _request_data(db, row, user.id))


@router.get("/friends/requests/outgoing")
def outgoing(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
             user: User = Depends(require_user), db: Session = Depends(get_db)):
    query = select(Friendship).where(Friendship.requester_id == user.id, Friendship.status == "PENDING").order_by(Friendship.created_at.desc())
    return _page(db, query, page, limit, lambda row: _request_data(db, row, user.id))


async def _finish_request(request_id: UUID, action: str, event_type: str, user: User, db: Session):
    row = transition_request(db, user.id, request_id, action)
    other_id = row.requester_id if user.id == row.recipient_id else row.recipient_id
    await _emit(event_type, row, other_id)
    return _envelope(_request_data(db, row, user.id))


@router.post("/friends/requests/{request_id}/accept")
async def accept_request(request_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    return await _finish_request(request_id, "ACCEPTED", "friends.request_accepted", user, db)


@router.post("/friends/requests/{request_id}/reject")
async def reject_request(request_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    return await _finish_request(request_id, "REJECTED", "friends.request_rejected", user, db)


@router.delete("/friends/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_request(request_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = transition_request(db, user.id, request_id, "CANCELLED")
    other_id = row.requester_id if user.id == row.recipient_id else row.recipient_id
    await _emit("friends.request_cancelled", row, other_id)
    return Response(status_code=204)


@router.get("/friends")
def list_friends(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                 user: User = Depends(require_user), db: Session = Depends(get_db)):
    query = select(Friendship).where(Friendship.status == "ACCEPTED",
                                     or_(Friendship.user_low_id == user.id, Friendship.user_high_id == user.id)).order_by(Friendship.updated_at.desc())
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.offset((page-1)*limit).limit(limit)).all()
    items = [_participant(db, row.user_high_id if row.user_low_id == user.id else row.user_low_id) for row in rows]
    return _envelope({"items": items, "total": total, "page": page, "limit": limit,
                      "total_pages": (total + limit - 1) // limit})


@router.delete("/friends/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_friend(user_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    remove_friendship(db, user.id, user_id)
    removed_at = datetime.now(timezone.utc).isoformat()
    await manager.send_user(user_id, {"type": "friends.friend_removed", "data": {"user_id": str(user.id), "updated_at": removed_at}})
    await manager.send_user(user.id, {"type": "friends.friend_removed", "data": {"user_id": str(user_id), "updated_at": removed_at}})
    return Response(status_code=204)


@router.post("/friends/ws-ticket", response_model=WebSocketTicketOut)
def issue_ws_ticket(user: User = Depends(require_user), db: Session = Depends(get_db)):
    token = secrets.token_urlsafe(32)
    row = WebSocketTicket(user_id=user.id, token_hash=hashlib.sha256(token.encode()).hexdigest(),
                          expires_at=utc_now_naive() + timedelta(seconds=TICKET_TTL_SECONDS))
    db.add(row)
    db.commit()
    return WebSocketTicketOut(ticket=token, expires_in=TICKET_TTL_SECONDS)


def _consume_ticket(token: str, db: Session) -> UUID | None:
    digest = hashlib.sha256(token.encode()).hexdigest()
    now = utc_now_naive()
    row = db.scalar(select(WebSocketTicket).where(WebSocketTicket.token_hash == digest).with_for_update())
    if row is None or row.consumed_at is not None or row.expires_at <= now:
        return None
    account = db.get(User, row.user_id)
    if account is None or not account.is_active or account.role is not UserRole.USER:
        row.consumed_at = now
        db.commit()
        return None
    row.consumed_at = now
    db.commit()
    return row.user_id


@router.websocket("/friends/ws")
async def friend_events(websocket: WebSocket, ticket: str = Query(min_length=20, max_length=200),
                        db: Session = Depends(get_db)):
    # Browser WebSocket handshakes do not pass through HTTP CORS checks.
    origin = websocket.headers.get("origin")
    same_origin = str(websocket.base_url).rstrip("/")
    if origin and origin != same_origin and origin not in settings.cors_origins:
        await websocket.close(code=1008, reason="Origin not allowed")
        return
    user_id = _consume_ticket(ticket, db)
    if user_id is None:
        await websocket.close(code=1008, reason="Invalid or expired WebSocket ticket")
        return
    await manager.connect(user_id, websocket)
    try:
        while True:
            message = await websocket.receive_json()
            if isinstance(message, dict) and message.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
            elif isinstance(message, dict) and message.get("type") == "friends.locations.request":
                ids = _friend_ids(db, user_id)
                rows = await live_locations.snapshot(ids)
                profiles = {p.user_id: p for p in db.scalars(select(ParticipantProfile).where(ParticipantProfile.user_id.in_(ids))).all()} if ids else {}
                friends_by_id = {str(uid): uid for uid in ids}
                items = [{**row, "username": profiles.get(friends_by_id.get(row["user_id"])).username if profiles.get(friends_by_id.get(row["user_id"])) else None,
                          "display_name": ((profiles.get(friends_by_id.get(row["user_id"])).full_name or profiles.get(friends_by_id.get(row["user_id"])).username) if profiles.get(friends_by_id.get(row["user_id"])) else None)} for row in rows]
                await websocket.send_json({"type": "friends.locations.snapshot", "data": {"items": items}})
            elif isinstance(message, dict) and message.get("type") == "location.update":
                try:
                    latitude, longitude = float(message["latitude"]), float(message["longitude"])
                    accuracy = float(message.get("accuracy", 0))
                except (KeyError, TypeError, ValueError):
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": False, "error": "Invalid coordinates"}})
                    continue
                if not (-90 <= latitude <= 90 and -180 <= longitude <= 180 and 0 <= accuracy <= 10000):
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": False, "error": "Invalid coordinates"}})
                    continue
                row = await live_locations.update(user_id, latitude, longitude, accuracy)
                if row:
                    await _send_location_event(db, user_id, "friend.location.update", row)
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": True, "updated_at": row["updated_at"]}})
                elif not await live_locations.is_sharing(user_id):
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": False, "error": "Sharing has not been enabled"}})
            elif isinstance(message, dict) and message.get("type") in {"location.share.start", "location.share.stop"}:
                if message["type"] == "location.share.stop":
                    removed = await live_locations.remove(user_id)
                    if removed:
                        await _send_location_event(db, user_id, "friend.location.offline", _offline_location(user_id))
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": False}})
                else:
                    await live_locations.start(user_id)
                    await websocket.send_json({"type": "location.share.status", "data": {"sharing": True}})
            else:
                await websocket.close(code=1008, reason="Client messages are not supported")
                break
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(user_id, websocket)
        if not await manager.has_connections(user_id) and await live_locations.remove(user_id):
            await _send_location_event(db, user_id, "friend.location.offline", _offline_location(user_id))
