"""Request and response models for festival content modules."""

from datetime import datetime, timezone
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

from app.models.location import LocationCategory
from app.schemas.locations import LocationCreate, LocationOut, ORMModel


def _require_offset(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("Datetime values must include a UTC offset")
    return value


def _require_utc(value: datetime) -> datetime:
    return _require_offset(value).astimezone(timezone.utc)


class StageCreate(LocationCreate):
    festival_id: UUID | None = None
    is_main_stage: bool = False
    capacity: int | None = Field(default=None, ge=1, le=500_000)
    facilities: list[str] | None = None
    stage_type: str | None = Field(default=None, max_length=40)

    @field_validator("category")
    @classmethod
    def stage_category_only(cls, value: LocationCategory) -> LocationCategory:
        if value is not LocationCategory.STAGE:
            raise ValueError("Stage records must use category STAGE")
        return value


class StagePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=5000)
    latitude: float | None = Field(default=None, ge=-85, le=85)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    icon: str | None = Field(default=None, min_length=1, max_length=40)
    icon_color: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    is_active: bool | None = None
    metadata: dict[str, Any] | None = None
    capacity: int | None = Field(default=None, ge=1, le=500_000)
    facilities: list[str] | None = None
    stage_type: str | None = Field(default=None, max_length=40)
    is_main_stage: bool | None = None


class StageOut(LocationOut):
    festival_id: UUID
    festival_timezone: str
    is_main_stage: bool = False
    capacity: int | None = None
    facilities: list[str] | None = None
    stage_type: str | None = None


class ArtistCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    image_url: HttpUrl | None = None
    photo: str | None = Field(default=None, max_length=1_500_000)
    genre: str | None = Field(default=None, max_length=100)
    social_links: dict[str, str] | None = None
    is_active: bool = True


class ArtistPatch(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    image_url: HttpUrl | None = None
    photo: str | None = Field(default=None, max_length=1_500_000)
    genre: str | None = Field(default=None, max_length=100)
    social_links: dict[str, str] | None = None
    is_active: bool | None = None


class ArtistOut(ORMModel):
    id: UUID
    name: str
    description: str | None
    image_url: str | None
    genre: str | None
    social_links: dict[str, str] | None
    is_active: bool
    extra_data: dict[str, Any] | None = None
    created_at: datetime
    updated_at: datetime


class PerformanceCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    artist_id: UUID
    stage_id: UUID
    festival_id: UUID | None = None
    start_time: datetime
    end_time: datetime
    description: str | None = None
    status: Literal["DRAFT", "PUBLISHED", "CANCELLED"] = "DRAFT"

    @field_validator("start_time", "end_time")
    @classmethod
    def datetimes_are_utc(cls, value: datetime) -> datetime:
        return _require_offset(value)

    @model_validator(mode="after")
    def valid_interval(self):
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class PerformancePatch(BaseModel):
    model_config = ConfigDict(extra="allow")
    artist_id: UUID | None = None
    stage_id: UUID | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    description: str | None = None
    status: Literal["DRAFT", "PUBLISHED", "CANCELLED"] | None = None

    @field_validator("start_time", "end_time")
    @classmethod
    def datetimes_are_utc(cls, value: datetime | None) -> datetime | None:
        return _require_offset(value) if value is not None else None


class PerformanceOut(ORMModel):
    id: UUID
    festival_id: UUID
    festival_timezone: str
    artist_id: UUID
    stage_id: UUID
    start_time: datetime
    end_time: datetime
    description: str | None
    status: str
    artist_name: str | None = None
    artist_image_url: str | None = None
    stage_name: str | None = None
    extra_data: dict[str, Any] | None = None
    created_at: datetime
    updated_at: datetime

    @field_validator("start_time", "end_time", mode="before")
    @classmethod
    def serialize_as_utc(cls, value: datetime) -> datetime:
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


class FestivalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=160)
    timezone: str = Field(default="Europe/Bucharest", min_length=1, max_length=64)
    is_active: bool = False

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


class FestivalPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=160)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    is_active: bool | None = None

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str | None) -> str | None:
        if value is not None:
            try:
                ZoneInfo(value)
            except ZoneInfoNotFoundError as exc:
                raise ValueError("timezone must be a valid IANA timezone") from exc
        return value


class FestivalOut(BaseModel):
    id: UUID
    name: str
    timezone: str
    is_active: bool
    main_stage_id: UUID | None
    created_at: datetime
    updated_at: datetime


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    title: str = Field(min_length=1, max_length=180)
    message: str = Field(min_length=1)
    type: Literal["GENERAL", "SCHEDULE", "ARTIST", "WEATHER", "SAFETY", "EMERGENCY"] = "GENERAL"
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"] = "NORMAL"
    status: Literal["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"] = "DRAFT"
    publish_at: datetime | None = None
    expires_at: datetime | None = None
    target_user_ids: list[UUID] | None = Field(default=None, max_length=500)

    @field_validator("target_user_ids")
    @classmethod
    def selected_audience_must_be_nonempty_and_unique(cls, value: list[UUID] | None) -> list[UUID] | None:
        if value is not None and (not value or len(set(value)) != len(value)):
            raise ValueError("target_user_ids must contain unique user IDs")
        return value

    @field_validator("publish_at", "expires_at")
    @classmethod
    def datetimes_are_utc(cls, value: datetime | None) -> datetime | None:
        return _require_utc(value) if value is not None else None

    @model_validator(mode="after")
    def publication_fields_are_consistent(self):
        if self.expires_at is not None and self.publish_at is not None and self.expires_at <= self.publish_at:
            raise ValueError("expires_at must be later than publish_at")
        if self.status == "SCHEDULED" and self.publish_at is None:
            raise ValueError("publish_at is required for scheduled announcements")
        return self


class AnnouncementPatch(BaseModel):
    model_config = ConfigDict(extra="allow")
    title: str | None = Field(default=None, min_length=1, max_length=180)
    message: str | None = None
    type: Literal["GENERAL", "SCHEDULE", "ARTIST", "WEATHER", "SAFETY", "EMERGENCY"] | None = None
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"] | None = None
    status: Literal["DRAFT", "SCHEDULED", "PUBLISHED", "ARCHIVED"] | None = None
    publish_at: datetime | None = None
    expires_at: datetime | None = None
    target_user_ids: list[UUID] | None = Field(default=None, max_length=500)

    @field_validator("target_user_ids")
    @classmethod
    def selected_audience_must_be_nonempty_and_unique(cls, value: list[UUID] | None) -> list[UUID] | None:
        if value is not None and (not value or len(set(value)) != len(value)):
            raise ValueError("target_user_ids must contain unique user IDs")
        return value

    @field_validator("publish_at", "expires_at")
    @classmethod
    def datetimes_are_utc(cls, value: datetime | None) -> datetime | None:
        return _require_utc(value) if value is not None else None

    @model_validator(mode="after")
    def expiry_must_follow_publication(self):
        if self.expires_at is not None and self.publish_at is not None and self.expires_at <= self.publish_at:
            raise ValueError("expires_at must be later than publish_at")
        return self


class AnnouncementOut(ORMModel):
    id: UUID
    title: str
    message: str
    type: str
    priority: str
    status: str
    publish_at: datetime | None
    expires_at: datetime | None
    created_by: UUID | None
    extra_data: dict[str, Any] | None = None
    created_at: datetime
    updated_at: datetime


class ParticipantPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str | None = Field(default=None, min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")
    full_name: str | None = Field(default=None, max_length=160)
    display_name: str | None = Field(default=None, max_length=160)
    bio: str | None = Field(default=None, max_length=500)
    preferences: dict[str, Any] | None = None


class ParticipantAdminPatch(ParticipantPatch):
    status: Literal["active", "suspended"] | None = None
    ticket_type: Literal["standard", "vip"] | None = None


class ParticipantPreferencesPatch(BaseModel):
    preferences: dict[str, Any]


class ParticipantOut(BaseModel):
    id: UUID
    username: str | None
    full_name: str | None
    display_name: str | None = None
    bio: str | None = None
    avatar_url: str | None = None
    visibility: dict[str, bool] = Field(default_factory=dict)
    preferences: dict[str, Any] | None = None
    status: Literal["active", "suspended"]
    ticket: Literal["standard", "vip"]
    created_at: datetime
    email: str | None = None


class ProfileVisibilityPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile: bool | None = None
    bio: bool | None = None
    avatar: bool | None = None

    @model_validator(mode="after")
    def at_least_one_setting(self):
        if not self.model_fields_set:
            raise ValueError("At least one visibility setting is required")
        return self


class BadgeCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    icon: str | None = Field(default=None, max_length=80)
    category: str | None = Field(default=None, max_length=60)
    rarity: str = Field(default="COMMON", max_length=24)
    points: int = Field(default=0, ge=0, le=1_000_000)
    is_active: bool = True
    rules: dict[str, Any] | None = None


class BadgePatch(BaseModel):
    model_config = ConfigDict(extra="allow")
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    icon: str | None = Field(default=None, max_length=80)
    category: str | None = Field(default=None, max_length=60)
    rarity: str | None = Field(default=None, max_length=24)
    points: int | None = Field(default=None, ge=0, le=1_000_000)
    is_active: bool | None = None
    rules: dict[str, Any] | None = None


class BadgeOut(ORMModel):
    id: UUID
    name: str
    description: str | None
    icon: str | None
    category: str | None
    rarity: str
    points: int
    is_active: bool
    rules: dict[str, Any] | None
    extra_data: dict[str, Any] | None = None
    created_at: datetime
    updated_at: datetime


class AwardBadgeRequest(BaseModel):
    user_id: UUID


class ParticipantStatusRequest(BaseModel):
    status: Literal["active", "suspended"]


class SocialPostCreate(BaseModel):
    model_config = ConfigDict(extra="allow")
    content: str = Field(min_length=1, max_length=5000)
    image_url: HttpUrl | None = None
    extra_data: dict[str, Any] | None = None


class SocialReportCreate(BaseModel):
    post_id: UUID
    reason: str = Field(min_length=3, max_length=500)


class SocialReportPatch(BaseModel):
    status: Literal["OPEN", "RESOLVED", "REJECTED"]


class SettingValue(BaseModel):
    value: dict[str, Any]


class AdminActivityCreate(BaseModel):
    message: str = Field(min_length=1, max_length=500)


class FriendSearchOut(BaseModel):
    id: UUID
    username: str | None
    display_name: str | None


class FriendRequestOut(BaseModel):
    id: UUID
    status: Literal["PENDING", "ACCEPTED", "REJECTED", "CANCELLED"]
    requester_id: UUID
    recipient_id: UUID
    created_at: datetime
    updated_at: datetime
    participant: FriendSearchOut | None = None


class WebSocketTicketOut(BaseModel):
    ticket: str
    expires_in: int
