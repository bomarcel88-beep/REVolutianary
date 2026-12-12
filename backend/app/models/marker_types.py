"""One-to-one category tables for non-restaurant map markers.

Shared name, coordinates, icon and visibility remain in ``locations``. Each
category table records that the location is an entity of that marker type.
"""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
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


class Festival(Base):
    __tablename__ = "festivals"
    __table_args__ = (UniqueConstraint("main_stage_id", name="uq_festivals_main_stage"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Europe/Bucharest")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    main_stage_id: Mapped[UUID | None] = mapped_column(ForeignKey("stages.location_id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    stages: Mapped[list["Stage"]] = relationship(foreign_keys="Stage.festival_id", back_populates="festival")
    main_stage: Mapped["Stage | None"] = relationship(foreign_keys=[main_stage_id], post_update=True)


class Stage(MarkerTypeColumns, Base):
    __tablename__ = "stages"
    __table_args__ = (UniqueConstraint("festival_id", "location_id", name="uq_stages_festival_location"),)
    festival_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("festivals.id"), nullable=False, index=True)
    capacity: Mapped[int | None] = mapped_column(Integer)
    facilities: Mapped[list[str] | None] = mapped_column(JSON)
    stage_type: Mapped[str | None] = mapped_column(String(40))
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    location: Mapped["Location"] = relationship(back_populates="stage")
    festival: Mapped[Festival] = relationship(foreign_keys=[festival_id], back_populates="stages")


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
