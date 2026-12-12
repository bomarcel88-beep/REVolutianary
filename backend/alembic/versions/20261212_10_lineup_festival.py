"""Associate stages and performances with a festival."""

from datetime import datetime, timezone
from typing import Sequence, Union
from uuid import UUID

from alembic import context, op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_10"
down_revision: Union[str, None] = "20261212_09"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_FESTIVAL_ID = UUID("6f1c7d9a-b863-4f4d-8bc0-8d2ba0b73d11")


def upgrade() -> None:
    bind = op.get_bind()
    is_mysql = bind.dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}

    op.create_table(
        "festivals",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="Europe/Bucharest"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("main_stage_id", uuid_type, nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["main_stage_id"], ["stages.location_id"], name="fk_festivals_main_stage_stages"),
        sa.PrimaryKeyConstraint("id", name="pk_festivals"),
        sa.UniqueConstraint("main_stage_id", name="uq_festivals_main_stage"),
        **options,
    )

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    festivals = sa.table(
        "festivals",
        sa.column("id", uuid_type),
        sa.column("name", sa.String(160)),
        sa.column("timezone", sa.String(64)),
        sa.column("is_active", sa.Boolean()),
        sa.column("main_stage_id", uuid_type),
        sa.column("created_at", sa.DateTime()),
        sa.column("updated_at", sa.DateTime()),
    )
    if is_mysql and context.is_offline_mode():
        op.execute(sa.text(
            "INSERT INTO festivals (id, name, timezone, is_active, main_stage_id, created_at, updated_at) "
            f"VALUES (UNHEX('{DEFAULT_FESTIVAL_ID.hex}'), 'HACKSTAGE Festival', 'Europe/Bucharest', 1, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))
    else:
        op.bulk_insert(festivals, [{
            "id": DEFAULT_FESTIVAL_ID.bytes,
            "name": "HACKSTAGE Festival",
            "timezone": "Europe/Bucharest",
            "is_active": True,
            "main_stage_id": None,
            "created_at": now,
            "updated_at": now,
        }])

    op.add_column("stages", sa.Column("festival_id", uuid_type, nullable=True))
    op.add_column("performances", sa.Column("festival_id", uuid_type, nullable=True))
    if is_mysql and context.is_offline_mode():
        op.execute(sa.text(f"UPDATE stages SET festival_id = UNHEX('{DEFAULT_FESTIVAL_ID.hex}') WHERE festival_id IS NULL"))
        op.execute(sa.text(f"UPDATE performances SET festival_id = UNHEX('{DEFAULT_FESTIVAL_ID.hex}') WHERE festival_id IS NULL"))
    else:
        op.execute(sa.text("UPDATE stages SET festival_id = :festival_id WHERE festival_id IS NULL").bindparams(festival_id=DEFAULT_FESTIVAL_ID.bytes))
        op.execute(sa.text("UPDATE performances SET festival_id = :festival_id WHERE festival_id IS NULL").bindparams(festival_id=DEFAULT_FESTIVAL_ID.bytes))

    if is_mysql:
        op.alter_column("stages", "festival_id", existing_type=uuid_type, nullable=False)
        op.alter_column("performances", "festival_id", existing_type=uuid_type, nullable=False)
        op.create_foreign_key("fk_stages_festival_id_festivals", "stages", "festivals", ["festival_id"], ["id"])
        op.create_foreign_key("fk_performances_festival_id_festivals", "performances", "festivals", ["festival_id"], ["id"])
        op.create_index("ix_stages_festival_id", "stages", ["festival_id"])
        op.create_index("ix_performances_festival_id", "performances", ["festival_id"])
        op.create_unique_constraint("uq_stages_festival_location", "stages", ["festival_id", "location_id"])
        op.create_foreign_key(
            "fk_performances_festival_stage_stages", "performances", "stages",
            ["festival_id", "stage_id"], ["festival_id", "location_id"],
        )
    else:
        with op.batch_alter_table("stages", recreate="always") as batch:
            batch.alter_column("festival_id", existing_type=uuid_type, nullable=False)
            batch.create_foreign_key("fk_stages_festival_id_festivals", "festivals", ["festival_id"], ["id"])
            batch.create_index("ix_stages_festival_id", ["festival_id"])
            batch.create_unique_constraint("uq_stages_festival_location", ["festival_id", "location_id"])
        with op.batch_alter_table("performances", recreate="always") as batch:
            batch.alter_column("festival_id", existing_type=uuid_type, nullable=False)
            batch.create_foreign_key("fk_performances_festival_id_festivals", "festivals", ["festival_id"], ["id"])
            batch.create_index("ix_performances_festival_id", ["festival_id"])
            batch.create_foreign_key(
                "fk_performances_festival_stage_stages", "stages",
                ["festival_id", "stage_id"], ["festival_id", "location_id"],
            )


def downgrade() -> None:
    bind = op.get_bind()
    is_mysql = bind.dialect.name == "mysql"
    if is_mysql:
        op.drop_constraint("fk_performances_festival_stage_stages", "performances", type_="foreignkey")
        op.drop_index("ix_performances_festival_id", table_name="performances")
        op.drop_constraint("fk_performances_festival_id_festivals", "performances", type_="foreignkey")
        op.drop_column("performances", "festival_id")
        op.drop_index("ix_stages_festival_id", table_name="stages")
        op.drop_constraint("uq_stages_festival_location", "stages", type_="unique")
        op.drop_constraint("fk_stages_festival_id_festivals", "stages", type_="foreignkey")
        op.drop_column("stages", "festival_id")
    else:
        with op.batch_alter_table("performances", recreate="always") as batch:
            batch.drop_constraint("fk_performances_festival_stage_stages", type_="foreignkey")
            batch.drop_index("ix_performances_festival_id")
            batch.drop_constraint("fk_performances_festival_id_festivals", type_="foreignkey")
            batch.drop_column("festival_id")
        with op.batch_alter_table("stages", recreate="always") as batch:
            batch.drop_index("ix_stages_festival_id")
            batch.drop_constraint("uq_stages_festival_location", type_="unique")
            batch.drop_constraint("fk_stages_festival_id_festivals", type_="foreignkey")
            batch.drop_column("festival_id")
    op.drop_table("festivals")
