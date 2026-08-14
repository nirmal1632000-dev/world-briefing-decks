"""Shared NotebookLM client access and auth status.

All studio operations open a client via `session()`, which is an async
context manager wrapping `NotebookLMClient.from_storage()`.
"""
import json
import os

from notebooklm import NotebookLMClient
from notebooklm import paths as nlm_paths

# Tuning: NotebookLM rate-limits aggressively on bursts.
MAX_CONCURRENT_RPCS = int(os.environ.get("NLM_MAX_CONCURRENT_RPCS", "8"))
PROFILE = os.environ.get("NOTEBOOKLM_PROFILE") or None


def _auth_json_to_storage() -> str | None:
    """If NOTEBOOKLM_AUTH_JSON is set, materialise it to the profile storage path.

    Lets the app run headless (Railway/Docker) without an interactive login.
    """
    raw = os.environ.get("NOTEBOOKLM_AUTH_JSON")
    if not raw:
        return None
    storage_path = nlm_paths.get_storage_path(PROFILE)
    storage_path.parent.mkdir(parents=True, exist_ok=True)
    if not storage_path.exists() or os.environ.get("NLM_FORCE_AUTH_WRITE"):
        try:
            json.loads(raw)  # validate before writing
        except json.JSONDecodeError as exc:
            raise RuntimeError(f"NOTEBOOKLM_AUTH_JSON is not valid JSON: {exc}") from exc
        storage_path.write_text(raw)
    return str(storage_path)


def session():
    """Async context manager yielding an authenticated NotebookLMClient."""
    _auth_json_to_storage()
    return NotebookLMClient.from_storage(
        profile=PROFILE,
        max_concurrent_rpcs=MAX_CONCURRENT_RPCS,
        keepalive=300.0,
    )


def auth_status() -> dict:
    """Report whether a usable NotebookLM session exists, without network calls."""
    try:
        storage_path = nlm_paths.get_storage_path(PROFILE)
    except Exception as exc:
        return {"ready": False, "reason": str(exc), "path": None}

    has_env = bool(os.environ.get("NOTEBOOKLM_AUTH_JSON"))
    exists = storage_path.exists()
    if not exists and has_env:
        try:
            _auth_json_to_storage()
            exists = storage_path.exists()
        except Exception as exc:
            return {"ready": False, "reason": str(exc), "path": str(storage_path)}

    if not exists:
        return {
            "ready": False,
            "reason": "No saved session. Run `notebooklm login` locally, or set NOTEBOOKLM_AUTH_JSON.",
            "path": str(storage_path),
        }
    return {"ready": True, "reason": "Session file present.", "path": str(storage_path)}


async def check_connection() -> dict:
    """Actually hit NotebookLM to confirm the session is alive."""
    status = auth_status()
    if not status["ready"]:
        return {"connected": False, **status}
    try:
        async with session() as client:
            email = await client.get_account_email()
            notebooks = await client.notebooks.list()
        return {
            "connected": True,
            "account": email,
            "notebook_count": len(notebooks),
            **status,
        }
    except Exception as exc:
        return {
            "connected": False,
            "reason": f"Session found but rejected by NotebookLM ({exc}). Re-run `notebooklm login`.",
            "path": status.get("path"),
            "ready": False,
        }
