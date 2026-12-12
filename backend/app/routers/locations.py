"""CRUD endpoints for festival map locations."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_admin
from app.models.location import Location, LocationCategory
from app.models.user import User, UserRole
from app.schemas.locations import LocationCreate, LocationOut, LocationPatch
from app.services.marker_type_service import sync_marker_type

router = APIRouter(prefix="/locations", tags=["locations"])


def _page(items, total: int, page: int, limit: int) -> dict:
    return {"success": True, "data": {"items": items, "total": total, "page": page,
            "limit": limit, "total_pages": (total + limit - 1) // limit}, "meta": {}}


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
        db.add(row)
        db.flush()
        sync_marker_type(db, row)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return {"success": True, "data": LocationOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.patch("/{location_id}")
def update_location(location_id: UUID, payload: LocationPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(Location, location_id)
    if row is None:
        raise HTTPException(404, "Location not found")
    previous_category = row.category
    values = payload.model_dump(exclude_unset=True)
    if "metadata" in values:
        row.extra_data = values.pop("metadata")
    for key, value in values.items():
        setattr(row, key, value)
    try:
        sync_marker_type(db, row, previous_category)
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(row)
    return {"success": True, "data": LocationOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.delete("/{location_id}", status_code=204)
def delete_location(location_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = db.get(Location, location_id)
    if row is None:
        raise HTTPException(404, "Location not found")
    row.is_active = False
    if row.restaurant is not None:
        row.restaurant.is_active = False
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
