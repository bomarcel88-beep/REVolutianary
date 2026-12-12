"""Transactional festival lineup validation and scheduling operations."""

from datetime import datetime, timezone
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Artist, Festival, Location, LocationCategory, Performance, Stage


def lock_festival(db: Session, festival_id: UUID) -> Festival:
    festival = db.scalar(select(Festival).where(Festival.id == festival_id).with_for_update())
    if festival is None:
        raise HTTPException(404, "Festival not found")
    return festival


def active_festival(db: Session, *, lock: bool = False) -> Festival:
    query = select(Festival).where(Festival.is_active.is_(True)).order_by(Festival.created_at, Festival.id).limit(1)
    if lock:
        query = query.with_for_update()
    festival = db.scalar(query)
    if festival is None:
        raise HTTPException(409, "No active festival is configured")
    return festival


def normalize_festival_time(value: datetime, festival: Festival) -> datetime:
    """Require the incoming offset to match festival-local time, then store UTC-naive."""
    if value.tzinfo is None or value.utcoffset() is None:
        raise HTTPException(422, "Performance times must include a timezone offset")
    try:
        zone = ZoneInfo(festival.timezone)
    except Exception:
        raise HTTPException(500, "Festival timezone configuration is invalid") from None
    local = value.astimezone(zone)
    if value.utcoffset() != local.utcoffset():
        raise HTTPException(422, f"Datetime offset does not match festival timezone {festival.timezone}")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def validate_references(db: Session, artist_id: UUID, stage_id: UUID, festival_id: UUID) -> tuple[Artist, Stage, Location]:
    artist = db.get(Artist, artist_id)
    stage = db.get(Stage, stage_id)
    location = db.get(Location, stage_id)
    if artist is None or not artist.is_active:
        raise HTTPException(422, "artist_id must reference an active artist")
    if stage is None or location is None or location.category is not LocationCategory.STAGE or not location.is_active:
        raise HTTPException(422, "stage_id must reference an active stage")
    if stage.festival_id != festival_id:
        raise HTTPException(422, "stage_id must belong to festival_id")
    return artist, stage, location


def assert_no_overlap(
    db: Session,
    *,
    artist_id: UUID,
    stage_id: UUID,
    start_time: datetime,
    end_time: datetime,
    exclude_id: UUID | None = None,
) -> None:
    query = select(Performance).where(
        Performance.status != "CANCELLED",
        Performance.start_time < end_time,
        Performance.end_time > start_time,
        # Stage IDs are global; artists must not be booked simultaneously even
        # when separate festivals are represented in this database.
        or_(Performance.stage_id == stage_id, Performance.artist_id == artist_id),
    )
    if exclude_id is not None:
        query = query.where(Performance.id != exclude_id)
    conflict = db.scalar(query.limit(1))
    if conflict is not None:
        if conflict.stage_id == stage_id:
            detail = "The stage already has a performance during this time"
        else:
            detail = "The artist already has a performance during this time"
        raise HTTPException(status.HTTP_409_CONFLICT, detail)


def serialize_datetime(value: datetime) -> str:
    aware = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    return aware.isoformat().replace("+00:00", "Z")


def create_performance(db: Session, payload, extra_data: dict | None = None) -> Performance:
    stage = db.get(Stage, payload.stage_id)
    if stage is None:
        raise HTTPException(422, "stage_id must reference an active stage")
    festival_id = payload.festival_id or stage.festival_id
    festival = lock_festival(db, festival_id)
    try:
        start = normalize_festival_time(payload.start_time, festival)
        end = normalize_festival_time(payload.end_time, festival)
        if end <= start:
            raise HTTPException(422, "end_time must be after start_time")
        # Serialize bookings for this artist across festivals, including requests
        # that race while checking for an overlapping performance.
        db.scalar(select(Artist).where(Artist.id == payload.artist_id).with_for_update())
        validate_references(db, payload.artist_id, payload.stage_id, festival.id)
        if payload.status != "CANCELLED":
            assert_no_overlap(db, artist_id=payload.artist_id,
                              stage_id=payload.stage_id, start_time=start, end_time=end)
        row = Performance(
            festival_id=festival.id, artist_id=payload.artist_id, stage_id=payload.stage_id,
            start_time=start, end_time=end, description=payload.description,
            status=payload.status, extra_data=extra_data or None,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
        return row
    except Exception:
        db.rollback()
        raise


def update_performance(db: Session, row: Performance, values: dict) -> Performance:
    festival_id = row.festival_id
    festival = lock_festival(db, festival_id)
    try:
        row = db.scalar(select(Performance).where(Performance.id == row.id).with_for_update())
        if row is None:
            raise HTTPException(404, "Performance not found")
        artist_id = values.get("artist_id", row.artist_id)
        stage_id = values.get("stage_id", row.stage_id)
        start = normalize_festival_time(values["start_time"], festival) if "start_time" in values else row.start_time
        end = normalize_festival_time(values["end_time"], festival) if "end_time" in values else row.end_time
        if end <= start:
            raise HTTPException(422, "end_time must be after start_time")
        artist_ids = sorted({row.artist_id, artist_id}, key=str)
        db.scalars(select(Artist).where(Artist.id.in_(artist_ids)).order_by(Artist.id).with_for_update()).all()
        validate_references(db, artist_id, stage_id, festival.id)
        target_status = values.get("status", row.status)
        if target_status != "CANCELLED":
            assert_no_overlap(db, artist_id=artist_id,
                              stage_id=stage_id, start_time=start, end_time=end, exclude_id=row.id)
        row.artist_id, row.stage_id = artist_id, stage_id
        row.start_time, row.end_time = start, end
        row.status = target_status
        if "description" in values:
            row.description = values["description"]
        if "extra_data" in values:
            row.extra_data = {**(row.extra_data or {}), **values["extra_data"]}
        db.commit()
        db.refresh(row)
        return row
    except Exception:
        db.rollback()
        raise
