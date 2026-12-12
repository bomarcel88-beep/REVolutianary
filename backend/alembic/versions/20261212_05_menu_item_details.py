"""Add currency and optional catalog details to menu items.

Revision ID: 20261212_05
Revises: 20261212_04
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_05"
down_revision: Union[str, None] = "20261212_04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("menu_items", sa.Column("currency", sa.String(length=3), server_default="RON", nullable=False))
    op.add_column("menu_items", sa.Column("image_url", sa.String(length=2048), nullable=True))
    op.add_column("menu_items", sa.Column("category", sa.String(length=80), nullable=True))
    op.create_index("ix_menu_items_category", "menu_items", ["category"])


def downgrade() -> None:
    op.drop_index("ix_menu_items_category", table_name="menu_items")
    op.drop_column("menu_items", "category")
    op.drop_column("menu_items", "image_url")
    op.drop_column("menu_items", "currency")
