"""Health endpoint tests; these do not require a live MySQL server."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_health_returns_application_status() -> None:
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "application": "HACKSTAGE API"}


def test_versioned_health_returns_api_version() -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "1.0.0"}
