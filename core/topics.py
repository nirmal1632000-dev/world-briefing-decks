from yt_dlp import YoutubeDL
from core.news import fetch_headlines

# Topic definitions: YouTube search queries / channels + news sources
TOPICS = {
    "AI": {
        "youtube_queries": [
            "AI news today",
            "artificial intelligence latest developments",
            "AI breakthrough 2024 2025",
        ],
        "youtube_channels": [
            "https://www.youtube.com/@aibreakdown/videos",
            "https://www.youtube.com/@mreflow/videos",
        ],
        "news_sources": [
            {"name": "TechCrunch", "url": "https://techcrunch.com", "article_selector": "a.post-block__title_link"},
            {"name": "Hacker News", "url": "https://news.ycombinator.com", "article_selector": ".titleline > a"},
            {"name": "The Verge", "url": "https://www.theverge.com", "article_selector": "h2 a"},
        ],
    },
    "News": {
        "youtube_queries": [
            "latest news today",
            "world news today",
        ],
        "youtube_channels": [
            "https://www.youtube.com/@BBCNews/videos",
            "https://www.youtube.com/@CNN/videos",
        ],
        "news_sources": [
            {"name": "BBC News", "url": "https://www.bbc.com/news", "article_selector": "[data-testid='card-headline'] a"},
            {"name": "Reuters", "url": "https://www.reuters.com", "article_selector": "a[data-testid='Link']"},
        ],
    },
    "Geopolitics": {
        "youtube_queries": [
            "geopolitics latest",
            "Major Gaurav Arya latest",
            "international relations news",
        ],
        "youtube_channels": [
            "https://www.youtube.com/@MajorGauravArya/videos",
        ],
        "news_sources": [
            {"name": "Al Jazeera", "url": "https://www.aljazeera.com", "article_selector": "a[href*='/news/']"},
            {"name": "Foreign Policy", "url": "https://foreignpolicy.com", "article_selector": "h2 a"},
        ],
    },
}


def discover_youtube_urls(topic: str, max_results: int = 3) -> list[dict]:
    """Find recent YouTube video URLs for a topic."""
    config = TOPICS.get(topic)
    if not config:
        return []

    results = []
    queries = config.get("youtube_queries", []) + config.get("youtube_channels", [])

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
        "playlist_items": f"1-{max_results}",
    }

    with YoutubeDL(ydl_opts) as ydl:
        for query in queries:
            try:
                search_query = query if query.startswith("http") else f"ytsearch{max_results}:{query}"
                info = ydl.extract_info(search_query, download=False)
                entries = info.get("entries", [])
                for entry in entries:
                    if not entry:
                        continue
                    video_id = entry.get("id")
                    title = entry.get("title", "Unknown")
                    if not video_id:
                        continue
                    url = f"https://www.youtube.com/watch?v={video_id}"
                    results.append({"title": title, "url": url, "type": "youtube"})
            except Exception:
                continue

    # Deduplicate
    seen = set()
    unique = []
    for r in results:
        if r["url"] not in seen:
            seen.add(r["url"])
            unique.append(r)
    return unique[:max_results]


def discover_news_urls(topic: str, max_results: int = 3) -> list[dict]:
    """Find recent news article URLs for a topic."""
    config = TOPICS.get(topic)
    if not config:
        return []

    results = []
    for src in config.get("news_sources", []):
        try:
            headlines = fetch_headlines(src, limit=max_results)
            for a in headlines:
                if "error" in a or "url" not in a:
                    continue
                results.append({"title": a["title"], "url": a["url"], "type": "news"})
        except Exception:
            continue
    return results[:max_results * 3]


def gather_topic_urls(topic: str, max_results: int = 3) -> list[dict]:
    """Combine YouTube + News URLs for a topic."""
    youtube = discover_youtube_urls(topic, max_results)
    news = discover_news_urls(topic, max_results)
    return youtube + news


def get_topic_config(topic: str) -> dict | None:
    return TOPICS.get(topic)
