"""Adapters for applying the shared safety screen at service boundaries."""

from fastapi import HTTPException
import structlog

from src.safety.gate import screen

_log = structlog.get_logger(__name__)


def enforce_safety(text: str) -> None:
    """Reject blocked complaint text using the platform's standard API shape."""
    result = screen(text)
    if result.allowed:
        return
    _log.warning(
        "safety_gate_blocked",
        decision="block",
        categories=list(result.categories),
        misinformation_checked=result.misinformation_checked,
    )
    raise HTTPException(
        status_code=422,
        detail={
            "error_code": "safety_gate_blocked",
            "message": result.message,
            "categories": list(result.categories),
        },
    )
