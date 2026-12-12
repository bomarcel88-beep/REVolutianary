"""Authentication workflows and refresh-session lifecycle."""

import hashlib
import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
    verify_unknown_user_password,
)
from app.models.features import ParticipantProfile
from app.models.refresh_session import RefreshSession
from app.models.user import User, UserRole, utc_now_naive
from app.schemas.auth import AuthTokenResponse
from app.schemas.user import UserPublic


class AuthenticationFailed(Exception):
    """Credentials or refresh token are invalid for this authentication flow."""


class AccountAlreadyExists(Exception):
    """A normalized email address is already associated with an account."""


def normalize_email(email: str) -> str:
    """Canonicalize addresses consistently before lookup and persistence."""
    return email.strip().casefold()


def create_admin_account(db: Session, *, email: str, password: str) -> User:
    """Create an administrator through the controlled local CLI workflow."""
    normalized_email = normalize_email(email)
    if db.scalar(select(User.id).where(User.email == normalized_email)) is not None:
        raise AccountAlreadyExists
    admin = User(
        email=normalized_email,
        password_hash=hash_password(password),
        role=UserRole.ADMIN,
        is_active=True,
    )
    db.add(admin)
    try:
        db.commit()
        db.refresh(admin)
    except IntegrityError:
        db.rollback()
        raise AccountAlreadyExists from None
    return admin


def _token_digest(refresh_token: str) -> str:
    return hashlib.sha256(refresh_token.encode("utf-8")).hexdigest()


def _new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def _token_response(db: Session, user: User, refresh_token: str) -> AuthTokenResponse:
    now = utc_now_naive()
    access_token = create_access_token(user.id)
    expires_at = now + timedelta(days=settings.refresh_token_expire_days)
    session = RefreshSession(
        user_id=user.id,
        token_hash=_token_digest(refresh_token),
        expires_at=expires_at,
        created_at=now,
    )
    db.add(session)
    response = AuthTokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=settings.access_token_expire_minutes * 60,
        user=UserPublic.model_validate(user),
    )
    db.commit()
    return response


def register_participant(db: Session, *, email: str, username: str, password: str) -> AuthTokenResponse:
    user = User(email=normalize_email(email), password_hash=hash_password(password), role=UserRole.USER)
    try:
        db.add(user)
        db.flush()
        db.add(ParticipantProfile(user_id=user.id, username=username, display_name=username, full_name=username))
        db.flush()
    except IntegrityError:
        db.rollback()
        raise AccountAlreadyExists from None
    try:
        # The existing token helper commits the account, profile and session together.
        return _token_response(db, user, _new_refresh_token())
    except Exception:
        db.rollback()
        raise


def authenticate(
    db: Session,
    *,
    email: str,
    password: str,
    required_role: UserRole | None,
) -> AuthTokenResponse:
    """Validate credentials and issue a new refresh session for the expected portal."""
    normalized_email = normalize_email(email)
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None:
        verify_unknown_user_password(password)
        raise AuthenticationFailed

    password_ok = verify_password(password, user.password_hash)
    if not password_ok or not user.is_active or (required_role is not None and user.role is not required_role):
        raise AuthenticationFailed

    refresh_token = _new_refresh_token()
    try:
        return _token_response(db, user, refresh_token)
    except Exception:
        db.rollback()
        raise


def rotate_refresh_token(
    db: Session,
    *,
    refresh_token: str,
    required_role: UserRole,
) -> AuthTokenResponse:
    """Atomically revoke a refresh token and replace it with a new session token."""
    now = utc_now_naive()
    stored_session = db.scalar(
        select(RefreshSession)
        .where(RefreshSession.token_hash == _token_digest(refresh_token))
        .with_for_update()
    )
    if (
        stored_session is None
        or stored_session.revoked_at is not None
        or stored_session.expires_at <= now
    ):
        raise AuthenticationFailed

    user = db.get(User, stored_session.user_id)
    if user is None or not user.is_active:
        stored_session.revoked_at = now
        db.commit()
        raise AuthenticationFailed
    if user.role is not required_role:
        raise AuthenticationFailed

    stored_session.revoked_at = now
    next_refresh_token = _new_refresh_token()
    next_access_token = create_access_token(user.id)
    next_session = RefreshSession(
        user_id=user.id,
        token_hash=_token_digest(next_refresh_token),
        expires_at=now + timedelta(days=settings.refresh_token_expire_days),
        created_at=now,
    )
    db.add(next_session)
    try:
        response = AuthTokenResponse(
            access_token=next_access_token,
            refresh_token=next_refresh_token,
            expires_in=settings.access_token_expire_minutes * 60,
            user=UserPublic.model_validate(user),
        )
        db.commit()
        return response
    except Exception:
        db.rollback()
        raise


def revoke_refresh_token(db: Session, *, refresh_token: str, required_role: UserRole) -> None:
    """Revoke a matching session; unknown/already revoked tokens are harmless."""
    stored_session = db.scalar(
        select(RefreshSession).where(RefreshSession.token_hash == _token_digest(refresh_token))
    )
    if stored_session is None or stored_session.revoked_at is not None:
        return
    user = db.get(User, stored_session.user_id)
    if user is not None and user.role is required_role:
        stored_session.revoked_at = utc_now_naive()
        db.commit()
