"""The three bulk operations the studio exposes.

1. bulk_ask       - fire many prompts at many notebooks in parallel
2. build_pack     - one source set -> a full reading-ready study pack
3. bulk_build     - many packs in one submission
"""
import asyncio
import json
import os
import re

from notebooklm import (
    AudioFormat,
    AudioLength,
    QuizDifficulty,
    QuizQuantity,
    ReportFormat,
    SlideDeckFormat,
    SlideDeckLength,
)

from core import jobs
from core.nlm import session

# --------------------------------------------------------------------------
# Output catalogue
# --------------------------------------------------------------------------
# Each output: label, generator coroutine, downloader, file extension.
# Generators return a GenerationStatus (task_id we poll) except mind_map,
# which completes synchronously and returns a MindMapResult.

OUTPUTS = {
    "study_guide": {"label": "Study guide", "ext": "md", "kind": "report"},
    "briefing_doc": {"label": "Briefing doc", "ext": "md", "kind": "report"},
    "blog_post": {"label": "Blog post", "ext": "md", "kind": "report"},
    "custom_report": {"label": "Custom report", "ext": "md", "kind": "report"},
    "flashcards": {"label": "Flashcards", "ext": "json", "kind": "flashcards"},
    "quiz": {"label": "Quiz", "ext": "json", "kind": "quiz"},
    "mind_map": {"label": "Mind map", "ext": "json", "kind": "mind_map"},
    "slide_deck": {"label": "Slide deck", "ext": "pdf", "kind": "slide_deck"},
    "audio": {"label": "Audio overview", "ext": "mp3", "kind": "audio"},
    "infographic": {"label": "Infographic", "ext": "png", "kind": "infographic"},
    "video": {"label": "Video overview", "ext": "mp4", "kind": "video"},
}

# A sensible "reading-ready" default for studying a book.
READING_READY = ["study_guide", "flashcards", "quiz", "mind_map", "slide_deck", "audio"]

_ENUM_MAPS = {
    "audio_format": {m.name.lower(): m for m in AudioFormat},
    "audio_length": {m.name.lower(): m for m in AudioLength},
    "slide_format": {m.name.lower(): m for m in SlideDeckFormat},
    "slide_length": {m.name.lower(): m for m in SlideDeckLength},
    "quiz_quantity": {m.name.lower(): m for m in QuizQuantity},
    "quiz_difficulty": {m.name.lower(): m for m in QuizDifficulty},
}


def _enum(kind: str, value, default=None):
    if value is None or value == "":
        return default
    return _ENUM_MAPS[kind].get(str(value).lower(), default)


def _slug(text: str, limit: int = 60) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", (text or "untitled")).strip("_").lower()
    return (slug[:limit] or "untitled")


URL_RE = re.compile(r"^https?://", re.IGNORECASE)


# --------------------------------------------------------------------------
# Sources
# --------------------------------------------------------------------------
async def _attach_sources(client, notebook_id: str, sources: list[dict], job_id: str, step: int) -> list[str]:
    """Attach a mixed list of URL / text / file sources; return ready source ids."""
    jobs.set_step(job_id, step, "running", f"0/{len(sources)} attached")
    semaphore = asyncio.Semaphore(4)
    added: list[str] = []
    failures: list[str] = []
    done = 0
    lock = asyncio.Lock()

    async def add_one(spec: dict):
        nonlocal done
        async with semaphore:
            try:
                kind = spec.get("kind", "url")
                if kind == "url":
                    src = await client.sources.add_url(notebook_id, spec["value"], title=spec.get("title"))
                elif kind == "text":
                    src = await client.sources.add_text(
                        notebook_id, spec.get("title") or "Pasted text", spec["value"]
                    )
                elif kind == "file":
                    src = await client.sources.add_file(notebook_id, spec["value"], title=spec.get("title"))
                else:
                    raise ValueError(f"Unknown source kind: {kind}")
                async with lock:
                    added.append(src.id)
            except Exception as exc:
                label = spec.get("title") or str(spec.get("value"))[:80]
                async with lock:
                    failures.append(f"{label}: {exc}")
                jobs.log(job_id, f"Source failed - {label}: {exc}")
            finally:
                async with lock:
                    done += 1
                    jobs.set_step(job_id, step, "running", f"{done}/{len(sources)} attached")

    await asyncio.gather(*[add_one(s) for s in sources])

    if not added:
        jobs.set_step(job_id, step, "error", "; ".join(failures)[:300] or "no sources attached")
        raise RuntimeError("No sources could be attached: " + ("; ".join(failures)[:300] or "unknown error"))

    # NotebookLM cannot generate until sources finish ingesting.
    jobs.set_step(job_id, step, "running", f"{len(added)} attached, waiting for processing")
    try:
        results = await client.sources.wait_all_until_ready(notebook_id, added, timeout=600.0)
        ready = [s.id for s in results if not isinstance(s, Exception)]
    except Exception as exc:
        jobs.log(job_id, f"Source readiness wait failed ({exc}); continuing with attached ids.")
        ready = added

    if not ready:
        jobs.set_step(job_id, step, "error", "sources never finished processing")
        raise RuntimeError("Sources were attached but never finished processing.")

    detail = f"{len(ready)} ready"
    if failures:
        detail += f", {len(failures)} failed"
    jobs.set_step(job_id, step, "done", detail)
    return ready


# --------------------------------------------------------------------------
# Artifact generation
# --------------------------------------------------------------------------
async def _generate_one(client, notebook_id: str, output: str, source_ids: list[str], opts: dict, out_dir: str, job_id: str):
    """Generate + download a single artifact. Returns a result dict."""
    step_name = f"{OUTPUTS[output]['label']}"
    step = jobs.add_step(job_id, step_name)
    jobs.set_step(job_id, step, "running")
    art = client.artifacts
    instructions = opts.get("instructions") or None
    language = opts.get("language") or "en"

    try:
        # ---- mind map completes inline, no polling ----
        if output == "mind_map":
            result = await art.generate_mind_map(
                notebook_id, source_ids=source_ids, language=language, instructions=instructions
            )
            path = os.path.join(out_dir, "mind_map.json")
            tree = None
            try:
                tree = await client.mind_maps.get_tree(notebook_id, result.mind_map.id)
            except Exception:
                pass
            payload = tree if tree is not None else result.mind_map
            with open(path, "w") as fh:
                json.dump(payload, fh, indent=2, default=lambda o: getattr(o, "__dict__", str(o)))
            jobs.set_step(job_id, step, "done", "mind_map.json")
            return {"output": output, "status": "done", "file": path}

        # ---- everything else: kick off, poll, download ----
        if output in ("study_guide", "briefing_doc", "blog_post", "custom_report"):
            if output == "custom_report":
                status = await art.generate_report(
                    notebook_id,
                    report_format=ReportFormat.CUSTOM,
                    source_ids=source_ids,
                    language=language,
                    custom_prompt=instructions or "Write a thorough report on these sources.",
                )
            elif output == "study_guide":
                status = await art.generate_study_guide(
                    notebook_id, source_ids=source_ids, language=language, extra_instructions=instructions
                )
            else:
                status = await art.generate_report(
                    notebook_id,
                    report_format=ReportFormat(output),
                    source_ids=source_ids,
                    language=language,
                    extra_instructions=instructions,
                )
        elif output == "flashcards":
            status = await art.generate_flashcards(
                notebook_id,
                source_ids=source_ids,
                instructions=instructions,
                quantity=_enum("quiz_quantity", opts.get("quiz_quantity")),
                difficulty=_enum("quiz_difficulty", opts.get("quiz_difficulty")),
            )
        elif output == "quiz":
            status = await art.generate_quiz(
                notebook_id,
                source_ids=source_ids,
                instructions=instructions,
                quantity=_enum("quiz_quantity", opts.get("quiz_quantity")),
                difficulty=_enum("quiz_difficulty", opts.get("quiz_difficulty")),
            )
        elif output == "slide_deck":
            status = await art.generate_slide_deck(
                notebook_id,
                source_ids=source_ids,
                language=language,
                instructions=instructions,
                slide_format=_enum("slide_format", opts.get("slide_format")),
                slide_length=_enum("slide_length", opts.get("slide_length")),
            )
        elif output == "audio":
            status = await art.generate_audio(
                notebook_id,
                source_ids=source_ids,
                language=language,
                instructions=instructions,
                audio_format=_enum("audio_format", opts.get("audio_format")),
                audio_length=_enum("audio_length", opts.get("audio_length")),
            )
        elif output == "infographic":
            status = await art.generate_infographic(
                notebook_id, source_ids=source_ids, language=language, instructions=instructions
            )
        elif output == "video":
            status = await art.generate_video(
                notebook_id, source_ids=source_ids, language=language, instructions=instructions
            )
        else:
            raise ValueError(f"Unknown output: {output}")

        jobs.set_step(job_id, step, "running", "generating")
        timeout = float(opts.get("timeout") or (900.0 if output in ("video", "audio") else 600.0))
        final = await art.wait_for_completion(notebook_id, status.task_id, timeout=timeout)

        state = getattr(final.status, "value", final.status)
        if str(state) == "failed":
            raise RuntimeError(final.error or "generation failed")

        # ---- download ----
        ext = OUTPUTS[output]["ext"]
        path = os.path.join(out_dir, f"{output}.{ext}")
        jobs.set_step(job_id, step, "running", "downloading")
        if output in ("study_guide", "briefing_doc", "blog_post", "custom_report"):
            await art.download_report(notebook_id, path)
        elif output == "flashcards":
            await art.download_flashcards(notebook_id, path, output_format="json")
        elif output == "quiz":
            await art.download_quiz(notebook_id, path, output_format="json")
        elif output == "slide_deck":
            fmt = opts.get("deck_format") or "pdf"
            path = os.path.join(out_dir, f"slide_deck.{fmt}")
            await art.download_slide_deck(notebook_id, path, output_format=fmt)
        elif output == "audio":
            await art.download_audio(notebook_id, path)
        elif output == "infographic":
            await art.download_infographic(notebook_id, path)
        elif output == "video":
            await art.download_video(notebook_id, path)

        jobs.set_step(job_id, step, "done", os.path.basename(path))
        return {"output": output, "status": "done", "file": path}

    except Exception as exc:
        jobs.set_step(job_id, step, "error", str(exc)[:200])
        jobs.log(job_id, f"{step_name} failed: {exc}")
        return {"output": output, "status": "error", "error": str(exc)}


# --------------------------------------------------------------------------
# 1. Bulk ask - many prompts at once
# --------------------------------------------------------------------------
async def bulk_ask(job_id: str, notebook_ids: list[str], questions: list[str], save_as_notes: bool = False, concurrency: int = 4) -> dict:
    """Ask every question against every selected notebook, in parallel."""
    pairs = [(nb, q) for nb in notebook_ids for q in questions]
    jobs.log(job_id, f"Asking {len(questions)} question(s) across {len(notebook_ids)} notebook(s) = {len(pairs)} calls.")
    semaphore = asyncio.Semaphore(max(1, concurrency))
    answers: list[dict] = []
    lock = asyncio.Lock()
    done = 0

    async with session() as client:
        titles = {}
        try:
            for nb in await client.notebooks.list():
                titles[nb.id] = nb.title
        except Exception:
            pass

        async def ask_one(notebook_id: str, question: str):
            nonlocal done
            step = jobs.add_step(job_id, f"{titles.get(notebook_id, notebook_id[:8])}: {question[:60]}")
            async with semaphore:
                jobs.set_step(job_id, step, "running")
                try:
                    # Each question is its own conversation so they stay independent.
                    result = await client.chat.ask(notebook_id, question)
                    entry = {
                        "notebook_id": notebook_id,
                        "notebook_title": titles.get(notebook_id, notebook_id),
                        "question": question,
                        "answer": result.answer,
                        "citations": len(result.references or []),
                        "status": "done",
                    }
                    if save_as_notes:
                        try:
                            await client.chat.save_answer_as_note(notebook_id, result, title=question[:100])
                            entry["saved_note"] = True
                        except Exception as exc:
                            entry["saved_note"] = False
                            jobs.log(job_id, f"Could not save note: {exc}")
                    jobs.set_step(job_id, step, "done", f"{len(result.answer)} chars, {entry['citations']} citations")
                except Exception as exc:
                    entry = {
                        "notebook_id": notebook_id,
                        "notebook_title": titles.get(notebook_id, notebook_id),
                        "question": question,
                        "answer": "",
                        "status": "error",
                        "error": str(exc),
                    }
                    jobs.set_step(job_id, step, "error", str(exc)[:200])
                async with lock:
                    answers.append(entry)
                    done += 1
                    jobs.log(job_id, f"{done}/{len(pairs)} answered")

        await asyncio.gather(*[ask_one(nb, q) for nb, q in pairs])

    # Persist so the UI can export the whole run.
    out_dir = jobs.artifacts_dir(job_id)
    path = os.path.join(out_dir, "answers.json")
    with open(path, "w") as fh:
        json.dump(answers, fh, indent=2)

    ok = sum(1 for a in answers if a["status"] == "done")
    return {"answers": answers, "file": path, "ok": ok, "total": len(pairs)}


# --------------------------------------------------------------------------
# 2. Build one reading-ready pack
# --------------------------------------------------------------------------
async def build_pack(job_id: str, spec: dict, client=None) -> dict:
    """Create (or reuse) a notebook, attach sources, generate every chosen output."""
    title = spec.get("title") or "Untitled notebook"
    sources = spec.get("sources") or []
    outputs = spec.get("outputs") or READING_READY
    opts = spec.get("options") or {}
    questions = spec.get("questions") or []

    own_client = client is None
    ctx = session() if own_client else None
    if own_client:
        client = await ctx.__aenter__()

    try:
        nb_step = jobs.add_step(job_id, f"Create notebook: {title}")
        jobs.set_step(job_id, nb_step, "running")
        notebook_id = spec.get("notebook_id")
        if notebook_id:
            jobs.set_step(job_id, nb_step, "done", "reusing existing notebook")
        else:
            notebook = await client.notebooks.create(title)
            notebook_id = notebook.id
            jobs.set_step(job_id, nb_step, "done", notebook_id)
        jobs.log(job_id, f"Notebook ready: {notebook_id}")

        src_step = jobs.add_step(job_id, "Attach sources")
        source_ids = []
        if sources:
            source_ids = await _attach_sources(client, notebook_id, sources, job_id, src_step)
        else:
            existing = await client.sources.list(notebook_id)
            source_ids = [s.id for s in existing]
            jobs.set_step(job_id, src_step, "done", f"{len(source_ids)} existing sources")
        if not source_ids:
            raise RuntimeError("Notebook has no usable sources; nothing to generate from.")

        out_dir = os.path.join(jobs.artifacts_dir(job_id), _slug(title))
        os.makedirs(out_dir, exist_ok=True)

        # Generation is the slow part - run the chosen outputs concurrently,
        # but capped so NotebookLM does not rate-limit the whole batch.
        gen_concurrency = int(opts.get("gen_concurrency") or 3)
        semaphore = asyncio.Semaphore(max(1, gen_concurrency))

        async def guarded(output: str):
            async with semaphore:
                return await _generate_one(client, notebook_id, output, source_ids, opts, out_dir, job_id)

        results = await asyncio.gather(*[guarded(o) for o in outputs])

        # Optional per-notebook questions, answered after the pack is built.
        answers = []
        for question in questions:
            step = jobs.add_step(job_id, f"Q: {question[:60]}")
            jobs.set_step(job_id, step, "running")
            try:
                res = await client.chat.ask(notebook_id, question)
                answers.append({"question": question, "answer": res.answer})
                jobs.set_step(job_id, step, "done")
            except Exception as exc:
                answers.append({"question": question, "error": str(exc)})
                jobs.set_step(job_id, step, "error", str(exc)[:200])

        if answers:
            with open(os.path.join(out_dir, "answers.json"), "w") as fh:
                json.dump(answers, fh, indent=2)

        share_url = f"https://notebooklm.google.com/notebook/{notebook_id}"
        try:
            share_url = await client.notebooks.get_share_url(notebook_id)
        except Exception:
            pass

        return {
            "title": title,
            "notebook_id": notebook_id,
            "share_url": share_url,
            "sources": len(source_ids),
            "outputs": results,
            "answers": answers,
            "dir": out_dir,
            "ok": sum(1 for r in results if r["status"] == "done"),
            "total": len(results),
        }
    finally:
        if own_client and ctx is not None:
            await ctx.__aexit__(None, None, None)


# --------------------------------------------------------------------------
# 3. Bulk build - many packs in one submission
# --------------------------------------------------------------------------
async def bulk_build(job_id: str, specs: list[dict], notebook_concurrency: int = 2) -> dict:
    """Build several notebooks at once, sharing a single authenticated client."""
    jobs.log(job_id, f"Building {len(specs)} notebook(s), {notebook_concurrency} at a time.")
    semaphore = asyncio.Semaphore(max(1, notebook_concurrency))
    results: list[dict] = []
    lock = asyncio.Lock()

    async with session() as client:
        async def build_one(spec: dict):
            async with semaphore:
                try:
                    res = await build_pack(job_id, spec, client=client)
                except Exception as exc:
                    res = {"title": spec.get("title"), "status": "error", "error": str(exc)}
                    jobs.log(job_id, f"Notebook '{spec.get('title')}' failed: {exc}")
                async with lock:
                    results.append(res)
                    jobs.log(job_id, f"{len(results)}/{len(specs)} notebooks finished")

        await asyncio.gather(*[build_one(s) for s in specs])

    return {
        "notebooks": results,
        "ok": sum(1 for r in results if r.get("status") != "error"),
        "total": len(specs),
    }


# --------------------------------------------------------------------------
# Bulk entry parsing
# --------------------------------------------------------------------------
def parse_bulk_entry(text: str, default_outputs: list[str]) -> list[dict]:
    """Turn pasted lines into notebook specs.

    Supported per line:
        Title | url1, url2, url3
        Title
        https://a-url            (title inferred from the URL)

    Blank lines and lines starting with # are ignored.
    """
    specs: list[dict] = []
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue

        if "|" in line:
            title, _, rest = line.partition("|")
            title = title.strip()
            urls = [u.strip() for u in re.split(r"[,\s]+", rest) if u.strip()]
        elif URL_RE.match(line):
            urls = [line]
            title = re.sub(r"^https?://(www\.)?", "", line).split("/")[0]
        else:
            title = line
            urls = []

        sources = [{"kind": "url", "value": u} for u in urls if URL_RE.match(u)]
        specs.append({
            "title": title or "Untitled notebook",
            "sources": sources,
            "outputs": list(default_outputs),
        })
    return specs
