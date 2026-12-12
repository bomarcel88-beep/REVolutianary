"""Password hashing and JWT signing primitives."""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import jwt
from pwdlib import PasswordHash

from app.core.config import settings

_password_hasher = PasswordHash.recommended()
_dummy_password_hash = _password_hasher.hash("not-a-real-hackstage-account-password")


def hash_password(password: str) -> str:
    """Hash a new password with the recommended Argon2id parameters."""
    if not 12 <= len(password) <= 128:
        raise ValueError("Password must contain between 12 and 128 characters")
    return _password_hasher.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a password, returning false for malformed/unknown hashes."""
    try:
        return _password_hasher.verify(plain_password, password_hash)
    except Exception:
        return False


def verify_unknown_user_password(plain_password: str) -> None:
    """Perform equivalent password work when an account lookup misses."""
    verify_password(plain_password, _dummy_password_hash)


def create_access_token(user_id: UUID, *, expires_delta: timedelta | None = None) -> str:
    """Create a short-lived signed access token without trusting role claims."""
    secret = settings.jwt_secret_key
    if secret is None:
        raise RuntimeError("JWT_SECRET_KEY must be configured before issuing tokens")
    now = datetime.now(timezone.utc)
    expiration = now + (expires_delta or timedelta(minutes=settings.access_token_expire_minutes))
    payload = {
        "sub": str(user_id),
        "iat": now,
        "exp": expiration,
        "jti": str(uuid4()),
        "token_use": "access",
    }
    return jwt.encode(payload, secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> UUID:
    """Validate token signature, expiry, usage and UUID subject."""
    secret = settings.jwt_secret_key
    if secret is None:
        raise jwt.InvalidTokenError("JWT signing is not configured")
    payload = jwt.decode(
        token,
        secret,
        algorithms=[settings.jwt_algorithm],
        options={"require": ["sub", "iat", "exp", "token_use"]},
    )
    if payload.get("token_use") != "access":
        raise jwt.InvalidTokenError("Wrong token usage")
    return UUID(payload["sub"])
