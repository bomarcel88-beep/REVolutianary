"""Keep the category-specific marker table synchronized with Location CRUD."""

from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.location import Location, LocationCategory
from app.models.marker_types import Bar, Entrance, Festival, InfoPoint, MedicalPoint, OtherLocation, ParkingArea, Stage, Toilet
from app.models.restaurant import Restaurant
from app.models.user import utc_now_naive

TYPE_TABLES = {
    LocationCategory.STAGE: Stage,
    LocationCategory.BAR: Bar,
    LocationCategory.TOILET: Toilet,
    LocationCategory.MEDICAL: MedicalPoint,
    LocationCategory.ENTRANCE: Entrance,
    LocationCategory.PARKING: ParkingArea,
    LocationCategory.INFO_POINT: InfoPoint,
    LocationCategory.OTHER: OtherLocation,
}


def sync_marker_type(
    db: Session,
    location: Location,
    previous_category: LocationCategory | None = None,
    festival_id=None,
) -> None:
    """Upsert the row for the current category and remove stale type links.

    Called in the same SQLAlchemy transaction as the shared Location row. Soft
    deletion does not remove type rows; they remain attached to preserved data.
    """
    for category, model in TYPE_TABLES.items():
        type_record = db.get(model, location.id)
        if category is location.category:
            if type_record is None:
                values = {"location_id": location.id}
                if category is LocationCategory.STAGE:
                    festival = db.get(Festival, festival_id) if festival_id else db.scalar(
                        select(Festival).where(Festival.is_active.is_(True)).order_by(Festival.created_at, Festival.id).limit(1)
                    )
                    if festival is None:
                        raise ValueError("An active festival is required before creating a stage")
                    values["festival_id"] = festival.id
                db.add(model(**values))
            else:
                type_record.updated_at = utc_now_naive()
        elif type_record is not None:
            db.delete(type_record)

    restaurant = db.scalar(select(Restaurant).where(Restaurant.location_id == location.id))
    if location.category is LocationCategory.RESTAURANT:
        if restaurant is None:
            restaurant = Restaurant(id=uuid4(), location_id=location.id, is_active=location.is_active)
            db.add(restaurant)
        else:
            restaurant.is_active = location.is_active
            restaurant.updated_at = utc_now_naive()
    elif previous_category is LocationCategory.RESTAURANT and restaurant is not None:
        restaurant.is_active = False
