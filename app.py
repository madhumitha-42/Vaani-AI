"""
Vaani AI - Personal Voice AI Assistant (backend)

What this file does:
  1. Serves the website (the files inside the "static" folder).
  2. Provides /api/chat  -> talks to the Gemini AI API and (optionally) the Tavily web search API.
  3. Provides /api/health -> tells the website which API keys are set up.

Your secret API keys are read from the ".env" file. They are NEVER sent to the browser.
"""

import logging
import os
from datetime import date
from pathlib import Path
from typing import List, Literal

import requests
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Settings (read from the .env file)
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
TAVILY_API_KEY = os.getenv("TAVILY_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash").strip()

GEMINI_URL = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent"
TAVILY_URL = "https://api.tavily.com/search"

MAX_HISTORY_MESSAGES = 12   # how many earlier messages are sent to the AI for context
MAX_SEARCH_RESULTS = 5

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("vaani")

app = FastAPI(title="Vaani AI")


# ---------------------------------------------------------------------------
# Data shapes (what the browser sends us)
# ---------------------------------------------------------------------------
class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    history: List[Message] = []
    language: Literal["en", "ta"] = "en"
    use_search: bool = True


class AppError(Exception):
    """An error with a friendly message that we can show to the user."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# ---------------------------------------------------------------------------
# Web search (Tavily) - real results only, never invented
# ---------------------------------------------------------------------------
def search_web(query: str) -> List[dict]:
    if not TAVILY_API_KEY:
        raise AppError("Web search is not set up. Add TAVILY_API_KEY to your .env file.", 503)

    try:
        resp = requests.post(
            TAVILY_URL,
            headers={"Authorization": f"Bearer {TAVILY_API_KEY}", "Content-Type": "application/json"},
            json={"query": query[:380], "max_results": MAX_SEARCH_RESULTS, "search_depth": "basic"},
            timeout=20,
        )
    except requests.Timeout:
        raise AppError("The web search took too long.", 504)
    except requests.RequestException as exc:
        log.warning("Tavily network error: %s", exc)
        raise AppError("Could not reach the web search service. Check your internet.", 502)

    if resp.status_code in (401, 403):
        raise AppError("The Tavily API key looks wrong. Check TAVILY_API_KEY in .env.", 502)
    if resp.status_code == 429 or resp.status_code == 432:
        raise AppError("The web search limit is used up for now.", 429)
    if resp.status_code != 200:
        log.warning("Tavily error %s: %s", resp.status_code, resp.text[:300])
        raise AppError(f"The web search service returned an error ({resp.status_code}).", 502)

    try:
        raw_results = resp.json().get("results", [])
    except ValueError:
        raise AppError("The web search service sent an unreadable reply.", 502)

    results = []
    for item in raw_results:
        url = str(item.get("url", ""))
        if not url.startswith(("http://", "https://")):
            continue
        results.append(
            {
                "title": str(item.get("title") or url)[:150],
                "url": url,
                "snippet": str(item.get("content", ""))[:700],
            }
        )
    return results


# ---------------------------------------------------------------------------
# AI answer (Gemini)
# ---------------------------------------------------------------------------
def build_system_prompt(language: str) -> str:
    if language == "ta":
        lang_rule = "Reply in Tamil (தமிழ்) using simple, everyday words."
    else:
        lang_rule = "Reply in simple English. If the user writes in Tamil, reply in Tamil."

    return (
        "You are Vaani, a friendly personal voice assistant.\n"
        f"Today's date is {date.today().isoformat()}.\n"
        f"{lang_rule}\n"
        "Rules:\n"
        "- Explain things simply, like talking to a friend. Avoid hard words and jargon.\n"
        "- Keep answers short (about 3 to 6 sentences) unless the user asks for more detail.\n"
        "- Your answers may be read aloud, so avoid tables, code blocks and long lists. "
        "Short bullet points starting with '-' are fine.\n"
        "- If web search results are given, use ONLY them for current facts, and mention the "
        "source number like [1] or [2] after the fact. Never invent sources or links.\n"
        "- If the search results do not contain the answer, say so honestly.\n"
        "- If you are not sure about something, say you are not sure."
    )


def build_user_prompt(message: str, sources: List[dict]) -> str:
    if not sources:
        return message
    blocks = []
    for i, s in enumerate(sources, start=1):
        blocks.append(f"[{i}] {s['title']}\nURL: {s['url']}\nText: {s['snippet']}")
    return (
        "Web search results (real, fetched just now):\n\n"
        + "\n\n".join(blocks)
        + f"\n\nUser question: {message}"
    )


def ask_gemini(system_prompt: str, history: List[Message], user_prompt: str) -> str:
    if not GEMINI_API_KEY:
        raise AppError("The AI is not set up. Add GEMINI_API_KEY to your .env file.", 503)

    contents = []
    for m in history[-MAX_HISTORY_MESSAGES:]:
        contents.append({"role": "user" if m.role == "user" else "model", "parts": [{"text": m.content}]})
    contents.append({"role": "user", "parts": [{"text": user_prompt}]})

    body = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.6},
    }

    try:
        resp = requests.post(
            GEMINI_URL,
            headers={"x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json"},
            json=body,
            timeout=60,
        )
    except requests.Timeout:
        raise AppError("The AI took too long to answer. Please try again.", 504)
    except requests.RequestException as exc:
        log.warning("Gemini network error: %s", exc)
        raise AppError("Could not reach the AI service. Check your internet.", 502)

    if resp.status_code != 200:
        log.warning("Gemini error %s: %s", resp.status_code, resp.text[:500])
        if resp.status_code in (400, 401, 403):
            raise AppError("The Gemini API key looks wrong or not allowed. Check GEMINI_API_KEY in .env.", 502)
        if resp.status_code == 404:
            raise AppError(
                f"The model '{GEMINI_MODEL}' was not found for your key. "
                "Open Google AI Studio, pick an available model, and set GEMINI_MODEL in .env.",
                502,
            )
        if resp.status_code == 429:
            raise AppError("Too many requests to the AI. Wait a minute and try again.", 429)
        raise AppError(f"The AI service had a problem ({resp.status_code}). Try again soon.", 502)

    try:
        data = resp.json()
        candidates = data.get("candidates") or []
        if not candidates:
            raise AppError("The AI could not answer that. Try asking in a different way.", 422)
        parts = candidates[0].get("content", {}).get("parts", [])
        text = "".join(p.get("text", "") for p in parts).strip()
    except ValueError:
        raise AppError("The AI sent an unreadable reply.", 502)

    if not text:
        raise AppError("The AI gave an empty answer. Please try again.", 502)
    return text


# ---------------------------------------------------------------------------
# API routes
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {"ai_ready": bool(GEMINI_API_KEY), "search_ready": bool(TAVILY_API_KEY), "model": GEMINI_MODEL}


@app.post("/api/chat")
def chat(req: ChatRequest):
    message = req.message.strip()
    if not message:
        raise HTTPException(status_code=400, detail="Please type or say something.")

    sources: List[dict] = []
    notice = ""

    if req.use_search:
        try:
            sources = search_web(message)
            if not sources:
                notice = "No web results were found, so this answer comes from the AI's own knowledge."
        except AppError as err:
            # Search failed: still answer, but tell the user honestly.
            notice = f"Web search failed: {err.message} This answer is not based on live search."

    try:
        answer = ask_gemini(build_system_prompt(req.language), req.history, build_user_prompt(message, sources))
    except AppError as err:
        raise HTTPException(status_code=err.status_code, detail=err.message)
    except Exception:
        log.exception("Unexpected error")
        raise HTTPException(status_code=500, detail="Something went wrong on the server. Check the terminal for details.")

    return {
        "answer": answer,
        "sources": [{"title": s["title"], "url": s["url"]} for s in sources],
        "notice": notice,
    }


# ---------------------------------------------------------------------------
# Website files
# ---------------------------------------------------------------------------
@app.get("/")
def home():
    return FileResponse(BASE_DIR / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
