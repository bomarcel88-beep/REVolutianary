"""Festival locations shared by map categories."""

from datetime import datetime
from enum import Enum
from uuid import UUID, uuid4

from sqlalchemy import Boolean, DateTime, Enum as SQLAlchemyEnum, Index, JSON, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.types import UUIDBinary
from app.models.user import utc_now_naive


class LocationCategory(str, Enum):
    STAGE = "STAGE"
    RESTAURANT = "RESTAURANT"
    BAR = "BAR"
    TOILET = "TOILET"
    MEDICAL = "MEDICAL"
    ENTRANCE = "ENTRANCE"
    PARKING = "PARKING"
    INFO_POINT = "INFO_POINT"
    OTHER = "OTHER"


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (Index("ix_locations_category_active", "category", "is_active"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    category: Mapped[LocationCategory] = mapped_column(
        SQLAlchemyEnum(LocationCategory, name="location_category", native_enum=True,
                       values_callable=lambda enum_type: [item.value for item in enum_type], validate_strings=True),
        nullable=False,
    )
    latitude: Mapped[float] = mapped_column(Numeric(9, 6), nullable=False)
    longitude: Mapped[float] = mapped_column(Numeric(9, 6), nullable=False)
    icon: Mapped[str] = mapped_column(String(40), nullable=False, default="map-pin")
    icon_color: Mapped[str] = mapped_column(String(7), nullable=False, default="#a78bfa")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1", index=True)
    extra_data: Mapped[dict | None] = mapped_column("metadata", JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    restaurant: Mapped["Restaurant | None"] = relationship(back_populates="location", uselist=False)
    stage: Mapped["Stage | None"] = relationship(back_populates="location", uselist=False)
    bar: Mapped["Bar | None"] = relationship(back_populates="location", uselist=False)
    toilet: Mapped["Toilet | None"] = relationship(back_populates="location", uselist=False)
    medical_point: Mapped["MedicalPoint | None"] = relationship(back_populates="location", uselist=False)
    entrance: Mapped["Entrance | None"] = relationship(back_populates="location", uselist=False)
    parking_area: Mapped["ParkingArea | None"] = relationship(back_populates="location", uselist=False)
    info_point: Mapped["InfoPoint | None"] = relationship(back_populates="location", uselist=False)
    other_location: Mapped["OtherLocation | None"] = relationship(back_populates="location", uselist=False)
