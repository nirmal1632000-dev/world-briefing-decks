import requests
from bs4 import BeautifulSoup
from newspaper import Article


NEWS_SOURCES = [
    {
        "name": "TechCrunch",
        "url": "https://techcrunch.com",
        "article_selector": "a.post-block__title_link",
    },
    {
        "name": "Hacker News",
        "url": "https://news.ycombinator.com",
        "article_selector": ".titleline > a",
    },
    {
        "name": "BBC News",
        "url": "https://www.bbc.com/news",
        "article_selector": "[data-testid='card-headline'] a",
    },
    {
        "name": "Reuters",
        "url": "https://www.reuters.com",
        "article_selector": "a[data-testid='Link']",
    },
]


def fetch_headlines(source: dict, limit: int = 5) -> list[dict]:
    try:
        resp = requests.get(source["url"], timeout=10, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        })
        resp.raise_for_status()
        soup = BeautifulSoup(resp.text, "lxml")
        links = soup.select(source["article_selector"])[:limit]
        return [
            {
                "title": a.get_text(strip=True),
                "url": a["href"] if a["href"].startswith("http") else source["url"] + a["href"],
            }
            for a in links if a.get("href")
        ]
    except Exception as e:
        return [{"error": str(e)}]


def fetch_article_text(url: str) -> str | None:
    try:
        article = Article(url)
        article.download()
        article.parse()
        return article.text[:10000]
    except Exception:
        return None


def fetch_all_headlines(sources: list | None = None, limit: int = 5) -> list[dict]:
    results = []
    for src in sources or NEWS_SOURCES:
        items = fetch_headlines(src, limit)
        results.append({"source": src["name"], "articles": items})
    return results


def fetch_article_content(articles: list[dict]) -> list[dict]:
    for item in articles:
        for a in item["articles"]:
            if "url" in a:
                a["content"] = fetch_article_text(a["url"])
    return articles
