"""Announcement management and persistent user notification API."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import JSON, String, and_, cast, func, literal, or_, select, union_all, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_admin, require_user
from app.models import (
    Announcement, AnnouncementRead, AnnouncementRecipient, Notification,
    ParticipantProfile, User, UserNotification,
)
from app.models.user import utc_now_naive
from app.schemas.features import AnnouncementCreate, AnnouncementPatch
from app.schemas.notifications import NotificationPreferencesPatch
from app.services.notification_service import (
    announcement_event,
    announcement_payload,
    get_notification_preferences,
    iso_utc,
    prepare_announcement_delivery,
    replace_announcement_audience,
    set_notification_preferences,
)
from app.websockets.manager import manager

logger = logging.getLogger(__name__)
router = APIRouter(tags=["announcements and notifications"])


def _envelope(data: Any) -> dict:
    return {"success": True, "data": data, "meta": {}}


def _timestamp(value: datetime | None) -> str | None:
    return iso_utc(value)


def _announcement(row: Announcement, target_user_ids: list[UUID] | None = None) -> dict:
    result = {
        **(row.extra_data or {}),
        "id": str(row.id),
        "title": row.title,
        "message": row.message,
        "type": row.announcement_type,
        "priority": row.priority,
        "status": row.status,
        "publish_at": _timestamp(row.publish_at),
        "published_at": _timestamp(row.published_at),
        "expires_at": _timestamp(row.expires_at),
        "created_by": str(row.created_by) if row.created_by else None,
        "target": {"scope": row.target_scope},
        "created_at": _timestamp(row.created_at),
        "updated_at": _timestamp(row.updated_at),
    }
    if row.target_scope == "SELECTED" and target_user_ids is not None:
        result["target_user_ids"] = [str(user_id) for user_id in target_user_ids]
    return result


def _page(items: list[dict], total: int, page: int, limit: int) -> dict:
    return _envelope({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "total_pages": (total + limit - 1) // limit,
    })


def _visible_announcement_filter(now: datetime):
    return (
        Announcement.status == "PUBLISHED",
        or_(Announcement.publish_at.is_(None), Announcement.publish_at <= now),
        or_(Announcement.expires_at.is_(None), Announcement.expires_at > now),
    )


def _recipient_ids(db: Session, announcement_id: UUID) -> list[UUID]:
    return list(db.scalars(select(AnnouncementRecipient.user_id).where(
        AnnouncementRecipient.announcement_id == announcement_id,
        AnnouncementRecipient.delivered_at.is_not(None),
    )).all())


async def _emit_user_events(user_ids: list[UUID], event: dict) -> None:
    for user_id in user_ids:
        try:
            await manager.send_user(user_id, event)
        except Exception:
            # Persistence already committed; reconnecting clients recover through REST.
            logger.warning("Notification WebSocket delivery failed for an announcement recipient")


def _target_ids(db: Session, announcement_id: UUID) -> list[UUID]:
    return list(db.scalars(select(AnnouncementRecipient.user_id).where(
        AnnouncementRecipient.announcement_id == announcement_id,
    ).order_by(AnnouncementRecipient.user_id)).all())


def _user_feed_statement(user_id: UUID, *, history: bool, unread_only: bool, now: datetime):
    announcement_read_join = and_(
        AnnouncementRead.announcement_id == Announcement.id,
        AnnouncementRead.user_id == user_id,
    )
    announcement_query = select(
        Announcement.id.label("id"),
        literal("ANNOUNCEMENT", type_=String()).label("kind"),
        Announcement.title.label("title"),
        Announcement.message.label("message"),
        Announcement.announcement_type.label("type"),
        Announcement.priority.label("priority"),
        Announcement.status.label("status"),
        func.coalesce(Announcement.published_at, Announcement.publish_at).label("publish_at"),
        Announcement.expires_at.label("expires_at"),
        Announcement.created_at.label("created_at"),
        AnnouncementRead.id.is_not(None).label("is_read"),
        cast(literal(None), JSON).label("payload"),
        Announcement.target_scope.label("target_scope"),
    ).join(
        AnnouncementRecipient,
        and_(
            AnnouncementRecipient.announcement_id == Announcement.id,
            AnnouncementRecipient.user_id == user_id,
            AnnouncementRecipient.delivered_at.is_not(None),
        ),
    ).outerjoin(AnnouncementRead, announcement_read_join)

    notification_query = select(
        Notification.id.label("id"),
        Notification.notification_type.label("kind"),
        Notification.title.label("title"),
        Notification.message.label("message"),
        Notification.notification_type.label("type"),
        Notification.priority.label("priority"),
        literal("DELIVERED", type_=String()).label("status"),
        Notification.created_at.label("publish_at"),
        Notification.expires_at.label("expires_at"),
        UserNotification.created_at.label("created_at"),
        UserNotification.read_at.is_not(None).label("is_read"),
        Notification.payload.label("payload"),
        literal("USER", type_=String()).label("target_scope"),
    ).join(
        UserNotification,
        and_(
            UserNotification.notification_id == Notification.id,
            UserNotification.user_id == user_id,
        ),
    )

    if not history:
        announcement_query = announcement_query.where(*_visible_announcement_filter(now))
        notification_query = notification_query.where(
            or_(Notification.expires_at.is_(None), Notification.expires_at > now)
        )
    if unread_only:
        announcement_query = announcement_query.where(AnnouncementRead.id.is_(None))
        notification_query = notification_query.where(UserNotification.read_at.is_(None))
    return union_all(announcement_query, notification_query).subquery()


def _feed_item(row) -> dict:
    item = {
        "id": str(row.id),
        "kind": row.kind,
        "title": row.title,
        "message": row.message,
        "type": row.type,
        "priority": row.priority,
        "status": row.status,
        "publish_at": _timestamp(row.publish_at or row.created_at),
        "expires_at": _timestamp(row.expires_at),
        "created_at": _timestamp(row.created_at),
        "is_read": bool(row.is_read),
        "target": {"scope": row.target_scope},
    }
    if row.payload is not None:
        item["payload"] = row.payload
    return item


def _list_user_feed(
    db: Session,
    user: User,
    *,
    page: int,
    limit: int,
    history: bool = False,
    unread_only: bool = False,
) -> dict:
    combined = _user_feed_statement(user.id, history=history, unread_only=unread_only, now=utc_now_naive())
    total = db.scalar(select(func.count()).select_from(combined)) or 0
    rows = db.execute(
        select(combined)
        .order_by(combined.c.created_at.desc(), combined.c.id)
        .offset((page - 1) * limit)
        .limit(limit)
    ).all()
    return _page([_feed_item(row) for row in rows], total, page, limit)


@router.get("/notifications")
def public_announcements(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    now = utc_now_naive()
    query = select(Announcement).where(
        *_visible_announcement_filter(now),
        Announcement.target_scope == "ALL",
    )
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.order_by(
        Announcement.priority.desc(), Announcement.publish_at.desc(), Announcement.created_at.desc()
    ).offset((page - 1) * limit).limit(limit)).all()
    return _page([_announcement(row) for row in rows], total, page, limit)


@router.get("/notifications/me")
def my_notifications(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    return _list_user_feed(db, user, page=page, limit=limit)


@router.get("/notifications/me/unread")
def my_unread_notifications(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    return _list_user_feed(db, user, page=page, limit=limit, unread_only=True)


@router.get("/notifications/me/history")
def my_notification_history(
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    return _list_user_feed(db, user, page=page, limit=limit, history=True)


@router.get("/notifications/preferences")
def read_notification_preferences(user: User = Depends(require_user), db: Session = Depends(get_db)):
    return _envelope(get_notification_preferences(db.get(ParticipantProfile, user.id)))


@router.patch("/notifications/preferences")
def update_notification_preferences(
    payload: NotificationPreferencesPatch,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    values = payload.model_dump(exclude_unset=True)
    preferences = set_notification_preferences(db, user, values)
    return _envelope(preferences)


@router.get("/notifications/{notification_id}")
def get_public_announcement(notification_id: UUID, db: Session = Depends(get_db)):
    now = utc_now_naive()
    row = db.scalar(select(Announcement).where(
        Announcement.id == notification_id,
        Announcement.target_scope == "ALL",
        *_visible_announcement_filter(now),
    ))
    if row is None:
        raise HTTPException(404, "Notification not found")
    return _envelope(_announcement(row))


@router.patch("/notifications/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_notification_read(
    notification_id: UUID,
    user: User = Depends(require_user),
    db: Session = Depends(get_db),
):
    now = utc_now_naive()
    announcement = db.scalar(select(Announcement).where(Announcement.id == notification_id).with_for_update())
    event_type: str
    if announcement is not None:
        recipient = db.get(AnnouncementRecipient, (notification_id, user.id))
        if recipient is None or recipient.delivered_at is None:
            raise HTTPException(404, "Notification not found")
        existing = db.scalar(select(AnnouncementRead).where(
            AnnouncementRead.announcement_id == notification_id,
            AnnouncementRead.user_id == user.id,
        ))
        if existing is None:
            db.add(AnnouncementRead(announcement_id=notification_id, user_id=user.id, read_at=now))
        event_type = "ANNOUNCEMENT"
    else:
        receipt = db.scalar(select(UserNotification).where(
            UserNotification.notification_id == notification_id,
            UserNotification.user_id == user.id,
        ).with_for_update())
        if receipt is None:
            raise HTTPException(404, "Notification not found")
        if receipt.read_at is None:
            receipt.read_at = now
        event_type = "AUTOMATED"
    db.commit()
    try:
        await manager.send_user(user.id, {
            "type": "notification.read",
            "data": {"notification_id": str(notification_id), "kind": event_type, "read_at": iso_utc(now)},
        })
    except Exception:
        logger.warning("Notification read event could not be sent over WebSocket")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/notifications/read-all", status_code=status.HTTP_204_NO_CONTENT)
async def mark_all_notifications_read(user: User = Depends(require_user), db: Session = Depends(get_db)):
    now = utc_now_naive()
    existing_reads = set(db.scalars(select(AnnouncementRead.announcement_id).where(
        AnnouncementRead.user_id == user.id,
    )).all())
    delivered = db.scalars(select(AnnouncementRecipient.announcement_id).where(
        AnnouncementRecipient.user_id == user.id,
        AnnouncementRecipient.delivered_at.is_not(None),
    )).all()
    for announcement_id in delivered:
        if announcement_id not in existing_reads:
            db.add(AnnouncementRead(announcement_id=announcement_id, user_id=user.id, read_at=now))
    db.execute(update(UserNotification).where(
        UserNotification.user_id == user.id,
        UserNotification.read_at.is_(None),
    ).values(read_at=now))
    db.commit()
    try:
        await manager.send_user(user.id, {"type": "notification.read", "data": {"all": True, "read_at": iso_utc(now)}})
    except Exception:
        logger.warning("Read-all event could not be sent over WebSocket")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/admin/notifications")
def admin_notifications(
    page: int = Query(1, ge=1),
    limit: int = Query(100, ge=1, le=100),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = select(Announcement).order_by(Announcement.created_at.desc(), Announcement.id)
    total = db.scalar(select(func.count()).select_from(select(Announcement).subquery())) or 0
    rows = db.scalars(query.offset((page - 1) * limit).limit(limit)).all()
    items = []
    for row in rows:
        targets = _target_ids(db, row.id) if row.target_scope == "SELECTED" else None
        items.append(_announcement(row, targets))
    return _page(items, total, page, limit)


def _apply_creation_status(row: Announcement, payload: AnnouncementCreate, now: datetime) -> None:
    row.status = payload.status
    row.publish_at = payload.publish_at.replace(tzinfo=None) if payload.publish_at else None
    if row.status == "PUBLISHED" and row.publish_at is not None and row.publish_at > now:
        row.status = "SCHEDULED"
    elif row.status == "PUBLISHED" and row.publish_at is None:
        row.publish_at = now
    if row.status == "PUBLISHED":
        row.publish_at = now


@router.post("/admin/notifications", status_code=status.HTTP_201_CREATED)
async def create_announcement(
    payload: AnnouncementCreate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    now = utc_now_naive()
    row = Announcement(
        title=payload.title,
        message=payload.message,
        announcement_type=payload.type,
        priority=payload.priority,
        status="DRAFT",
        publish_at=None,
        expires_at=payload.expires_at.replace(tzinfo=None) if payload.expires_at else None,
        created_by=admin.id,
    )
    db.add(row)
    try:
        db.flush()
        replace_announcement_audience(db, row, payload.target_user_ids)
        db.flush()
        _apply_creation_status(row, payload, now)
        if row.status == "PUBLISHED" and row.expires_at is not None and row.expires_at <= now:
            raise HTTPException(422, "expires_at must be in the future when publishing immediately")
        extra = {key: value for key, value in (payload.model_extra or {}).items() if key != "target_user_ids"}
        row.extra_data = extra or None
        recipients = prepare_announcement_delivery(db, row, now) if row.status == "PUBLISHED" else []
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise HTTPException(422, str(exc)) from exc
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    if recipients:
        await _emit_user_events(recipients, announcement_event(row))
    return _envelope(_announcement(row, _target_ids(db, row.id) if row.target_scope == "SELECTED" else None))


@router.patch("/admin/notifications/{notification_id}")
async def update_announcement(
    notification_id: UUID,
    payload: AnnouncementPatch,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(Announcement).where(Announcement.id == notification_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Announcement not found")
    was_published = row.status == "PUBLISHED"
    old_status = row.status
    values = payload.model_dump(exclude_unset=True)
    target_user_ids = values.pop("target_user_ids", None) if "target_user_ids" in values else ...
    if target_user_ids is not ...:
        try:
            replace_announcement_audience(db, row, target_user_ids)
            db.flush()
        except ValueError as exc:
            db.rollback()
            code = 409 if row.status in {"PUBLISHED", "ARCHIVED"} else 422
            raise HTTPException(code, str(exc)) from exc
    for key in ("publish_at", "expires_at"):
        if key in values and values[key] is not None:
            values[key] = values[key].replace(tzinfo=None)
    if "type" in values:
        values["announcement_type"] = values.pop("type")
    for key, value in values.items():
        setattr(row, key, value)

    now = utc_now_naive()
    if row.status == "PUBLISHED" and row.publish_at is not None and row.publish_at > now:
        row.status = "SCHEDULED"
    elif row.status == "PUBLISHED" and row.publish_at is None:
        row.publish_at = now
    if row.status == "SCHEDULED" and row.publish_at is None:
        db.rollback()
        raise HTTPException(422, "publish_at is required for a scheduled announcement")
    if row.status == "SCHEDULED" and row.expires_at is not None and row.expires_at <= row.publish_at:
        db.rollback()
        raise HTTPException(422, "expires_at must be later than publish_at")
    if row.status == "PUBLISHED" and not was_published and row.expires_at is not None and row.expires_at <= now:
        db.rollback()
        raise HTTPException(422, "expires_at must be in the future when publishing")
    if row.status == "PUBLISHED" and not was_published:
        row.published_at = now
    elif row.status == "SCHEDULED" and old_status != "SCHEDULED":
        row.published_at = None
    extras = payload.model_extra or {}
    if extras:
        row.extra_data = {**(row.extra_data or {}), **extras}

    event: dict | None = None
    recipients: list[UUID] = []
    if was_published and row.status != "PUBLISHED":
        recipients = _recipient_ids(db, row.id)
        event = announcement_event(row, "announcement.deactivated")
    elif row.status == "PUBLISHED" and not was_published:
        recipients = prepare_announcement_delivery(db, row, now)
        event = announcement_event(row)
    elif row.status == "ARCHIVED" and old_status != "ARCHIVED":
        recipients = _recipient_ids(db, row.id)
        event = announcement_event(row, "announcement.deactivated")
    elif was_published and row.expires_at is not None and row.expires_at <= now:
        recipients = _recipient_ids(db, row.id)
        event = announcement_event(row, "announcement.deactivated")
    elif row.status == "PUBLISHED" and was_published:
        recipients = _recipient_ids(db, row.id)
        event = announcement_event(row, "announcement.updated")

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Announcement update conflicted with another request")
    db.refresh(row)
    if recipients and event:
        await _emit_user_events(recipients, event)
    return _envelope(_announcement(row, _target_ids(db, row.id) if row.target_scope == "SELECTED" else None))


@router.post("/admin/notifications/{notification_id}/publish")
async def publish_announcement(
    notification_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(Announcement).where(Announcement.id == notification_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Announcement not found")
    now = utc_now_naive()
    if row.expires_at is not None and row.expires_at <= now:
        raise HTTPException(409, "An expired announcement cannot be published")
    recipients = prepare_announcement_delivery(db, row, now)
    row.publish_at = now
    row.published_at = now
    db.commit()
    db.refresh(row)
    if recipients:
        await _emit_user_events(recipients, announcement_event(row))
    return _envelope(_announcement(row, _target_ids(db, row.id) if row.target_scope == "SELECTED" else None))


@router.post("/admin/notifications/{notification_id}/schedule")
def schedule_announcement(
    notification_id: UUID,
    payload: AnnouncementPatch,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if payload.publish_at is None:
        raise HTTPException(422, "publish_at is required to schedule an announcement")
    row = db.scalar(select(Announcement).where(Announcement.id == notification_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Announcement not found")
    publish_at = payload.publish_at.replace(tzinfo=None)
    if row.expires_at is not None and row.expires_at <= publish_at:
        raise HTTPException(422, "expires_at must be later than publish_at")
    row.publish_at = publish_at
    row.published_at = None
    row.status = "SCHEDULED"
    db.commit()
    db.refresh(row)
    return _envelope(_announcement(row, _target_ids(db, row.id) if row.target_scope == "SELECTED" else None))


@router.delete("/admin/notifications/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_announcement(
    notification_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.scalar(select(Announcement).where(Announcement.id == notification_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Announcement not found")
    recipients = _recipient_ids(db, row.id)
    was_active = row.status != "ARCHIVED"
    row.status = "ARCHIVED"
    db.commit()
    if was_active and recipients:
        await _emit_user_events(recipients, announcement_event(row, "announcement.deactivated"))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/admin/notifications/{notification_id}/stats")
def announcement_stats(
    notification_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.get(Announcement, notification_id)
    if row is None:
        raise HTTPException(404, "Announcement not found")
    delivered = db.scalar(select(func.count()).select_from(AnnouncementRecipient).where(
        AnnouncementRecipient.announcement_id == notification_id,
        AnnouncementRecipient.delivered_at.is_not(None),
    )) or 0
    read = db.scalar(select(func.count()).select_from(AnnouncementRead).join(
        AnnouncementRecipient,
        and_(
            AnnouncementRecipient.announcement_id == AnnouncementRead.announcement_id,
            AnnouncementRecipient.user_id == AnnouncementRead.user_id,
            AnnouncementRecipient.delivered_at.is_not(None),
        ),
    ).where(AnnouncementRead.announcement_id == notification_id)) or 0
    return _envelope({"announcement_id": str(row.id), "target": {"scope": row.target_scope}, "delivered": delivered, "read": read})
