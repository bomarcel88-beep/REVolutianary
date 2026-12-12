"""Authentication tests using a disposable in-memory SQLite test database."""

from collections.abc import Iterator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import login_rate_limiter
from app.core.security import create_access_token, hash_password, verify_password
from app.main import app
from app.models import (
    Bar, Entrance, InfoPoint, Location, MedicalPoint, MenuItem, OtherLocation,
    ParkingArea, RefreshSession, Restaurant, Stage, Toilet, User, UserRole,
)
from app.models.user import utc_now_naive
from app.services.auth_service import create_admin_account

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


def test_login_rate_limit_and_registration_absence(auth_client) -> None:
    client, _ = auth_client
    for _ in range(settings.login_rate_limit_per_minute):
        response = client.post(
            "/api/v1/auth/login", json={"email": "nobody@example.com", "password": USER_PASSWORD}
        )
        assert response.status_code == 401

    limited = client.post(
        "/api/v1/auth/login", json={"email": "nobody@example.com", "password": USER_PASSWORD}
    )
    register = client.post("/api/v1/auth/register", json={})

    assert limited.status_code == 429
    assert limited.headers["retry-after"]
    assert register.status_code == 404


def test_openapi_publishes_authentication_routes_without_register(auth_client) -> None:
    client, _ = auth_client
    response = client.get("/openapi.json")
    paths = response.json()["paths"]

    assert response.status_code == 200
    assert client.get("/docs").status_code == 200
    assert "/api/v1/auth/login" in paths
    assert "/api/v1/auth/refresh" in paths
    assert "/api/v1/admin/auth/login" in paths
    assert "/api/v1/admin/auth/me" in paths
    assert "/api/v1/auth/register" not in paths
    assert set(paths["/api/v1/locations"]) == {"get", "post"}
    assert set(paths["/api/v1/locations/{location_id}"]) == {"get", "patch", "delete"}
    assert set(paths["/api/v1/restaurants"]) == {"get", "post"}
    assert set(paths["/api/v1/restaurants/{restaurant_id}"]) == {"get", "patch", "delete"}
    assert set(paths["/api/v1/restaurants/{restaurant_id}/menu"]) == {"get", "post"}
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
