"""Authentication tests using a disposable in-memory SQLite test database."""

import asyncio
from collections.abc import Iterator
from datetime import datetime, timedelta, timezone
from io import BytesIO
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from PIL import Image
from fastapi.testclient import TestClient
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect as sa_inspect, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import login_rate_limiter
from app.core.security import create_access_token, hash_password, verify_password
from app.main import app
from app.models import (
    Announcement, AnnouncementRead, AnnouncementRecipient, Artist, Bar, Entrance, FavoriteArtist,
    InfoPoint, Location, MedicalPoint, MenuItem, Notification, OtherLocation,
    ParkingArea, Performance, RefreshSession, Restaurant, Stage, Toilet, User,
    UserNotification, UserRole,
)
from app.models import ParticipantProfile
from app.models.user import utc_now_naive
from app.services.auth_service import create_admin_account
from app.services.notification_service import process_due_notifications
from app.services.live_location_service import LiveLocationService, LOCATION_TTL_SECONDS
from app.services.live_location_scheduler import notify_expired_locations
from app.services.live_location_service import live_locations
from app.websockets.manager import WebSocketManager, manager

TEST_SECRET = "unit-test-only-secret-key-with-at-least-32-characters"
USER_PASSWORD = "user-secret-password"
ADMIN_PASSWORD = "admin-secret-password"
PASSWORD_HASH = hash_password(USER_PASSWORD)
ADMIN_PASSWORD_HASH = hash_password(ADMIN_PASSWORD)


@pytest.fixture
def auth_client(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> Iterator[tuple[TestClient, sessionmaker[Session]]]:
    monkeypatch.setattr(settings, "jwt_secret_key", TEST_SECRET)
    monkeypatch.setattr(settings, "notification_scheduler_enabled", False)
    login_rate_limiter.reset()
    database_path = tmp_path / "auth-test.db"
    monkeypatch.setattr(settings, "database_url", f"sqlite+pysqlite:///{database_path.as_posix()}")
    command.upgrade(Config("alembic.ini"), "head")
    engine = create_engine(
        f"sqlite+pysqlite:///{database_path.as_posix()}",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    test_sessions = sessionmaker(bind=engine, class_=Session, autoflush=False, expire_on_commit=False)

    def override_get_db() -> Iterator[Session]:
        with test_sessions() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, test_sessions
    finally:
        app.dependency_overrides.pop(get_db, None)
        login_rate_limiter.reset()
        engine.dispose()


def add_user(
    sessions: sessionmaker[Session],
    *,
    email: str = "user@example.com",
    role: UserRole = UserRole.USER,
    active: bool = True,
    password_hash: str = PASSWORD_HASH,
) -> User:
    with sessions() as db:
        user = User(email=email, role=role, is_active=active, password_hash=password_hash)
        db.add(user)
        db.commit()
        db.refresh(user)
        return user


def login(client: TestClient, endpoint: str, email: str, password: str) -> dict[str, object]:
    response = client.post(endpoint, json={"email": email, "password": password})
    assert response.status_code == 200, response.text
    return response.json()


def test_user_login_normalizes_email_and_never_returns_hash(auth_client) -> None:
    client, sessions = auth_client
    user = add_user(sessions, email="user@example.com")

    result = login(client, "/api/v1/auth/login", "  USER@Example.COM ", USER_PASSWORD)

    assert result["token_type"] == "bearer"
    assert result["expires_in"] == settings.access_token_expire_minutes * 60
    assert result["user"] == {"id": str(user.id), "email": "user@example.com", "role": "USER"}
    assert "password_hash" not in result["user"]
    assert "password_hash" not in result
    with sessions() as db:
        stored = db.scalar(select(RefreshSession))
        assert stored is not None
        assert stored.token_hash != result["refresh_token"]
        assert len(stored.token_hash) == 64


def test_user_login_rejects_bad_or_missing_credentials_generically(auth_client) -> None:
    client, sessions = auth_client
    add_user(sessions)

    bad_password = client.post(
        "/api/v1/auth/login", json={"email": "user@example.com", "password": "wrong-password"}
    )
    missing_email = client.post(
        "/api/v1/auth/login", json={"email": "missing@example.com", "password": USER_PASSWORD}
    )

    assert bad_password.status_code == missing_email.status_code == 401
    assert bad_password.json() == missing_email.json()


def test_auth_errors_follow_api_envelope_without_echoing_passwords(auth_client) -> None:
    client, _ = auth_client
    response = client.post(
        "/api/v1/auth/login",
        json={"email": "not-an-email", "password": "do-not-echo-this-password"},
    )

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "VALIDATION_ERROR"
    assert "do-not-echo-this-password" not in response.text


def test_unified_login_accepts_admin_but_rejects_disabled_account(auth_client) -> None:
    client, sessions = auth_client
    add_user(sessions, email="disabled@example.com", active=False)
    add_user(
        sessions,
        email="admin@example.com",
        role=UserRole.ADMIN,
        password_hash=ADMIN_PASSWORD_HASH,
    )

    disabled = client.post(
        "/api/v1/auth/login", json={"email": "disabled@example.com", "password": USER_PASSWORD}
    )
    admin = client.post(
        "/api/v1/auth/login", json={"email": "admin@example.com", "password": ADMIN_PASSWORD}
    )

    assert disabled.status_code == 401
    assert admin.status_code == 200
    assert admin.json()["user"]["role"] == "ADMIN"
    admin_refresh = client.post("/api/v1/admin/auth/refresh", json={"refresh_token": admin.json()["refresh_token"]})
    assert admin_refresh.status_code == 200


def test_admin_login_is_separate_and_rejects_user_accounts(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(
        sessions,
        email="admin@example.com",
        role=UserRole.ADMIN,
        password_hash=ADMIN_PASSWORD_HASH,
    )
    add_user(sessions)

    admin_result = login(client, "/api/v1/admin/auth/login", "ADMIN@example.com", ADMIN_PASSWORD)
    user_on_admin_portal = client.post(
        "/api/v1/admin/auth/login", json={"email": "user@example.com", "password": USER_PASSWORD}
    )

    assert admin_result["user"]["id"] == str(admin.id)
    assert admin_result["user"]["role"] == "ADMIN"
    assert user_on_admin_portal.status_code == 401


def test_admin_login_rejects_bad_missing_and_disabled_accounts_generically(auth_client) -> None:
    client, sessions = auth_client
    add_user(
        sessions,
        email="admin@example.com",
        role=UserRole.ADMIN,
        password_hash=ADMIN_PASSWORD_HASH,
    )
    add_user(
        sessions,
        email="disabled-admin@example.com",
        role=UserRole.ADMIN,
        active=False,
        password_hash=ADMIN_PASSWORD_HASH,
    )

    bad_password = client.post(
        "/api/v1/admin/auth/login", json={"email": "admin@example.com", "password": "wrong-password"}
    )
    missing = client.post(
        "/api/v1/admin/auth/login", json={"email": "missing@example.com", "password": ADMIN_PASSWORD}
    )
    disabled = client.post(
        "/api/v1/admin/auth/login",
        json={"email": "disabled-admin@example.com", "password": ADMIN_PASSWORD},
    )

    assert bad_password.status_code == missing.status_code == disabled.status_code == 401
    assert bad_password.json() == missing.json() == disabled.json()


def test_current_user_and_admin_authorization(auth_client) -> None:
    client, sessions = auth_client
    user = add_user(sessions)
    admin = add_user(
        sessions,
        email="admin@example.com",
        role=UserRole.ADMIN,
        password_hash=ADMIN_PASSWORD_HASH,
    )
    user_tokens = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)
    admin_tokens = login(client, "/api/v1/admin/auth/login", "admin@example.com", ADMIN_PASSWORD)

    user_me = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {user_tokens['access_token']}"}
    )
    admin_me = client.get(
        "/api/v1/admin/auth/me", headers={"Authorization": f"Bearer {admin_tokens['access_token']}"}
    )
    user_to_admin = client.get(
        "/api/v1/admin/auth/me", headers={"Authorization": f"Bearer {user_tokens['access_token']}"}
    )
    admin_to_user = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {admin_tokens['access_token']}"}
    )

    assert user_me.status_code == 200 and user_me.json()["id"] == str(user.id)
    assert admin_me.status_code == 200 and admin_me.json()["id"] == str(admin.id)
    assert user_to_admin.status_code == admin_to_user.status_code == 403


def test_roles_are_loaded_from_database_not_access_token_claims(auth_client) -> None:
    client, sessions = auth_client
    user = add_user(sessions)
    forged_role_token = create_access_token(user.id)
    import jwt

    claims = jwt.decode(forged_role_token, TEST_SECRET, algorithms=["HS256"])
    claims["role"] = "ADMIN"
    forged_role_token = jwt.encode(claims, TEST_SECRET, algorithm="HS256")

    user_route = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {forged_role_token}"}
    )
    admin_route = client.get(
        "/api/v1/admin/auth/me", headers={"Authorization": f"Bearer {forged_role_token}"}
    )

    assert user_route.status_code == 200
    assert admin_route.status_code == 403


def test_access_token_invalid_expired_and_inactive_after_issue(auth_client) -> None:
    client, sessions = auth_client
    user = add_user(sessions)
    invalid = client.get("/api/v1/auth/me", headers={"Authorization": "Bearer invalid"})
    expired = create_access_token(user.id, expires_delta=timedelta(seconds=-1))
    expired_response = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {expired}"}
    )
    valid_token = create_access_token(user.id)
    with sessions() as db:
        db.get(User, user.id).is_active = False
        db.commit()
    inactive = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {valid_token}"}
    )

    assert invalid.status_code == expired_response.status_code == inactive.status_code == 401


def test_refresh_rotates_and_rejects_the_previous_token(auth_client) -> None:
    client, sessions = auth_client
    add_user(sessions)
    old_tokens = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)

    rotated = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_tokens["refresh_token"]}
    )
    replay = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_tokens["refresh_token"]}
    )

    assert rotated.status_code == 200
    assert rotated.json()["refresh_token"] != old_tokens["refresh_token"]
    assert replay.status_code == 401
    with sessions() as db:
        rows = list(db.scalars(select(RefreshSession).order_by(RefreshSession.created_at)))
        assert len(rows) == 2
        assert rows[0].revoked_at is not None
        assert rows[1].revoked_at is None


@pytest.mark.parametrize("state", ["expired", "revoked"])
def test_refresh_rejects_expired_or_revoked_tokens(auth_client, state: str) -> None:
    client, sessions = auth_client
    add_user(sessions)
    tokens = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)
    with sessions() as db:
        stored = db.scalar(select(RefreshSession))
        if state == "expired":
            stored.expires_at = utc_now_naive() - timedelta(seconds=1)
        else:
            stored.revoked_at = utc_now_naive()
        db.commit()

    response = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    assert response.status_code == 401


def test_logout_revokes_refresh_session_and_refresh_after_logout_fails(auth_client) -> None:
    client, sessions = auth_client
    add_user(sessions)
    tokens = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)

    logout = client.post(
        "/api/v1/auth/logout", json={"refresh_token": tokens["refresh_token"]}
    )
    refresh_after_logout = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    access_after_logout = client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"}
    )

    assert logout.status_code == 204
    assert refresh_after_logout.status_code == 401
    assert access_after_logout.status_code == 200
    with sessions() as db:
        assert db.scalar(select(RefreshSession)).revoked_at is not None


def test_admin_refresh_and_logout_are_role_scoped(auth_client) -> None:
    client, sessions = auth_client
    add_user(
        sessions,
        email="admin@example.com",
        role=UserRole.ADMIN,
        password_hash=ADMIN_PASSWORD_HASH,
    )
    tokens = login(client, "/api/v1/admin/auth/login", "admin@example.com", ADMIN_PASSWORD)
    user_refresh = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    rotated = client.post(
        "/api/v1/admin/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    logout = client.post(
        "/api/v1/admin/auth/logout", json={"refresh_token": rotated.json()["refresh_token"]}
    )

    assert user_refresh.status_code == 401
    assert rotated.status_code == 200
    assert logout.status_code == 204


def test_login_rate_limit_and_separate_registration_limit(auth_client) -> None:
    client, _ = auth_client
    for _ in range(settings.login_rate_limit_per_minute):
        response = client.post(
            "/api/v1/auth/login", json={"email": "nobody@example.com", "password": USER_PASSWORD}
        )
        assert response.status_code == 401

    limited = client.post(
        "/api/v1/auth/login", json={"email": "nobody@example.com", "password": USER_PASSWORD}
    )
    assert limited.status_code == 429
    assert limited.headers["retry-after"]
    for _ in range(settings.login_rate_limit_per_minute):
        assert client.post("/api/v1/auth/register", json={}).status_code == 422
    assert client.post("/api/v1/auth/register", json={}).status_code == 429


def test_registration_creates_only_participant_and_logs_in(auth_client) -> None:
    client, sessions = auth_client
    payload = {"email": " New@Example.com ", "username": "festival_guest", "password": USER_PASSWORD}
    response = client.post("/api/v1/auth/register", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["user"]["role"] == "USER"
    assert data["user"]["email"] == "new@example.com"
    assert USER_PASSWORD not in response.text and "password_hash" not in response.text
    headers = {"Authorization": "Bearer " + data["access_token"]}
    assert client.get("/api/v1/participants/me", headers=headers).json()["data"]["username"] == "festival_guest"
    assert client.get("/api/v1/admin/dashboard", headers=headers).status_code == 403
    with sessions() as db:
        user = db.get(User, UUID(data["user"]["id"]))
        assert verify_password(USER_PASSWORD, user.password_hash)
    login(client, "/api/v1/auth/login", "new@example.com", USER_PASSWORD)


def test_registration_conflicts_rollback_and_invalid_fields(auth_client) -> None:
    client, sessions = auth_client
    payload = {"email":"one@example.com", "username":"first_guest", "password":USER_PASSWORD}
    path = "/api/v1/auth/register"
    assert client.post(path, json=payload).status_code == 201
    assert client.post(path, json={**payload, "email":"ONE@example.com", "username":"another"}).status_code == 409
    assert client.post(path, json={**payload, "email":"two@example.com"}).status_code == 409
    assert client.post(path, json={**payload, "role":"ADMIN"}).status_code == 422
    assert client.post(path, json={**payload, "password":"short","username":"!"}).status_code == 422
    with sessions() as db:
        assert db.scalar(select(User).where(User.email == "two@example.com")) is None


def test_openapi_publishes_authentication_routes_with_register(auth_client) -> None:
    client, _ = auth_client
    response = client.get("/openapi.json")
    paths = response.json()["paths"]

    assert response.status_code == 200
    assert client.get("/docs").status_code == 200
    assert "/api/v1/auth/login" in paths
    assert "/api/v1/auth/refresh" in paths
    assert "/api/v1/admin/auth/login" in paths
    assert "/api/v1/admin/auth/me" in paths
    assert "201" in paths["/api/v1/auth/register"]["post"]["responses"]
    assert set(paths["/api/v1/locations"]) == {"get", "post"}
    assert set(paths["/api/v1/locations/{location_id}"]) == {"get", "patch", "delete"}
    assert set(paths["/api/v1/restaurants"]) == {"get", "post"}
    assert set(paths["/api/v1/restaurants/{restaurant_id}"]) == {"get", "patch", "delete"}
    assert set(paths["/api/v1/restaurants/{restaurant_id}/menu"]) == {"get", "post", "put"}
    assert set(paths["/api/v1/menu-items/{item_id}"]) == {"patch", "delete"}


def test_controlled_admin_creation_normalizes_email_and_rejects_duplicates(auth_client) -> None:
    _, sessions = auth_client
    with sessions() as db:
        admin = create_admin_account(db, email="  NEW@Example.COM ", password=ADMIN_PASSWORD)
        assert admin.email == "new@example.com"
        assert admin.role is UserRole.ADMIN
        assert admin.password_hash != ADMIN_PASSWORD

    from app.services.auth_service import AccountAlreadyExists

    with sessions() as db, pytest.raises(AccountAlreadyExists):
        create_admin_account(db, email="new@example.com", password=ADMIN_PASSWORD)


def test_password_hashing_uses_argon2id_and_enforces_length() -> None:
    password_hash = hash_password("this-is-a-long-password")

    assert password_hash.startswith("$argon2id$")
    assert verify_password("this-is-a-long-password", password_hash)
    assert not verify_password("wrong-password", password_hash)
    with pytest.raises(ValueError):
        hash_password("short")


def test_admin_cli_uses_hidden_password_prompt(auth_client, monkeypatch, capsys) -> None:
    _, sessions = auth_client
    import app.cli as cli

    answers = iter(["cli-admin@example.com", "cli-secure-password", "cli-secure-password"])
    monkeypatch.setattr("builtins.input", lambda _prompt: next(answers))
    monkeypatch.setattr(cli, "getpass", lambda _prompt: next(answers))
    monkeypatch.setattr(cli, "SessionLocal", sessions)

    result = cli._create_admin()
    output = capsys.readouterr().out

    assert result == 0
    assert "cli-admin@example.com" in output
    assert "cli-secure-password" not in output


def test_location_crud_is_role_protected_and_soft_deletes(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    add_user(sessions)
    admin_token = login(client, "/api/v1/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}

    created = client.post("/api/v1/locations", headers=admin_headers, json={
        "name": "North Gate", "category": "ENTRANCE", "latitude": 44.42,
        "longitude": 26.10, "icon": "door-open", "icon_color": "#34d399",
        "is_active": True, "metadata": {"gate": "north"}
    })
    assert created.status_code == 201, created.text
    location_id = created.json()["data"]["id"]
    assert client.get("/api/v1/locations", headers=user_headers).json()["data"]["total"] == 1
    assert client.get(f"/api/v1/locations/{location_id}", headers=user_headers).status_code == 200
    assert client.patch(f"/api/v1/locations/{location_id}", headers=admin_headers, json={"name": "North Entrance"}).json()["data"]["name"] == "North Entrance"
    assert client.patch(f"/api/v1/locations/{location_id}", headers=user_headers, json={"name": "Nope"}).status_code == 403
    assert client.patch(f"/api/v1/locations/{location_id}", headers=admin_headers, json={"latitude": 100}).status_code == 422
    assert client.delete(f"/api/v1/locations/{location_id}", headers=admin_headers).status_code == 204
    assert client.get("/api/v1/locations", headers=user_headers).json()["data"]["total"] == 0
    with sessions() as db:
        row = db.get(Location, __import__("uuid").UUID(location_id))
        assert row is not None and not row.is_active


def test_restaurant_menu_transaction_relationship_and_soft_delete(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    add_user(sessions)
    admin_token = login(client, "/api/v1/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    created = client.post("/api/v1/restaurants", headers=admin_headers, json={
        "name": "Green Fork", "description": "Fresh food", "category": "RESTAURANT",
        "latitude": 44.42, "longitude": 26.10, "icon": "utensils", "icon_color": "#fb923c",
        "is_active": True, "metadata": {}, "restaurant_description": "Seasonal menu",
        "price_range": "$$", "opening_hours": {"monday": "12:00-20:00"}
    })
    assert created.status_code == 201, created.text
    restaurant = created.json()["data"]
    assert client.get("/api/v1/restaurants", headers=user_headers).json()["data"]["total"] == 1
    assert client.get(f"/api/v1/restaurants/{restaurant['id']}", headers=user_headers).status_code == 200
    updated = client.patch(f"/api/v1/restaurants/{restaurant['id']}", headers=admin_headers,
                           json={"restaurant_description": "Updated seasonal menu", "name": "Green Fork Bistro"})
    assert updated.status_code == 200 and updated.json()["data"]["name"] == "Green Fork Bistro"
    item = client.post(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers,
                       json={"name": "Lentil bowl", "price": "12.50", "is_available": True})
    assert item.status_code == 201, item.text
    menu = client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=user_headers)
    assert menu.json()["data"]["items"][0]["price"] == "12.50"
    item_id = item.json()["data"]["id"]
    changed_item = client.patch(f"/api/v1/menu-items/{item_id}", headers=admin_headers,
                                json={"name": "Lentil bowl XL", "price": "14.00"})
    assert changed_item.status_code == 200 and changed_item.json()["data"]["price"] == "14.00"
    assert client.delete(f"/api/v1/menu-items/{item_id}", headers=admin_headers).status_code == 204
    assert client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=user_headers).json()["data"]["total"] == 0
    assert client.delete(f"/api/v1/restaurants/{restaurant['id']}", headers=admin_headers).status_code == 204
    with sessions() as db:
        saved = db.get(Restaurant, __import__("uuid").UUID(restaurant["id"]))
        saved_item = db.get(MenuItem, __import__("uuid").UUID(item_id))
        assert saved is not None and saved.location is not None and not saved.location.is_active
        assert saved_item is not None and not saved_item.is_available


@pytest.mark.parametrize(
    ("category", "model"),
    [
        ("STAGE", Stage),
        ("BAR", Bar),
        ("TOILET", Toilet),
        ("MEDICAL", MedicalPoint),
        ("ENTRANCE", Entrance),
        ("PARKING", ParkingArea),
        ("INFO_POINT", InfoPoint),
        ("OTHER", OtherLocation),
    ],
)
def test_location_crud_synchronizes_category_tables(auth_client, category, model) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    token = login(client, "/api/v1/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    created = client.post("/api/v1/locations", headers=headers, json={
        "name": f"Test {category}", "category": category, "latitude": 44.42,
        "longitude": 26.10, "icon": "map-pin", "icon_color": "#a78bfa",
        "is_active": True, "metadata": {}
    })
    assert created.status_code == 201, created.text
    location_id = __import__("uuid").UUID(created.json()["data"]["id"])
    with sessions() as db:
        assert db.get(model, location_id) is not None

    changed = client.patch(f"/api/v1/locations/{location_id}", headers=headers, json={"category": "OTHER" if category != "OTHER" else "STAGE"})
    assert changed.status_code == 200
    target_model = OtherLocation if category != "OTHER" else Stage
    with sessions() as db:
        assert db.get(model, location_id) is None
        assert db.get(target_model, location_id) is not None

    assert client.delete(f"/api/v1/locations/{location_id}", headers=headers).status_code == 204
    with sessions() as db:
        assert db.get(target_model, location_id) is not None


def test_generic_restaurant_marker_also_creates_restaurant_record(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    token = login(client, "/api/v1/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    response = client.post("/api/v1/locations", headers={"Authorization": f"Bearer {token}"}, json={
        "name": "Marker Restaurant", "category": "RESTAURANT", "latitude": 44.42,
        "longitude": 26.10, "icon": "utensils", "icon_color": "#fb923c",
        "is_active": True, "metadata": {}
    })
    assert response.status_code == 201, response.text
    location_id = response.json()["data"]["id"]
    with sessions() as db:
        restaurant = db.scalar(select(Restaurant).where(Restaurant.location_id == __import__("uuid").UUID(location_id)))
        assert restaurant is not None


def test_menu_replace_is_atomic_and_persists_item_details(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    add_user(sessions)
    admin_token = login(client, "/api/v1/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", "user@example.com", USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    restaurant = client.post("/api/v1/restaurants", headers=admin_headers, json={
        "name": "Night Market", "category": "RESTAURANT", "latitude": 44.42,
        "longitude": 26.10, "icon": "utensils", "icon_color": "#fb923c"
    }).json()["data"]

    forbidden = client.put(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=user_headers, json={"items": []})
    assert forbidden.status_code == 403
    response = client.put(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers, json={
        "items": [{"name": "Noodles", "price": "18.25", "currency": "RON", "category": "Food",
                   "image_url": "https://example.test/noodles.jpg", "is_available": True}]
    })
    assert response.status_code == 200, response.text
    item = response.json()["data"]["items"][0]
    assert item["price"] == "18.25" and item["currency"] == "RON"
    assert item["category"] == "Food" and item["image_url"] == "https://example.test/noodles.jpg"
    assert response.json()["data"]["menu_enabled"] is True
    public = client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=user_headers)
    assert public.json()["data"]["items"][0]["id"] == item["id"]

    invalid_replace = client.put(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers, json={
        "items": [
            {"id": item["id"], "name": "Changed then rolled back", "price": "99.00", "currency": "RON", "is_available": True},
            {"id": "00000000-0000-0000-0000-000000000001", "name": "Foreign item", "price": "1.00", "currency": "RON", "is_available": True},
        ]
    })
    assert invalid_replace.status_code == 404
    unchanged = client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers).json()["data"]["items"]
    assert unchanged[0]["price"] == "18.25"

    emptied = client.put(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers, json={"items": []})
    assert emptied.status_code == 200 and emptied.json()["data"]["menu_enabled"] is False
    assert client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=user_headers).json()["data"]["total"] == 0
    admin_read = client.get(f"/api/v1/restaurants/{restaurant['id']}/menu", headers=admin_headers)
    assert admin_read.json()["data"]["items"][0]["is_available"] is False


def test_schedule_announcements_badges_and_participant_privacy(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    participant = add_user(sessions)
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}

    artist_response = client.post("/api/v1/admin/artists", headers=admin_headers, json={
        "name": "Festival Artist", "genre": "Electronic", "is_active": True
    })
    stage_response = client.post("/api/v1/admin/stages", headers=admin_headers, json={
        "name": "Main Stage", "category": "STAGE", "latitude": 44.42,
        "longitude": 26.10, "icon": "music", "icon_color": "#a78bfa", "is_active": True
    })
    assert artist_response.status_code == 201 and stage_response.status_code == 201
    event = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "artist_id": artist_response.json()["data"]["id"],
        "stage_id": stage_response.json()["data"]["id"],
        "start_time": "2030-07-01T22:00:00+03:00", "end_time": "2030-07-01T23:00:00+03:00"
    })
    assert event.status_code == 201, event.text
    overlap = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "artist_id": artist_response.json()["data"]["id"],
        "stage_id": stage_response.json()["data"]["id"],
        "start_time": "2030-07-01T22:30:00+03:00", "end_time": "2030-07-01T23:30:00+03:00"
    })
    assert overlap.status_code == 409
    published = client.post(f"/api/v1/admin/schedule/events/{event.json()['data']['id']}/publish", headers=admin_headers)
    assert published.status_code == 200, published.text
    assert client.get("/api/v1/schedule", headers=user_headers).json()["data"]["total"] == 1

    notice = client.post("/api/v1/admin/notifications", headers=admin_headers, json={
        "title": "Safety update", "message": "Use the north exit.", "type": "EMERGENCY",
        "priority": "URGENT", "status": "PUBLISHED", "publish_at": "2020-01-01T00:00:00Z"
    })
    assert notice.status_code == 201, notice.text
    user_notices = client.get("/api/v1/notifications/me", headers=user_headers).json()["data"]["items"]
    assert user_notices[0]["type"] == "EMERGENCY" and user_notices[0]["is_read"] is False
    assert client.patch(f"/api/v1/notifications/{notice.json()['data']['id']}/read", headers=user_headers).status_code == 204

    own = client.get("/api/v1/participants/me", headers=user_headers).json()["data"]
    assert "email" not in own
    assert client.patch("/api/v1/participants/me", headers=user_headers, json={"ticket_type": "vip"}).status_code == 422
    public_profile = client.get(f"/api/v1/participants/{participant.id}/public-profile").json()["data"]
    assert "email" not in public_profile

    badge = client.post("/api/v1/admin/badges", headers=admin_headers, json={
        "name": "VIP Club", "category": "vip", "rules": {"condition": "vip", "vipOnly": True}
    })
    assert badge.status_code == 201, badge.text
    denied = client.post(f"/api/v1/admin/badges/{badge.json()['data']['id']}/award", headers=admin_headers,
                         json={"user_id": str(participant.id)})
    assert denied.status_code == 422
    upgraded = client.patch(f"/api/v1/admin/participants/{participant.id}", headers=admin_headers, json={"ticket_type": "vip"})
    assert upgraded.status_code == 200
    awarded = client.post(f"/api/v1/admin/badges/{badge.json()['data']['id']}/award", headers=admin_headers,
                          json={"user_id": str(participant.id)})
    assert awarded.status_code == 201
    duplicate = client.post(f"/api/v1/admin/badges/{badge.json()['data']['id']}/award", headers=admin_headers,
                            json={"user_id": str(participant.id)})
    assert duplicate.status_code == 409
    achievements = client.get("/api/v1/participants/me/achievements", headers=user_headers).json()["data"]
    assert achievements[0]["badge"]["id"] == badge.json()["data"]["id"]

    assert client.get("/api/v1/admin/dashboard", headers=user_headers).status_code == 403
    saved_settings = client.put("/api/v1/admin/settings/festival_config", headers=admin_headers,
                                json={"value": {"festival": {"name": "Hackstage"}}})
    assert saved_settings.status_code == 200
    assert client.get("/api/v1/admin/settings", headers=admin_headers).json()["data"]["festival_config"]["festival"]["name"] == "Hackstage"
    activity = client.post("/api/v1/admin/activity", headers=admin_headers, json={"message": "Updated settings"})
    assert activity.status_code == 201
    recent = client.get("/api/v1/admin/activity", headers=admin_headers).json()["data"]["items"]
    assert recent[0]["message"] == "Updated settings"


def test_profile_visibility_username_privacy_and_role_protection(auth_client) -> None:
    client, sessions = auth_client
    participant = add_user(sessions)
    other = add_user(sessions, email="other@example.com")
    token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    updated = client.patch("/api/v1/participants/me", headers=headers, json={
        "username": "stagefan", "display_name": "Stage Fan", "bio": "Music lover"
    })
    assert updated.status_code == 200, updated.text
    own = client.get("/api/v1/participants/me", headers=headers).json()["data"]
    assert own["display_name"] == own["full_name"] == "Stage Fan"
    assert own["bio"] == "Music lover"
    assert "email" not in own and "role" not in own and "password_hash" not in own
    duplicate = client.patch("/api/v1/participants/me", headers={"Authorization": f"Bearer {login(client, '/api/v1/auth/login', other.email, USER_PASSWORD)['access_token']}"}, json={"username": "stagefan"})
    assert duplicate.status_code == 409
    assert client.patch("/api/v1/participants/me", headers=headers, json={"bio": "x" * 501}).status_code == 422
    assert client.patch("/api/v1/participants/me", headers=headers, json={"role": "ADMIN"}).status_code == 422

    public = client.get(f"/api/v1/participants/{participant.id}/public-profile").json()["data"]
    assert public["display_name"] == "Stage Fan" and public["bio"] == "Music lover"
    by_username = client.get("/api/v1/participants/by-username/stagefan")
    assert by_username.status_code == 200 and by_username.json()["data"]["id"] == str(participant.id)
    hidden = client.patch("/api/v1/participants/me/visibility", headers=headers, json={"profile": False})
    assert hidden.status_code == 200
    assert client.get(f"/api/v1/participants/{participant.id}/public-profile").status_code == 404
    assert client.get("/api/v1/participants/by-username/stagefan").status_code == 404
    assert client.get("/api/v1/participants/me", headers=headers).status_code == 200


def test_avatar_upload_reencodes_valid_image_and_rejects_fake_image(auth_client, monkeypatch, tmp_path) -> None:
    client, sessions = auth_client
    participant = add_user(sessions)
    token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    monkeypatch.setattr(settings, "upload_dir", tmp_path / "uploads")

    image = Image.new("RGB", (4, 4), "purple")
    data = BytesIO()
    image.save(data, format="PNG")
    uploaded = client.post("/api/v1/participants/me/avatar", headers=headers,
                           files={"file": ("not-trusted.txt", data.getvalue(), "text/plain")})
    assert uploaded.status_code == 200, uploaded.text
    avatar_url = uploaded.json()["data"]["avatar_url"]
    assert avatar_url.startswith(f"/api/v1/participants/{participant.id}/avatar/")
    served = client.get(avatar_url)
    assert served.status_code == 200 and served.headers["content-type"] == "image/png"
    assert served.headers["x-content-type-options"] == "nosniff"
    invalid = client.post("/api/v1/participants/me/avatar", headers=headers,
                          files={"file": ("fake.png", b"<script>alert(1)</script>", "image/png")})
    assert invalid.status_code == 422
    client.patch("/api/v1/participants/me/visibility", headers=headers, json={"avatar": False})
    assert client.get(avatar_url).status_code == 404


def test_lineup_prevents_stage_and_artist_conflicts_and_tracks_one_main_stage(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="lineup-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    participant = add_user(sessions, email="lineup-user@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}

    festival = client.get("/api/v1/festivals/active").json()["data"]
    assert festival["timezone"] == "Europe/Bucharest"
    artist1 = client.post("/api/v1/admin/artists", headers=admin_headers, json={"name": "Lineup A", "image_url": "https://example.test/a.jpg"}).json()["data"]
    artist2 = client.post("/api/v1/admin/artists", headers=admin_headers, json={"name": "Lineup B"}).json()["data"]

    def stage(name: str, main: bool = False):
        return client.post("/api/v1/admin/stages", headers=admin_headers, json={
            "name": name, "category": "STAGE", "latitude": 44.42, "longitude": 26.10,
            "is_active": True, "festival_id": festival["id"], "is_main_stage": main,
        })

    main_stage = stage("Main", True).json()["data"]
    second_stage = stage("Second").json()["data"]
    assert main_stage["is_main_stage"] is True
    promote = client.patch(f"/api/v1/admin/stages/{second_stage['id']}", headers=admin_headers,
                           json={"is_main_stage": True})
    assert promote.status_code == 200 and promote.json()["data"]["is_main_stage"] is True
    assert client.get(f"/api/v1/stages/{main_stage['id']}").json()["data"]["is_main_stage"] is False

    now = datetime.now(ZoneInfo(festival["timezone"])).replace(microsecond=0)
    start = now + timedelta(hours=5)
    end = start + timedelta(hours=1)

    def create_performance(artist_id, stage_id, starts=start, ends=end):
        return client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
            "festival_id": festival["id"], "artist_id": artist_id, "stage_id": stage_id,
            "start_time": starts.isoformat(), "end_time": ends.isoformat(), "status": "PUBLISHED",
        })

    first = create_performance(artist1["id"], main_stage["id"])
    assert first.status_code == 201, first.text
    assert first.json()["data"]["festival_id"] == festival["id"]
    destructive_stage_change = client.patch(
        f"/api/v1/locations/{main_stage['id']}", headers=admin_headers, json={"category": "OTHER"}
    )
    assert destructive_stage_change.status_code == 409
    assert client.get(f"/api/v1/stages/{main_stage['id']}").status_code == 200
    stage_overlap = create_performance(artist2["id"], main_stage["id"], start + timedelta(minutes=30), end + timedelta(minutes=30))
    assert stage_overlap.status_code == 409
    artist_overlap = create_performance(artist1["id"], second_stage["id"])
    assert artist_overlap.status_code == 409
    other_festival = client.post("/api/v1/admin/festivals", headers=admin_headers, json={
        "name": "Touring Festival", "timezone": festival["timezone"],
    }).json()["data"]
    other_stage = client.post("/api/v1/admin/stages", headers=admin_headers, json={
        "name": "Touring Stage", "category": "STAGE", "latitude": 44.44, "longitude": 26.12,
        "is_active": True, "festival_id": other_festival["id"],
    }).json()["data"]
    cross_festival_overlap = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "festival_id": other_festival["id"], "artist_id": artist1["id"], "stage_id": other_stage["id"],
        "start_time": start.isoformat(), "end_time": end.isoformat(), "status": "PUBLISHED",
    })
    assert cross_festival_overlap.status_code == 409
    bad_timezone = create_performance(artist2["id"], second_stage["id"],
                                      start.replace(tzinfo=timezone(timedelta(hours=1))),
                                      end.replace(tzinfo=timezone(timedelta(hours=1))))
    assert bad_timezone.status_code == 422

    client.post(f"/api/v1/artists/{artist1['id']}/favorite", headers=user_headers)
    client.post(f"/api/v1/artists/{artist1['id']}/favorite", headers=user_headers)
    favorites = client.get("/api/v1/participants/me/favorite-artists", headers=user_headers).json()["data"]
    assert [item["id"] for item in favorites] == [artist1["id"]]
    assert client.get(f"/api/v1/schedule?artist_id={artist1['id']}&festival_id={festival['id']}").json()["data"]["total"] == 1
    assert client.get(f"/api/v1/schedule?stage_id={main_stage['id']}&festival_id={festival['id']}").json()["data"]["total"] == 1
    assert client.get("/api/v1/admin/schedule/events", headers=user_headers).status_code == 403
    assert client.post(f"/api/v1/artists/{artist1['id']}/favorite", headers=admin_headers).status_code == 403
    assert client.delete(f"/api/v1/artists/{artist1['id']}/favorite", headers=user_headers).status_code == 204
    assert client.get("/api/v1/participants/me/favorite-artists", headers=user_headers).json()["data"] == []

    assert client.patch(f"/api/v1/admin/stages/{second_stage['id']}", headers=admin_headers,
                        json={"is_active": False}).status_code == 200
    inactive_stage = create_performance(artist2["id"], second_stage["id"], end + timedelta(hours=2), end + timedelta(hours=3))
    assert inactive_stage.status_code == 422
    assert client.patch(f"/api/v1/admin/artists/{artist2['id']}", headers=admin_headers,
                        json={"is_active": False}).status_code == 200
    inactive_artist = create_performance(artist2["id"], main_stage["id"], end + timedelta(hours=2), end + timedelta(hours=3))
    assert inactive_artist.status_code == 422


def test_main_stage_projection_and_lineup_websocket_use_shared_manager(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="lineup-ws-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    participant = add_user(sessions, email="lineup-ws-user@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    festival = client.get("/api/v1/festivals/active").json()["data"]
    artist = client.post("/api/v1/admin/artists", headers=admin_headers, json={
        "name": "Mainstage Live", "image_url": "https://example.test/live.png"
    }).json()["data"]
    stage = client.post("/api/v1/admin/stages", headers=admin_headers, json={
        "name": "Live Main", "category": "STAGE", "latitude": 44.42, "longitude": 26.10,
        "is_active": True, "festival_id": festival["id"], "is_main_stage": True,
    }).json()["data"]
    local_now = datetime.now(ZoneInfo(festival["timezone"])).replace(microsecond=0)
    live = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "festival_id": festival["id"], "artist_id": artist["id"], "stage_id": stage["id"],
        "start_time": (local_now - timedelta(minutes=10)).isoformat(),
        "end_time": (local_now + timedelta(minutes=10)).isoformat(), "status": "PUBLISHED",
    })
    assert live.status_code == 201, live.text

    ticket = client.post("/api/v1/friends/ws-ticket", headers=user_headers).json()["ticket"]
    replacement_stage = client.post("/api/v1/admin/stages", headers=admin_headers, json={
        "name": "Replacement Main", "category": "STAGE", "latitude": 44.43, "longitude": 26.11,
        "is_active": True, "festival_id": festival["id"],
    }).json()["data"]
    with client.websocket_connect(f"/api/v1/friends/ws?ticket={ticket}") as websocket:
        upcoming_start = local_now + timedelta(minutes=20)
        upcoming_end = upcoming_start + timedelta(minutes=40)
        upcoming = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
            "festival_id": festival["id"], "artist_id": artist["id"], "stage_id": stage["id"],
            "start_time": upcoming_start.isoformat(), "end_time": upcoming_end.isoformat(), "status": "PUBLISHED",
        })
        assert upcoming.status_code == 201, upcoming.text
        event = websocket.receive_json()
        assert event["type"] == "lineup.performance_created"
        assert event["data"]["id"] == upcoming.json()["data"]["id"]

        projection = client.get(f"/api/v1/main-stage?festival_id={festival['id']}").json()["data"]
        assert projection["festival_timezone"] == festival["timezone"]
        assert projection["now_utc"].endswith("Z")
        assert projection["stage"]["name"] == "Live Main"
        assert projection["current"]["id"] == live.json()["data"]["id"]
        assert projection["upcoming"]["id"] == upcoming.json()["data"]["id"]
        assert projection["upcoming"]["artist_image_url"] == artist["image_url"]
        assert projection["seconds_until_next"] > 0
        assert client.get("/api/v1/performances/current").json()["data"]["total"] == 1
        assert client.get("/api/v1/performances/upcoming").json()["data"]["total"] == 1

        updated = client.patch(f"/api/v1/admin/schedule/events/{upcoming.json()['data']['id']}",
                               headers=admin_headers, json={"description": "Updated set"})
        assert updated.status_code == 200
        assert websocket.receive_json()["type"] == "lineup.performance_updated"
        cancelled = client.delete(f"/api/v1/admin/schedule/events/{upcoming.json()['data']['id']}", headers=admin_headers)
        assert cancelled.status_code == 204
        assert websocket.receive_json()["type"] == "lineup.performance_cancelled"
        changed_main = client.patch(f"/api/v1/admin/stages/{replacement_stage['id']}", headers=admin_headers,
                                    json={"is_main_stage": True})
        assert changed_main.status_code == 200
        main_event = websocket.receive_json()
        assert main_event["type"] == "lineup.main_stage_changed"
        assert main_event["data"]["stage_id"] == replacement_stage["id"]

        deactivated = client.patch(f"/api/v1/locations/{replacement_stage['id']}", headers=admin_headers,
                                   json={"is_active": False})
        assert deactivated.status_code == 200
        cleared_main = websocket.receive_json()
        assert cleared_main["type"] == "lineup.main_stage_changed"
        assert cleared_main["data"]["stage_id"] is None
        restored_main = client.patch(f"/api/v1/admin/stages/{replacement_stage['id']}", headers=admin_headers,
                                     json={"is_active": True, "is_main_stage": True})
        assert restored_main.status_code == 200
        assert websocket.receive_json()["data"]["stage_id"] == replacement_stage["id"]
        archived = client.delete(f"/api/v1/locations/{replacement_stage['id']}", headers=admin_headers)
        assert archived.status_code == 204
        archived_event = websocket.receive_json()
        assert archived_event["type"] == "lineup.main_stage_changed"
        assert archived_event["data"]["stage_id"] is None


def test_festival_timezone_and_active_selection_are_admin_controlled(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions=sessions, email="festival-admin@example.com", role=UserRole.ADMIN,
                     password_hash=ADMIN_PASSWORD_HASH)
    participant = add_user(sessions=sessions, email="festival-user@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}

    original = client.get("/api/v1/festivals/active").json()["data"]
    denied = client.get("/api/v1/admin/festivals", headers=user_headers)
    assert denied.status_code == 403
    invalid = client.post("/api/v1/admin/festivals", headers=admin_headers,
                          json={"name": "Invalid timezone", "timezone": "Mars/Olympus"})
    assert invalid.status_code == 422
    created = client.post("/api/v1/admin/festivals", headers=admin_headers, json={
        "name": "Second Festival", "timezone": "Europe/Paris"
    })
    assert created.status_code == 201, created.text
    second = created.json()["data"]
    assert second["is_active"] is False
    assert client.get("/api/v1/festivals/active").json()["data"]["id"] == original["id"]
    activated = client.patch(f"/api/v1/admin/festivals/{second['id']}", headers=admin_headers,
                             json={"is_active": True})
    assert activated.status_code == 200 and activated.json()["data"]["is_active"] is True
    assert client.get("/api/v1/festivals/active").json()["data"]["id"] == second["id"]
    assert client.get(f"/api/v1/festivals/{original['id']}").status_code == 404



def test_social_posts_start_pending_and_require_admin_moderation(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    participant = add_user(sessions)
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", participant.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    created = client.post("/api/v1/social/posts", headers=user_headers, json={"content": "Hello festival"})
    assert created.status_code == 201 and created.json()["data"]["status"] == "PENDING"
    assert client.get("/api/v1/social/feed").json()["data"]["total"] == 0
    posts = client.get("/api/v1/admin/social/posts", headers=admin_headers).json()["data"]["items"]
    assert posts[0]["content"] == "Hello festival"
    post_id = posts[0]["id"]
    assert client.post(f"/api/v1/admin/social/posts/{post_id}/moderate?status=PUBLISHED", headers=admin_headers, json={}).status_code == 200
    public_post = client.get("/api/v1/social/feed").json()["data"]["items"][0]
    assert public_post["id"] == post_id and "email" not in public_post["author"]


def test_friend_requests_permissions_lifecycle_and_websocket_ticket(auth_client) -> None:
    client, sessions = auth_client
    sender = add_user(sessions, email="sender@example.com")
    recipient = add_user(sessions, email="recipient@example.com")
    intruder = add_user(sessions, email="intruder@example.com")
    with sessions() as db:
        db.add_all([
            ParticipantProfile(user_id=sender.id, username="sender", full_name="Sender Name"),
            ParticipantProfile(user_id=recipient.id, username="recipient", full_name="Recipient Name"),
            ParticipantProfile(user_id=intruder.id, username="intruder", full_name="Intruder Name"),
        ])
        db.commit()
    sender_token = login(client, "/api/v1/auth/login", sender.email, USER_PASSWORD)["access_token"]
    recipient_token = login(client, "/api/v1/auth/login", recipient.email, USER_PASSWORD)["access_token"]
    intruder_token = login(client, "/api/v1/auth/login", intruder.email, USER_PASSWORD)["access_token"]
    sender_headers = {"Authorization": f"Bearer {sender_token}"}
    recipient_headers = {"Authorization": f"Bearer {recipient_token}"}
    intruder_headers = {"Authorization": f"Bearer {intruder_token}"}

    assert client.get("/api/v1/friends/search?q=Recipient", headers=sender_headers).json()["data"]["items"][0]["display_name"] == "Recipient Name"
    assert client.get("/api/v1/friends/search?q=sender", headers=sender_headers).json()["data"]["total"] == 0
    assert client.get("/api/v1/friends", headers=sender_headers).status_code == 200
    assert client.get("/api/v1/friends").status_code == 401
    assert client.post(f"/api/v1/friends/requests/{sender.id}", headers=sender_headers).status_code == 422

    ticket = client.post("/api/v1/friends/ws-ticket", headers=recipient_headers)
    assert ticket.status_code == 200
    assert ticket.json()["expires_in"] == 60
    created = client.post(f"/api/v1/friends/requests/{recipient.id}", headers=sender_headers)
    assert created.status_code == 201, created.text
    request_id = created.json()["data"]["id"]
    assert client.get("/api/v1/friends/requests/incoming", headers=recipient_headers).json()["data"]["total"] == 1
    assert client.get("/api/v1/friends/requests/outgoing", headers=sender_headers).json()["data"]["total"] == 1
    assert client.post(f"/api/v1/friends/requests/{sender.id}", headers=recipient_headers).status_code == 409
    assert client.post(f"/api/v1/friends/requests/{request_id}/accept", headers=intruder_headers).status_code == 403
    assert client.post(f"/api/v1/friends/requests/{request_id}/accept", headers=sender_headers).status_code == 403
    accepted = client.post(f"/api/v1/friends/requests/{request_id}/accept", headers=recipient_headers)
    assert accepted.status_code == 200 and accepted.json()["data"]["status"] == "ACCEPTED"
    assert client.get("/api/v1/friends", headers=sender_headers).json()["data"]["items"][0]["id"] == str(recipient.id)
    assert client.delete(f"/api/v1/friends/{recipient.id}", headers=intruder_headers).status_code == 404
    assert client.delete(f"/api/v1/friends/{recipient.id}", headers=sender_headers).status_code == 204
    assert client.get("/api/v1/friends", headers=sender_headers).json()["data"]["total"] == 0

    second = client.post(f"/api/v1/friends/requests/{recipient.id}", headers=sender_headers)
    assert second.status_code == 201
    second_id = second.json()["data"]["id"]
    assert client.delete(f"/api/v1/friends/requests/{second_id}", headers=intruder_headers).status_code == 403
    assert client.delete(f"/api/v1/friends/requests/{second_id}", headers=sender_headers).status_code == 204
    assert client.post(f"/api/v1/friends/requests/{sender.id}", headers=recipient_headers).status_code == 201
    incoming_id = client.get("/api/v1/friends/requests/incoming", headers=sender_headers).json()["data"]["items"][0]["id"]
    assert client.post(f"/api/v1/friends/requests/{incoming_id}/reject", headers=sender_headers).status_code == 200
    assert client.post(f"/api/v1/friends/requests/{incoming_id}/accept", headers=sender_headers).status_code == 409
    with sessions() as db:
        pair_count = db.query(__import__("app.models", fromlist=["Friendship"]).Friendship).count()
        assert pair_count == 1

    with client.websocket_connect(f"/api/v1/friends/ws?ticket={ticket.json()['ticket']}") as socket:
        socket.send_json({"type": "ping"})
        assert socket.receive_json() == {"type": "pong"}
    with pytest.raises(Exception):
        with client.websocket_connect(f"/api/v1/friends/ws?ticket={ticket.json()['ticket']}"):
            pass


def test_websocket_manager_sends_only_to_requested_user() -> None:
    class Socket:
        def __init__(self) -> None:
            self.events = []

        async def accept(self) -> None:
            pass

        async def send_json(self, event) -> None:
            self.events.append(event)

        async def close(self) -> None:
            pass

    manager = WebSocketManager()
    first_id, second_id = uuid4(), uuid4()
    first_socket, second_socket = Socket(), Socket()

    async def scenario() -> None:
        await manager.connect(first_id, first_socket)
        await manager.connect(first_id, second_socket)
        await manager.connect(second_id, second_socket)
        await manager.send_user(second_id, {"type": "friends.request_received"})
        await manager.disconnect(first_id, first_socket)
        assert await manager.has_connections(first_id)
        await manager.disconnect(first_id, second_socket)
        assert not await manager.has_connections(first_id)
        await manager.disconnect(second_id, second_socket)

    asyncio.run(scenario())
    assert first_socket.events == []
    assert second_socket.events == [{"type": "friends.request_received"}]


def test_live_location_service_requires_opt_in_throttles_and_expires() -> None:
    service = LiveLocationService()
    user_id = uuid4()

    async def scenario() -> None:
        assert await service.update(user_id, 10, 20, 5) is None
        await service.start(user_id)
        first = await service.update(user_id, 10, 20, 5)
        assert first and first["latitude"] == 10 and "_updated_at" not in first
        assert await service.update(user_id, 11, 21, 5) is None
        assert await service.snapshot({user_id})
        async with service._lock:
            service._locations[user_id]["_updated_at"] -= timedelta(seconds=LOCATION_TTL_SECONDS + 1)
        assert await service.snapshot({user_id}) == []
        assert await service.expire() == [user_id]
        assert await service.remove(user_id) is False

    asyncio.run(scenario())


def test_live_gps_websocket_routes_only_to_accepted_friend_and_stops_immediately(auth_client, monkeypatch) -> None:
    client, sessions = auth_client
    sender = add_user(sessions, email="gps-sender@example.com")
    friend = add_user(sessions, email="gps-friend@example.com")
    stranger = add_user(sessions, email="gps-stranger@example.com")
    with sessions() as db:
        db.add_all([ParticipantProfile(user_id=u.id, username=name, full_name=name.title())
                    for u, name in [(sender, "gpssender"), (friend, "gpsfriend"), (stranger, "gpsstranger")]])
        db.commit()
    tokens = {u.id: login(client, "/api/v1/auth/login", u.email, USER_PASSWORD)["access_token"]
              for u in (sender, friend, stranger)}
    headers = {uid: {"Authorization": f"Bearer {token}"} for uid, token in tokens.items()}
    request = client.post(f"/api/v1/friends/requests/{friend.id}", headers=headers[sender.id]).json()["data"]
    assert client.post(f"/api/v1/friends/requests/{request['id']}/accept", headers=headers[friend.id]).status_code == 200
    ticket_b = client.post("/api/v1/friends/ws-ticket", headers=headers[friend.id]).json()["ticket"]
    ticket_a = client.post("/api/v1/friends/ws-ticket", headers=headers[sender.id]).json()["ticket"]
    with client.websocket_connect(f"/api/v1/friends/ws?ticket={ticket_b}") as ws_b:
        with client.websocket_connect(f"/api/v1/friends/ws?ticket={ticket_a}") as ws_a:
            ws_b.send_json({"type": "friends.locations.request"})
            assert ws_b.receive_json()["data"]["items"] == []
            ws_a.send_json({"type": "location.update", "latitude": 45, "longitude": 25, "accuracy": 8})
            denied = ws_a.receive_json()
            assert denied["type"] == "location.share.status" and denied["data"]["sharing"] is False
            ws_a.send_json({"type": "location.share.start"})
            assert ws_a.receive_json()["data"]["sharing"] is True
            ws_a.send_json({"type": "location.update", "latitude": 91, "longitude": 25, "accuracy": 8})
            assert ws_a.receive_json()["data"]["error"] == "Invalid coordinates"
            ws_a.send_json({"type": "location.update", "latitude": 45, "longitude": 25, "accuracy": 8})
            assert ws_b.receive_json()["type"] == "friend.location.update"
            ws_a.receive_json()
            assert client.get("/api/v1/friends/locations", headers=headers[stranger.id]).json()["data"]["items"] == []
            async def expire_now():
                async with live_locations._lock:
                    live_locations._locations[sender.id]["_updated_at"] -= timedelta(seconds=LOCATION_TTL_SECONDS + 1)
                expired = await live_locations.expire()
                sent = []
                async def capture(user_id, event):
                    sent.append((user_id, event))
                monkeypatch.setattr(manager, "send_user", capture)
                with sessions() as db:
                    await notify_expired_locations(expired, db)
                return sent
            expired_events = asyncio.run(expire_now())
            assert len(expired_events) == 1
            recipient_id, offline_event = expired_events[0]
            assert recipient_id == friend.id
            assert offline_event["type"] == "friend.location.offline"
            assert offline_event["data"]["user_id"] == str(sender.id)
            assert datetime.fromisoformat(offline_event["data"]["updated_at"]).tzinfo is not None
            assert client.get("/api/v1/friends/locations", headers=headers[friend.id]).json()["data"]["items"] == []
            ws_a.send_json({"type": "location.share.stop"})
            ws_a.receive_json()
            removed_events = []
            async def capture_removal(user_id, event):
                removed_events.append((user_id, event))
            monkeypatch.setattr(manager, "send_user", capture_removal)
            response = client.delete(f"/api/v1/friends/{sender.id}", headers=headers[friend.id])
            assert response.status_code == 204
            assert [recipient for recipient, _ in removed_events] == [sender.id, friend.id]
            assert all(event["type"] == "friends.friend_removed" for _, event in removed_events)
            assert [event["data"]["user_id"] for _, event in removed_events] == [str(friend.id), str(sender.id)]
            assert all(datetime.fromisoformat(event["data"]["updated_at"]).tzinfo
                       for _, event in removed_events)


def test_targeted_announcement_popup_read_stats_and_deactivation(auth_client, monkeypatch) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="notice-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    target = add_user(sessions, email="notice-target@example.com")
    other = add_user(sessions, email="notice-other@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    target_token = login(client, "/api/v1/auth/login", target.email, USER_PASSWORD)["access_token"]
    other_token = login(client, "/api/v1/auth/login", other.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    target_headers = {"Authorization": f"Bearer {target_token}"}
    other_headers = {"Authorization": f"Bearer {other_token}"}
    assert client.post("/api/v1/admin/notifications", headers=target_headers, json={"title": "Denied", "message": "No"}).status_code == 403

    sent: list[tuple[UUID, dict]] = []

    async def capture_after_persist(user_id: UUID, event: dict) -> None:
        sent.append((user_id, event))
        if event["type"] == "announcement.published":
            with sessions() as db:
                notice_id = UUID(event["data"]["announcement_id"])
                assert db.get(Announcement, notice_id) is not None
                receipt = db.get(AnnouncementRecipient, (notice_id, user_id))
                assert receipt is not None and receipt.delivered_at is not None

    monkeypatch.setattr(manager, "send_user", capture_after_persist)
    response = client.post("/api/v1/admin/notifications", headers=admin_headers, json={
        "title": "Evacuate north", "message": "Use the north exit.",
        "type": "SAFETY", "priority": "URGENT", "status": "PUBLISHED",
        "target_user_ids": [str(target.id)],
    })
    assert response.status_code == 201, response.text
    notice_id = response.json()["data"]["id"]
    published_event = sent[0][1]
    assert sent[0][0] == target.id
    assert published_event["type"] == "announcement.published"
    assert published_event["data"]["announcement_id"] == notice_id
    assert published_event["data"]["target"] == {"scope": "SELECTED"}
    assert "email" not in published_event["data"]
    assert client.get("/api/v1/notifications/me", headers=target_headers).json()["data"]["total"] == 1
    assert client.get("/api/v1/notifications/me", headers=other_headers).json()["data"]["total"] == 0

    assert client.patch(f"/api/v1/notifications/{notice_id}/read", headers=target_headers).status_code == 204
    assert sent[-1][1]["type"] == "notification.read"
    update = client.patch(f"/api/v1/admin/notifications/{notice_id}", headers=admin_headers,
                          json={"title": "Evacuate immediately"})
    assert update.status_code == 200, update.text
    assert sent[-1][1]["type"] == "announcement.updated"
    assert client.delete(f"/api/v1/admin/notifications/{notice_id}", headers=admin_headers).status_code == 204
    assert sent[-1][1]["type"] == "announcement.deactivated"
    assert {user_id for user_id, _ in sent} == {target.id}

    stats = client.get(f"/api/v1/admin/notifications/{notice_id}/stats", headers=admin_headers)
    assert stats.json()["data"]["delivered"] == 1
    assert stats.json()["data"]["read"] == 1
    assert client.get("/api/v1/notifications/me/history", headers=target_headers).json()["data"]["items"][0]["status"] == "ARCHIVED"


def test_scheduled_announcement_recovery_expiry_and_read_all(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="scheduler-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    recipient = add_user(sessions, email="scheduler-user@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", recipient.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    now = datetime.now(timezone.utc)
    publish_at = now - timedelta(minutes=1)
    expires_at = now + timedelta(hours=1)
    created = client.post("/api/v1/admin/notifications", headers=admin_headers, json={
        "title": "Gate change", "message": "Gate B opens at 20:00.", "status": "SCHEDULED",
        "publish_at": publish_at.isoformat(), "expires_at": expires_at.isoformat(),
        "target_user_ids": [str(recipient.id)],
    })
    assert created.status_code == 201, created.text
    notice_id = created.json()["data"]["id"]

    due_events = process_due_notifications(sessions, now=now + timedelta(seconds=1))
    assert due_events == [(recipient.id, due_events[0][1])]
    assert due_events[0][1]["type"] == "announcement.published"
    with sessions() as db:
        notice = db.get(Announcement, UUID(notice_id))
        receipt = db.get(AnnouncementRecipient, (UUID(notice_id), recipient.id))
        assert notice.status == "PUBLISHED"
        assert receipt is not None and receipt.delivered_at is not None
    assert process_due_notifications(sessions, now=now + timedelta(minutes=1)) == []
    assert client.get("/api/v1/notifications/me", headers=user_headers).json()["data"]["total"] == 1
    assert client.post("/api/v1/notifications/read-all", headers=user_headers).status_code == 204
    assert client.get("/api/v1/notifications/me/unread", headers=user_headers).json()["data"]["total"] == 0
    assert client.get("/api/v1/notifications/me/history", headers=user_headers).json()["data"]["total"] == 1

    expired_publish_at = now + timedelta(hours=3)
    expired = client.post("/api/v1/admin/notifications", headers=admin_headers, json={
        "title": "Expired alert", "message": "This should not be delivered.", "status": "SCHEDULED",
        "publish_at": expired_publish_at.isoformat(),
        "expires_at": (expired_publish_at + timedelta(minutes=1)).isoformat(),
    })
    assert expired.status_code == 201, expired.text
    expired_id = UUID(expired.json()["data"]["id"])
    assert process_due_notifications(sessions, now=expired_publish_at + timedelta(minutes=2)) == []
    with sessions() as db:
        assert db.get(Announcement, expired_id).status == "ARCHIVED"
        assert db.scalar(select(AnnouncementRecipient).where(AnnouncementRecipient.announcement_id == expired_id)) is None


def test_artist_favorite_reminder_and_main_stage_notification_are_idempotent(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="smart-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    fan = add_user(sessions, email="smart-fan@example.com")
    non_fan = add_user(sessions, email="smart-other@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    fan_token = login(client, "/api/v1/auth/login", fan.email, USER_PASSWORD)["access_token"]
    other_token = login(client, "/api/v1/auth/login", non_fan.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    fan_headers = {"Authorization": f"Bearer {fan_token}"}
    other_headers = {"Authorization": f"Bearer {other_token}"}
    preferences = client.patch("/api/v1/notifications/preferences", headers=fan_headers,
                               json={"artist_performance": True, "artist_reminder_minutes": 30})
    assert preferences.status_code == 200

    artist = client.post("/api/v1/admin/artists", headers=admin_headers, json={
        "name": "Timekeeper", "image_url": "https://example.com/timekeeper.png", "is_active": True,
    })
    stage = client.post("/api/v1/admin/stages", headers=admin_headers, json={
        "name": "Main Stage", "category": "STAGE", "latitude": 44.42,
        "longitude": 26.10, "icon": "music", "icon_color": "#a78bfa",
        "is_active": True, "is_main_stage": True,
    })
    assert artist.status_code == 201 and stage.status_code == 201
    artist_id = artist.json()["data"]["id"]
    stage_id = stage.json()["data"]["id"]
    assert client.post(f"/api/v1/artists/{artist_id}/favorite", headers=fan_headers).status_code == 204

    start = datetime.now(timezone.utc) + timedelta(minutes=20)
    end = start + timedelta(hours=1)
    zone = ZoneInfo("Europe/Bucharest")
    start_local = start.astimezone(zone)
    end_local = end.astimezone(zone)
    performance = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "artist_id": artist_id, "stage_id": stage_id,
        "start_time": start_local.isoformat(), "end_time": end_local.isoformat(), "status": "PUBLISHED",
    })
    assert performance.status_code == 201, performance.text
    performance_id = performance.json()["data"]["id"]
    cancelled = client.post("/api/v1/admin/schedule/events", headers=admin_headers, json={
        "artist_id": artist_id, "stage_id": stage_id,
        "start_time": (start_local - timedelta(minutes=15)).isoformat(),
        "end_time": (start_local - timedelta(minutes=5)).isoformat(), "status": "CANCELLED",
    })
    assert cancelled.status_code == 201, cancelled.text

    reminder_now = start - timedelta(minutes=15)
    reminder_events = process_due_notifications(sessions, now=reminder_now)
    artist_events = [(user_id, event) for user_id, event in reminder_events
                     if event["type"] == "artist.performance_approaching"]
    assert len(artist_events) == 1 and artist_events[0][0] == fan.id
    assert artist_events[0][1]["data"]["performance_id"] == performance_id
    assert artist_events[0][1]["data"]["artist_name"] == "Timekeeper"
    assert process_due_notifications(sessions, now=reminder_now) == []

    main_stage_events = process_due_notifications(sessions, now=start + timedelta(minutes=1))
    assert {event["type"] for _, event in main_stage_events} == {
        "notification.created", "main_stage.artist_changed",
    }
    assert {user_id for user_id, _ in main_stage_events} == {fan.id, non_fan.id}
    assert all(event["data"]["stage_name"] == "Main Stage" for _, event in main_stage_events)
    assert process_due_notifications(sessions, now=start + timedelta(minutes=2)) == []
    with sessions() as db:
        automatic = db.scalars(select(Notification)).all()
        assert len(automatic) == 2
        assert all(db.scalar(select(UserNotification).where(
            UserNotification.notification_id == item.id,
            UserNotification.user_id == fan.id,
        )) is not None for item in automatic)
    fan_feed = client.get("/api/v1/notifications/me", headers=fan_headers).json()["data"]["items"]
    other_feed = client.get("/api/v1/notifications/me", headers=other_headers).json()["data"]["items"]
    assert any(item["type"] == "artist.performance_approaching" for item in fan_feed)
    assert not any(item["type"] == "artist.performance_approaching" for item in other_feed)
    artist_item = next(item for item in fan_feed if item["type"] == "artist.performance_approaching")
    assert client.patch(f"/api/v1/notifications/{artist_item['id']}/read", headers=fan_headers).status_code == 204
    unread_types = {item["type"] for item in client.get(
        "/api/v1/notifications/me/unread", headers=fan_headers
    ).json()["data"]["items"]}
    assert "artist.performance_approaching" not in unread_types


def test_announcement_preference_defers_and_recovers_delivery(auth_client) -> None:
    client, sessions = auth_client
    admin = add_user(sessions, email="preference-admin@example.com", role=UserRole.ADMIN, password_hash=ADMIN_PASSWORD_HASH)
    recipient = add_user(sessions, email="preference-user@example.com")
    admin_token = login(client, "/api/v1/admin/auth/login", admin.email, ADMIN_PASSWORD)["access_token"]
    user_token = login(client, "/api/v1/auth/login", recipient.email, USER_PASSWORD)["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    assert client.patch("/api/v1/notifications/preferences", headers=user_headers,
                        json={"announcements": False}).status_code == 200
    notice = client.post("/api/v1/admin/notifications", headers=admin_headers, json={
        "title": "Schedule update", "message": "Check the new timetable.", "status": "PUBLISHED",
    })
    assert notice.status_code == 201, notice.text
    assert client.get("/api/v1/notifications/me", headers=user_headers).json()["data"]["total"] == 0
    assert client.get(f"/api/v1/admin/notifications/{notice.json()['data']['id']}/stats",
                      headers=admin_headers).json()["data"]["delivered"] == 0

    assert client.patch("/api/v1/notifications/preferences", headers=user_headers,
                        json={"announcements": True}).status_code == 200
    recovered = process_due_notifications(sessions, now=datetime.now(timezone.utc))
    assert len(recovered) == 1 and recovered[0][0] == recipient.id
    assert recovered[0][1]["type"] == "announcement.published"
    assert client.get("/api/v1/notifications/me", headers=user_headers).json()["data"]["total"] == 1


def test_notification_migration_downgrades_and_reapplies_on_test_database(auth_client) -> None:
    _client, sessions = auth_client
    bind = sessions.kw["bind"]
    assert sa_inspect(bind).has_table("user_notifications")
    command.downgrade(Config("alembic.ini"), "20261212_10")
    inspector = sa_inspect(bind)
    assert not inspector.has_table("notifications")
    assert not inspector.has_table("announcement_recipients")
    assert "published_at" not in {column["name"] for column in inspector.get_columns("announcements")}
    command.upgrade(Config("alembic.ini"), "head")
    assert sa_inspect(bind).has_table("user_notifications")
