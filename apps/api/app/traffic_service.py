"""Database-backed traffic queries and transparent historical-average predictions."""

from __future__ import annotations

import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import MonitoringLocation, TrafficSnapshot, new_id
from app.traffic_models import TrafficObservation, TrafficPrediction, TrafficRoad


REPO_ROOT = Path(__file__).resolve().parents[3]
TRAFFICAI_ROOT = REPO_ROOT / "TrafficAI"
PREDICTION_HORIZONS = (15, 30, 45, 60)


def classify_speed(current_kmh: float | None, free_flow_kmh: float | None) -> tuple[float | None, str | None]:
    if current_kmh is None or free_flow_kmh is None or free_flow_kmh <= 0:
        return None, None
    index = max(0.0, min(100.0, (1.0 - current_kmh / free_flow_kmh) * 100.0))
    level = "LOW" if index < 20 else "MODERATE" if index < 40 else "HIGH" if index < 65 else "SEVERE"
    return round(index, 1), level


def _demo_road_features() -> list[dict[str, Any]]:
    """Use locally extracted OSM roads if available; otherwise label fallback geometry synthetic."""
    output_dir = TRAFFICAI_ROOT / "geospatial" / "output"
    files = sorted(output_dir.glob("roads_*.geojson"), key=lambda path: path.stat().st_mtime, reverse=True)
    for path in files:
        try:
            features = json.loads(path.read_text(encoding="utf-8")).get("features", [])
            named: dict[str, dict[str, Any]] = {}
            for feature in features:
                props = feature.get("properties", {})
                name = str(props.get("road_name") or "").strip()
                if not name or name == "Unknown" or name in named:
                    continue
                named[name] = feature
                if len(named) >= 4:
                    break
            if named:
                return list(named.values())
        except (OSError, ValueError, TypeError):
            continue

    # Clearly synthetic fallback, only used if the local OSM extraction is absent.
    return [
        {"properties": {"road_id": "SAMPLE_ROAD_001", "road_name": "Sample North Road", "road_type": "primary", "length_m": 1_100}, "geometry": {"type": "LineString", "coordinates": [[73.77, 20.01], [73.79, 20.015]]}},
        {"properties": {"road_id": "SAMPLE_ROAD_002", "road_name": "Sample Market Road", "road_type": "secondary", "length_m": 850}, "geometry": {"type": "LineString", "coordinates": [[73.775, 19.995], [73.795, 20.0]]}},
        {"properties": {"road_id": "SAMPLE_ROAD_003", "road_name": "Sample Station Road", "road_type": "residential", "length_m": 1_350}, "geometry": {"type": "LineString", "coordinates": [[73.78, 19.98], [73.79, 20.01]]}},
        {"properties": {"road_id": "SAMPLE_ROAD_004", "road_name": "Sample River Road", "road_type": "tertiary", "length_m": 1_600}, "geometry": {"type": "LineString", "coordinates": [[73.765, 20.005], [73.8, 19.985]]}},
    ]


def seed_demo_data(db: Session) -> None:
    """Seed explicitly synthetic traffic history once so the local UI is usable offline."""
    if db.scalar(select(TrafficRoad.road_id).limit(1)):
        return
    location = db.scalar(select(MonitoringLocation).where(MonitoringLocation.name == "TrafficAI sample area"))
    if location is None:
        location = MonitoringLocation(
            name="TrafficAI sample area",
            latitude=19.9975,
            longitude=73.7898,
            selection_method="map",
            timezone_name="Asia/Kolkata",
        )
        db.add(location)
        db.flush()

    road_rows: list[TrafficRoad] = []
    for index, feature in enumerate(_demo_road_features(), start=1):
        props = feature.get("properties", {})
        geometry = feature.get("geometry") or {"type": "LineString", "coordinates": []}
        if not geometry.get("coordinates"):
            continue
        road_id = str(props.get("road_id") or f"SAMPLE_ROAD_{index:03d}")
        osm_way = props.get("osm_way_id")
        if isinstance(osm_way, list):
            osm_way = ", ".join(map(str, osm_way))
        road = TrafficRoad(
            road_id=road_id,
            location_id=location.id,
            road_name=str(props.get("road_name") or "Unknown"),
            road_type=str(props.get("road_type") or "Unknown"),
            osm_way_id=str(osm_way) if osm_way else None,
            edge_u=str(props.get("u")) if props.get("u") is not None else None,
            edge_v=str(props.get("v")) if props.get("v") is not None else None,
            edge_key=str(props.get("key")) if props.get("key") is not None else None,
            length_m=float(props.get("length_m") or 0.0),
            geometry=geometry,
            geometry_source="OpenStreetMap" if osm_way else "synthetic_demo",
        )
        db.add(road)
        road_rows.append(road)
    db.flush()
    if not road_rows:
        db.rollback()
        return

    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    # Three weeks of demo history provide three repeats of each weekday for a usable
    # time-of-week baseline. Every record is explicitly marked synthetic.
    for step in range(21 * 48):
        observed_at = now - timedelta(minutes=30 * (21 * 48 - step - 1))
        local_hour = observed_at.astimezone(ZoneInfo(location.timezone_name)).hour
        rush = local_hour in (7, 8, 9, 16, 17, 18, 19)
        evening_factor = local_hour in (17, 18, 19)
        for road_index, road in enumerate(road_rows):
            free_flow = 48.0 + (road_index % 4) * 7.0
            speed = free_flow * (0.48 if rush else 0.86) + math.sin(step / 9 + road_index) * 3.0
            if evening_factor and road_index % 2 == 0:
                speed *= 0.78
            speed = max(5.0, min(free_flow, speed))
            index, level = classify_speed(speed, free_flow)
            db.add(
                TrafficObservation(
                    road_id=road.road_id,
                    observed_at=observed_at,
                    congestion_level=level,
                    congestion_index=index,
                    traffic_speed_kmh=round(speed, 1),
                    free_flow_speed_kmh=free_flow,
                    source="synthetic_demo",
                    confidence=None,
                    simulated=True,
                    details={"notice": "Illustrative synthetic data; not a measured traffic observation."},
                )
            )
        if step % 4 == 0:
            captured_at = observed_at.replace(minute=0, second=0, microsecond=0)
            db.add(
                TrafficSnapshot(
                    id=new_id(),
                    location_id=location.id,
                    captured_at=captured_at,
                    asset_uri=f"synthetic://trafficai/{captured_at.isoformat()}",
                    source_provider="synthetic_demo",
                    status="analyzed",
                    observations=[
                        {"road_id": road.road_id, "congestion_level": level, "simulated": True}
                        for road in road_rows
                    ],
                    analysis={"kind": "sample_snapshot", "simulated": True, "notice": "No image; sample values only."},
                    model_name="synthetic-demo-generator",
                    model_version="1",
                    analyzed_at=captured_at,
                )
            )
    db.commit()


def road_as_feature(road: TrafficRoad, observation: TrafficObservation | None = None) -> dict[str, Any]:
    properties: dict[str, Any] = {
        "road_id": road.road_id,
        "road_name": road.road_name,
        "road_type": road.road_type,
        "osm_way_id": road.osm_way_id,
        "length_m": road.length_m,
        "geometry_source": road.geometry_source,
    }
    if observation:
        properties.update(
            {
                "congestion_level": observation.congestion_level,
                "congestion_index": observation.congestion_index,
                "traffic_speed_kmh": observation.traffic_speed_kmh,
                "free_flow_speed_kmh": observation.free_flow_speed_kmh,
                "source": observation.source,
                "simulated": observation.simulated,
                "observed_at": observation.observed_at.isoformat(),
            }
        )
    return {"type": "Feature", "geometry": road.geometry, "properties": properties}


def observation_as_dict(observation: TrafficObservation, road: TrafficRoad | None = None) -> dict[str, Any]:
    return {
        "observation_id": observation.observation_id,
        "road_id": observation.road_id,
        "road_name": road.road_name if road else None,
        "observed_at": observation.observed_at.isoformat(),
        "congestion_level": observation.congestion_level,
        "congestion_index": observation.congestion_index,
        "traffic_speed_kmh": observation.traffic_speed_kmh,
        "free_flow_speed_kmh": observation.free_flow_speed_kmh,
        "source": observation.source,
        "confidence": observation.confidence,
        "simulated": observation.simulated,
        "details": observation.details,
    }


def _safe_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def build_predictions(db: Session, target_at: datetime, minimum_days: int = 3) -> list[dict[str, Any]]:
    target_utc = _safe_datetime(target_at)
    roads = list(db.scalars(select(TrafficRoad).order_by(TrafficRoad.road_name)).all())
    output: list[dict[str, Any]] = []
    for horizon in PREDICTION_HORIZONS:
        target = target_utc + timedelta(minutes=horizon)
        for road in roads:
            zone_name = "Asia/Kolkata"
            if road.location_id:
                location = db.get(MonitoringLocation, road.location_id)
                if location and location.timezone_name:
                    zone_name = location.timezone_name
            zone = ZoneInfo(zone_name)
            target_local = target.astimezone(zone)
            rows = db.scalars(
                select(TrafficObservation).where(
                    TrafficObservation.road_id == road.road_id,
                    TrafficObservation.observed_at >= target_utc - timedelta(days=35),
                    TrafficObservation.observed_at <= target_utc,
                )
            ).all()
            matching: list[TrafficObservation] = []
            for row in rows:
                observed_local = _safe_datetime(row.observed_at).astimezone(zone)
                if observed_local.weekday() != target_local.weekday():
                    continue
                minute_difference = abs((observed_local.hour * 60 + observed_local.minute) - (target_local.hour * 60 + target_local.minute))
                minute_difference = min(minute_difference, 24 * 60 - minute_difference)
                if minute_difference <= 30 and row.traffic_speed_kmh is not None:
                    matching.append(row)
            days = { _safe_datetime(row.observed_at).astimezone(zone).date() for row in matching }
            eligible = len(days) >= minimum_days
            speed = round(mean(row.traffic_speed_kmh for row in matching), 1) if eligible else None
            free_flow_values = [row.free_flow_speed_kmh for row in matching if row.free_flow_speed_kmh]
            free_flow = mean(free_flow_values) if free_flow_values else None
            congestion_index, level = classify_speed(speed, free_flow)
            simulated = bool(matching) and all(row.simulated for row in matching)
            prediction = {
                "road_id": road.road_id,
                "road_name": road.road_name,
                "horizon_minutes": horizon,
                "target_at": target.isoformat(),
                "predicted_speed_kmh": speed,
                "predicted_congestion": level,
                "congestion_index": congestion_index,
                "evidence_days": len(days),
                "status": "ready" if eligible else "insufficient_history",
                "source": "synthetic_demo" if simulated else "historical_average",
                "simulated": simulated,
                "confidence": None,
                "model_version": "same-weekday-time-average-v1",
                "notice": "Synthetic sample-based estimate; not a measured forecast." if simulated else "Historical average baseline; confidence not calibrated.",
            }
            if eligible:
                record = db.scalar(
                    select(TrafficPrediction).where(
                        TrafficPrediction.road_id == road.road_id,
                        TrafficPrediction.target_at == target,
                        TrafficPrediction.horizon_minutes == horizon,
                        TrafficPrediction.model_version == prediction["model_version"],
                    )
                )
                if record is None:
                    db.add(
                        TrafficPrediction(
                            road_id=road.road_id,
                            target_at=target,
                            horizon_minutes=horizon,
                            predicted_congestion=level,
                            predicted_speed_kmh=speed,
                            confidence=None,
                            source=prediction["source"],
                            model_version=prediction["model_version"],
                            evidence_count=len(days),
                        )
                    )
            output.append(prediction)
    db.commit()
    return output
