"""Track whether a restaurant currently exposes a menu."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_06"
down_revision: Union[str, None] = "20261212_05"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("restaurants", sa.Column("menu_enabled", sa.Boolean(), server_default=sa.text("0"), nullable=False))
    op.execute(sa.text(
        "UPDATE restaurants SET menu_enabled = 1 WHERE EXISTS ("
        "SELECT 1 FROM menu_items "
        "WHERE menu_items.restaurant_id = restaurants.id AND menu_items.is_available = 1)"
    ))


def downgrade() -> None:
    op.drop_column("restaurants", "menu_enabled")
