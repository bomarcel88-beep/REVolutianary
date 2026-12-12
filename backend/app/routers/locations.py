"""CRUD endpoints for festival map locations."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_admin
from app.models.features import Performance
from app.models.location import Location, LocationCategory
from app.models.marker_types import Festival, Stage
from app.models.user import User, UserRole
from app.schemas.locations import LocationCreate, LocationOut, LocationPatch
from app.services.lineup_service import active_festival, lock_festival
from app.services.marker_type_service import sync_marker_type
from app.websockets.manager import manager

router = APIRouter(prefix="/locations", tags=["locations"])


def _page(items, total: int, page: int, limit: int) -> dict:
    return {"success": True, "data": {"items": items, "total": total, "page": page,
            "limit": limit, "total_pages": (total + limit - 1) // limit}, "meta": {}}


async def _broadcast_main_stage(festival: Festival) -> None:
    try:
        await manager.broadcast({"type": "lineup.main_stage_changed", "data": {
            "festival_id": str(festival.id),
            "stage_id": str(festival.main_stage_id) if festival.is_active and festival.main_stage_id else None,
            "festival_timezone": festival.timezone,
            "festival_active": festival.is_active,
        }})
    except Exception:
        # A committed location change must not fail because a socket disconnected.
        return


@router.get("")
def list_locations(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                   category: LocationCategory | None = None, is_active: bool | None = None,
                   search: str | None = Query(None, max_length=120),
                   current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(Location)
    filters = []
    if current_user.role is UserRole.USER:
        filters.append(Location.is_active.is_(True))
    elif is_active is not None:
        filters.append(Location.is_active.is_(is_active))
    if category is not None:
        filters.append(Location.category == category)
    if search:
        filters.append(or_(Location.name.ilike(f"%{search}%"), Location.description.ilike(f"%{search}%")))
    query = query.where(*filters)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Location.name, Location.id).offset((page - 1) * limit).limit(limit)).all()
    items = [LocationOut.model_validate(row).model_dump(mode="json") for row in rows]
    return _page(items, total, page, limit)


@router.get("/{location_id}")
def get_location(location_id: UUID, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(Location, location_id)
    if row is None or (current_user.role is UserRole.USER and not row.is_active):
        raise HTTPException(404, "Location not found")
    return {"success": True, "data": LocationOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.post("", status_code=201)
def create_location(payload: LocationCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = Location(**payload.model_dump(exclude={"metadata"}), extra_data=payload.metadata)
    try:
        festival = active_festival(db, lock=True) if row.category is LocationCategory.STAGE else None
        db.add(row)
        db.flush()
        sync_marker_type(db, row, festival_id=festival.id if festival else None)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return {"success": True, "data": LocationOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.patch("/{location_id}")
async def update_location(location_id: UUID, payload: LocationPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(Location, location_id)
    if row is None:
        raise HTTPException(404, "Location not found")
    previous_category = row.category
    values = payload.model_dump(exclude_unset=True)
    if "category" in values and values["category"] is None:
        raise HTTPException(422, "category cannot be null")
    target_category = values.get("category", previous_category)
    stage = db.get(Stage, location_id) if previous_category is LocationCategory.STAGE else None
    festival = None
    if stage is not None:
        festival = lock_festival(db, stage.festival_id)
    elif target_category is LocationCategory.STAGE:
        festival = active_festival(db, lock=True)

    # Changing a stage's category removes its typed row. Keep historical and
    # cancelled performances intact by refusing that operation while referenced.
    if stage is not None and target_category is not LocationCategory.STAGE:
        has_performances = db.scalar(select(Performance.id).where(Performance.stage_id == location_id).limit(1))
        if has_performances is not None:
            db.rollback()
            raise HTTPException(409, "A stage referenced by performances cannot change category")

    main_stage_changed = bool(
        stage is not None
        and festival is not None
        and festival.main_stage_id == location_id
        and (target_category is not LocationCategory.STAGE or values.get("is_active") is False)
    )
    if main_stage_changed:
        festival.main_stage_id = None
    if "metadata" in values:
        row.extra_data = values.pop("metadata")
    for key, value in values.items():
        setattr(row, key, value)
    try:
        sync_marker_type(db, row, previous_category, festival_id=festival.id if festival else None)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    if main_stage_changed:
        await _broadcast_main_stage(festival)
    return {"success": True, "data": LocationOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.delete("/{location_id}", status_code=204)
async def delete_location(location_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(Location, location_id)
    if row is None:
        raise HTTPException(404, "Location not found")
    stage = db.get(Stage, location_id) if row.category is LocationCategory.STAGE else None
    festival = lock_festival(db, stage.festival_id) if stage is not None else None
    main_stage_changed = bool(festival is not None and festival.main_stage_id == location_id)
    if main_stage_changed:
        festival.main_stage_id = None
    row.is_active = False
    if row.restaurant is not None:
        row.restaurant.is_active = False
    db.commit()
    if main_stage_changed:
        await _broadcast_main_stage(festival)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
