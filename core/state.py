import json
import os
from datetime import datetime

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
STATE_FILE = os.path.join(DATA_DIR, "notebook_state.json")


def _ensure_dir():
    os.makedirs(DATA_DIR, exist_ok=True)


def load_state() -> dict:
    _ensure_dir()
    if not os.path.exists(STATE_FILE):
        return {}
    try:
        with open(STATE_FILE, "r") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(state: dict):
    _ensure_dir()
    with open(STATE_FILE, "w") as f:
        json.dump(state, f, indent=2)


def get_notebook_id(topic: str) -> str | None:
    state = load_state()
    return state.get(topic, {}).get("notebook_id")


def set_notebook_id(topic: str, notebook_id: str, sources: list[dict] | None = None):
    state = load_state()
    state[topic] = {
        "notebook_id": notebook_id,
        "last_updated": datetime.now().isoformat(),
        "sources": sources or [],
    }
    save_state(state)


def get_topic_status(topic: str) -> dict:
    state = load_state()
    info = state.get(topic, {})
    return {
        "topic": topic,
        "notebook_id": info.get("notebook_id"),
        "last_updated": info.get("last_updated"),
        "sources": info.get("sources", []),
        "deck_path": deck_path(topic) if deck_exists(topic) else None,
    }


def deck_exists(topic: str) -> bool:
    path = deck_path(topic)
    return path and os.path.exists(path)


def deck_path(topic: str) -> str:
    safe = "".join(c if c.isalnum() else "_" for c in topic)
    return os.path.join(DATA_DIR, f"{safe}_notebooklm_deck.pdf")


def all_status() -> list[dict]:
    return [get_topic_status(t) for t in ["AI", "News", "Geopolitics"]]


def update_sources(topic: str, sources: list[dict]):
    state = load_state()
    if topic in state:
        state[topic]["sources"] = sources
        state[topic]["last_updated"] = datetime.now().isoformat()
        save_state(state)
