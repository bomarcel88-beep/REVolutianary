"""Add users and refresh sessions.

Revision ID: 20261212_01
Revises:
Create Date: 2026-12-12
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_01"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    role_type = sa.Enum(
        "USER",
        "ADMIN",
        name="user_role",
        native_enum=is_mysql,
        create_constraint=True,
    )
    table_options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}
    op.create_table(
        "users",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", role_type, nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=False), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        **table_options,
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    refresh_constraints: list[sa.SchemaItem] = [sa.PrimaryKeyConstraint("id", name="pk_refresh_sessions")]
    if not is_mysql:
        refresh_constraints.append(
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name="fk_refresh_sessions_user_id_users",
            )
        )

    op.create_table(
        "refresh_sessions",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("user_id", uuid_type, nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=False), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=False), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=False), nullable=False),
        *refresh_constraints,
        **table_options,
    )
    op.create_index("ix_refresh_sessions_user_id", "refresh_sessions", ["user_id"])
    op.create_index("ix_refresh_sessions_token_hash", "refresh_sessions", ["token_hash"], unique=True)
    op.create_index("ix_refresh_sessions_expires_at", "refresh_sessions", ["expires_at"])
    if is_mysql:
        op.create_foreign_key(
            "fk_refresh_sessions_user_id_users",
            "refresh_sessions",
            "users",
            ["user_id"],
            ["id"],
        )


def downgrade() -> None:
    if op.get_bind().dialect.name == "mysql":
        op.drop_constraint(
            "fk_refresh_sessions_user_id_users", "refresh_sessions", type_="foreignkey"
        )
    op.drop_index("ix_refresh_sessions_expires_at", table_name="refresh_sessions")
    op.drop_index("ix_refresh_sessions_token_hash", table_name="refresh_sessions")
    op.drop_index("ix_refresh_sessions_user_id", table_name="refresh_sessions")
    op.drop_table("refresh_sessions")
    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
