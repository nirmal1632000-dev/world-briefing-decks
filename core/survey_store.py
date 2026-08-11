"""Persistence for survey responses.

Responses are appended as JSON Lines to ``data/survey_responses.jsonl`` (the
``data/`` directory is git-ignored, so responses never land in the repo).
``to_csv`` flattens them into a wide sheet whose column order matches the
questionnaire, for import into SPSS/R/Excel.
"""

import csv
import io
import json
import os
import threading
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
RESPONSES_PATH = os.path.join(DATA_DIR, "survey_responses.jsonl")

_lock = threading.Lock()


def _ensure_dir() -> None:
    os.makedirs(DATA_DIR, exist_ok=True)


def save_response(payload: dict) -> dict:
    """Append one response. Returns the stored record."""
    _ensure_dir()
    record = {
        "received_at": datetime.now(timezone.utc).isoformat(),
        "submitted_at": payload.get("submitted_at"),
        "answers": payload.get("answers") or {},
        "scores": payload.get("scores") or {},
        "user_agent": payload.get("user_agent"),
    }
    with _lock:
        with open(RESPONSES_PATH, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    return record


def load_responses() -> list:
    if not os.path.exists(RESPONSES_PATH):
        return []
    out = []
    with open(RESPONSES_PATH, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return out


def count_responses() -> int:
    return len(load_responses())


def _flatten(record: dict) -> dict:
    row = {
        "received_at": record.get("received_at"),
        "submitted_at": record.get("submitted_at"),
    }
    for key, value in (record.get("answers") or {}).items():
        row[key] = ", ".join(value) if isinstance(value, list) else value

    scores = record.get("scores") or {}
    cbv = scores.get("cbv") or {}
    dass = scores.get("dass") or {}
    psqi = scores.get("psqi") or {}
    net = scores.get("internet") or {}

    row["score_cbv_total"] = cbv.get("total")
    row["score_cbv_items_endorsed"] = cbv.get("endorsed")
    for sub in ("Depression", "Anxiety", "Stress"):
        entry = dass.get(sub) or {}
        row[f"score_dass_{sub.lower()}"] = entry.get("score")
        row[f"score_dass_{sub.lower()}_band"] = entry.get("band")
    row["score_dass_total"] = dass.get("total")
    for name, value in (psqi.get("components") or {}).items():
        row["score_psqi_" + name.lower().replace(" ", "_")] = value
    row["score_psqi_global"] = psqi.get("global")
    row["score_psqi_poor_sleeper"] = psqi.get("poorSleeper")
    row["score_internet_total"] = net.get("total")
    return row


def to_csv() -> str:
    """All responses as a CSV string. Columns are the union of all keys,
    with identifiers first and computed scores last."""
    records = load_responses()
    if not records:
        return ""

    rows = [_flatten(r) for r in records]

    lead = ["received_at", "submitted_at", "consent", "email", "age"]
    columns = [c for c in lead if any(c in row for row in rows)]
    seen = set(columns)
    for row in rows:
        for key in row:
            if key not in seen and not key.startswith("score_"):
                seen.add(key)
                columns.append(key)
    for row in rows:
        for key in row:
            if key not in seen and key.startswith("score_"):
                seen.add(key)
                columns.append(key)

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=columns, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(row)
    return buf.getvalue()
