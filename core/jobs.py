"""In-process job engine.

NotebookLM generation takes minutes, so every studio action runs as a
background job with per-step progress the UI polls.
"""
import asyncio
import os
import time
import uuid
from typing import Any, Callable, Coroutine

DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
MAX_JOBS_RETAINED = 200

_jobs: dict[str, dict] = {}
_tasks: dict[str, asyncio.Task] = {}


def _now() -> float:
    return time.time()


def create_job(kind: str, title: str, steps: list[str] | None = None) -> str:
    job_id = uuid.uuid4().hex[:12]
    _jobs[job_id] = {
        "id": job_id,
        "kind": kind,
        "title": title,
        "state": "queued",
        "created_at": _now(),
        "updated_at": _now(),
        "finished_at": None,
        "log": [],
        "steps": [{"name": s, "state": "pending", "detail": ""} for s in (steps or [])],
        "result": None,
        "error": None,
    }
    _prune()
    return job_id


def _prune() -> None:
    if len(_jobs) <= MAX_JOBS_RETAINED:
        return
    finished = sorted(
        (j for j in _jobs.values() if j["state"] in ("done", "error", "cancelled")),
        key=lambda j: j.get("finished_at") or j["updated_at"],
    )
    for job in finished[: len(_jobs) - MAX_JOBS_RETAINED]:
        _jobs.pop(job["id"], None)
        _tasks.pop(job["id"], None)


def log(job_id: str, message: str) -> None:
    job = _jobs.get(job_id)
    if not job:
        return
    job["log"].append({"t": _now(), "message": message})
    job["log"] = job["log"][-400:]
    job["updated_at"] = _now()


def add_step(job_id: str, name: str) -> int:
    job = _jobs.get(job_id)
    if not job:
        return -1
    job["steps"].append({"name": name, "state": "pending", "detail": ""})
    job["updated_at"] = _now()
    return len(job["steps"]) - 1


def set_step(job_id: str, index: int, state: str, detail: str = "") -> None:
    job = _jobs.get(job_id)
    if not job or index < 0 or index >= len(job["steps"]):
        return
    job["steps"][index]["state"] = state
    if detail:
        job["steps"][index]["detail"] = detail
    job["updated_at"] = _now()


def set_step_by_name(job_id: str, name: str, state: str, detail: str = "") -> None:
    job = _jobs.get(job_id)
    if not job:
        return
    for i, step in enumerate(job["steps"]):
        if step["name"] == name:
            set_step(job_id, i, state, detail)
            return


def get_job(job_id: str) -> dict | None:
    return _jobs.get(job_id)


def list_jobs(limit: int = 50) -> list[dict]:
    jobs = sorted(_jobs.values(), key=lambda j: j["created_at"], reverse=True)[:limit]
    # Trim logs for the list view; the detail view carries the full log.
    return [{k: v for k, v in j.items() if k != "log"} | {"log_size": len(j["log"])} for j in jobs]


def cancel_job(job_id: str) -> bool:
    task = _tasks.get(job_id)
    job = _jobs.get(job_id)
    if not task or not job or task.done():
        return False
    task.cancel()
    job["state"] = "cancelled"
    job["finished_at"] = _now()
    job["updated_at"] = _now()
    return True


def start(job_id: str, coro_factory: Callable[[], Coroutine[Any, Any, Any]]) -> None:
    """Launch the job body on the running event loop."""
    job = _jobs[job_id]

    async def runner():
        job["state"] = "running"
        job["updated_at"] = _now()
        try:
            job["result"] = await coro_factory()
            job["state"] = "done"
        except asyncio.CancelledError:
            job["state"] = "cancelled"
            log(job_id, "Cancelled.")
            raise
        except Exception as exc:  # surface the failure in the UI rather than the console
            job["state"] = "error"
            job["error"] = f"{type(exc).__name__}: {exc}"
            log(job_id, f"FAILED: {job['error']}")
            for step in job["steps"]:
                if step["state"] in ("pending", "running"):
                    step["state"] = "skipped"
        finally:
            job["finished_at"] = _now()
            job["updated_at"] = _now()

    _tasks[job_id] = asyncio.create_task(runner())


def artifacts_dir(job_id: str = "") -> str:
    path = os.path.join(DATA_DIR, "artifacts", job_id) if job_id else os.path.join(DATA_DIR, "artifacts")
    os.makedirs(path, exist_ok=True)
    return path
