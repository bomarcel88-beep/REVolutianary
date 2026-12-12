"""Add canonical friend relationships and one-time WebSocket tickets."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_08"
down_revision: Union[str, None] = "20261212_07"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}
    op.create_table(
        "friendships",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_low_id", uuid_type, nullable=False),
        sa.Column("user_high_id", uuid_type, nullable=False),
        sa.Column("requester_id", uuid_type, nullable=False),
        sa.Column("recipient_id", uuid_type, nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="PENDING"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.CheckConstraint("user_low_id < user_high_id", name="ck_friendships_canonical_order"),
        sa.CheckConstraint("requester_id != recipient_id", name="ck_friendships_different_users"),
        sa.CheckConstraint("status IN ('PENDING','ACCEPTED','REJECTED','CANCELLED')", name="ck_friendships_valid_status"),
        sa.ForeignKeyConstraint(["user_low_id"], ["users.id"], name="fk_friendships_user_low_users"),
        sa.ForeignKeyConstraint(["user_high_id"], ["users.id"], name="fk_friendships_user_high_users"),
        sa.ForeignKeyConstraint(["requester_id"], ["users.id"], name="fk_friendships_requester_users"),
        sa.ForeignKeyConstraint(["recipient_id"], ["users.id"], name="fk_friendships_recipient_users"),
        sa.PrimaryKeyConstraint("id", name="pk_friendships"),
        sa.UniqueConstraint("user_low_id", "user_high_id", name="uq_friendships_user_pair"),
        **options,
    )
    op.create_index("ix_friendships_recipient_status", "friendships", ["recipient_id", "status"])
    op.create_index("ix_friendships_requester_status", "friendships", ["requester_id", "status"])
    op.create_table(
        "websocket_tickets",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("consumed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_websocket_tickets_user_users"),
        sa.PrimaryKeyConstraint("id", name="pk_websocket_tickets"),
        sa.UniqueConstraint("token_hash", name="uq_websocket_tickets_token_hash"),
        **options,
    )
    op.create_index("ix_websocket_tickets_user_id", "websocket_tickets", ["user_id"])
    op.create_index("ix_websocket_tickets_expires_at", "websocket_tickets", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_websocket_tickets_expires_at", table_name="websocket_tickets")
    op.drop_index("ix_websocket_tickets_user_id", table_name="websocket_tickets")
    op.drop_table("websocket_tickets")
    op.drop_index("ix_friendships_requester_status", table_name="friendships")
    op.drop_index("ix_friendships_recipient_status", table_name="friendships")
    op.drop_table("friendships")
