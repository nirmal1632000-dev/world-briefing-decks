"""HTTP surface for the NotebookLM studio."""
import os
import shutil

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from core import jobs, studio
from core.nlm import auth_status, check_connection, session

router = APIRouter(prefix="/api/studio", tags=["studio"])

UPLOAD_DIR = os.path.join(jobs.DATA_DIR, "uploads")


# --------------------------------------------------------------------------
# Models
# --------------------------------------------------------------------------
class SourceSpec(BaseModel):
    kind: str = "url"          # url | text | file
    value: str
    title: str | None = None


class AskRequest(BaseModel):
    notebook_ids: list[str] = Field(default_factory=list)
    questions: list[str] = Field(default_factory=list)
    save_as_notes: bool = False
    concurrency: int = 4


class PackRequest(BaseModel):
    title: str
    notebook_id: str | None = None
    sources: list[SourceSpec] = Field(default_factory=list)
    outputs: list[str] = Field(default_factory=lambda: list(studio.READING_READY))
    questions: list[str] = Field(default_factory=list)
    options: dict = Field(default_factory=dict)


class BulkRequest(BaseModel):
    text: str = ""
    specs: list[PackRequest] = Field(default_factory=list)
    outputs: list[str] = Field(default_factory=lambda: list(studio.READING_READY))
    options: dict = Field(default_factory=dict)
    notebook_concurrency: int = 2


# --------------------------------------------------------------------------
# Status / metadata
# --------------------------------------------------------------------------
@router.get("/outputs")
async def get_outputs():
    return {
        "outputs": [{"key": k, **v} for k, v in studio.OUTPUTS.items()],
        "reading_ready": studio.READING_READY,
    }


@router.get("/status")
async def get_status(deep: bool = False):
    if deep:
        return await check_connection()
    return auth_status()


@router.get("/notebooks")
async def get_notebooks():
    status = auth_status()
    if not status["ready"]:
        raise HTTPException(status_code=428, detail=status["reason"])
    try:
        async with session() as client:
            notebooks = await client.notebooks.list()
        return {
            "notebooks": [
                {
                    "id": nb.id,
                    "title": nb.title,
                    "sources": nb.sources_count,
                    "modified_at": str(nb.modified_at) if nb.modified_at else None,
                    "url": f"https://notebooklm.google.com/notebook/{nb.id}",
                }
                for nb in notebooks
            ]
        }
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"NotebookLM error: {exc}")


# --------------------------------------------------------------------------
# Uploads
# --------------------------------------------------------------------------
@router.post("/upload")
async def upload(files: list[UploadFile] = File(...)):
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    saved = []
    for upload_file in files:
        name = os.path.basename(upload_file.filename or "upload.bin")
        dest = os.path.join(UPLOAD_DIR, name)
        counter = 1
        while os.path.exists(dest):
            stem, ext = os.path.splitext(name)
            dest = os.path.join(UPLOAD_DIR, f"{stem}_{counter}{ext}")
            counter += 1
        with open(dest, "wb") as fh:
            shutil.copyfileobj(upload_file.file, fh)
        saved.append({"kind": "file", "value": dest, "title": name})
    return {"sources": saved}


# --------------------------------------------------------------------------
# Actions
# --------------------------------------------------------------------------
def _require_auth():
    status = auth_status()
    if not status["ready"]:
        raise HTTPException(status_code=428, detail=status["reason"])


@router.post("/ask")
async def post_ask(req: AskRequest):
    _require_auth()
    questions = [q.strip() for q in req.questions if q.strip()]
    if not questions:
        raise HTTPException(status_code=400, detail="No questions provided.")
    if not req.notebook_ids:
        raise HTTPException(status_code=400, detail="Select at least one notebook.")

    job_id = jobs.create_job(
        "ask",
        f"{len(questions)} prompt(s) x {len(req.notebook_ids)} notebook(s)",
    )
    jobs.start(job_id, lambda: studio.bulk_ask(
        job_id, req.notebook_ids, questions, req.save_as_notes, req.concurrency
    ))
    return {"job_id": job_id}


@router.post("/pack")
async def post_pack(req: PackRequest):
    _require_auth()
    if not req.sources and not req.notebook_id:
        raise HTTPException(status_code=400, detail="Add at least one source, or pick an existing notebook.")
    if not req.outputs:
        raise HTTPException(status_code=400, detail="Select at least one output.")

    spec = req.model_dump()
    spec["sources"] = [s for s in spec["sources"]]
    job_id = jobs.create_job("pack", f"Study pack: {req.title}")
    jobs.start(job_id, lambda: studio.build_pack(job_id, spec))
    return {"job_id": job_id}


@router.post("/bulk")
async def post_bulk(req: BulkRequest):
    _require_auth()
    specs = [s.model_dump() for s in req.specs]
    if req.text.strip():
        parsed = studio.parse_bulk_entry(req.text, req.outputs)
        for spec in parsed:
            spec["options"] = req.options
            spec["questions"] = []
        specs.extend(parsed)

    if not specs:
        raise HTTPException(status_code=400, detail="Nothing to build - paste some lines first.")

    job_id = jobs.create_job("bulk", f"Bulk build: {len(specs)} notebook(s)")
    jobs.start(job_id, lambda: studio.bulk_build(job_id, specs, req.notebook_concurrency))
    return {"job_id": job_id, "count": len(specs)}


@router.post("/bulk/preview")
async def preview_bulk(req: BulkRequest):
    """Parse pasted text without running anything, so the user can sanity-check."""
    specs = studio.parse_bulk_entry(req.text, req.outputs)
    return {
        "count": len(specs),
        "specs": [
            {"title": s["title"], "sources": len(s["sources"]), "outputs": s["outputs"]}
            for s in specs
        ],
    }


# --------------------------------------------------------------------------
# Jobs
# --------------------------------------------------------------------------
@router.get("/jobs")
async def get_jobs(limit: int = 40):
    return {"jobs": jobs.list_jobs(limit)}


@router.get("/jobs/{job_id}")
async def get_job(job_id: str):
    job = jobs.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.post("/jobs/{job_id}/cancel")
async def cancel(job_id: str):
    return {"cancelled": jobs.cancel_job(job_id)}


@router.get("/file")
async def get_file(path: str):
    """Serve a generated artifact, restricted to the data directory."""
    root = os.path.realpath(jobs.DATA_DIR)
    target = os.path.realpath(path)
    if not target.startswith(root + os.sep):
        raise HTTPException(status_code=403, detail="Path outside data directory")
    if not os.path.isfile(target):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(target, filename=os.path.basename(target))
