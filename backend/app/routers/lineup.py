"""Festival metadata and live lineup projections."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.dependencies import require_admin
from app.models import Artist, Festival, Location, LocationCategory, Performance, Stage, User
from app.schemas.features import FestivalCreate, FestivalOut, FestivalPatch
from app.services.lineup_service import active_festival, lock_festival, serialize_datetime
from app.websockets.manager import manager
from app.routers.features import _envelope, _page, _performance, _stage

router = APIRouter(tags=["lineup"])


async def _broadcast_main_stage(festival: Festival) -> None:
    try:
        await manager.broadcast({"type": "lineup.main_stage_changed", "data": {
            "festival_id": str(festival.id),
            "stage_id": str(festival.main_stage_id) if festival.is_active and festival.main_stage_id else None,
            "festival_timezone": festival.timezone,
            "festival_active": festival.is_active,
        }})
    except Exception:
        return


def _festival(row: Festival) -> dict:
    created_at = row.created_at.replace(tzinfo=timezone.utc) if row.created_at.tzinfo is None else row.created_at
    updated_at = row.updated_at.replace(tzinfo=timezone.utc) if row.updated_at.tzinfo is None else row.updated_at
    return FestivalOut(
        id=row.id, name=row.name, timezone=row.timezone, is_active=row.is_active,
        main_stage_id=row.main_stage_id, created_at=created_at, updated_at=updated_at,
    ).model_dump(mode="json")


@router.get("/festivals")
def list_active_festivals(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                          db: Session = Depends(get_db)):
    query = select(Festival).where(Festival.is_active.is_(True)).order_by(Festival.created_at.desc(), Festival.id)
    return _page(db, query, page, limit, _festival)


@router.get("/festivals/active")
def get_active_festival(db: Session = Depends(get_db)):
    return _envelope(_festival(active_festival(db)))


@router.get("/festivals/{festival_id}")
def get_festival(festival_id: UUID, db: Session = Depends(get_db)):
    row = db.get(Festival, festival_id)
    if row is None or not row.is_active:
        raise HTTPException(404, "Festival not found")
    return _envelope(_festival(row))


@router.get("/admin/festivals")
def list_admin_festivals(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                         _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return _page(db, select(Festival).order_by(Festival.created_at.desc(), Festival.id), page, limit, _festival)


@router.post("/admin/festivals", status_code=status.HTTP_201_CREATED)
async def create_festival(payload: FestivalCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        if payload.is_active:
            db.scalars(select(Festival).order_by(Festival.id).with_for_update()).all()
            for existing in db.scalars(select(Festival).where(Festival.is_active.is_(True))).all():
                existing.is_active = False
        row = Festival(name=payload.name.strip(), timezone=payload.timezone, is_active=payload.is_active)
        db.add(row)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    if row.is_active:
        await _broadcast_main_stage(row)
    return _envelope(_festival(row))


@router.patch("/admin/festivals/{festival_id}")
async def update_festival(festival_id: UUID, payload: FestivalPatch,
                          _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    values = payload.model_dump(exclude_unset=True)
    if values.get("is_active") is True:
        festivals = db.scalars(select(Festival).order_by(Festival.id).with_for_update()).all()
        row = next((festival for festival in festivals if festival.id == festival_id), None)
        if row is None:
            raise HTTPException(404, "Festival not found")
    else:
        row = lock_festival(db, festival_id)
    was_active = row.is_active
    if values.get("is_active") is True:
        for existing in db.scalars(select(Festival).where(Festival.is_active.is_(True), Festival.id != row.id)).all():
            existing.is_active = False
    for key, value in values.items():
        setattr(row, key, value)
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    if was_active != row.is_active:
        await _broadcast_main_stage(row)
    return _envelope(_festival(row))


def _live_performance(db: Session, row: Performance | None):
    if row is None:
        return None
    return _performance(db, row)


@router.get("/performances/current")
def current_performances(festival_id: UUID | None = None, page: int = Query(1, ge=1),
                         limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    festival = db.get(Festival, festival_id) if festival_id else active_festival(db)
    if festival is None or not festival.is_active:
        raise HTTPException(404, "Festival not found")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    query = select(Performance).join(Artist).join(Location, Location.id == Performance.stage_id).options(
        joinedload(Performance.artist)
    ).where(
        Performance.festival_id == festival.id,
        Performance.status == "PUBLISHED",
        Performance.start_time <= now,
        Performance.end_time > now,
        Artist.is_active.is_(True), Location.is_active.is_(True), Location.category == LocationCategory.STAGE,
    ).order_by(Performance.start_time, Performance.id)
    return _page(db, query, page, limit, lambda row: _performance(db, row))


@router.get("/performances/upcoming")
def upcoming_performances(festival_id: UUID | None = None, page: int = Query(1, ge=1),
                          limit: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    festival = db.get(Festival, festival_id) if festival_id else active_festival(db)
    if festival is None or not festival.is_active:
        raise HTTPException(404, "Festival not found")
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    query = select(Performance).join(Artist).join(Location, Location.id == Performance.stage_id).options(
        joinedload(Performance.artist)
    ).where(
        Performance.festival_id == festival.id,
        Performance.status == "PUBLISHED",
        Performance.start_time > now,
        Artist.is_active.is_(True), Location.is_active.is_(True), Location.category == LocationCategory.STAGE,
    ).order_by(Performance.start_time, Performance.id)
    return _page(db, query, page, limit, lambda row: _performance(db, row))


@router.get("/main-stage")
def main_stage_status(festival_id: UUID | None = None, db: Session = Depends(get_db)):
    festival = db.get(Festival, festival_id) if festival_id else active_festival(db)
    if festival is None or not festival.is_active:
        raise HTTPException(404, "Festival not found")
    now = datetime.now(timezone.utc)
    stage_id = festival.main_stage_id
    stage_location = db.get(Location, stage_id) if stage_id else None
    stage = db.get(Stage, stage_id) if stage_id and stage_location and stage_location.is_active else None
    now_naive = now.replace(tzinfo=None)
    current = upcoming = None
    if stage is not None:
        base = select(Performance).join(Artist).join(Location, Location.id == Performance.stage_id).options(
            joinedload(Performance.artist)
        ).where(
            Performance.festival_id == festival.id,
            Performance.stage_id == stage.location_id,
            Performance.status == "PUBLISHED",
            Artist.is_active.is_(True), Location.is_active.is_(True), Location.category == LocationCategory.STAGE,
        )
        current = db.scalar(base.where(Performance.start_time <= now_naive, Performance.end_time > now_naive)
                            .order_by(Performance.start_time).limit(1))
        upcoming = db.scalar(base.where(Performance.start_time > now_naive)
                             .order_by(Performance.start_time).limit(1))
    seconds_until_next = max(0, int((upcoming.start_time - now_naive).total_seconds())) if upcoming else None
    return _envelope({
        "festival_id": str(festival.id), "festival_timezone": festival.timezone,
        "now_utc": serialize_datetime(now),
        "stage": _stage(db, stage_location) if stage is not None else None,
        "current": _live_performance(db, current),
        "upcoming": _live_performance(db, upcoming),
        "seconds_until_next": seconds_until_next,
    })
