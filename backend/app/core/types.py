"""Shared database types used across HACKSTAGE models."""

from uuid import UUID

from sqlalchemy import BINARY
from sqlalchemy.engine import Dialect
from sqlalchemy.types import TypeDecorator


class UUIDBinary(TypeDecorator[UUID]):
    """Store UUID values as 16-byte binary columns on MySQL."""

    impl = BINARY(16)
    cache_ok = True

    def process_bind_param(self, value: UUID | str | None, dialect: Dialect) -> bytes | None:
        if value is None:
            return None
        parsed = value if isinstance(value, UUID) else UUID(str(value))
        return parsed.bytes

    def process_result_value(self, value: bytes | bytearray | memoryview | None, dialect: Dialect) -> UUID | None:
        if value is None:
            return None
        if isinstance(value, UUID):
            return value
        return UUID(bytes=bytes(value))
