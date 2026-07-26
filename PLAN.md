# NotebookLM Slide Deck Integration Plan

## Goal
Replace the local PowerPoint generation with **real NotebookLM slide decks**.  
The app will:
1. Create one NotebookLM notebook per topic: **AI**, **News**, **Geopolitics**.
2. Add relevant **YouTube video URLs** and **news article URLs** as sources.
3. Use NotebookLM's built-in **slide deck generator**.
4. **Download** the generated slide decks as PDF or PPTX.
5. Show them in the web UI as ready-to-open/download decks.

## Why this is better
- NotebookLM reads YouTube videos directly (no transcript scraping needed).
- NotebookLM generates **real presentation-ready slide decks** with citations.
- You can open the notebook in NotebookLM web UI to chat with the sources.

## Tool: `notebooklm-py`
- GitHub: `teng-lin/notebooklm-py`
- PyPI: `notebooklm-py`
- Supports: notebooks, URL sources, YouTube URLs, slide-deck generation, downloads.

## Authentication
`notebooklm-py` needs a Google session. Options:
1. **Interactive login** (run once):
   ```bash
   notebooklm login
   ```
2. **Browser cookies** (if you are already signed into Google in Chrome/Edge):
   ```bash
   notebooklm login --browser-cookies chrome
   ```
3. **Master token** (for headless automation):
   ```bash
   notebooklm login --master-token --account you@gmail.com
   ```
4. **Environment variable** (for CI/server):
   ```bash
   NOTEBOOKLM_AUTH_JSON='{"cookies": [...]}'
   ```

The auth state is stored in `~/.notebooklm/profiles/default/storage_state.json` by default.

## Files to Modify

### 1. `requirements.txt`
Add:
```
notebooklm-py
```

### 2. `core/notebooklm_client.py` (new)
Async wrapper around `notebooklm-py`:
- `get_client()` — create `NotebookLMClient.from_storage()`.
- `find_or_create_notebook(client, title)` — list notebooks, create if not found.
- `add_sources(client, notebook_id, urls)` — add URLs as sources.
- `generate_slide_deck(client, notebook_id, instructions)` — generate slide deck artifact.
- `download_slide_deck(client, notebook_id, output_path, format='pdf')` — download PDF or PPTX.
- `get_share_url(client, notebook_id)` — get public/open link to the notebook.

### 3. `core/topics.py` (update)
Change discovery functions to return **URLs** instead of scraped text:
- `discover_youtube_urls(topic, max_results)` → return list of YouTube URLs + titles.
- `discover_news_urls(topic, max_results)` → return list of article URLs + titles.
- `gather_topic_urls(topic)` → combine both.

Keep `youtube.py` and `news.py` for manual tools, but the deck workflow will use URLs only.

### 4. `core/workflow.py` (update)
Replace local PPTX generation with NotebookLM workflow:
```
for topic in [AI, News, Geopolitics]:
    urls = gather_topic_urls(topic)
    notebook = find_or_create_notebook(client, f"{topic} Briefing")
    add_sources(client, notebook.id, urls)
    generate_slide_deck(client, notebook.id)
    download_slide_deck(client, notebook.id, output_path)
    save notebook_id to a local JSON state file
```

Use `asyncio` because `notebooklm-py` is async.

### 5. `core/state.py` (new)
Save/load notebook IDs and last-generation timestamps to a JSON file in `data/`.
This avoids creating duplicate notebooks every run.

### 6. `app/server.py` (update)
- Start `NotebookLMClient` in FastAPI lifespan.
- Add routes:
  - `GET /api/notebooks` — list notebook status (id, topic, last updated, share URL, deck ready).
  - `POST /api/notebooks/generate` — regenerate all 3 decks.
  - `POST /api/notebooks/generate/{topic}` — regenerate one deck.
  - `GET /api/notebooks/download/{topic}` — download the deck file.
  - `GET /api/notebooks/open/{topic}` — redirect to NotebookLM web UI.
- Keep the existing YouTube summary endpoint as a manual tool.

### 7. `app/templates/index.html` + `app/static/style.css` (update)
- Show 3 cards: AI, News, Geopolitics.
- Each card shows:
  - Notebook status
  - "Open in NotebookLM" button
  - "Download Deck" button
  - "Regenerate" button
  - List of source URLs

### 8. `core/slides.py` (remove or deprecate)
Local PPTX generation is no longer needed. Keep the file but remove it from the workflow.

### 9. `.env` (update)
Add optional variables:
```
DEEPSEEK_API_KEY=...
NOTEBOOKLM_AUTH_JSON=          # optional, for headless auth
NOTEBOOKLM_PROFILE=default
```

## Implementation Steps

1. Install `notebooklm-py`.
2. Run `notebooklm login` once to authenticate.
3. Create `core/notebooklm_client.py` with async wrapper.
4. Create `core/state.py` to persist notebook IDs.
5. Update `core/topics.py` to return URLs.
6. Rewrite `core/workflow.py` to use NotebookLM.
7. Update `app/server.py` with new routes and lifespan.
8. Update web UI.
9. Test with one topic first.
10. Test all 3 topics.

## Testing Strategy
- Test `notebooklm login` works.
- Test one notebook creation + source add.
- Test slide deck generation and download.
- Test full workflow end-to-end.
- Verify UI shows download links and "Open in NotebookLM" links.

## Risks & Notes
- **Auth expires**: `notebooklm-py` auto-refreshes CSRF tokens, but if cookies fully expire, re-run `notebooklm login`.
- **Rate limits**: YouTube search and NotebookLM generation have rate limits. Add delays and retry logic.
- **Generation time**: Slide deck generation can take 1–3 minutes. Run it in background tasks.
- **YouTube URL quality**: Not all YouTube videos will be indexed by NotebookLM. Filter out videos that fail.
- **News selectors**: News scraping may break as sites change. Use RSS or fallback sources.

## Future Improvements
- Add RSS feeds for news instead of HTML scraping.
- Add source labels in NotebookLM.
- Add audio overview generation per topic.
- Add scheduled background refresh (e.g., cron).
- Cache source URLs and only refresh if older than N hours.
