"""Transactional restaurant workflows."""

from uuid import uuid4

from sqlalchemy.orm import Session

from app.models.location import Location, LocationCategory
from app.models.restaurant import Restaurant
from app.schemas.locations import RestaurantCreate


def create_restaurant(db: Session, payload: RestaurantCreate) -> Restaurant:
    """Create the map location and restaurant detail row atomically."""
    values = payload.model_dump()
    restaurant_values = {
        key: values.pop(key)
        for key in ("restaurant_description", "image_url", "price_range", "opening_hours")
    }
    if restaurant_values["image_url"] is not None:
        restaurant_values["image_url"] = str(restaurant_values["image_url"])
    values["category"] = LocationCategory.RESTAURANT
    values["extra_data"] = values.pop("metadata")
    location = Location(**values)
    restaurant = Restaurant(id=uuid4(), location=location, **restaurant_values)
    try:
        db.add(restaurant)
        db.commit()
        db.refresh(restaurant)
        return restaurant
    except Exception:
        db.rollback()
        raise
