# NotebookLM Studio

A remote control panel for Google NotebookLM, at `/studio`.

It does three things the NotebookLM web UI will not:

| Tab | What it does |
|---|---|
| **Multi-prompt** | Fires N questions at M notebooks in parallel. Every answer comes back in one table, optionally saved as notes inside each notebook. |
| **Book → study pack** | Give it a book/PDF/URL set. It creates the notebook, waits for ingestion, then generates study guide + flashcards + quiz + mind map + slide deck + audio overview **concurrently**, and downloads all of them. |
| **Bulk notebooks** | Paste one line per notebook. It builds every notebook, with sources and the full output set, in one run. |

Everything runs as a background job with per-step progress, so you can close
the tab and come back.

---

## The important caveat

**Consumer NotebookLM has no official API.** Google only ships an official API for
*Gemini Notebook Enterprise*, which needs an enterprise licence.

This app therefore drives NotebookLM through
[`notebooklm-py`](https://github.com/teng-lin/notebooklm-py), an unofficial client that
replays the same private RPC calls the web UI makes, using **your own logged-in Google
session**. Practical consequences:

- It is your account doing the work, subject to your normal quotas.
- Google can change the internal RPC surface at any time and break it. Pin the version
  and expect occasional breakage.
- Automating a consumer Google product this way is not something Google endorses. Use
  your judgement, keep the concurrency modest, and don't point it at an account you
  can't afford to have rate-limited.

The concurrency defaults here are deliberately low for that reason.

---

## Setup

```bash
pip install -r requirements.txt
```

### Authenticate once

`notebooklm-py` needs a Google session. Easiest path on your own machine:

```bash
notebooklm login                      # opens a browser, sign in
# or, if you're already signed into Chrome:
notebooklm login --browser-cookies chrome
```

This writes `~/.notebooklm/profiles/default/storage_state.json`.

Verify:

```bash
notebooklm notebooks list
```

### Run

```bash
uvicorn api.index:app --reload --port 8000
```

Open <http://localhost:8000/studio>. The pill in the top right shows your account and
notebook count when the session is live.

---

## Deploying

**This cannot run on Vercel or any serverless platform.** Jobs run for minutes inside a
long-lived event loop and write files to disk — serverless functions are killed long
before a slide deck finishes. Use Railway, Fly, Render, or a VPS. The `Procfile` is
already set up for Railway.

For a headless host, export the session as an environment variable instead of logging
in interactively:

```bash
# on your laptop, after `notebooklm login`
cat ~/.notebooklm/profiles/default/storage_state.json
```

Set that JSON as `NOTEBOOKLM_AUTH_JSON` in your host's environment. The app writes it
to the expected path on boot.

| Variable | Purpose |
|---|---|
| `NOTEBOOKLM_AUTH_JSON` | Session JSON, for headless hosts |
| `NOTEBOOKLM_PROFILE` | Named profile, if you juggle multiple accounts |
| `NLM_MAX_CONCURRENT_RPCS` | RPC ceiling (default 8) |
| `DATA_DIR` | Where generated artifacts land (default `./data`) |

Cookies expire. When the status pill goes red, re-run `notebooklm login` and refresh
the variable.

---

## Bulk entry format

One line per notebook:

```
# lines starting with # are ignored
Thermodynamics | https://youtube.com/watch?v=aaa, https://en.wikipedia.org/wiki/Thermodynamics
Linear Algebra | https://youtube.com/watch?v=bbb
Organic Chemistry
https://example.edu/lecture-notes.pdf
```

- `Title | url1, url2` attaches those sources.
- A bare title creates an empty notebook you can fill later.
- A bare URL infers the title from the domain.

Hit **preview** before running to check the parse.

---

## Notes on behaviour

- **Sources must finish ingesting before generation starts.** The job waits for this
  automatically (up to 10 minutes); a source that fails to attach is skipped and
  reported rather than killing the run.
- **Outputs are generated in parallel**, capped by *Parallel outputs* (default 3). Raise
  it carefully — NotebookLM rate-limits bursts.
- **Partial failure is normal and visible.** If the quiz fails but the study guide
  succeeds, you get the study guide and a red row explaining the quiz.
- **Audio and video are slow** (up to 15 min). Leave them off unless you want them.
- **Job history is in memory.** Restarting the server clears the run list; generated
  files stay on disk under `DATA_DIR`.

## Rough timings

A six-output pack on a single book typically takes 4–8 minutes end to end. Twenty
notebooks at 2 concurrent is closer to an hour — start with two or three lines and
confirm the shape before scaling up.
