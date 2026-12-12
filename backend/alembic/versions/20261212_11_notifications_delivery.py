"""Persist announcement audiences and user notification deliveries."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_11"
down_revision: Union[str, None] = "20261212_10"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    is_mysql = bind.dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}

    op.add_column(
        "announcements",
        sa.Column("target_scope", sa.String(12), nullable=False, server_default="ALL"),
    )
    op.add_column("announcements", sa.Column("published_at", sa.DateTime(), nullable=True))
    op.execute(sa.text(
        "UPDATE announcements SET published_at = COALESCE(publish_at, created_at) "
        "WHERE status = 'PUBLISHED'"
    ))

    op.create_table(
        "announcement_recipients",
        sa.Column("announcement_id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("delivered_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["announcement_id"], ["announcements.id"], name="fk_announcement_recipients_announcement_id_announcements"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_announcement_recipients_user_id_users"),
        sa.PrimaryKeyConstraint("announcement_id", "user_id", name="pk_announcement_recipients"),
        **options,
    )
    op.create_index(
        "ix_announcement_recipients_user_delivered",
        "announcement_recipients",
        ["user_id", "delivered_at"],
    )

    op.create_table(
        "notifications",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("notification_type", sa.String(48), nullable=False),
        sa.Column("event_key", sa.String(191), nullable=False),
        sa.Column("title", sa.String(180), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("priority", sa.String(16), nullable=False, server_default="NORMAL"),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_notifications"),
        sa.UniqueConstraint("event_key", name="uq_notifications_event_key"),
        **options,
    )
    op.create_index("ix_notifications_notification_type", "notifications", ["notification_type"])

    op.create_table(
        "user_notifications",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("notification_id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["notification_id"], ["notifications.id"], name="fk_user_notifications_notification_id_notifications"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_user_notifications_user_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_user_notifications"),
        sa.UniqueConstraint("notification_id", "user_id", name="uq_user_notifications_notification_user"),
        **options,
    )
    op.create_index("ix_user_notifications_user_created", "user_notifications", ["user_id", "created_at"])

    # Existing public announcements become persisted deliveries for active USER accounts.
    op.execute(sa.text(
        "INSERT INTO announcement_recipients (announcement_id, user_id, delivered_at, created_at) "
        "SELECT a.id, u.id, COALESCE(a.publish_at, a.created_at), a.created_at "
        "FROM announcements AS a JOIN users AS u ON u.is_active = 1 AND u.role = 'USER' "
        "WHERE a.status = 'PUBLISHED' "
        "AND (a.publish_at IS NULL OR a.publish_at <= CURRENT_TIMESTAMP) "
        "AND (a.expires_at IS NULL OR a.expires_at > CURRENT_TIMESTAMP)"
    ))


def downgrade() -> None:
    op.drop_index("ix_user_notifications_user_created", table_name="user_notifications")
    op.drop_table("user_notifications")
    op.drop_index("ix_notifications_notification_type", table_name="notifications")
    op.drop_table("notifications")
    op.drop_index("ix_announcement_recipients_user_delivered", table_name="announcement_recipients")
    op.drop_table("announcement_recipients")
    op.drop_column("announcements", "published_at")
    op.drop_column("announcements", "target_scope")
