"""Relational models for festival content and participant features."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.core.types import UUIDBinary
from app.models.user import utc_now_naive


class Artist(Base):
    __tablename__ = "artists"
    __table_args__ = (Index("ix_artists_active_name", "is_active", "name"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(String(2048))
    genre: Mapped[str | None] = mapped_column(String(100))
    social_links: Mapped[dict | None] = mapped_column(JSON)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    performances: Mapped[list["Performance"]] = relationship(back_populates="artist")
    favorites: Mapped[list["FavoriteArtist"]] = relationship(back_populates="artist")


class Performance(Base):
    __tablename__ = "performances"
    __table_args__ = (
        Index("ix_performances_stage_start", "stage_id", "start_time"),
        Index("ix_performances_status_start", "status", "start_time"),
        ForeignKeyConstraint(
            ["festival_id", "stage_id"], ["stages.festival_id", "stages.location_id"],
            name="fk_performances_festival_stage_stages",
        ),
    )

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    festival_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("festivals.id"), nullable=False, index=True)
    artist_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("artists.id"), nullable=False)
    stage_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("stages.location_id"), nullable=False)
    start_time: Mapped[datetime] = mapped_column(DateTime(), nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime(), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT", server_default="DRAFT")
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    artist: Mapped[Artist] = relationship(back_populates="performances")
    festival: Mapped["Festival"] = relationship()
    scheduled_by: Mapped[list["ParticipantSchedule"]] = relationship(back_populates="performance")


class Announcement(Base):
    __tablename__ = "announcements"
    __table_args__ = (Index("ix_announcements_status_publish", "status", "publish_at"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    announcement_type: Mapped[str] = mapped_column(String(24), nullable=False, default="GENERAL")
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="NORMAL")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="DRAFT")
    target_scope: Mapped[str] = mapped_column(String(12), nullable=False, default="ALL", server_default="ALL")
    publish_at: Mapped[datetime | None] = mapped_column(DateTime())
    published_at: Mapped[datetime | None] = mapped_column(DateTime())
    expires_at: Mapped[datetime | None] = mapped_column(DateTime())
    created_by: Mapped[UUID | None] = mapped_column(UUIDBinary(), ForeignKey("users.id"))
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    reads: Mapped[list["AnnouncementRead"]] = relationship(back_populates="announcement")
    recipients: Mapped[list["AnnouncementRecipient"]] = relationship(back_populates="announcement")


class AnnouncementRecipient(Base):
    """Persisted audience membership and delivery receipt for an announcement."""
    __tablename__ = "announcement_recipients"
    __table_args__ = (Index("ix_announcement_recipients_user_delivered", "user_id", "delivered_at"),)

    announcement_id: Mapped[UUID] = mapped_column(
        UUIDBinary(), ForeignKey("announcements.id"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), primary_key=True)
    delivered_at: Mapped[datetime | None] = mapped_column(DateTime())
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)

    announcement: Mapped[Announcement] = relationship(back_populates="recipients")


class Notification(Base):
    """Unique automated notification event, separate from admin announcements."""
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("event_key", name="uq_notifications_event_key"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    notification_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    event_key: Mapped[str] = mapped_column(String(191), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="NORMAL", server_default="NORMAL")
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime())

    recipients: Mapped[list["UserNotification"]] = relationship(back_populates="notification")


class UserNotification(Base):
    """Per-user delivery and read state for automated notifications."""
    __tablename__ = "user_notifications"
    __table_args__ = (
        UniqueConstraint("notification_id", "user_id", name="uq_user_notifications_notification_user"),
        Index("ix_user_notifications_user_created", "user_id", "created_at"),
    )

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    notification_id: Mapped[UUID] = mapped_column(
        UUIDBinary(), ForeignKey("notifications.id"), nullable=False
    )
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    read_at: Mapped[datetime | None] = mapped_column(DateTime())

    notification: Mapped[Notification] = relationship(back_populates="recipients")


class AnnouncementRead(Base):
    __tablename__ = "announcement_reads"
    __table_args__ = (UniqueConstraint("announcement_id", "user_id", name="uq_announcement_reads_announcement_user"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    announcement_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("announcements.id"), nullable=False, index=True)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    read_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)

    announcement: Mapped[Announcement] = relationship(back_populates="reads")


class ParticipantProfile(Base):
    __tablename__ = "participant_profiles"

    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), primary_key=True)
    username: Mapped[str | None] = mapped_column(String(32), unique=True)
    display_name: Mapped[str | None] = mapped_column(String(160))
    full_name: Mapped[str | None] = mapped_column(String(160))
    bio: Mapped[str | None] = mapped_column(Text)
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    visibility: Mapped[dict | None] = mapped_column(JSON)
    ticket_type: Mapped[str] = mapped_column(String(24), nullable=False, default="standard", server_default="standard")
    preferences: Mapped[dict | None] = mapped_column(JSON)
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    user: Mapped["User"] = relationship()


class Badge(Base):
    __tablename__ = "badges"
    __table_args__ = (Index("ix_badges_active_name", "is_active", "name"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    name: Mapped[str] = mapped_column(String(120), nullable=False, unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    icon: Mapped[str | None] = mapped_column(String(80))
    category: Mapped[str | None] = mapped_column(String(60))
    rarity: Mapped[str] = mapped_column(String(24), nullable=False, default="COMMON")
    points: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="1")
    rules: Mapped[dict | None] = mapped_column(JSON)
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)

    awards: Mapped[list["UserBadge"]] = relationship(back_populates="badge")


class UserBadge(Base):
    __tablename__ = "user_badges"
    __table_args__ = (UniqueConstraint("user_id", "badge_id", name="uq_user_badges_user_badge"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    badge_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("badges.id"), nullable=False, index=True)
    awarded_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    awarded_by: Mapped[UUID | None] = mapped_column(UUIDBinary(), ForeignKey("users.id"))

    badge: Mapped[Badge] = relationship(back_populates="awards")


class SocialPost(Base):
    __tablename__ = "social_posts"
    __table_args__ = (Index("ix_social_posts_status_created", "status", "created_at"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    author_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="PUBLISHED")
    extra_data: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)


class SocialPostLike(Base):
    __tablename__ = "social_post_likes"
    __table_args__ = (UniqueConstraint("post_id", "user_id", name="uq_social_post_likes_post_user"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("social_posts.id"), nullable=False, index=True)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)


class SocialPostReport(Base):
    __tablename__ = "social_post_reports"

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    post_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("social_posts.id"), nullable=False, index=True)
    reporter_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="OPEN", server_default="OPEN")
    resolved_by: Mapped[UUID | None] = mapped_column(UUIDBinary(), ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)


class FavoriteArtist(Base):
    __tablename__ = "favorite_artists"
    __table_args__ = (UniqueConstraint("user_id", "artist_id", name="uq_favorite_artists_user_artist"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    artist_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("artists.id"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)

    artist: Mapped[Artist] = relationship(back_populates="favorites")


class ParticipantSchedule(Base):
    __tablename__ = "participant_schedules"
    __table_args__ = (UniqueConstraint("user_id", "performance_id", name="uq_participant_schedules_user_performance"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    performance_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("performances.id"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)

    performance: Mapped[Performance] = relationship(back_populates="scheduled_by")


class Friendship(Base):
    """One canonical row per unordered user pair, with the current request state."""
    __tablename__ = "friendships"
    __table_args__ = (
        UniqueConstraint("user_low_id", "user_high_id", name="uq_friendships_user_pair"),
        Index("ix_friendships_recipient_status", "recipient_id", "status"),
        Index("ix_friendships_requester_status", "requester_id", "status"),
    )

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    user_low_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False)
    user_high_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False)
    requester_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False)
    recipient_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="PENDING")
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)


class WebSocketTicket(Base):
    """Short-lived single-use credentials for browser WebSocket handshakes."""
    __tablename__ = "websocket_tickets"
    __table_args__ = (Index("ix_websocket_tickets_expires_at", "expires_at"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime())
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)


class FriendPresence(Base):
    """Voluntarily shared approximate festival zone; never stores GPS coordinates."""
    __tablename__ = "friend_presences"
    __table_args__ = (Index("ix_friend_presences_festival_expiry", "festival_id", "expires_at"),)

    user_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), primary_key=True)
    festival_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("festivals.id"), primary_key=True)
    zone_id: Mapped[UUID | None] = mapped_column(UUIDBinary(), ForeignKey("locations.id"))
    sharing_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime())


class FestivalSetting(Base):
    __tablename__ = "festival_settings"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, nullable=False)
    updated_by: Mapped[UUID | None] = mapped_column(UUIDBinary(), ForeignKey("users.id"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive, onupdate=utc_now_naive)


class AdminActivity(Base):
    __tablename__ = "admin_activity"
    __table_args__ = (Index("ix_admin_activity_created", "created_at"),)

    id: Mapped[UUID] = mapped_column(UUIDBinary(), primary_key=True, default=uuid4)
    admin_id: Mapped[UUID] = mapped_column(UUIDBinary(), ForeignKey("users.id"), nullable=False, index=True)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(), nullable=False, default=utc_now_naive)
