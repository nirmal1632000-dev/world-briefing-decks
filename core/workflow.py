import asyncio
from notebooklm import NotebookLMClient

from core.topics import gather_topic_urls
from core.state import (
    get_notebook_id,
    set_notebook_id,
    update_sources,
    deck_path,
    all_status,
)
from core.notebooklm_client import (
    find_or_create_notebook,
    add_url_sources,
    get_notebook_share_url,
)

TOPIC_ORDER = ["AI", "News", "Geopolitics"]


async def generate_deck_for_topic(topic: str, force: bool = False) -> dict:
    """Generate a NotebookLM slide deck for one topic."""
    topic = topic.capitalize()
    if topic == "Ai":
        topic = "AI"
    if topic not in TOPIC_ORDER:
        return {"topic": topic, "status": "error", "message": "Invalid topic"}

    sources = gather_topic_urls(topic, max_results=3)
    if not sources:
        return {"topic": topic, "status": "error", "message": "No sources found"}

    async with NotebookLMClient.from_storage() as client:
        # Reuse existing notebook if we have the ID
        notebook_id = get_notebook_id(topic)
        if notebook_id:
            try:
                notebook = await client.notebooks.get(notebook_id)
            except Exception:
                notebook = None
        else:
            notebook = None

        if not notebook:
            notebook = await find_or_create_notebook(client, f"{topic} Briefing")
            set_notebook_id(topic, notebook.id, sources)

        notebook_id = notebook.id

        # Add URL sources
        urls = [s["url"] for s in sources]
        await add_url_sources(client, notebook_id, urls)
        update_sources(topic, sources)

        # Generate slide deck
        instructions = (
            f"Create a well-structured slide deck about {topic}. "
            "Include key developments, important context, and clear takeaways."
        )
        status = await client.artifacts.generate_slide_deck(notebook_id, instructions=instructions)

        # Wait for completion
        try:
            await client.artifacts.wait_for_completion(notebook_id, status.task_id, timeout=300.0)
        except Exception as e:
            return {
                "topic": topic,
                "status": "error",
                "message": f"Slide deck generation timed out or failed: {e}",
                "notebook_id": notebook_id,
            }

        # Download as PDF
        output_path = deck_path(topic)
        try:
            await client.artifacts.download_slide_deck(notebook_id, output_path, output_format="pdf")
        except Exception as e:
            return {
                "topic": topic,
                "status": "error",
                "message": f"Download failed: {e}",
                "notebook_id": notebook_id,
            }

        return {
            "topic": topic,
            "status": "generated",
            "notebook_id": notebook_id,
            "path": output_path,
            "sources": len(sources),
        }


async def generate_all_decks(force: bool = False) -> list[dict]:
    """Generate all 3 topic decks (AI, News, Geopolitics)."""
    results = []
    for topic in TOPIC_ORDER:
        results.append(await generate_deck_for_topic(topic, force=force))
        # Small delay between topics to avoid rate limits
        await asyncio.sleep(5)
    return results


def list_deck_status() -> list[dict]:
    return all_status()


async def get_topic_info(topic: str) -> dict:
    topic = topic.capitalize()
    if topic == "Ai":
        topic = "AI"
    status = all_status()
    info = next((s for s in status if s["topic"] == topic), None)
    if not info:
        return {"error": "Topic not found"}

    notebook_id = info.get("notebook_id")
    share_url = None
    if notebook_id:
        try:
            async with NotebookLMClient.from_storage() as client:
                share_url = await get_notebook_share_url(client, notebook_id)
        except Exception:
            share_url = f"https://notebooklm.google.com/notebook/{notebook_id}"
    info["share_url"] = share_url
    return info


if __name__ == "__main__":
    print("Generating all NotebookLM decks...")
    results = asyncio.run(generate_all_decks(force=True))
    for r in results:
        print(r)
