"""Restaurant and menu CRUD endpoints."""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_admin
from app.models.location import Location, LocationCategory
from app.models.menu_item import MenuItem
from app.models.restaurant import Restaurant
from app.models.user import User, UserRole, utc_now_naive
from app.schemas.locations import MenuItemCreate, MenuItemOut, MenuItemPatch, RestaurantCreate, RestaurantOut, RestaurantPatch
from app.services.restaurant_service import create_restaurant as create_restaurant_record

router = APIRouter(prefix="", tags=["restaurants and menu"])


def _restaurant_out(row: Restaurant) -> dict:
    location = row.location
    return RestaurantOut(
        id=row.id, location_id=row.location_id, name=location.name, description=location.description,
        category=location.category, latitude=location.latitude, longitude=location.longitude,
        icon=location.icon, icon_color=location.icon_color, is_active=location.is_active and row.is_active,
        restaurant_description=row.restaurant_description, image_url=row.image_url, price_range=row.price_range,
        opening_hours=row.opening_hours, created_at=row.created_at, updated_at=row.updated_at,
    ).model_dump(mode="json")


def _page(items, total: int, page: int, limit: int) -> dict:
    return {"success": True, "data": {"items": items, "total": total, "page": page,
            "limit": limit, "total_pages": (total + limit - 1) // limit}, "meta": {}}


def _get_restaurant(db: Session, restaurant_id: UUID) -> Restaurant:
    row = db.scalar(
        select(Restaurant).join(Restaurant.location).options(joinedload(Restaurant.location))
        .where(Restaurant.id == restaurant_id, Location.category == LocationCategory.RESTAURANT)
    )
    if row is None:
        raise HTTPException(404, "Restaurant not found")
    return row


@router.get("/restaurants")
def list_restaurants(page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
                     is_active: bool | None = None, search: str | None = Query(None, max_length=120),
                     current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    query = select(Restaurant).join(Restaurant.location).options(joinedload(Restaurant.location))
    filters = [Location.category == LocationCategory.RESTAURANT]
    if current_user.role is UserRole.USER:
        filters.extend((Restaurant.is_active.is_(True), Location.is_active.is_(True)))
    elif is_active is not None:
        filters.extend((Restaurant.is_active.is_(is_active), Location.is_active.is_(is_active)))
    if search:
        filters.append(Location.name.ilike(f"%{search}%"))
    query = query.where(*filters)
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(Location.name, Restaurant.id).offset((page - 1) * limit).limit(limit)).unique().all()
    return _page([_restaurant_out(row) for row in rows], total, page, limit)


@router.get("/restaurants/{restaurant_id}")
def get_restaurant(restaurant_id: UUID, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = _get_restaurant(db, restaurant_id)
    if current_user.role is UserRole.USER and not (row.is_active and row.location.is_active):
        raise HTTPException(404, "Restaurant not found")
    return {"success": True, "data": _restaurant_out(row), "meta": {}}


@router.post("/restaurants", status_code=201)
def create_restaurant(payload: RestaurantCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = create_restaurant_record(db, payload)
    return {"success": True, "data": _restaurant_out(row), "meta": {}}


@router.patch("/restaurants/{restaurant_id}")
def update_restaurant(restaurant_id: UUID, payload: RestaurantPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_restaurant(db, restaurant_id)
    values = payload.model_dump(exclude_unset=True)
    restaurant_fields = {"restaurant_description", "image_url", "price_range", "opening_hours"}
    for key, value in values.items():
        if key in restaurant_fields:
            setattr(row, key, str(value) if key == "image_url" and value is not None else value)
            if key == "is_active":
                row.location.is_active = value
        elif key == "metadata":
            row.location.extra_data = value
        else:
            setattr(row.location, key, value)
    row.updated_at = utc_now_naive()
    db.commit()
    db.refresh(row)
    return {"success": True, "data": _restaurant_out(row), "meta": {}}


@router.delete("/restaurants/{restaurant_id}", status_code=204)
def delete_restaurant(restaurant_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_restaurant(db, restaurant_id)
    row.is_active = False
    row.location.is_active = False
    db.commit()
    return Response(status_code=204)


def _get_menu_item(db: Session, item_id: UUID) -> MenuItem:
    row = db.get(MenuItem, item_id)
    if row is None:
        raise HTTPException(404, "Menu item not found")
    return row


@router.get("/restaurants/{restaurant_id}/menu")
def list_menu(restaurant_id: UUID, page: int = Query(1, ge=1), limit: int = Query(20, ge=1, le=100),
              is_available: bool | None = None,
              current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    restaurant = _get_restaurant(db, restaurant_id)
    if current_user.role is UserRole.USER and not (restaurant.is_active and restaurant.location.is_active):
        raise HTTPException(404, "Restaurant not found")
    query = select(MenuItem).where(MenuItem.restaurant_id == restaurant_id)
    if current_user.role is UserRole.USER:
        query = query.where(MenuItem.is_available.is_(True))
    elif is_available is not None:
        query = query.where(MenuItem.is_available.is_(is_available))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    rows = db.scalars(query.order_by(MenuItem.name, MenuItem.id).offset((page - 1) * limit).limit(limit)).all()
    items = [MenuItemOut.model_validate(row).model_dump(mode="json") for row in rows]
    return _page(items, total, page, limit)


@router.post("/restaurants/{restaurant_id}/menu", status_code=201)
def create_menu_item(restaurant_id: UUID, payload: MenuItemCreate, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    _get_restaurant(db, restaurant_id)
    row = MenuItem(restaurant_id=restaurant_id, **payload.model_dump())
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"success": True, "data": MenuItemOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.patch("/menu-items/{item_id}")
def update_menu_item(item_id: UUID, payload: MenuItemPatch, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_menu_item(db, item_id)
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(row, key, value)
    db.commit()
    db.refresh(row)
    return {"success": True, "data": MenuItemOut.model_validate(row).model_dump(mode="json"), "meta": {}}


@router.delete("/menu-items/{item_id}", status_code=204)
def delete_menu_item(item_id: UUID, _admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    row = _get_menu_item(db, item_id)
    row.is_available = False
    db.commit()
    return Response(status_code=204)
