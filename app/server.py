import os
import sys
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, BackgroundTasks
from fastapi.responses import HTMLResponse, FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from core.llm import summarize_text, is_configured as deepseek_configured
from core.youtube import fetch_youtube_content
from core.workflow import (
    generate_all_decks,
    generate_deck_for_topic,
    list_deck_status,
    get_topic_info,
    TOPIC_ORDER,
)
from core.state import deck_path, deck_exists


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Auto-generate decks on startup so they are ready when you open the notebook
    if deepseek_configured():
        # We only start generation if auth is likely available; the NotebookLM client
        # will fail fast if not authenticated.
        try:
            await generate_all_decks(force=False)
        except Exception:
            pass
    yield


app = FastAPI(title="World Briefing Tool", lifespan=lifespan)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
templates = Jinja2Templates(directory=os.path.join(BASE_DIR, "templates"))
static_dir = os.path.join(BASE_DIR, "static")
if os.path.isdir(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")


class YouTubeRequest(BaseModel):
    url: str


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    decks = list_deck_status()
    api_ready = deepseek_configured()
    return templates.TemplateResponse("index.html", {
        "request": request,
        "decks": decks,
        "api_ready": api_ready,
    })


@app.get("/api/decks")
async def get_decks():
    return {"decks": list_deck_status(), "api_ready": deepseek_configured()}


@app.post("/api/decks/generate")
async def api_generate_all(background_tasks: BackgroundTasks):
    def run():
        import asyncio
        asyncio.run(generate_all_decks(force=True))
    background_tasks.add_task(run)
    return {"status": "started", "message": "Generating all 3 NotebookLM decks in the background. Refresh in a few minutes."}


@app.post("/api/decks/generate/{topic}")
async def api_generate_topic(topic: str, background_tasks: BackgroundTasks):
    topic = topic.capitalize()
    if topic not in ["Ai", "AI", "News", "Geopolitics"]:
        return {"status": "error", "message": "Invalid topic"}
    if topic == "Ai":
        topic = "AI"

    def run(t: str):
        import asyncio
        asyncio.run(generate_deck_for_topic(t, force=True))
    background_tasks.add_task(run, topic)
    return {"status": "started", "topic": topic, "message": f"Generating {topic} NotebookLM deck in background."}


@app.get("/api/decks/download/{topic}")
async def download_deck(topic: str):
    topic = topic.capitalize()
    if topic == "Ai":
        topic = "AI"
    if topic not in TOPIC_ORDER:
        return {"status": "error", "message": "Invalid topic"}

    path = deck_path(topic)
    if not deck_exists(topic):
        return {"status": "error", "message": "Deck not ready yet."}
    return FileResponse(path, filename=f"{topic}_NotebookLM_Deck.pdf", media_type="application/pdf")


@app.get("/api/decks/open/{topic}")
async def open_notebook(topic: str):
    topic = topic.capitalize()
    if topic == "Ai":
        topic = "AI"
    if topic not in TOPIC_ORDER:
        return {"status": "error", "message": "Invalid topic"}

    info = await get_topic_info(topic)
    share_url = info.get("share_url")
    if not share_url:
        return {"status": "error", "message": "Notebook not found"}
    return RedirectResponse(url=share_url)


@app.get("/api/decks/info/{topic}")
async def deck_info(topic: str):
    topic = topic.capitalize()
    if topic == "Ai":
        topic = "AI"
    if topic not in TOPIC_ORDER:
        return {"status": "error", "message": "Invalid topic"}
    return await get_topic_info(topic)


@app.post("/api/youtube")
async def analyze_youtube(req: YouTubeRequest):
    data = fetch_youtube_content(req.url)
    if "error" in data:
        return {"error": data["error"]}

    transcript = data.get("transcript")
    if not transcript:
        return {"title": data.get("title", "Unknown"), "summary": "No transcript available for this video."}

    summary = summarize_text(
        transcript,
        context=f"This is a transcript from the YouTube video: '{data.get('title')}'.",
    )
    return {"title": data.get("title", "Unknown"), "summary": summary}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
