"""Persistent announcement fan-out and idempotent smart notification dispatch."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Callable
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import and_, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.database import SessionLocal
from app.models import (
    Announcement, AnnouncementRecipient, Artist, FavoriteArtist, Festival,
    Location, LocationCategory, Notification, ParticipantProfile, Performance,
    User, UserNotification, UserRole,
)
from app.models.user import utc_now_naive

DEFAULT_NOTIFICATION_PREFERENCES = {
    "announcements": True,
    "artist_performance": True,
    "main_stage": True,
    "artist_reminder_minutes": 30,
}
MAX_ARTIST_REMINDER_MINUTES = 120
SCHEDULER_BATCH_SIZE = 500


def as_utc_naive(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    aware = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    return aware.isoformat().replace("+00:00", "Z")


def announcement_payload(row: Announcement) -> dict:
    return {
        "announcement_id": str(row.id),
        "title": row.title,
        "message": row.message,
        "type": row.announcement_type,
        "priority": row.priority,
        "published_at": iso_utc(row.published_at or row.publish_at or row.created_at),
        "expires_at": iso_utc(row.expires_at),
        "target": {"scope": row.target_scope},
    }


def validate_audience(db: Session, user_ids: list[UUID]) -> None:
    if not user_ids:
        raise ValueError("A selected audience must contain at least one user")
    found = set(db.scalars(
        select(User.id).where(User.id.in_(user_ids), User.role == UserRole.USER, User.is_active.is_(True))
    ).all())
    if found != set(user_ids):
        raise ValueError("target_user_ids must reference active USER accounts")


def replace_announcement_audience(db: Session, row: Announcement, user_ids: list[UUID] | None) -> None:
    has_delivery = db.scalar(select(AnnouncementRecipient.announcement_id).where(
        AnnouncementRecipient.announcement_id == row.id,
        AnnouncementRecipient.delivered_at.is_not(None),
    ).limit(1)) is not None
    if row.status in {"PUBLISHED", "ARCHIVED"} or has_delivery:
        raise ValueError("The audience cannot be changed after an announcement has been delivered")
    if user_ids is None:
        row.target_scope = "ALL"
        targets = db.scalars(select(AnnouncementRecipient).where(
            AnnouncementRecipient.announcement_id == row.id,
            AnnouncementRecipient.delivered_at.is_(None),
        )).all()
        for target in targets:
            db.delete(target)
        return

    validate_audience(db, user_ids)
    row.target_scope = "SELECTED"
    keep = set(user_ids)
    existing = db.scalars(select(AnnouncementRecipient).where(
        AnnouncementRecipient.announcement_id == row.id,
    )).all()
    by_user = {target.user_id: target for target in existing}
    for target in existing:
        if target.delivered_at is None and target.user_id not in keep:
            db.delete(target)
    for user_id in user_ids:
        if user_id not in by_user:
            db.add(AnnouncementRecipient(announcement_id=row.id, user_id=user_id))


def _active_audience_ids(db: Session, row: Announcement) -> list[UUID]:
    if row.target_scope == "ALL":
        return list(db.scalars(select(User.id).where(
            User.role == UserRole.USER,
            User.is_active.is_(True),
        ).order_by(User.id)).all())
    return list(db.scalars(
        select(AnnouncementRecipient.user_id)
        .join(User, User.id == AnnouncementRecipient.user_id)
        .where(
            AnnouncementRecipient.announcement_id == row.id,
            AnnouncementRecipient.delivered_at.is_(None),
            User.role == UserRole.USER,
            User.is_active.is_(True),
        )
        .order_by(AnnouncementRecipient.user_id)
    ).all())


def prepare_announcement_delivery(db: Session, row: Announcement, now: datetime) -> list[UUID]:
    """Set publication state and persist each new recipient before returning event targets."""
    now = as_utc_naive(now)
    user_ids = _active_audience_ids(db, row)
    if user_ids:
        existing_rows = db.scalars(select(AnnouncementRecipient).where(
            AnnouncementRecipient.announcement_id == row.id,
            AnnouncementRecipient.user_id.in_(user_ids),
        )).all()
        existing = {recipient.user_id: recipient for recipient in existing_rows}
        preference_rows = db.execute(select(User.id, ParticipantProfile.preferences)
            .outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id)
            .where(User.id.in_(user_ids))).all()
        should_deliver = {
            user_id for user_id, raw in preference_rows
            if _notification_preferences(raw)["announcements"]
        }
    else:
        existing = {}
        should_deliver = set()

    newly_delivered: list[UUID] = []
    for user_id in user_ids:
        recipient = existing.get(user_id)
        if recipient is None:
            recipient = AnnouncementRecipient(
                announcement_id=row.id,
                user_id=user_id,
                created_at=now,
            )
            db.add(recipient)
        if recipient.delivered_at is None and user_id in should_deliver:
            recipient.delivered_at = now
            newly_delivered.append(user_id)
    row.status = "PUBLISHED"
    row.publish_at = row.publish_at or now
    row.published_at = row.published_at or now
    db.flush()
    return newly_delivered


def announcement_event(row: Announcement, event_type: str = "announcement.published") -> dict:
    return {"type": event_type, "data": announcement_payload(row)}


def _notification_preferences(raw: dict | None) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    stored = raw.get("notifications", {})
    stored = stored if isinstance(stored, dict) else {}
    values = {**DEFAULT_NOTIFICATION_PREFERENCES, **stored}
    for key in ("announcements", "artist_performance", "main_stage"):
        if not isinstance(values[key], bool):
            values[key] = DEFAULT_NOTIFICATION_PREFERENCES[key]
    try:
        values["artist_reminder_minutes"] = max(
            5, min(MAX_ARTIST_REMINDER_MINUTES, int(values["artist_reminder_minutes"]))
        )
    except (TypeError, ValueError):
        values["artist_reminder_minutes"] = DEFAULT_NOTIFICATION_PREFERENCES["artist_reminder_minutes"]
    return values


def get_notification_preferences(profile: ParticipantProfile | None) -> dict:
    raw = profile.preferences if profile is not None else None
    return _notification_preferences(raw)


def set_notification_preferences(
    db: Session, user: User, changes: dict,
) -> dict:
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id, preferences={})
        db.add(profile)
    preferences = dict(profile.preferences or {})
    updated = {**get_notification_preferences(profile), **changes}
    preferences["notifications"] = updated
    profile.preferences = preferences
    db.commit()
    db.refresh(profile)
    return get_notification_preferences(profile)


def _eligible_users(db: Session, preference: str, *, reminder_minutes: int | None = None) -> list[UUID]:
    rows = db.execute(
        select(User.id, ParticipantProfile.preferences)
        .outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id)
        .where(User.role == UserRole.USER, User.is_active.is_(True))
    ).all()
    result: list[UUID] = []
    for user_id, raw in rows:
        preferences = _notification_preferences(raw)
        if not preferences[preference]:
            continue
        if reminder_minutes is not None and preferences["artist_reminder_minutes"] != reminder_minutes:
            continue
        result.append(user_id)
    return result


def _get_or_add_notification(
    db: Session,
    *,
    event_key: str,
    notification_type: str,
    title: str,
    message: str,
    priority: str,
    payload: dict,
    created_at: datetime,
    expires_at: datetime | None,
) -> Notification:
    notification = db.scalar(select(Notification).where(Notification.event_key == event_key).with_for_update())
    if notification is None:
        notification = Notification(
            id=uuid4(),
            notification_type=notification_type,
            event_key=event_key,
            title=title,
            message=message,
            priority=priority,
            payload=payload,
            created_at=created_at,
            expires_at=expires_at,
        )
        db.add(notification)
        db.flush()
    return notification


def _persist_user_deliveries(db: Session, notification: Notification, user_ids: list[UUID], now: datetime) -> list[UUID]:
    if not user_ids:
        return []
    already = set(db.scalars(select(UserNotification.user_id).where(
        UserNotification.notification_id == notification.id,
        UserNotification.user_id.in_(user_ids),
    )).all())
    added: list[UUID] = []
    for user_id in user_ids:
        if user_id not in already:
            db.add(UserNotification(
                notification_id=notification.id,
                user_id=user_id,
                created_at=now,
            ))
            added.append(user_id)
    db.flush()
    return added


def _notification_event(notification: Notification, event_type: str) -> dict:
    data = {
        "notification_id": str(notification.id),
        "title": notification.title,
        "message": notification.message,
        "type": notification.notification_type,
        "priority": notification.priority,
        "created_at": iso_utc(notification.created_at),
        "expires_at": iso_utc(notification.expires_at),
        **(notification.payload or {}),
    }
    return {"type": event_type, "data": data}


def _dispatch_notification(
    session_factory: Callable[[], Session],
    *,
    event_key: str,
    notification_type: str,
    title: str,
    message: str,
    priority: str,
    payload: dict,
    user_ids: list[UUID],
    event_type: str,
    now: datetime,
    expires_at: datetime | None,
) -> list[tuple[UUID, dict]]:
    if not user_ids:
        return []
    with session_factory() as db:
        try:
            notification = _get_or_add_notification(
                db,
                event_key=event_key,
                notification_type=notification_type,
                title=title,
                message=message,
                priority=priority,
                payload=payload,
                created_at=now,
                expires_at=expires_at,
            )
            added = _persist_user_deliveries(db, notification, user_ids, now)
            created_event = _notification_event(notification, "notification.created")
            specific_event = _notification_event(notification, event_type)
            db.commit()
            return [
                (user_id, event)
                for user_id in added
                for event in (created_event, specific_event)
            ]
        except IntegrityError:
            # A competing scheduler worker won the unique event/delivery key.
            # The next tick will pick up any still-missing recipients.
            db.rollback()
            return []
        except Exception:
            db.rollback()
            raise


def _artist_reminders(session_factory: Callable[[], Session], now: datetime) -> list[tuple[UUID, dict]]:
    now = as_utc_naive(now)
    cutoff = now + timedelta(minutes=MAX_ARTIST_REMINDER_MINUTES)
    with session_factory() as db:
        performances = db.execute(
            select(Performance, Location.name.label("stage_name"))
            .join(Artist, Artist.id == Performance.artist_id)
            .join(Location, Location.id == Performance.stage_id)
            .join(Festival, Festival.id == Performance.festival_id)
            .options(joinedload(Performance.artist), joinedload(Performance.festival))
            .where(
                Performance.status == "PUBLISHED",
                Performance.start_time > now,
                Performance.start_time <= cutoff,
                Artist.is_active.is_(True),
                Location.is_active.is_(True),
                Location.category == LocationCategory.STAGE,
                Festival.is_active.is_(True),
            )
            .order_by(Performance.start_time, Performance.id)
            .limit(SCHEDULER_BATCH_SIZE)
        ).all()
        performance_rows = [
            (row.id, row.artist_id, row.start_time, row.end_time, row.festival_id,
             row.artist.name, row.artist.image_url, stage_name, row.festival.timezone)
            for row, stage_name in performances
        ]

    outgoing: list[tuple[UUID, dict]] = []
    for (performance_id, artist_id, start_time, end_time, festival_id,
         artist_name, artist_image, stage_name, festival_timezone) in performance_rows:
        with session_factory() as db:
            preference_rows = db.execute(
                select(User.id, ParticipantProfile.preferences)
                .join(FavoriteArtist, FavoriteArtist.user_id == User.id)
                .outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id)
                .where(
                    FavoriteArtist.artist_id == artist_id,
                    User.role == UserRole.USER,
                    User.is_active.is_(True),
                )
            ).all()
        leads: dict[int, list[UUID]] = {}
        for user_id, raw_preferences in preference_rows:
            preferences = _notification_preferences(raw_preferences)
            if not preferences["artist_performance"]:
                continue
            lead = preferences["artist_reminder_minutes"]
            if start_time <= now + timedelta(minutes=lead):
                leads.setdefault(lead, []).append(user_id)
        for lead, user_ids in leads.items():
            try:
                local_start = start_time.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(festival_timezone))
                local_time = local_start.strftime("%H:%M %Z")
            except Exception:
                local_time = iso_utc(start_time) or ""
            title = f"{artist_name} is coming up"
            message = f"{artist_name} starts at {local_time} on {stage_name}."
            payload = {
                "artist_name": artist_name,
                "artist_avatar_url": artist_image,
                "stage_name": stage_name,
                "performance_id": str(performance_id),
                "start_time": iso_utc(start_time),
                "end_time": iso_utc(end_time),
                "festival_timezone": festival_timezone,
                "reminder_minutes": lead,
            }
            outgoing.extend(_dispatch_notification(
                session_factory,
                event_key=f"artist.performance_approaching:{performance_id}:{lead}",
                notification_type="artist.performance_approaching",
                title=title,
                message=message,
                priority="HIGH",
                payload=payload,
                user_ids=user_ids,
                event_type="artist.performance_approaching",
                now=now,
                expires_at=as_utc_naive(start_time),
            ))
    return outgoing


def _main_stage_changes(session_factory: Callable[[], Session], now: datetime) -> list[tuple[UUID, dict]]:
    now = as_utc_naive(now)
    with session_factory() as db:
        performances = db.execute(
            select(Performance, Festival.timezone, Artist.name, Artist.image_url, Location.name)
            .join(Festival, Festival.id == Performance.festival_id)
            .join(Artist, Artist.id == Performance.artist_id)
            .join(Location, Location.id == Performance.stage_id)
            .where(
                Festival.is_active.is_(True),
                Festival.main_stage_id == Performance.stage_id,
                Performance.status == "PUBLISHED",
                Performance.start_time <= now,
                Performance.end_time > now,
                Artist.is_active.is_(True),
                Location.is_active.is_(True),
                Location.category == LocationCategory.STAGE,
            )
            .order_by(Festival.id, Performance.start_time, Performance.id)
            .limit(SCHEDULER_BATCH_SIZE)
        ).all()
        rows = [
            (performance.id, performance.festival_id, performance.artist_id,
             performance.start_time, performance.end_time, timezone_name,
             artist_name, artist_image, stage_name)
            for performance, timezone_name, artist_name, artist_image, stage_name in performances
        ]

    outgoing: list[tuple[UUID, dict]] = []
    for (performance_id, festival_id, artist_id, start_time, end_time,
         timezone_name, artist_name, artist_image, stage_name) in rows:
        with session_factory() as db:
            candidates = db.execute(
                select(User.id, ParticipantProfile.preferences)
                .outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id)
                .where(User.role == UserRole.USER, User.is_active.is_(True))
            ).all()
        user_ids = [
            user_id for user_id, raw in candidates
            if _notification_preferences(raw)["main_stage"]
        ]
        payload = {
            "performance_id": str(performance_id),
            "festival_id": str(festival_id),
            "artist_name": artist_name,
            "artist_avatar_url": artist_image,
            "stage_name": stage_name,
            "start_time": iso_utc(start_time),
            "end_time": iso_utc(end_time),
            "festival_timezone": timezone_name,
        }
        message = f"{artist_name} is now playing on {stage_name}."
        outgoing.extend(_dispatch_notification(
            session_factory,
            event_key=f"main_stage.artist_changed:{festival_id}:{performance_id}:{artist_id}",
            notification_type="main_stage.artist_changed",
            title=f"Now on Main Stage: {artist_name}",
            message=message,
            priority="HIGH",
            payload=payload,
            user_ids=user_ids,
            event_type="main_stage.artist_changed",
            now=now,
            expires_at=as_utc_naive(end_time),
        ))
    return outgoing


def _scheduled_announcements(session_factory: Callable[[], Session], now: datetime) -> list[tuple[UUID, dict]]:
    now = as_utc_naive(now)
    with session_factory() as db:
        announcement_ids = list(db.scalars(
            select(Announcement.id)
            .where(
                Announcement.status == "SCHEDULED",
                Announcement.publish_at.is_not(None),
                Announcement.publish_at <= now,
            )
            .order_by(Announcement.publish_at, Announcement.id)
            .limit(SCHEDULER_BATCH_SIZE)
        ).all())

    outgoing: list[tuple[UUID, dict]] = []
    for announcement_id in announcement_ids:
        with session_factory() as db:
            try:
                row = db.scalar(select(Announcement).where(
                    Announcement.id == announcement_id,
                    Announcement.status == "SCHEDULED",
                    Announcement.publish_at <= now,
                ).with_for_update())
                if row is None:
                    continue
                if row.expires_at is not None and row.expires_at <= now:
                    row.status = "ARCHIVED"
                    db.commit()
                    continue
                row.status = "PUBLISHED"
                recipients = prepare_announcement_delivery(db, row, now)
                event = announcement_event(row)
                db.commit()
                outgoing.extend((user_id, event) for user_id in recipients)
            except IntegrityError:
                db.rollback()
            except Exception:
                db.rollback()
                raise
    return outgoing


def _pending_announcement_recipients(
    session_factory: Callable[[], Session], now: datetime,
) -> list[tuple[UUID, dict]]:
    """Deliver persisted audience rows whose user had announcements disabled, if re-enabled."""
    with session_factory() as db:
        announcement_ids = list(db.scalars(
            select(Announcement.id)
            .join(AnnouncementRecipient, AnnouncementRecipient.announcement_id == Announcement.id)
            .where(
                Announcement.status == "PUBLISHED",
                AnnouncementRecipient.delivered_at.is_(None),
                or_(Announcement.expires_at.is_(None), Announcement.expires_at > now),
            )
            .distinct()
            .order_by(Announcement.id)
            .limit(SCHEDULER_BATCH_SIZE)
        ).all())

    outgoing: list[tuple[UUID, dict]] = []
    for announcement_id in announcement_ids:
        with session_factory() as db:
            try:
                row = db.scalar(select(Announcement).where(
                    Announcement.id == announcement_id,
                    Announcement.status == "PUBLISHED",
                ).with_for_update())
                if row is None:
                    continue
                candidates = db.execute(
                    select(AnnouncementRecipient, ParticipantProfile.preferences)
                    .join(User, User.id == AnnouncementRecipient.user_id)
                    .outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id)
                    .where(
                        AnnouncementRecipient.announcement_id == row.id,
                        AnnouncementRecipient.delivered_at.is_(None),
                        User.role == UserRole.USER,
                        User.is_active.is_(True),
                    )
                ).all()
                newly_delivered: list[UUID] = []
                for recipient, raw_preferences in candidates:
                    if _notification_preferences(raw_preferences)["announcements"]:
                        recipient.delivered_at = now
                        newly_delivered.append(recipient.user_id)
                event = announcement_event(row)
                db.commit()
                outgoing.extend((user_id, event) for user_id in newly_delivered)
            except Exception:
                db.rollback()
                raise
    return outgoing


def process_due_notifications(
    session_factory: Callable[[], Session] = SessionLocal,
    *,
    now: datetime | None = None,
) -> list[tuple[UUID, dict]]:
    """Process persisted due work; safe to rerun after process restarts or competing workers."""
    now = as_utc_naive(now or utc_now_naive())
    outgoing = _scheduled_announcements(session_factory, now)
    outgoing.extend(_pending_announcement_recipients(session_factory, now))
    outgoing.extend(_artist_reminders(session_factory, now))
    outgoing.extend(_main_stage_changes(session_factory, now))
    return outgoing
