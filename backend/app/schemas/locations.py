"""Location, restaurant and menu API schemas."""

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator

from app.models.location import LocationCategory


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)


class LocationFields(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    category: LocationCategory
    latitude: float = Field(ge=-85, le=85)
    longitude: float = Field(ge=-180, le=180)
    icon: str = Field(default="map-pin", min_length=1, max_length=40)
    icon_color: str = Field(default="#a78bfa", pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool = True
    metadata: dict[str, Any] | None = None


class LocationCreate(LocationFields):
    pass


class LocationPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    category: LocationCategory | None = None
    latitude: float | None = Field(default=None, ge=-85, le=85)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    icon_color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool | None = None
    metadata: dict[str, Any] | None = None


class LocationOut(ORMModel):
    id: UUID
    name: str
    description: str | None
    category: LocationCategory
    latitude: Decimal
    longitude: Decimal
    icon: str
    icon_color: str
    is_active: bool
    metadata: dict[str, Any] | None = Field(validation_alias="extra_data")
    created_at: datetime
    updated_at: datetime


class RestaurantCreate(LocationFields):
    category: LocationCategory = LocationCategory.RESTAURANT
    restaurant_description: str | None = Field(default=None, max_length=1000)
    image_url: HttpUrl | None = None
    price_range: str | None = Field(default=None, max_length=30)
    opening_hours: dict[str, Any] | None = None

    @field_validator("category")
    @classmethod
    def restaurant_category_only(cls, value: LocationCategory) -> LocationCategory:
        if value is not LocationCategory.RESTAURANT:
            raise ValueError("Restaurant locations must use category RESTAURANT")
        return value


class RestaurantPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    latitude: float | None = Field(default=None, ge=-85, le=85)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    icon_color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool | None = None
    metadata: dict[str, Any] | None = None
    restaurant_description: str | None = Field(default=None, max_length=1000)
    image_url: HttpUrl | None = None
    price_range: str | None = Field(default=None, max_length=30)
    opening_hours: dict[str, Any] | None = None
    menu_enabled: bool | None = None


class RestaurantOut(ORMModel):
    id: UUID
    location_id: UUID
    name: str
    description: str | None
    category: LocationCategory
    latitude: Decimal
    longitude: Decimal
    icon: str
    icon_color: str
    is_active: bool
    restaurant_description: str | None
    image_url: str | None
    price_range: str | None
    opening_hours: dict[str, Any] | None
    menu_enabled: bool
    created_at: datetime
    updated_at: datetime


class MenuItemCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    price: Decimal = Field(ge=Decimal("0"), max_digits=10, decimal_places=2)
    currency: str = Field(default="RON", min_length=3, max_length=3, pattern=r"^[A-Z]{3}$")
    image_url: HttpUrl | None = None
    category: str | None = Field(default=None, max_length=80)
    is_available: bool = True


class MenuItemPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    price: Decimal | None = Field(default=None, ge=Decimal("0"), max_digits=10, decimal_places=2)
    currency: str | None = Field(default=None, min_length=3, max_length=3, pattern=r"^[A-Z]{3}$")
    image_url: HttpUrl | None = None
    category: str | None = Field(default=None, max_length=80)
    is_available: bool | None = None


class MenuItemUpsert(MenuItemCreate):
    id: UUID | None = None


class MenuReplaceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[MenuItemUpsert] = Field(max_length=250)


class MenuItemOut(ORMModel):
    id: UUID
    restaurant_id: UUID
    name: str
    description: str | None
    price: Decimal
    currency: str
    image_url: str | None
    category: str | None
    is_available: bool
    created_at: datetime
    updated_at: datetime
