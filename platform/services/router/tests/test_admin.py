import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from pydantic import SecretStr

from router.admin import SESSION_TTL_SECONDS, _issue_token, _valid_token
from router.main import create_app

SUPABASE_URL = "https://project.supabase.co"
SUPABASE_KEY = "eyJlegacy-service-role-key"
ADMIN_PASSWORD = "admin-password-for-tests"
FRONTEND_ORIGIN = "http://localhost:5173"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("PRIMARY_URL", "http://svm-api.test")
    monkeypatch.setenv("CORS_ORIGINS", FRONTEND_ORIGIN)
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_SECRET_KEY", SUPABASE_KEY)
    monkeypatch.setenv("CLARICASE_ADMIN_PASSWORD", ADMIN_PASSWORD)
    with TestClient(create_app()) as test_client:
        yield test_client


def _session_token(client: TestClient) -> str:
    response = client.post(
        "/admin/session", json={"password": ADMIN_PASSWORD}
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def test_admin_session_rejects_bad_password(client):
    response = client.post("/admin/session", json={"password": "wrong"})
    assert response.status_code == 401
    assert response.json()["detail"]["error_code"] == "admin_auth_required"


def test_admin_records_require_a_valid_session(client):
    response = client.get("/admin/records")
    assert response.status_code == 401

    response = client.get(
        "/admin/records", headers={"Authorization": "Bearer invalid"}
    )
    assert response.status_code == 401


def test_admin_session_tokens_expire_and_reject_malformed_values():
    token = _issue_token(ADMIN_PASSWORD, now=1000)

    assert _valid_token(token, ADMIN_PASSWORD, now=1000)
    assert not _valid_token(
        token, ADMIN_PASSWORD, now=1000 + SESSION_TTL_SECONDS
    )
    assert not _valid_token("not-a-token", ADMIN_PASSWORD, now=1000)


@respx.mock
def test_admin_records_read_supabase_with_paging_and_filter(client):
    row = {
        "tracking_id": "CC-ABC234",
        "status": "Under review",
        "complaint_text": "Masked complaint",
    }
    route = respx.get(f"{SUPABASE_URL}/rest/v1/complaints").mock(
        return_value=httpx.Response(
            206,
            json=[row],
            headers={"content-range": "25-25/51"},
        )
    )
    token = _session_token(client)

    response = client.get(
        "/admin/records?status=Under%20review&limit=1&offset=25",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "items": [row],
        "total": 51,
        "limit": 1,
        "offset": 25,
    }
    assert route.called
    request = route.calls.last.request
    assert request.headers["apikey"] == SUPABASE_KEY
    assert request.headers["authorization"] == f"Bearer {SUPABASE_KEY}"
    assert request.headers["range"] == "25-25"
    assert request.url.params["status"] == "eq.Under review"
    assert SUPABASE_KEY not in response.text


def test_admin_login_preflight_allows_frontend_origin(client):
    response = client.options(
        "/admin/session",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN
    assert "authorization" in response.headers["access-control-allow-headers"].lower()

    response = client.options(
        "/admin/records",
        headers={
            "Origin": FRONTEND_ORIGIN,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND_ORIGIN


@respx.mock
def test_admin_records_use_new_secret_key_only_as_api_key(client):
    new_secret_key = "sb_secret_server_only_key"
    client.app.state.settings.supabase_key = SecretStr(new_secret_key)
    route = respx.get(f"{SUPABASE_URL}/rest/v1/complaints").mock(
        return_value=httpx.Response(200, json=[])
    )
    token = _session_token(client)

    response = client.get(
        "/admin/records",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == 200
    assert route.calls.last.request.headers["apikey"] == new_secret_key
    assert "authorization" not in route.calls.last.request.headers
