"""One-to-one category tables for non-restaurant map markers.

Shared name, coordinates, icon and visibility remain in ``locations``. Each
category table records that the location is an entity of that marker type.
"""

from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.types import UUIDBinary
from app.models.user import utc_now_naive


class MarkerTypeColumns:
    location_id: Mapped[UUID] = mapped_column(
        UUIDBinary(), ForeignKey("locations.id"), primary_key=True, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive
    )


class Stage(MarkerTypeColumns, Base):
    __tablename__ = "stages"
    location: Mapped["Location"] = relationship(back_populates="stage")


class Bar(MarkerTypeColumns, Base):
    __tablename__ = "bars"
    location: Mapped["Location"] = relationship(back_populates="bar")


class Toilet(MarkerTypeColumns, Base):
    __tablename__ = "toilets"
    location: Mapped["Location"] = relationship(back_populates="toilet")


class MedicalPoint(MarkerTypeColumns, Base):
    __tablename__ = "medical_points"
    location: Mapped["Location"] = relationship(back_populates="medical_point")


class Entrance(MarkerTypeColumns, Base):
    __tablename__ = "entrances"
    location: Mapped["Location"] = relationship(back_populates="entrance")


class ParkingArea(MarkerTypeColumns, Base):
    __tablename__ = "parking_areas"
    location: Mapped["Location"] = relationship(back_populates="parking_area")


class InfoPoint(MarkerTypeColumns, Base):
    __tablename__ = "info_points"
    location: Mapped["Location"] = relationship(back_populates="info_point")


class OtherLocation(MarkerTypeColumns, Base):
    __tablename__ = "other_locations"
    location: Mapped["Location"] = relationship(back_populates="other_location")
