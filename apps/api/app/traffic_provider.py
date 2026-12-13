"""Thin adapters for current structured traffic-provider readings."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from typing import Any

from app.congestion import analyze_segment_observations


class TrafficProviderError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def fetch_tomtom_flow_segment(latitude: float, longitude: float) -> dict[str, Any]:
    """Fetch the current flow response for the road segment nearest one map point.

    The result is returned to the caller only; this adapter never persists provider data.
    """
    api_key = os.environ.get("TOMTOM_API_KEY")
    if not api_key:
        raise TrafficProviderError(
            "TomTom traffic is not configured. Add TOMTOM_API_KEY to apps/api/.env and restart the API.",
            503,
        )

    params = urlencode(
        {
            "key": api_key,
            "point": f"{latitude:.7f},{longitude:.7f}",
            "unit": "kmph",
            "openLr": "true",
        }
    )
    request = Request(
        f"https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/18/json?{params}",
        headers={"Accept": "application/json", "User-Agent": "ReplicityTrafficDashboard/0.1"},
    )
    try:
        with urlopen(request, timeout=15) as upstream:
            payload = json.loads(upstream.read().decode("utf-8"))
    except HTTPError as error:
        if error.code in (401, 403):
            raise TrafficProviderError("TomTom rejected the API key or this product is not enabled.", 502) from error
        if error.code == 429:
            raise TrafficProviderError("TomTom request quota or rate limit was reached.", 429) from error
        raise TrafficProviderError(f"TomTom flow request failed with HTTP {error.code}.", 502) from error
    except (URLError, TimeoutError) as error:
        raise TrafficProviderError("Could not reach the TomTom Traffic Flow API.", 502) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise TrafficProviderError("TomTom returned an invalid Flow Segment response.", 502) from error

    flow = payload.get("flowSegmentData")
    if not isinstance(flow, dict):
        detail = payload.get("error") or "TomTom did not return a covered road segment for this point."
        raise TrafficProviderError(str(detail), 404)
    try:
        current = float(flow["currentSpeed"])
        free_flow = float(flow["freeFlowSpeed"])
        current_time = float(flow["currentTravelTime"])
        free_flow_time = float(flow["freeFlowTravelTime"])
    except (KeyError, TypeError, ValueError) as error:
        raise TrafficProviderError("TomTom's response omitted required speed or travel-time fields.", 502) from error

    raw_coordinates = flow.get("coordinates", {}).get("coordinate", [])
    line_coordinates = [
        [float(point["longitude"]), float(point["latitude"])]
        for point in raw_coordinates
        if "latitude" in point and "longitude" in point
    ]
    if len(line_coordinates) >= 2:
        geometry: dict[str, Any] = {"type": "LineString", "coordinates": line_coordinates}
    else:
        geometry = {"type": "Point", "coordinates": [longitude, latitude]}

    segment_reference = flow.get("openlr") or flow.get("openLr")
    fetched_at = datetime.now(timezone.utc).isoformat()
    congestion = analyze_segment_observations(
        [
            {
                "segment_id": segment_reference,
                "current_speed_kph": current,
                "free_flow_speed_kph": free_flow,
            }
        ]
    )
    feature = {
        "type": "Feature",
        "geometry": geometry,
        "properties": {
            "segment_reference": segment_reference,
            "functional_road_class": flow.get("frc"),
            "current_speed_kph": current,
            "free_flow_speed_kph": free_flow,
            "current_travel_time_seconds": current_time,
            "free_flow_travel_time_seconds": free_flow_time,
            "confidence": float(flow["confidence"]) if flow.get("confidence") is not None else None,
            "road_closure": bool(flow.get("roadClosure", False)),
            "congestion_index": congestion["segments"][0]["congestion_index"],
            "congestion_level": congestion["segments"][0]["level"],
            "fetched_at": fetched_at,
        },
    }
    return {
        "provider": "TomTom Traffic Flow Segment Data",
        "fetched_at": fetched_at,
        "segment": feature,
        "analysis": congestion,
        "retention": "current reading only; not persisted by this endpoint",
    }
