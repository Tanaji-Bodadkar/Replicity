"""Evidence-grounded traffic assistant with an optional OpenAI-compatible LLM."""

from __future__ import annotations

import json
import os
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def _summarize(question: str, evidence: dict[str, Any]) -> tuple[str, list[str]]:
    live = evidence.get("live_reading")
    routes = evidence.get("routes", [])
    facts: list[str] = []
    if live:
        speed = live.get("current_speed_kmh")
        free = live.get("free_flow_speed_kmh")
        level = live.get("congestion_level")
        if speed is not None:
            facts.append(f"Current observed speed is {speed:g} km/h.")
        if free is not None:
            facts.append(f"The provider's free-flow reference is {free:g} km/h.")
        if level:
            facts.append(f"The provider labels congestion as {level}.")
        confidence = live.get("confidence")
        if confidence is not None:
            facts.append(f"Provider confidence is {confidence:.0%}.")
        if live.get("road_closure"):
            facts.append("The provider reports this road segment closed.")
    if routes:
        ordered = sorted(routes, key=lambda row: row["distance_km"])
        facts.extend(
            f"OSM distance candidate {row['route_id']} is {row['distance_km']:.1f} km across {row['segment_count']} mapped links."
            for row in ordered
        )
    if not facts:
        return (
            "I don't have a current traffic reading or route result to answer that yet. Select a map location with live traffic configured, or calculate route candidates. I won't infer a congestion level from the map tiles.",
            [],
        )

    q = question.casefold()
    if live and any(word in q for word in ("why", "cause", "reason")):
        answer = "The selected segment is slower than its free-flow reference, which supports the reported congestion level. This reading does not identify the cause of the slowdown. "
    elif routes and any(word in q for word in ("route", "journey", "travel time", "eta", "fastest")):
        answer = "I can compare the available routes by mapped distance only. These OSM candidates do not include traffic-aware travel times, so I can't identify the fastest journey. "
    else:
        answer = "Here is what the current dashboard evidence shows. "
    if not live:
        answer += "There is no live traffic reading in the supplied dashboard context. "
    if not routes:
        answer += "There are no calculated route candidates in the supplied dashboard context. "
    return answer + " ".join(facts), facts


def answer_traffic_question(question: str, dashboard_context: dict[str, Any]) -> dict[str, Any]:
    """Answer using only curated dashboard evidence. Never generate numeric predictions."""
    fallback, evidence = _summarize(question, dashboard_context)
    api_key = os.environ.get("LLM_API_KEY") or os.environ.get("OPENAI_API_KEY")
    model = os.environ.get("LLM_MODEL")
    if not api_key or not model:
        return {
            "answer": fallback,
            "mode": "evidence_summary",
            "model": None,
            "evidence": evidence,
            "limitations": ["No LLM provider is configured; this answer uses deterministic evidence rules."],
        }

    endpoint = os.environ.get("LLM_API_BASE_URL", "https://api.openai.com/v1/chat/completions").rstrip("/")
    payload = {
        "model": model,
        "temperature": 0.1,
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are Replicity's traffic dashboard assistant. Answer only from the JSON evidence provided. "
                    "Never invent or calculate a traffic forecast, ETA, cause, historical comparison, or location fact. "
                    "If evidence is insufficient, say exactly what is missing. Distinguish observed provider readings "
                    "from OSM route distance. State that a slow speed does not establish its cause. Keep the answer concise."
                ),
            },
            {
                "role": "user",
                "content": json.dumps({"question": question, "dashboard_evidence": dashboard_context}, ensure_ascii=False),
            },
        ],
    }
    request = Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urlopen(request, timeout=25) as response:
            result = json.loads(response.read().decode("utf-8"))
        content = result["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not content.strip():
            raise ValueError("LLM returned an empty answer")
        return {
            "answer": content.strip(),
            "mode": "llm_grounded",
            "model": model,
            "evidence": evidence,
            "limitations": [],
        }
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, IndexError, TypeError):
        return {
            "answer": fallback,
            "mode": "evidence_summary",
            "model": None,
            "evidence": evidence,
            "limitations": ["The configured LLM was unavailable; this answer uses deterministic evidence rules."],
        }
