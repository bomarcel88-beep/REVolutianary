"""Add profile display, biography, avatar reference, and visibility settings."""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261212_09"
down_revision: Union[str, None] = "20261212_08"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("participant_profiles", sa.Column("display_name", sa.String(160), nullable=True))
    op.add_column("participant_profiles", sa.Column("bio", sa.Text(), nullable=True))
    op.add_column("participant_profiles", sa.Column("avatar_url", sa.String(500), nullable=True))
    op.add_column("participant_profiles", sa.Column("visibility", sa.JSON(), nullable=True))
    op.execute(sa.text("UPDATE participant_profiles SET display_name = full_name WHERE display_name IS NULL"))


def downgrade() -> None:
    op.drop_column("participant_profiles", "visibility")
    op.drop_column("participant_profiles", "avatar_url")
    op.drop_column("participant_profiles", "bio")
    op.drop_column("participant_profiles", "display_name")
