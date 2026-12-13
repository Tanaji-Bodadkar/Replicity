"""Database retrieval tools plus an optional grounded LLM response."""

from __future__ import annotations

import json
import os
import re
from datetime import datetime, timedelta, timezone
from statistics import mean
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import MonitoringLocation, now_utc
from app.traffic_models import TrafficObservation, TrafficRoad
from app.traffic_service import build_predictions


def _roads(db: Session) -> dict[str, TrafficRoad]:
    return {road.road_id: road for road in db.scalars(select(TrafficRoad)).all()}


def _latest_rows(db: Session) -> list[tuple[TrafficRoad, TrafficObservation]]:
    output = []
    for road in db.scalars(select(TrafficRoad)).all():
        row = db.scalar(
            select(TrafficObservation)
            .where(TrafficObservation.road_id == road.road_id)
            .order_by(TrafficObservation.observed_at.desc())
            .limit(1)
        )
        if row:
            output.append((road, row))
    return output


def _deterministic_answer(question: str, db: Session) -> tuple[str, dict[str, Any]]:
    query = question.casefold()
    road_map = _roads(db)

    if any(token in query for token in ("forecast", "predict", "in 15", "in 30", "in 45", "in 60")):
        predictions = build_predictions(db, now_utc())
        ready = [item for item in predictions if item["status"] == "ready"]
        if not ready:
            return "I don't have enough repeated observations to produce a historical forecast for these roads yet.", {"tool": "historical_average_forecast", "records": [], "status": "insufficient_history"}
        numbers = re.findall(r"\b(15|30|45|60)\b", query)
        if numbers:
            requested = int(numbers[0])
            ready = [item for item in ready if item["horizon_minutes"] == requested]
        ready.sort(key=lambda item: (item["predicted_congestion"] or "LOW", -(item["congestion_index"] or 0)), reverse=True)
        records = ready[:5]
        answer = "; ".join(
            f"{item['road_name']}: {item['predicted_congestion']} ({item['predicted_speed_kmh']} km/h) in {item['horizon_minutes']} min"
            for item in records
        )
        return answer or "No prediction is available for that horizon.", {"tool": "historical_average_forecast", "records": records}

    if "compare" in query or "monday" in query or "tuesday" in query:
        weekdays = [name for name in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday") if name in query]
        records = db.scalars(
            select(TrafficObservation).where(TrafficObservation.observed_at >= now_utc() - timedelta(days=35))
        ).all()
        by_weekday: dict[str, list[float]] = {name: [] for name in weekdays}
        simulated_by_weekday: dict[str, list[bool]] = {name: [] for name in weekdays}
        for row in records:
            road = road_map.get(row.road_id)
            if road is None or row.congestion_index is None:
                continue
            location = db.get(MonitoringLocation, road.location_id) if road.location_id else None
            zone = ZoneInfo(location.timezone_name if location and location.timezone_name else "UTC")
            day_name = row.observed_at.replace(tzinfo=timezone.utc).astimezone(zone).strftime("%A").casefold()
            if day_name in by_weekday:
                by_weekday[day_name].append(row.congestion_index)
                simulated_by_weekday[day_name].append(row.simulated)
        comparison = [
            {"weekday": name.title(), "mean_congestion_index": round(mean(values), 1) if values else None, "observations": len(values), "simulated": all(simulated_by_weekday[name]) if values else None}
            for name, values in by_weekday.items()
        ]
        usable = [item for item in comparison if item["mean_congestion_index"] is not None]
        if len(usable) < 2:
            return "I couldn't find stored observations for two weekdays to compare.", {"tool": "weekday_history", "records": comparison}
        answer = "; ".join(f"{item['weekday']}: mean congestion index {item['mean_congestion_index']} from {item['observations']} records" for item in usable)
        return answer, {"tool": "weekday_history", "records": comparison}

    if "yesterday" in query or " at " in query or "what was" in query:
        now_local = datetime.now(ZoneInfo("Asia/Kolkata"))
        target_day = now_local.date() - timedelta(days=1) if "yesterday" in query else now_local.date()
        time_match = re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b", query)
        if time_match:
            hour = int(time_match.group(1))
            minute = int(time_match.group(2) or 0)
            suffix = time_match.group(3)
            if suffix == "pm" and hour < 12:
                hour += 12
            if suffix == "am" and hour == 12:
                hour = 0
            if hour <= 23 and minute <= 59:
                local_target = datetime.combine(target_day, datetime.min.time(), now_local.tzinfo).replace(hour=hour, minute=minute)
                target_utc = local_target.astimezone(timezone.utc)
                rows = db.scalars(
                    select(TrafficObservation).where(
                        TrafficObservation.observed_at >= target_utc - timedelta(minutes=20),
                        TrafficObservation.observed_at <= target_utc + timedelta(minutes=20),
                    )
                ).all()
                records = [
                    {
                        "road_id": row.road_id,
                        "road_name": road_map[row.road_id].road_name if row.road_id in road_map else None,
                        "observed_at": row.observed_at.isoformat(),
                        "congestion_level": row.congestion_level,
                        "congestion_index": row.congestion_index,
                        "traffic_speed_kmh": row.traffic_speed_kmh,
                        "source": row.source,
                        "simulated": row.simulated,
                    }
                    for row in rows
                ]
                if records:
                    return f"Found {len(records)} stored observations near {local_target.strftime('%Y-%m-%d %I:%M %p')} local time.", {"tool": "historical_time_query", "target_local": local_target.isoformat(), "records": records[:50]}
                return "No stored observations were found near that time.", {"tool": "historical_time_query", "target_local": local_target.isoformat(), "records": []}

    latest = _latest_rows(db)
    latest.sort(key=lambda pair: pair[1].congestion_index or 0, reverse=True)
    records = [
        {
            "road_id": road.road_id,
            "road_name": road.road_name,
            "congestion_level": observation.congestion_level,
            "congestion_index": observation.congestion_index,
            "traffic_speed_kmh": observation.traffic_speed_kmh,
            "observed_at": observation.observed_at.isoformat(),
            "source": observation.source,
            "simulated": observation.simulated,
        }
        for road, observation in latest[:5]
    ]
    if not records:
        return "There are no traffic observations in the database yet.", {"tool": "current_traffic", "records": []}
    suffix = " These are simulated sample observations." if all(item["simulated"] for item in records) else ""
    answer = "; ".join(f"{item['road_name']}: {item['congestion_level']} (index {item['congestion_index']})" for item in records)
    return answer + suffix, {"tool": "current_traffic", "records": records}


def answer_database_question(question: str, db: Session) -> dict[str, Any]:
    fallback, evidence = _deterministic_answer(question, db)
    api_key = os.environ.get("LLM_API_KEY") or os.environ.get("OPENAI_API_KEY")
    model = os.environ.get("LLM_MODEL")
    endpoint = os.environ.get("LLM_BASE_URL") or os.environ.get("LLM_API_BASE_URL") or "https://api.openai.com/v1/chat/completions"
    if not api_key or not model:
        return {"answer": fallback, "mode": "database_summary", "model": None, "evidence": evidence, "notice": "No LLM configured; answer is produced from database query results."}

    body = {
        "model": model,
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": "You are TrafficAI. Answer only from the retrieved database evidence in the user message. State when records are simulated. Never invent traffic, confidence, predictions, roads, or causes. Numeric values must come directly from evidence. If evidence is empty or insufficient, say so."},
            {"role": "user", "content": json.dumps({"question": question, "retrieved_database_evidence": evidence}, ensure_ascii=False)},
        ],
    }
    request = Request(endpoint.rstrip("/"), data=json.dumps(body).encode(), headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(request, timeout=20) as response:
            output = json.loads(response.read().decode("utf-8"))
        answer = output["choices"][0]["message"]["content"]
        if not isinstance(answer, str) or not answer.strip():
            raise ValueError("Empty LLM response")
        return {"answer": answer.strip(), "mode": "database_grounded_llm", "model": model, "evidence": evidence, "notice": "The LLM received only records retrieved by TrafficAI database tools."}
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError, IndexError, TypeError):
        return {"answer": fallback, "mode": "database_summary", "model": None, "evidence": evidence, "notice": "LLM was unavailable; answer falls back to retrieved database records."}
