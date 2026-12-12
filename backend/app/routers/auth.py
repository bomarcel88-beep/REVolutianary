"""User portal authentication endpoints."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_user
from app.core.rate_limit import enforce_login_rate_limit, enforce_registration_rate_limit
from app.models.user import User, UserRole
from app.schemas.auth import AuthTokenResponse, LoginRequest, RefreshTokenRequest, RegisterRequest
from app.schemas.user import UserPublic
from app.services.auth_service import (
    AccountAlreadyExists,
    register_participant,
    AuthenticationFailed,
    authenticate,
    revoke_refresh_token,
    rotate_refresh_token,
)

router = APIRouter(prefix="/auth", tags=["user authentication"])


@router.post("/register", status_code=201, response_model=AuthTokenResponse,
             dependencies=[Depends(enforce_registration_rate_limit)])
def register(payload: RegisterRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    try:
        return register_participant(db, email=str(payload.email), username=payload.username,
                                    password=payload.password.get_secret_value())
    except AccountAlreadyExists:
        raise HTTPException(409, "Email or username already in use.") from None


@router.post(
    "/login",
    response_model=AuthTokenResponse,
    dependencies=[Depends(enforce_login_rate_limit)],
    summary="Log in a USER or ADMIN account",
)
def unified_login(payload: LoginRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    try:
        return authenticate(
            db,
            email=str(payload.email),
            password=payload.password.get_secret_value(),
            required_role=None,
        )
    except AuthenticationFailed:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None


@router.post("/refresh", response_model=AuthTokenResponse, summary="Rotate a USER refresh token")
def user_refresh(payload: RefreshTokenRequest, db: Session = Depends(get_db)) -> AuthTokenResponse:
    try:
        return rotate_refresh_token(
            db,
            refresh_token=payload.refresh_token.get_secret_value(),
            required_role=UserRole.USER,
        )
    except AuthenticationFailed:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token") from None


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Revoke a USER refresh session")
def user_logout(payload: RefreshTokenRequest, db: Session = Depends(get_db)) -> Response:
    revoke_refresh_token(
        db,
        refresh_token=payload.refresh_token.get_secret_value(),
        required_role=UserRole.USER,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserPublic, summary="Get the authenticated USER")
def user_me(current_user: User = Depends(require_user)) -> User:
    return current_user
