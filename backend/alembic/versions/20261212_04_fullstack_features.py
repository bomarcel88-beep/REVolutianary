"""Add relational festival content, participant, badge and social tables.

Revision ID: 20261212_04
Revises: 20261212_03
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_04"
down_revision: Union[str, None] = "20261212_03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}

    op.add_column("stages", sa.Column("capacity", sa.Integer(), nullable=True))
    op.add_column("stages", sa.Column("facilities", sa.JSON(), nullable=True))
    op.add_column("stages", sa.Column("stage_type", sa.String(40), nullable=True))
    op.add_column("stages", sa.Column("extra_data", sa.JSON(), nullable=True))

    op.create_table(
        "artists",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("image_url", sa.String(2048), nullable=True),
        sa.Column("genre", sa.String(100), nullable=True),
        sa.Column("social_links", sa.JSON(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_artists"),
        **options,
    )
    op.create_index("ix_artists_active_name", "artists", ["is_active", "name"])

    op.create_table(
        "performances",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("artist_id", uuid_type, nullable=False),
        sa.Column("stage_id", uuid_type, nullable=False),
        sa.Column("start_time", sa.DateTime(), nullable=False),
        sa.Column("end_time", sa.DateTime(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("status", sa.String(20), server_default="DRAFT", nullable=False),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["artist_id"], ["artists.id"], name="fk_performances_artist_id_artists"),
        sa.ForeignKeyConstraint(["stage_id"], ["stages.location_id"], name="fk_performances_stage_id_stages"),
        sa.PrimaryKeyConstraint("id", name="pk_performances"),
        **options,
    )
    op.create_index("ix_performances_stage_start", "performances", ["stage_id", "start_time"])
    op.create_index("ix_performances_status_start", "performances", ["status", "start_time"])

    op.create_table(
        "announcements",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("announcement_type", sa.String(24), server_default="GENERAL", nullable=False),
        sa.Column("priority", sa.String(16), server_default="NORMAL", nullable=False),
        sa.Column("status", sa.String(16), server_default="DRAFT", nullable=False),
        sa.Column("publish_at", sa.DateTime(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.Column("created_by", uuid_type, nullable=True),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name="fk_announcements_created_by_users"),
        sa.PrimaryKeyConstraint("id", name="pk_announcements"),
        **options,
    )
    op.create_index("ix_announcements_status_publish", "announcements", ["status", "publish_at"])

    op.create_table(
        "announcement_reads",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("announcement_id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["announcement_id"], ["announcements.id"], name="fk_announcement_reads_announcement_id_announcements"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_announcement_reads_user_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_announcement_reads"),
        sa.UniqueConstraint("announcement_id", "user_id", name="uq_announcement_reads_announcement_user"),
        **options,
    )
    op.create_index("ix_announcement_reads_announcement_id", "announcement_reads", ["announcement_id"])
    op.create_index("ix_announcement_reads_user_id", "announcement_reads", ["user_id"])

    op.create_table(
        "participant_profiles",
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("username", sa.String(32), nullable=True),
        sa.Column("full_name", sa.String(160), nullable=True),
        sa.Column("ticket_type", sa.String(24), server_default="standard", nullable=False),
        sa.Column("preferences", sa.JSON(), nullable=True),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_participant_profiles_user_id_users"),
        sa.PrimaryKeyConstraint("user_id", name="pk_participant_profiles"),
        sa.UniqueConstraint("username", name="uq_participant_profiles_username"),
        **options,
    )

    op.create_table(
        "badges",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("icon", sa.String(80), nullable=True),
        sa.Column("category", sa.String(60), nullable=True),
        sa.Column("rarity", sa.String(24), server_default="COMMON", nullable=False),
        sa.Column("points", sa.Integer(), server_default="0", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("rules", sa.JSON(), nullable=True),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_badges"),
        sa.UniqueConstraint("name", name="uq_badges_name"),
        **options,
    )
    op.create_index("ix_badges_active_name", "badges", ["is_active", "name"])

    op.create_table(
        "user_badges",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("badge_id", uuid_type, nullable=False),
        sa.Column("awarded_at", sa.DateTime(), nullable=False),
        sa.Column("awarded_by", uuid_type, nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_user_badges_user_id_users"),
        sa.ForeignKeyConstraint(["badge_id"], ["badges.id"], name="fk_user_badges_badge_id_badges"),
        sa.ForeignKeyConstraint(["awarded_by"], ["users.id"], name="fk_user_badges_awarded_by_users"),
        sa.PrimaryKeyConstraint("id", name="pk_user_badges"),
        sa.UniqueConstraint("user_id", "badge_id", name="uq_user_badges_user_badge"),
        **options,
    )
    op.create_index("ix_user_badges_user_id", "user_badges", ["user_id"])
    op.create_index("ix_user_badges_badge_id", "user_badges", ["badge_id"])

    op.create_table(
        "social_posts",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("author_id", uuid_type, nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), server_default="PUBLISHED", nullable=False),
        sa.Column("extra_data", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["author_id"], ["users.id"], name="fk_social_posts_author_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_social_posts"),
        **options,
    )
    op.create_index("ix_social_posts_author_id", "social_posts", ["author_id"])
    op.create_index("ix_social_posts_status_created", "social_posts", ["status", "created_at"])

    op.create_table(
        "social_post_likes",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("post_id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.ForeignKeyConstraint(["post_id"], ["social_posts.id"], name="fk_social_post_likes_post_id_social_posts"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_social_post_likes_user_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_social_post_likes"),
        sa.UniqueConstraint("post_id", "user_id", name="uq_social_post_likes_post_user"),
        **options,
    )
    op.create_index("ix_social_post_likes_post_id", "social_post_likes", ["post_id"])
    op.create_index("ix_social_post_likes_user_id", "social_post_likes", ["user_id"])

    op.create_table(
        "social_post_reports",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("post_id", uuid_type, nullable=False),
        sa.Column("reporter_id", uuid_type, nullable=False),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("status", sa.String(20), server_default="OPEN", nullable=False),
        sa.Column("resolved_by", uuid_type, nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["post_id"], ["social_posts.id"], name="fk_social_post_reports_post_id_social_posts"),
        sa.ForeignKeyConstraint(["reporter_id"], ["users.id"], name="fk_social_post_reports_reporter_id_users"),
        sa.ForeignKeyConstraint(["resolved_by"], ["users.id"], name="fk_social_post_reports_resolved_by_users"),
        sa.PrimaryKeyConstraint("id", name="pk_social_post_reports"),
        **options,
    )
    op.create_index("ix_social_post_reports_post_id", "social_post_reports", ["post_id"])
    op.create_index("ix_social_post_reports_reporter_id", "social_post_reports", ["reporter_id"])

    op.create_table(
        "favorite_artists",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("artist_id", uuid_type, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_favorite_artists_user_id_users"),
        sa.ForeignKeyConstraint(["artist_id"], ["artists.id"], name="fk_favorite_artists_artist_id_artists"),
        sa.PrimaryKeyConstraint("id", name="pk_favorite_artists"),
        sa.UniqueConstraint("user_id", "artist_id", name="uq_favorite_artists_user_artist"),
        **options,
    )
    op.create_index("ix_favorite_artists_user_id", "favorite_artists", ["user_id"])
    op.create_index("ix_favorite_artists_artist_id", "favorite_artists", ["artist_id"])

    op.create_table(
        "participant_schedules",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("performance_id", uuid_type, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_participant_schedules_user_id_users"),
        sa.ForeignKeyConstraint(["performance_id"], ["performances.id"], name="fk_participant_schedules_performance_id_performances"),
        sa.PrimaryKeyConstraint("id", name="pk_participant_schedules"),
        sa.UniqueConstraint("user_id", "performance_id", name="uq_participant_schedules_user_performance"),
        **options,
    )
    op.create_index("ix_participant_schedules_user_id", "participant_schedules", ["user_id"])
    op.create_index("ix_participant_schedules_performance_id", "participant_schedules", ["performance_id"])

    op.create_table(
        "festival_settings",
        sa.Column("key", sa.String(120), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.Column("updated_by", uuid_type, nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["updated_by"], ["users.id"], name="fk_festival_settings_updated_by_users"),
        sa.PrimaryKeyConstraint("key", name="pk_festival_settings"),
        **options,
    )


def downgrade() -> None:
    op.drop_index("ix_participant_schedules_performance_id", table_name="participant_schedules")
    op.drop_index("ix_participant_schedules_user_id", table_name="participant_schedules")
    op.drop_table("participant_schedules")
    op.drop_index("ix_favorite_artists_artist_id", table_name="favorite_artists")
    op.drop_index("ix_favorite_artists_user_id", table_name="favorite_artists")
    op.drop_table("favorite_artists")
    op.drop_index("ix_social_post_reports_reporter_id", table_name="social_post_reports")
    op.drop_index("ix_social_post_reports_post_id", table_name="social_post_reports")
    op.drop_table("social_post_reports")
    op.drop_table("festival_settings")
    op.drop_index("ix_social_post_likes_user_id", table_name="social_post_likes")
    op.drop_index("ix_social_post_likes_post_id", table_name="social_post_likes")
    op.drop_table("social_post_likes")
    op.drop_index("ix_social_posts_status_created", table_name="social_posts")
    op.drop_index("ix_social_posts_author_id", table_name="social_posts")
    op.drop_table("social_posts")
    op.drop_index("ix_user_badges_badge_id", table_name="user_badges")
    op.drop_index("ix_user_badges_user_id", table_name="user_badges")
    op.drop_table("user_badges")
    op.drop_index("ix_badges_active_name", table_name="badges")
    op.drop_table("badges")
    op.drop_table("participant_profiles")
    op.drop_index("ix_announcement_reads_user_id", table_name="announcement_reads")
    op.drop_index("ix_announcement_reads_announcement_id", table_name="announcement_reads")
    op.drop_table("announcement_reads")
    op.drop_index("ix_announcements_status_publish", table_name="announcements")
    op.drop_table("announcements")
    op.drop_index("ix_performances_status_start", table_name="performances")
    op.drop_index("ix_performances_stage_start", table_name="performances")
    op.drop_table("performances")
    op.drop_index("ix_artists_active_name", table_name="artists")
    op.drop_table("artists")
    op.drop_column("stages", "extra_data")
    op.drop_column("stages", "stage_type")
    op.drop_column("stages", "facilities")
    op.drop_column("stages", "capacity")
