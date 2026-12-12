"""Add category-specific marker association tables.

Revision ID: 20261212_03
Revises: 20261212_02
"""

from datetime import datetime
from typing import Sequence, Union
from uuid import uuid4

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_03"
down_revision: Union[str, None] = "20261212_02"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TYPE_TABLES = {
    "STAGE": "stages",
    "BAR": "bars",
    "TOILET": "toilets",
    "MEDICAL": "medical_points",
    "ENTRANCE": "entrances",
    "PARKING": "parking_areas",
    "INFO_POINT": "info_points",
    "OTHER": "other_locations",
}


def upgrade() -> None:
    bind = op.get_bind()
    is_mysql = bind.dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}

    for table_name in TYPE_TABLES.values():
        op.create_table(
            table_name,
            sa.Column("location_id", uuid_type, nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("updated_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(
                ["location_id"], ["locations.id"], name=f"fk_{table_name}_location_id_locations"
            ),
            sa.PrimaryKeyConstraint("location_id", name=f"pk_{table_name}"),
            **options,
        )

    locations = sa.table(
        "locations",
        sa.column("id", uuid_type),
        sa.column("category", sa.String(24)),
        sa.column("created_at", sa.DateTime()),
        sa.column("updated_at", sa.DateTime()),
    )
    existing_restaurants = sa.table(
        "restaurants",
        sa.column("id", uuid_type),
        sa.column("location_id", uuid_type),
        sa.column("restaurant_description", sa.String(1000)),
        sa.column("image_url", sa.String(2048)),
        sa.column("price_range", sa.String(30)),
        sa.column("opening_hours", sa.JSON()),
        sa.column("is_active", sa.Boolean()),
        sa.column("created_at", sa.DateTime()),
        sa.column("updated_at", sa.DateTime()),
    )
    if is_mysql:
        # INSERT..SELECT works both online and in Alembic's MySQL offline SQL mode.
        for category, table_name in TYPE_TABLES.items():
            op.execute(sa.text(
                f"INSERT INTO {table_name} (location_id, created_at, updated_at) "
                f"SELECT id, created_at, updated_at FROM locations WHERE category = '{category}'"
            ))
        op.execute(sa.text(
            "INSERT INTO restaurants "
            "(id, location_id, restaurant_description, image_url, price_range, opening_hours, is_active, created_at, updated_at) "
            "SELECT UUID_TO_BIN(UUID()), l.id, NULL, NULL, NULL, NULL, l.is_active, l.created_at, l.updated_at "
            "FROM locations AS l LEFT JOIN restaurants AS r ON r.location_id = l.id "
            "WHERE l.category = 'RESTAURANT' AND r.id IS NULL"
        ))
    else:
        rows = bind.execute(sa.select(locations.c.id, locations.c.category, locations.c.created_at, locations.c.updated_at)).all()
        restaurant_locations = set(bind.execute(sa.select(existing_restaurants.c.location_id)).scalars())
        for location_id, category, created_at, updated_at in rows:
            category = category.value if hasattr(category, "value") else str(category)
            timestamp = updated_at or created_at or datetime.utcnow()
            if category == "RESTAURANT":
                if location_id not in restaurant_locations:
                    bind.execute(existing_restaurants.insert().values(
                        id=uuid4().bytes, location_id=location_id, restaurant_description=None,
                        image_url=None, price_range=None, opening_hours=None, is_active=True,
                        created_at=created_at or timestamp, updated_at=updated_at or timestamp,
                    ))
            elif category in TYPE_TABLES:
                bind.execute(sa.table(
                    TYPE_TABLES[category],
                    sa.column("location_id", uuid_type),
                    sa.column("created_at", sa.DateTime()),
                    sa.column("updated_at", sa.DateTime()),
                ).insert().values(location_id=location_id, created_at=created_at or timestamp, updated_at=updated_at or timestamp))


def downgrade() -> None:
    for table_name in reversed(tuple(TYPE_TABLES.values())):
        op.drop_table(table_name)
