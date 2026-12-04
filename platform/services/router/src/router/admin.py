"""Password-protected, read-only access to existing Supabase complaints."""

from __future__ import annotations

import base64
import hashlib
import hmac
import re
import time

import httpx
import structlog
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, SecretStr

router = APIRouter()
log = structlog.get_logger(__name__)
bearer = HTTPBearer(auto_error=False)

SESSION_TTL_SECONDS = 3600
MAX_OFFSET = 50_000
TABLE = "complaints"
RECORD_COLUMNS = (
    "tracking_id,submitted_at,complaint_text,team_id,team_name,confidence,"
    "status,issue_id,issue_label,route,explanation,model_team_id,"
    "model_team_name,reviewed_at,review_note"
)


class AdminSessionRequest(BaseModel):
    password: SecretStr = Field(min_length=1, max_length=512)


def _session_key(password: str) -> bytes:
    return hashlib.sha256(
        b"claricase-admin-session-v1\0" + password.encode("utf-8")
    ).digest()


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _issue_token(password: str, now: int | None = None) -> str:
    expiry = (int(time.time()) if now is None else now) + SESSION_TTL_SECONDS
    payload = _b64url(str(expiry).encode("ascii"))
    signature = hmac.new(
        _session_key(password), payload.encode("ascii"), hashlib.sha256
    ).digest()
    return f"{payload}.{_b64url(signature)}"


def _valid_token(token: str, password: str, now: int | None = None) -> bool:
    if len(token) > 256 or token.count(".") != 1:
        return False
    payload, signature = token.split(".", 1)
    expected = _b64url(
        hmac.new(
            _session_key(password), payload.encode("ascii"), hashlib.sha256
        ).digest()
    )
    if not hmac.compare_digest(signature, expected):
        return False
    try:
        padded = payload + "=" * (-len(payload) % 4)
        expiry = int(base64.urlsafe_b64decode(padded).decode("ascii"))
    except (ValueError, UnicodeDecodeError):
        return False
    current_time = int(time.time()) if now is None else now
    return current_time < expiry <= current_time + SESSION_TTL_SECONDS


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail={"error_code": "admin_auth_required"},
        headers={"WWW-Authenticate": "Bearer"},
    )


async def require_admin(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> None:
    password = request.app.state.settings.admin_password.get_secret_value()
    if not password:
        raise HTTPException(
            status_code=503,
            detail={"error_code": "admin_auth_not_configured"},
        )
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not _valid_token(credentials.credentials, password)
    ):
        raise _unauthorized()


@router.post("/admin/session")
async def create_admin_session(
    body: AdminSessionRequest, request: Request
) -> dict[str, int | str]:
    expected = request.app.state.settings.admin_password.get_secret_value()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail={"error_code": "admin_auth_not_configured"},
        )
    supplied = body.password.get_secret_value()
    if not hmac.compare_digest(supplied.encode("utf-8"), expected.encode("utf-8")):
        raise _unauthorized()
    return {
        "access_token": _issue_token(expected),
        "token_type": "bearer",
        "expires_in": SESSION_TTL_SECONDS,
    }


def _total_from_content_range(value: str | None) -> int | None:
    if not value or "/" not in value:
        return None
    total = value.rsplit("/", 1)[1]
    return int(total) if total.isdecimal() else None


@router.get("/admin/records")
async def list_admin_records(
    request: Request,
    _: None = Depends(require_admin),
    status: str | None = Query(
        default=None,
        pattern="^(Routed|Under review|Assigned|Received)$",
    ),
    tracking_id: str | None = Query(default=None, max_length=16),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0, le=MAX_OFFSET),
) -> dict:
    settings = request.app.state.settings
    supabase_key = settings.supabase_key.get_secret_value()
    if not settings.supabase_url or not supabase_key:
        raise HTTPException(
            status_code=503,
            detail={"error_code": "admin_data_not_configured"},
        )

    params = {
        "select": RECORD_COLUMNS,
        "order": "submitted_at.desc",
        "limit": str(limit),
    }
    if status:
        params["status"] = f"eq.{status}"
    if tracking_id:
        normalized_id = tracking_id.strip().upper()
        if not re.fullmatch(r"(?:CC-)?[A-Z0-9]{6}", normalized_id):
            raise HTTPException(
                status_code=422,
                detail={"error_code": "invalid_tracking_id"},
            )
        if not normalized_id.startswith("CC-"):
            normalized_id = f"CC-{normalized_id}"
        params["tracking_id"] = f"eq.{normalized_id}"

    headers = {
        "apikey": supabase_key,
        "Prefer": "count=exact",
        "Range-Unit": "items",
        "Range": f"{offset}-{offset + limit - 1}",
    }
    if not supabase_key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {supabase_key}"
    try:
        response = await request.app.state.http.get(
            f"{settings.supabase_url.rstrip('/')}/rest/v1/{TABLE}",
            params=params,
            headers=headers,
            timeout=10.0,
        )
        response.raise_for_status()
        rows = response.json()
        if not isinstance(rows, list) or any(
            not isinstance(row, dict) for row in rows
        ):
            raise ValueError("unexpected Supabase response")
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("admin_records_fetch_failed", exc_type=type(exc).__name__)
        raise HTTPException(
            status_code=502,
            detail={"error_code": "admin_data_unavailable"},
        ) from None

    return {
        "items": rows,
        "total": _total_from_content_range(
            response.headers.get("content-range")
        ),
        "limit": limit,
        "offset": offset,
    }
