"""Persist opt-in approximate friend zones."""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_12"
down_revision: Union[str, None] = "20261212_11"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uid = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    opts = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}
    op.create_table("friend_presences",
        sa.Column("user_id", uid, nullable=False), sa.Column("festival_id", uid, nullable=False),
        sa.Column("zone_id", uid, nullable=True), sa.Column("sharing_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("updated_at", sa.DateTime(), nullable=False), sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_friend_presences_user_id_users"),
        sa.ForeignKeyConstraint(["festival_id"], ["festivals.id"], name="fk_friend_presences_festival_id_festivals"),
        sa.ForeignKeyConstraint(["zone_id"], ["locations.id"], name="fk_friend_presences_zone_id_locations"),
        sa.PrimaryKeyConstraint("user_id", "festival_id", name="pk_friend_presences"), **opts)
    op.create_index("ix_friend_presences_festival_expiry", "friend_presences", ["festival_id", "expires_at"])

def downgrade() -> None:
    op.drop_index("ix_friend_presences_festival_expiry", table_name="friend_presences")
    op.drop_table("friend_presences")
