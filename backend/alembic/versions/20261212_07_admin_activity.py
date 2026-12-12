"""Persist administrative activity shown in the dashboard."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_07"
down_revision: Union[str, None] = "20261212_06"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}
    op.create_table(
        "admin_activity",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("admin_id", uuid_type, nullable=False),
        sa.Column("message", sa.String(length=500), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["admin_id"], ["users.id"], name="fk_admin_activity_admin_id_users"),
        sa.PrimaryKeyConstraint("id", name="pk_admin_activity"),
        **options,
    )
    op.create_index("ix_admin_activity_admin_id", "admin_activity", ["admin_id"])
    op.create_index("ix_admin_activity_created", "admin_activity", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_admin_activity_created", table_name="admin_activity")
    op.drop_index("ix_admin_activity_admin_id", table_name="admin_activity")
    op.drop_table("admin_activity")
