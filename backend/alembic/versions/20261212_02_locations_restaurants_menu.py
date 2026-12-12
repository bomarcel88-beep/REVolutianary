"""Add festival locations, restaurants and menu items.

Revision ID: 20261212_02
Revises: 20261212_01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision: str = "20261212_02"
down_revision: Union[str, None] = "20261212_01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_mysql = op.get_bind().dialect.name == "mysql"
    uuid_type = mysql.BINARY(16) if is_mysql else sa.LargeBinary(16)
    category_type = sa.Enum(
        "STAGE", "RESTAURANT", "BAR", "TOILET", "MEDICAL", "ENTRANCE", "PARKING", "INFO_POINT", "OTHER",
        name="location_category", native_enum=is_mysql, create_constraint=not is_mysql,
    )
    options = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"} if is_mysql else {}
    op.create_table(
        "locations",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("category", category_type, nullable=False),
        sa.Column("latitude", sa.Numeric(9, 6), nullable=False),
        sa.Column("longitude", sa.Numeric(9, 6), nullable=False),
        sa.Column("icon", sa.String(40), nullable=False),
        sa.Column("icon_color", sa.String(7), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("metadata", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_locations"),
        **options,
    )
    op.create_index("ix_locations_is_active", "locations", ["is_active"])
    op.create_index("ix_locations_category_active", "locations", ["category", "is_active"])
    op.create_table(
        "restaurants",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("location_id", uuid_type, nullable=False),
        sa.Column("restaurant_description", sa.String(1000), nullable=True),
        sa.Column("image_url", sa.String(2048), nullable=True),
        sa.Column("price_range", sa.String(30), nullable=True),
        sa.Column("opening_hours", sa.JSON(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["location_id"], ["locations.id"], name="fk_restaurants_location_id_locations"),
        sa.PrimaryKeyConstraint("id", name="pk_restaurants"),
        sa.UniqueConstraint("location_id", name="uq_restaurants_location_id"),
        **options,
    )
    op.create_index("ix_restaurants_is_active", "restaurants", ["is_active"])
    op.create_table(
        "menu_items",
        sa.Column("id", uuid_type, nullable=False),
        sa.Column("restaurant_id", uuid_type, nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("price", sa.Numeric(10, 2), nullable=False),
        sa.Column("is_available", sa.Boolean(), server_default=sa.text("1"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["restaurant_id"], ["restaurants.id"], name="fk_menu_items_restaurant_id_restaurants"),
        sa.PrimaryKeyConstraint("id", name="pk_menu_items"),
        **options,
    )
    op.create_index("ix_menu_items_restaurant_id", "menu_items", ["restaurant_id"])
    op.create_index("ix_menu_items_is_available", "menu_items", ["is_available"])


def downgrade() -> None:
    op.drop_index("ix_menu_items_is_available", table_name="menu_items")
    op.drop_index("ix_menu_items_restaurant_id", table_name="menu_items")
    op.drop_table("menu_items")
    op.drop_index("ix_restaurants_is_active", table_name="restaurants")
    op.drop_table("restaurants")
    op.drop_index("ix_locations_category_active", table_name="locations")
    op.drop_index("ix_locations_is_active", table_name="locations")
    op.drop_table("locations")
