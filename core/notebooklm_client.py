import os
import asyncio
from datetime import datetime
from notebooklm import NotebookLMClient


def get_client():
    """Create a NotebookLM client from stored authentication.

    The user must run `notebooklm login` first, or set NOTEBOOKLM_AUTH_JSON.
    """
    return NotebookLMClient.from_storage()


async def list_notebooks(client):
    return await client.notebooks.list()


async def find_or_create_notebook(client, title: str):
    """Find a notebook by title, or create it."""
    notebooks = await client.notebooks.list()
    for nb in notebooks:
        if nb.title == title:
            return nb
    return await client.notebooks.create(title)


async def add_url_sources(client, notebook_id: str, urls: list[str], max_concurrent: int = 3):
    """Add URLs as sources to a notebook, concurrently."""
    semaphore = asyncio.Semaphore(max_concurrent)

    async def add_one(url):
        async with semaphore:
            try:
                return await client.sources.add_url(notebook_id, url)
            except Exception as e:
                return {"url": url, "error": str(e)}

    return await asyncio.gather(*[add_one(url) for url in urls])


async def generate_slide_deck(client, notebook_id: str, instructions: str = ""):
    """Generate a slide deck artifact. Returns status."""
    status = await client.artifacts.generate_slide_deck(
        notebook_id,
        instructions=instructions or "Create a clear, structured slide deck summarizing the sources.",
    )
    return status


async def wait_and_download_slide_deck(
    client,
    notebook_id: str,
    output_path: str,
    timeout: float = 300.0,
    output_format: str = "pdf",
):
    """Poll for slide deck completion and download it."""
    # Find the latest slide deck artifact
    artifacts = await client.artifacts.list(notebook_id)
    slide_deck = None
    for art in artifacts:
        if art.type == "slide-deck":
            slide_deck = art
            break

    if not slide_deck:
        # No existing slide deck; generate one
        status = await generate_slide_deck(client, notebook_id)
        await client.artifacts.wait_for_completion(notebook_id, status.task_id, timeout=timeout)
    else:
        await client.artifacts.wait_for_completion(notebook_id, slide_deck.task_id, timeout=timeout)

    return await client.artifacts.download_slide_deck(notebook_id, output_path, output_format=output_format)


async def get_notebook_share_url(client, notebook_id: str) -> str:
    """Return a shareable NotebookLM URL."""
    return f"https://notebooklm.google.com/notebook/{notebook_id}"


async def get_notebook_info(client, notebook_id: str):
    """Get notebook details and artifacts."""
    try:
        nb = await client.notebooks.get(notebook_id)
    except Exception:
        nb = None
    try:
        artifacts = await client.artifacts.list(notebook_id)
    except Exception:
        artifacts = []
    return nb, artifacts
