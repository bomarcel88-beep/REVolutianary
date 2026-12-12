"""REST endpoints shared by the admin dashboard and participant application."""

from datetime import datetime, timezone
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.encoders import jsonable_encoder
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_admin, require_user
from app.models import (
    AdminActivity, Announcement, AnnouncementRead, Artist, Badge, FavoriteArtist, Festival, FestivalSetting,
    Location, LocationCategory, ParticipantProfile, ParticipantSchedule, Performance,
    Stage, User, UserBadge, UserRole,
)
from app.models.user import utc_now_naive
from app.schemas.features import (
    AdminActivityCreate, AnnouncementCreate, AnnouncementPatch, ArtistCreate, ArtistOut, ArtistPatch,
    AwardBadgeRequest, BadgeCreate, BadgeOut, BadgePatch, ParticipantOut,
    ParticipantAdminPatch, ParticipantPatch, ParticipantPreferencesPatch, ParticipantStatusRequest,
    PerformanceCreate, PerformanceOut, PerformancePatch, SettingValue, StageCreate,
    StageOut, StagePatch,
    ProfileVisibilityPatch,
)
from app.schemas.locations import LocationOut
from app.services.avatar_storage import AvatarStorage, store_avatar
from app.services.marker_type_service import sync_marker_type
from app.services.lineup_service import active_festival, create_performance as create_performance_tx, lock_festival, update_performance as update_performance_tx
from app.websockets.manager import manager

router = APIRouter(tags=["festival features"])


def _envelope(data):
    return {"success": True, "data": data, "meta": {}}


def _page(db: Session, query, page: int, limit: int, serializer):
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.scalars(query.offset((page - 1) * limit).limit(limit)).unique().all()
    return _envelope({
        "items": [serializer(row) for row in rows],
        "total": total,
        "page": page,
        "limit": limit,
        "total_pages": (total + limit - 1) // limit,
    })


def _out(schema, row):
    value = schema.model_validate(row).model_dump(mode="json")
    extra = value.pop("extra_data", None) or {}
    return {**extra, **value}


def _extra(payload) -> dict:
    values = getattr(payload, "model_extra", None) or {}
    return jsonable_encoder({key: value for key, value in values.items() if key not in {"id", "created_at", "updated_at"}})


def _as_utc_naive(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise HTTPException(422, "Datetime values must include a UTC offset")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def _artist(row: Artist):
    return _out(ArtistOut, row)


def _stage(db: Session, location: Location):
    stage = db.get(Stage, location.id)
    if stage is None:
        return None
    data = LocationOut.model_validate(location).model_dump(mode="json")
    extra = data.pop("metadata", None) or {}
    return {
        **extra,
        **data,
        "capacity": stage.capacity,
        "facilities": stage.facilities,
        "stage_type": stage.stage_type,
        "festival_id": str(stage.festival_id),
        "festival_timezone": stage.festival.timezone,
        "is_main_stage": stage.festival.main_stage_id == stage.location_id,
    }


def _performance(db: Session, row: Performance):
    festival = db.get(Festival, row.festival_id)
    value = PerformanceOut(
        id=row.id,
        festival_id=row.festival_id,
        festival_timezone=festival.timezone if festival else "UTC",
        artist_id=row.artist_id,
        stage_id=row.stage_id,
        start_time=row.start_time,
        end_time=row.end_time,
        description=row.description,
        status=row.status,
        artist_name=row.artist.name if row.artist else None,
        artist_image_url=row.artist.image_url if row.artist else None,
        stage_name=(db.get(Location, row.stage_id).name if db.get(Location, row.stage_id) else None),
        extra_data=row.extra_data,
        created_at=row.created_at,
        updated_at=row.updated_at,
    ).model_dump(mode="json")
    return {**(row.extra_data or {}), **value}


def _announcement(row: Announcement):
    return {
        **(row.extra_data or {}),
        "id": str(row.id),
        "title": row.title,
        "message": row.message,
        "type": row.announcement_type,
        "priority": row.priority,
        "status": row.status,
        "publish_at": row.publish_at.replace(tzinfo=timezone.utc).isoformat() if row.publish_at and row.publish_at.tzinfo is None else row.publish_at.isoformat() if row.publish_at else None,
        "expires_at": row.expires_at.replace(tzinfo=timezone.utc).isoformat() if row.expires_at and row.expires_at.tzinfo is None else row.expires_at.isoformat() if row.expires_at else None,
        "created_by": str(row.created_by) if row.created_by else None,
        "created_at": row.created_at.replace(tzinfo=timezone.utc).isoformat() if row.created_at.tzinfo is None else row.created_at.isoformat(),
        "updated_at": row.updated_at.replace(tzinfo=timezone.utc).isoformat() if row.updated_at.tzinfo is None else row.updated_at.isoformat(),
    }


def _badge(row: Badge):
    return _out(BadgeOut, row)


def _participant(db: Session, user: User, reveal_email: bool = False):
    profile = db.get(ParticipantProfile, user.id)
    data = {
        "id": str(user.id),
        "username": profile.username if profile else None,
        "full_name": profile.full_name if profile else None,
        "display_name": (profile.display_name or profile.full_name) if profile else None,
        "bio": profile.bio if profile else None,
        "avatar_url": profile.avatar_url if profile else None,
        "visibility": profile.visibility or {"profile": True, "bio": True, "avatar": True} if profile else {"profile": True, "bio": True, "avatar": True},
        "preferences": profile.preferences if profile else None,
        "status": "active" if user.is_active else "suspended",
        "ticket": profile.ticket_type if profile else "standard",
        "created_at": ((profile.created_at if profile else user.created_at).replace(tzinfo=timezone.utc).isoformat()
                       if (profile.created_at if profile else user.created_at).tzinfo is None
                       else (profile.created_at if profile else user.created_at).isoformat()),
        "updated_at": ((profile.updated_at if profile else user.created_at).replace(tzinfo=timezone.utc).isoformat()
                       if (profile.updated_at if profile else user.created_at).tzinfo is None
                       else (profile.updated_at if profile else user.created_at).isoformat()),
    }
    if reveal_email:
        data["email"] = user.email
        data["badges"] = [
            str(badge_id)
            for badge_id in db.scalars(select(UserBadge.badge_id).where(UserBadge.user_id == user.id)).all()
        ]
    return data


def _get_or_404(db: Session, model, item_id: UUID, label: str):
    row = db.get(model, item_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"{label} not found")
    return row


def _mapped_values(payload, allowed: set[str]):
    values = jsonable_encoder(payload.model_dump(exclude_unset=True, mode="json"))
    extras = dict(values.pop("extra_data", {}) or {})
    extras.update({key: value for key, value in values.items() if key not in allowed})
    extras.update({key: value for key, value in _extra(payload).items() if key not in allowed})
    return {key: value for key, value in values.items() if key in allowed}, extras


# ARTISTS

@router.get("/artists")
def list_artists(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                 search: str | None = Query(None, max_length=120), is_active: bool | None = True,
                 db: Session = Depends(get_db)):
    query = select(Artist)
    if is_active is not None:
        query = query.where(Artist.is_active.is_(is_active))
    if search:
        query = query.where(or_(Artist.name.ilike(f"%{search}%"), Artist.genre.ilike(f"%{search}%")))
    return _page(db, query.order_by(Artist.name, Artist.id), page, limit, _artist)


@router.get("/admin/artists")
def list_admin_artists(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                       search: str | None = Query(None, max_length=120),
                       _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(Artist)
    if search:
        query = query.where(or_(Artist.name.ilike(f"%{search}%"), Artist.genre.ilike(f"%{search}%")))
    return _page(db, query.order_by(Artist.name, Artist.id), page, limit, _artist)


@router.get("/artists/{artist_id}")
def get_artist(artist_id: UUID, db: Session = Depends(get_db)):
    row = _get_or_404(db, Artist, artist_id, "Artist")
    if not row.is_active:
        raise HTTPException(404, "Artist not found")
    return _envelope(_artist(row))


@router.post("/admin/artists", status_code=status.HTTP_201_CREATED)
def create_artist(payload: ArtistCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    allowed = {"name", "description", "image_url", "genre", "social_links", "is_active"}
    values, extra = _mapped_values(payload, allowed)
    row = Artist(**values, extra_data=extra or None)
    db.add(row)
    db.commit()
    db.refresh(row)
    return _envelope(_artist(row))


@router.patch("/admin/artists/{artist_id}")
def update_artist(artist_id: UUID, payload: ArtistPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.scalar(select(Artist).where(Artist.id == artist_id).with_for_update())
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Artist not found")
    allowed = {"name", "description", "image_url", "genre", "social_links", "is_active"}
    values, extra = _mapped_values(payload, allowed)
    for key, value in values.items():
        setattr(row, key, value)
    if extra:
        row.extra_data = {**(row.extra_data or {}), **extra}
    db.commit()
    db.refresh(row)
    return _envelope(_artist(row))


@router.delete("/admin/artists/{artist_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_artist(artist_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.scalar(select(Artist).where(Artist.id == artist_id).with_for_update())
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Artist not found")
    row.is_active = False
    db.commit()
    return Response(status_code=204)


@router.post("/artists/{artist_id}/favorite", status_code=status.HTTP_204_NO_CONTENT)
def favorite_artist(artist_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    artist = _get_or_404(db, Artist, artist_id, "Artist")
    if not artist.is_active:
        raise HTTPException(404, "Artist not found")
    try:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
        exists = db.scalar(select(FavoriteArtist).where(FavoriteArtist.user_id == user.id, FavoriteArtist.artist_id == artist_id))
        if not exists:
            db.add(FavoriteArtist(user_id=user.id, artist_id=artist_id))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        # A concurrent duplicate request is idempotent; other integrity errors remain visible.
        original = str(exc.orig).lower()
        code = exc.orig.args[0] if getattr(exc.orig, "args", ()) else None
        if code not in {1062, 1555, 2067} and "unique constraint" not in original and "duplicate" not in original:
            raise
    return Response(status_code=204)


@router.delete("/artists/{artist_id}/favorite", status_code=status.HTTP_204_NO_CONTENT)
def unfavorite_artist(artist_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    record = db.scalar(select(FavoriteArtist).where(FavoriteArtist.user_id == user.id, FavoriteArtist.artist_id == artist_id))
    if record:
        db.delete(record)
        db.commit()
    return Response(status_code=204)


@router.get("/participants/me/favorite-artists")
def list_favorite_artists(user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Artist).join(FavoriteArtist).where(FavoriteArtist.user_id == user.id, Artist.is_active.is_(True)).order_by(Artist.name)).all()
    return _envelope([_artist(row) for row in rows])


# STAGES are the typed one-to-one extension of map locations.

async def _broadcast_lineup(event_type: str, data: dict) -> None:
    try:
        await manager.broadcast({"type": event_type, "data": data})
    except Exception:
        # REST writes are already committed; realtime delivery is best effort.
        return


def _main_stage_event(festival: Festival) -> dict:
    return {"festival_id": str(festival.id),
            "stage_id": str(festival.main_stage_id) if festival.main_stage_id else None,
            "festival_timezone": festival.timezone}

@router.get("/stages")
def list_stages(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                db: Session = Depends(get_db)):
    query = select(Location).join(Stage, Stage.location_id == Location.id).where(Location.is_active.is_(True), Location.category == LocationCategory.STAGE)
    return _page(db, query.order_by(Location.name), page, limit, lambda row: _stage(db, row))


@router.get("/stages/{stage_id}")
def get_stage(stage_id: UUID, db: Session = Depends(get_db)):
    location = db.get(Location, stage_id)
    if location is None or location.category is not LocationCategory.STAGE or not location.is_active:
        raise HTTPException(404, "Stage not found")
    return _envelope(_stage(db, location))


@router.get("/admin/stages")
def list_admin_stages(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                      _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(Location).join(Stage, Stage.location_id == Location.id).where(Location.category == LocationCategory.STAGE)
    return _page(db, query.order_by(Location.name), page, limit, lambda row: _stage(db, row))


@router.post("/admin/stages", status_code=status.HTTP_201_CREATED)
async def create_stage(payload: StageCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    festival = lock_festival(db, payload.festival_id) if payload.festival_id else active_festival(db, lock=True)
    values = payload.model_dump(exclude={"capacity", "facilities", "stage_type", "metadata", "festival_id", "is_main_stage"})
    location = Location(**values, extra_data=payload.metadata)
    main_changed = False
    try:
        db.add(location)
        db.flush()
        sync_marker_type(db, location, festival_id=festival.id)
        db.flush()
        stage = db.get(Stage, location.id)
        stage.capacity = payload.capacity
        stage.facilities = payload.facilities
        stage.stage_type = payload.stage_type
        if payload.is_main_stage:
            if not location.is_active:
                raise HTTPException(422, "An inactive stage cannot be the Main Stage")
            festival.main_stage_id = location.id
            main_changed = True
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(location)
    if main_changed:
        await _broadcast_lineup("lineup.main_stage_changed", _main_stage_event(festival))
    return _envelope(_stage(db, location))


@router.patch("/admin/stages/{stage_id}")
async def update_stage(stage_id: UUID, payload: StagePatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    location = db.get(Location, stage_id)
    stage = db.get(Stage, stage_id)
    if location is None or stage is None:
        raise HTTPException(404, "Stage not found")
    festival = lock_festival(db, stage.festival_id)
    values = payload.model_dump(exclude_unset=True)
    main_setting = values.pop("is_main_stage", None)
    main_changed = False
    if "metadata" in values:
        location.extra_data = values.pop("metadata")
    for key in ("capacity", "facilities", "stage_type"):
        if key in values:
            setattr(stage, key, values.pop(key))
    for key, value in values.items():
        setattr(location, key, value)
    if main_setting is True:
        if not location.is_active:
            raise HTTPException(422, "An inactive stage cannot be the Main Stage")
        if festival.main_stage_id != stage_id:
            festival.main_stage_id = stage_id
            main_changed = True
    elif main_setting is False and festival.main_stage_id == stage_id:
        festival.main_stage_id = None
        main_changed = True
    elif not location.is_active and festival.main_stage_id == stage_id:
        festival.main_stage_id = None
        main_changed = True
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(location)
    if main_changed:
        await _broadcast_lineup("lineup.main_stage_changed", _main_stage_event(festival))
    return _envelope(_stage(db, location))


@router.delete("/admin/stages/{stage_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_stage(stage_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    location = db.get(Location, stage_id)
    stage = db.get(Stage, stage_id)
    if location is None or stage is None:
        raise HTTPException(404, "Stage not found")
    festival = lock_festival(db, stage.festival_id)
    main_changed = festival.main_stage_id == stage_id
    if main_changed:
        festival.main_stage_id = None
    location.is_active = False
    db.commit()
    if main_changed:
        await _broadcast_lineup("lineup.main_stage_changed", _main_stage_event(festival))
    return Response(status_code=204)


# SCHEDULE / PERFORMANCES

@router.get("/schedule")
def published_schedule(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                       day: str | None = None, stage_id: UUID | None = None,
                       artist_id: UUID | None = None, festival_id: UUID | None = None,
                       db: Session = Depends(get_db)):
    festival = lock_festival(db, festival_id) if festival_id else active_festival(db)
    query = select(Performance).join(Artist).join(Location, Location.id == Performance.stage_id).options(
        joinedload(Performance.artist)
    ).where(Performance.status == "PUBLISHED", Artist.is_active.is_(True),
            Location.is_active.is_(True), Location.category == LocationCategory.STAGE)
    query = query.where(Performance.festival_id == festival.id)
    if stage_id:
        query = query.where(Performance.stage_id == stage_id)
    if artist_id:
        query = query.where(Performance.artist_id == artist_id)
    if day:
        try:
            day_value = datetime.fromisoformat(day).date()
        except ValueError:
            raise HTTPException(422, "day must be an ISO date") from None
        from zoneinfo import ZoneInfo
        from datetime import date, time
        local_zone = ZoneInfo(festival.timezone)
        day_start = datetime.combine(day_value, time.min, tzinfo=local_zone).astimezone(timezone.utc).replace(tzinfo=None)
        day_end = datetime.combine(date.fromordinal(day_value.toordinal() + 1), time.min, tzinfo=local_zone).astimezone(timezone.utc).replace(tzinfo=None)
        query = query.where(Performance.start_time >= day_start, Performance.start_time < day_end)
    return _page(db, query.order_by(Performance.start_time, Performance.id), page, limit, lambda row: _performance(db, row))


@router.get("/schedule/days")
def schedule_days(db: Session = Depends(get_db)):
    from zoneinfo import ZoneInfo
    festival = active_festival(db)
    rows = db.scalars(select(Performance.start_time).join(Artist).join(
        Location, Location.id == Performance.stage_id
    ).where(
        Performance.festival_id == festival.id, Performance.status == "PUBLISHED",
        Artist.is_active.is_(True), Location.is_active.is_(True), Location.category == LocationCategory.STAGE,
    ).order_by(Performance.start_time)).all()
    local_zone = ZoneInfo(festival.timezone)
    days = sorted({value.replace(tzinfo=timezone.utc).astimezone(local_zone).date().isoformat() for value in rows})
    return _envelope(days)


@router.get("/schedule/stages")
def schedule_stages(db: Session = Depends(get_db)):
    return list_stages(page=1, limit=100, db=db)


@router.get("/schedule/events/{event_id}")
def get_schedule_event(event_id: UUID, db: Session = Depends(get_db)):
    row = _get_or_404(db, Performance, event_id, "Performance")
    artist = db.get(Artist, row.artist_id)
    location = db.get(Location, row.stage_id)
    if row.status != "PUBLISHED" or artist is None or not artist.is_active or location is None or not location.is_active:
        raise HTTPException(404, "Performance not found")
    return _envelope(_performance(db, row))


@router.get("/admin/schedule/events")
def admin_schedule(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                   festival_id: UUID | None = None,
                   _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(Performance).options(joinedload(Performance.artist))
    if festival_id:
        query = query.where(Performance.festival_id == festival_id)
    return _page(db, query.order_by(Performance.start_time), page, limit, lambda row: _performance(db, row))


@router.post("/admin/schedule/events", status_code=status.HTTP_201_CREATED)
async def create_performance(payload: PerformanceCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = create_performance_tx(db, payload, _extra(payload))
    if row.status == "PUBLISHED":
        await _broadcast_lineup("lineup.performance_created", _performance(db, row))
    return _envelope(_performance(db, row))


@router.patch("/admin/schedule/events/{event_id}")
async def update_performance(event_id: UUID, payload: PerformancePatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Performance, event_id, "Performance")
    values = payload.model_dump(exclude_unset=True)
    extra = _extra(payload)
    if extra:
        values["extra_data"] = extra
    row = update_performance_tx(db, row, values)
    if row.status == "CANCELLED":
        await _broadcast_lineup("lineup.performance_cancelled", _performance(db, row))
    elif row.status == "PUBLISHED":
        await _broadcast_lineup("lineup.performance_updated", _performance(db, row))
    return _envelope(_performance(db, row))


@router.delete("/admin/schedule/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_performance(event_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Performance, event_id, "Performance")
    row = update_performance_tx(db, row, {"status": "CANCELLED"})
    await _broadcast_lineup("lineup.performance_cancelled", _performance(db, row))
    return Response(status_code=204)


async def _set_performance_status(event_id: UUID, target: str, db: Session):
    row = _get_or_404(db, Performance, event_id, "Performance")
    row = update_performance_tx(db, row, {"status": target})
    if target == "PUBLISHED":
        await _broadcast_lineup("lineup.performance_updated", _performance(db, row))
    elif target == "CANCELLED":
        await _broadcast_lineup("lineup.performance_cancelled", _performance(db, row))
    return _envelope(_performance(db, row))


@router.post("/admin/schedule/events/{event_id}/publish")
async def publish_performance(event_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return await _set_performance_status(event_id, "PUBLISHED", db)


@router.post("/admin/schedule/events/{event_id}/unpublish")
async def unpublish_performance(event_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return await _set_performance_status(event_id, "DRAFT", db)


@router.get("/participants/me/schedule")
def my_schedule(user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Performance).join(ParticipantSchedule).join(Artist).join(
            Location, Location.id == Performance.stage_id
        ).options(joinedload(Performance.artist))
        .where(ParticipantSchedule.user_id == user.id, Performance.status == "PUBLISHED",
               Artist.is_active.is_(True), Location.is_active.is_(True), Location.category == LocationCategory.STAGE)
        .order_by(Performance.start_time)
    ).unique().all()
    return _envelope([_performance(db, row) for row in rows])


@router.post("/participants/me/schedule/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def add_to_my_schedule(event_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    event = _get_or_404(db, Performance, event_id, "Performance")
    if event.status != "PUBLISHED":
        raise HTTPException(404, "Performance not found")
    if db.scalar(select(ParticipantSchedule).where(ParticipantSchedule.user_id == user.id, ParticipantSchedule.performance_id == event_id)) is None:
        db.add(ParticipantSchedule(user_id=user.id, performance_id=event_id))
        db.commit()
    return Response(status_code=204)


@router.delete("/participants/me/schedule/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_from_my_schedule(event_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = db.scalar(select(ParticipantSchedule).where(ParticipantSchedule.user_id == user.id, ParticipantSchedule.performance_id == event_id))
    if row:
        db.delete(row)
        db.commit()
    return Response(status_code=204)


# ANNOUNCEMENTS / NOTIFICATIONS

def _visible_announcement_filter():
    now = utc_now_naive()
    return (
        Announcement.status.in_(("PUBLISHED", "SCHEDULED")),
        or_(Announcement.publish_at.is_(None), Announcement.publish_at <= now),
        or_(Announcement.expires_at.is_(None), Announcement.expires_at > now),
    )


@router.get("/notifications")
def public_notifications(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    query = select(Announcement).where(*_visible_announcement_filter())
    return _page(db, query.order_by(Announcement.priority.desc(), Announcement.publish_at.desc(), Announcement.created_at.desc()), page, limit, _announcement)


@router.get("/notifications/me")
def my_notifications(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                     user: User = Depends(require_user), db: Session = Depends(get_db)):
    query = select(Announcement, AnnouncementRead.id.label("read_id")).outerjoin(
        AnnouncementRead,
        (AnnouncementRead.announcement_id == Announcement.id) & (AnnouncementRead.user_id == user.id),
    ).where(*_visible_announcement_filter())
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0
    rows = db.execute(query.order_by(Announcement.priority.desc(), Announcement.publish_at.desc()).offset((page - 1) * limit).limit(limit)).all()
    items = [{**_announcement(row[0]), "is_read": row.read_id is not None} for row in rows]
    return _envelope({"items": items, "total": total, "page": page, "limit": limit, "total_pages": (total + limit - 1) // limit})


@router.get("/notifications/{notification_id}")
def get_notification(notification_id: UUID, db: Session = Depends(get_db)):
    row = db.scalar(select(Announcement).where(Announcement.id == notification_id, *_visible_announcement_filter()))
    if row is None:
        raise HTTPException(404, "Notification not found")
    return _envelope(_announcement(row))


@router.patch("/notifications/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT)
def mark_notification_read(notification_id: UUID, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = _get_or_404(db, Announcement, notification_id, "Notification")
    if row.status not in {"PUBLISHED", "SCHEDULED"} or (row.publish_at is not None and row.publish_at > utc_now_naive()) or (row.expires_at is not None and row.expires_at <= utc_now_naive()):
        raise HTTPException(404, "Notification not found")
    existing = db.scalar(select(AnnouncementRead).where(AnnouncementRead.announcement_id == notification_id, AnnouncementRead.user_id == user.id))
    if existing is None:
        db.add(AnnouncementRead(announcement_id=notification_id, user_id=user.id))
        db.commit()
    return Response(status_code=204)


@router.get("/admin/notifications")
def admin_notifications(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                       _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _page(db, select(Announcement).order_by(Announcement.created_at.desc()), page, limit, _announcement)


@router.post("/admin/notifications", status_code=status.HTTP_201_CREATED)
def create_notification(payload: AnnouncementCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = Announcement(
        title=payload.title, message=payload.message, announcement_type=payload.type,
        priority=payload.priority, status=payload.status,
        publish_at=_as_utc_naive(payload.publish_at) if payload.publish_at else None,
        expires_at=_as_utc_naive(payload.expires_at) if payload.expires_at else None,
        created_by=admin.id, extra_data=_extra(payload) or None,
    )
    if row.status == "PUBLISHED" and row.publish_at is None:
        row.publish_at = utc_now_naive()
    db.add(row)
    db.commit()
    db.refresh(row)
    return _envelope(_announcement(row))


@router.patch("/admin/notifications/{notification_id}")
def update_notification(notification_id: UUID, payload: AnnouncementPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Announcement, notification_id, "Notification")
    values = payload.model_dump(exclude_unset=True)
    for key in ("publish_at", "expires_at"):
        if key in values and values[key] is not None:
            values[key] = _as_utc_naive(values[key])
    if "type" in values:
        values["announcement_type"] = values.pop("type")
    for key, value in values.items():
        setattr(row, key, value)
    extras = _extra(payload)
    if extras:
        row.extra_data = {**(row.extra_data or {}), **extras}
    if row.status == "PUBLISHED" and row.publish_at is None:
        row.publish_at = utc_now_naive()
    db.commit()
    db.refresh(row)
    return _envelope(_announcement(row))


@router.post("/admin/notifications/{notification_id}/publish")
def publish_notification(notification_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Announcement, notification_id, "Notification")
    row.status = "PUBLISHED"
    row.publish_at = row.publish_at or utc_now_naive()
    db.commit()
    return _envelope(_announcement(row))


@router.post("/admin/notifications/{notification_id}/schedule")
def schedule_notification(notification_id: UUID, payload: AnnouncementPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if payload.publish_at is None:
        raise HTTPException(422, "publish_at is required to schedule a notification")
    row = _get_or_404(db, Announcement, notification_id, "Notification")
    row.publish_at = _as_utc_naive(payload.publish_at)
    row.status = "SCHEDULED"
    db.commit()
    return _envelope(_announcement(row))


@router.delete("/admin/notifications/{notification_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_notification(notification_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Announcement, notification_id, "Notification")
    row.status = "ARCHIVED"
    db.commit()
    return Response(status_code=204)


# PARTICIPANTS: identity comes from the authenticated user; private details are
# only included on the current-user route or for administrators.

@router.get("/participants/me")
def get_my_profile(user: User = Depends(require_user), db: Session = Depends(get_db)):
    return _envelope(_participant(db, user))


@router.patch("/participants/me")
def update_my_profile(payload: ParticipantPatch, user: User = Depends(require_user), db: Session = Depends(get_db)):
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id)
        db.add(profile)
    values = payload.model_dump(exclude_unset=True)
    if "display_name" in values:
        profile.display_name = values["display_name"]
        profile.full_name = values["display_name"]
    elif "full_name" in values:
        profile.full_name = values["full_name"]
        profile.display_name = values["full_name"]
    for key in ("username", "bio", "preferences"):
        if key in values:
            setattr(profile, key, values[key])
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Username is already in use") from None
    db.refresh(profile)
    return _envelope(_participant(db, user))


@router.get("/participants/by-username/{username}")
def get_participant_by_username(username: str, db: Session = Depends(get_db)):
    profile = db.scalar(select(ParticipantProfile).where(ParticipantProfile.username == username))
    user = db.get(User, profile.user_id) if profile else None
    if user is None or user.role is not UserRole.USER or not user.is_active:
        raise HTTPException(404, "Participant not found")
    return _public_profile(db, user, profile)


@router.patch("/participants/me/preferences")
def update_my_preferences(payload: ParticipantPreferencesPatch, user: User = Depends(require_user), db: Session = Depends(get_db)):
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id)
        db.add(profile)
    profile.preferences = payload.preferences
    db.commit()
    return _envelope({"preferences": profile.preferences})


@router.delete("/participants/me", status_code=status.HTTP_204_NO_CONTENT)
def deactivate_my_account(user: User = Depends(require_user), db: Session = Depends(get_db)):
    user.is_active = False
    for refresh_session in user.refresh_sessions:
        if refresh_session.revoked_at is None:
            refresh_session.revoked_at = utc_now_naive()
    db.commit()
    return Response(status_code=204)


@router.get("/participants")
def list_participants(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                      search: str | None = Query(None, max_length=120), status_filter: str | None = Query(None, alias="status"),
                      _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(User).outerjoin(ParticipantProfile, ParticipantProfile.user_id == User.id).where(User.role == UserRole.USER)
    if status_filter == "active":
        query = query.where(User.is_active.is_(True))
    elif status_filter == "suspended":
        query = query.where(User.is_active.is_(False))
    if search:
        query = query.where(or_(User.email.ilike(f"%{search}%"), ParticipantProfile.username.ilike(f"%{search}%"), ParticipantProfile.full_name.ilike(f"%{search}%")))
    return _page(db, query.order_by(User.created_at.desc()), page, limit, lambda row: _participant(db, row, reveal_email=True))


@router.get("/participants/{participant_id}")
def get_participant(participant_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, participant_id)
    if user is None or user.role is not UserRole.USER:
        raise HTTPException(404, "Participant not found")
    return _envelope(_participant(db, user, reveal_email=True))


@router.patch("/admin/participants/{participant_id}")
def update_participant(participant_id: UUID, payload: ParticipantAdminPatch,
                       _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, participant_id)
    if user is None or user.role is not UserRole.USER:
        raise HTTPException(404, "Participant not found")
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id)
        db.add(profile)
    values = payload.model_dump(exclude_unset=True)
    participant_status = values.pop("status", None)
    if participant_status is not None:
        user.is_active = participant_status == "active"
    if "display_name" in values:
        profile.display_name = values.pop("display_name")
        profile.full_name = profile.display_name
    elif "full_name" in values:
        profile.display_name = values["full_name"]
    for key, value in values.items():
        setattr(profile, key, value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Username is already in use") from None
    return _envelope(_participant(db, user, reveal_email=True))


@router.get("/participants/{participant_id}/public-profile")
def get_public_participant_profile(participant_id: UUID, db: Session = Depends(get_db)):
    user = db.get(User, participant_id)
    if user is None or user.role is not UserRole.USER or not user.is_active:
        raise HTTPException(404, "Participant not found")
    profile = db.get(ParticipantProfile, user.id)
    return _public_profile(db, user, profile)


def _public_profile(db: Session, user: User, profile: ParticipantProfile | None):
    visibility = (profile.visibility or {}) if profile else {}
    if visibility.get("profile", True) is False:
        raise HTTPException(404, "Participant not found")
    display_name = (profile.display_name or profile.full_name) if profile else None
    created_at = profile.created_at if profile else user.created_at
    updated_at = profile.updated_at if profile else user.created_at
    data = {"id": str(user.id), "username": profile.username if profile else None,
            "full_name": display_name, "display_name": display_name,
            "created_at": created_at.replace(tzinfo=timezone.utc).isoformat() if created_at.tzinfo is None else created_at.isoformat(),
            "updated_at": updated_at.replace(tzinfo=timezone.utc).isoformat() if updated_at.tzinfo is None else updated_at.isoformat()}
    if profile and visibility.get("bio", True):
        data["bio"] = profile.bio
    if profile and visibility.get("avatar", True):
        data["avatar_url"] = profile.avatar_url
    return _envelope(data)


@router.patch("/participants/me/visibility")
def update_profile_visibility(payload: ProfileVisibilityPatch, user: User = Depends(require_user), db: Session = Depends(get_db)):
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id)
        db.add(profile)
    current = {"profile": True, "bio": True, "avatar": True, **(profile.visibility or {})}
    current.update(payload.model_dump(exclude_unset=True))
    profile.visibility = current
    db.commit()
    return _envelope({"visibility": current})


@router.post("/participants/me/avatar")
async def upload_my_avatar(file: UploadFile = File(...), user: User = Depends(require_user), db: Session = Depends(get_db)):
    storage = AvatarStorage()
    saved = await store_avatar(file, storage)
    profile = db.get(ParticipantProfile, user.id)
    if profile is None:
        profile = ParticipantProfile(user_id=user.id)
        db.add(profile)
    previous_url = profile.avatar_url
    profile.avatar_url = f"/api/v1/participants/{user.id}/avatar/{saved.key}"
    try:
        db.commit()
    except Exception:
        db.rollback()
        storage.delete(saved.key)
        raise
    if previous_url:
        storage.delete(previous_url.rsplit("/", 1)[-1])
    return _envelope({"avatar_url": profile.avatar_url})


@router.get("/participants/{participant_id}/avatar/{avatar_key}")
def get_participant_avatar(participant_id: UUID, avatar_key: str, db: Session = Depends(get_db)):
    user = db.get(User, participant_id)
    if user is None or user.role is not UserRole.USER or not user.is_active:
        raise HTTPException(404, "Avatar not found")
    profile = db.get(ParticipantProfile, user.id)
    if profile is None or not profile.avatar_url or profile.avatar_url.rsplit("/", 1)[-1] != avatar_key:
        raise HTTPException(404, "Avatar not found")
    visibility = profile.visibility or {}
    if visibility.get("profile", True) is False or visibility.get("avatar", True) is False:
        raise HTTPException(404, "Avatar not found")
    path = AvatarStorage().read(avatar_key)
    if path is None:
        raise HTTPException(404, "Avatar not found")
    media_type = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}.get(path.suffix.lower(), "application/octet-stream")
    return FileResponse(path, media_type=media_type, filename=path.name, content_disposition_type="inline", headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=300"})


@router.patch("/admin/participants/{participant_id}/status")
def set_participant_status(participant_id: UUID, payload: ParticipantStatusRequest,
                           _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    user = db.get(User, participant_id)
    if user is None or user.role is not UserRole.USER:
        raise HTTPException(404, "Participant not found")
    user.is_active = payload.status == "active"
    db.commit()
    return _envelope(_participant(db, user, reveal_email=True))


@router.get("/participants/me/activity")
def my_activity(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                user: User = Depends(require_user), db: Session = Depends(get_db)):
    query = select(AnnouncementRead).where(AnnouncementRead.user_id == user.id).order_by(AnnouncementRead.read_at.desc())
    return _page(db, query, page, limit, lambda row: {"type": "announcement_read", "id": str(row.id), "announcement_id": str(row.announcement_id), "created_at": row.read_at.isoformat()})


@router.get("/participants/me/favorites")
def my_favorites(user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Artist).join(FavoriteArtist).where(FavoriteArtist.user_id == user.id, Artist.is_active.is_(True)).order_by(Artist.name)).all()
    return _envelope({"artists": [_artist(row) for row in rows]})


# BADGES: award creation is server-side and unique per user/badge.

@router.get("/badges")
def list_badges(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100), db: Session = Depends(get_db)):
    return _page(db, select(Badge).where(Badge.is_active.is_(True)).order_by(Badge.name), page, limit, _badge)


@router.get("/admin/badges")
def list_admin_badges(page: int = Query(1, ge=1), limit: int = Query(100, ge=1, le=100),
                      _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _page(db, select(Badge).order_by(Badge.name), page, limit, _badge)


@router.post("/admin/badges", status_code=status.HTTP_201_CREATED)
def create_badge(payload: BadgeCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    allowed = {"name", "description", "icon", "category", "rarity", "points", "is_active", "rules"}
    values, extra = _mapped_values(payload, allowed)
    row = Badge(**values, extra_data=extra or None)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Badge name already exists") from None
    db.refresh(row)
    return _envelope(_badge(row))


@router.patch("/admin/badges/{badge_id}")
def update_badge(badge_id: UUID, payload: BadgePatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Badge, badge_id, "Badge")
    allowed = {"name", "description", "icon", "category", "rarity", "points", "is_active", "rules"}
    values, extra = _mapped_values(payload, allowed)
    for key, value in values.items():
        setattr(row, key, value)
    if extra:
        row.extra_data = {**(row.extra_data or {}), **extra}
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Badge name already exists") from None
    db.refresh(row)
    return _envelope(_badge(row))


@router.delete("/admin/badges/{badge_id}", status_code=status.HTTP_204_NO_CONTENT)
def deactivate_badge(badge_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_or_404(db, Badge, badge_id, "Badge")
    row.is_active = False
    db.commit()
    return Response(status_code=204)


@router.post("/admin/badges/{badge_id}/award", status_code=status.HTTP_201_CREATED)
def award_badge(badge_id: UUID, payload: AwardBadgeRequest, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    badge = _get_or_404(db, Badge, badge_id, "Badge")
    participant = db.get(User, payload.user_id)
    if not badge.is_active:
        raise HTTPException(409, "Inactive badges cannot be awarded")
    if participant is None or participant.role is not UserRole.USER or not participant.is_active:
        raise HTTPException(404, "Participant not found")
    rules = badge.rules or {}
    if rules.get("vipOnly") is True or rules.get("condition") == "vip":
        profile = db.get(ParticipantProfile, participant.id)
        if profile is None or profile.ticket_type != "vip":
            raise HTTPException(422, "This badge requires a VIP participant")
    record = UserBadge(user_id=participant.id, badge_id=badge.id, awarded_by=admin.id)
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This badge has already been awarded to the participant") from None
    db.refresh(record)
    return _envelope({"id": str(record.id), "user_id": str(record.user_id), "badge_id": str(record.badge_id), "awarded_at": record.awarded_at.isoformat()})


@router.get("/admin/badges/{badge_id}/participants")
def badge_recipients(badge_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    _get_or_404(db, Badge, badge_id, "Badge")
    rows = db.execute(select(UserBadge, User).join(User, User.id == UserBadge.user_id).where(UserBadge.badge_id == badge_id).order_by(UserBadge.awarded_at.desc())).all()
    return _envelope([{"participant": _participant(db, user, reveal_email=True), "awarded_at": award.awarded_at.isoformat()} for award, user in rows])


@router.get("/participants/me/achievements")
def my_achievements(user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = db.execute(select(UserBadge, Badge).join(Badge, Badge.id == UserBadge.badge_id).where(UserBadge.user_id == user.id).order_by(UserBadge.awarded_at.desc())).all()
    return _envelope([{"badge": _badge(badge), "awarded_at": award.awarded_at.isoformat()} for award, badge in rows])


# SETTINGS and aggregate dashboard statistics.

@router.get("/admin/settings")
def get_admin_settings(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(FestivalSetting).order_by(FestivalSetting.key)).all()
    return _envelope({row.key: row.value for row in rows})


@router.get("/admin/activity")
def get_admin_activity(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                       _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = select(AdminActivity).order_by(AdminActivity.created_at.desc())
    return _page(db, query, page, limit, lambda row: {
        "id": str(row.id), "message": row.message,
        "date": row.created_at.replace(tzinfo=timezone.utc).isoformat() if row.created_at.tzinfo is None else row.created_at.isoformat(),
    })


@router.post("/admin/activity", status_code=status.HTTP_201_CREATED)
def create_admin_activity(payload: AdminActivityCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = AdminActivity(admin_id=admin.id, message=payload.message.strip())
    db.add(row)
    db.commit()
    db.refresh(row)
    return _envelope({"id": str(row.id), "message": row.message, "date": row.created_at.isoformat()})


@router.put("/admin/settings/{key}")
def put_admin_setting(key: str, payload: SettingValue, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    if not key or len(key) > 120:
        raise HTTPException(422, "Invalid settings key")
    row = db.get(FestivalSetting, key)
    if row is None:
        row = FestivalSetting(key=key, value=payload.value, updated_by=admin.id)
        db.add(row)
    else:
        row.value = payload.value
        row.updated_by = admin.id
    db.commit()
    return _envelope({"key": key, "value": row.value})


def _dashboard_stats(db: Session):
    count = lambda model, *filters: db.scalar(select(func.count()).select_from(model).where(*filters)) or 0
    return {
        "total_participants": count(User, User.role == UserRole.USER),
        "active_participants": count(User, User.role == UserRole.USER, User.is_active.is_(True)),
        "total_locations": count(Location, Location.is_active.is_(True)),
        "total_restaurants": count(Location, Location.category == LocationCategory.RESTAURANT, Location.is_active.is_(True)),
        "total_artists": count(Artist, Artist.is_active.is_(True)),
        "total_stages": count(Location, Location.category == LocationCategory.STAGE, Location.is_active.is_(True)),
        "total_announcements": count(Announcement),
        "published_announcements": count(Announcement, Announcement.status == "PUBLISHED"),
        "total_badges_awarded": count(UserBadge),
    }


@router.get("/admin/dashboard")
def admin_dashboard(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _envelope(_dashboard_stats(db))


@router.get("/admin/analytics/overview")
def admin_analytics_overview(_admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _envelope(_dashboard_stats(db))
