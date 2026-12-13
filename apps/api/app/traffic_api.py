"""Public local-prototype TrafficAI API: roads, observations, history, uploads and forecasts."""

from __future__ import annotations

import importlib
import json
import sys
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from statistics import mean
from typing import Annotated, Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import MonitoringLocation, TrafficSnapshot, now_utc
from app.traffic_models import TrafficObservation, TrafficRoad
from app.traffic_assistant import answer_database_question
from app.traffic_service import (
    TRAFFICAI_ROOT,
    build_predictions,
    observation_as_dict,
    road_as_feature,
)

router = APIRouter(prefix="/api")
Db = Annotated[Session, Depends(get_db)]
SNAPSHOT_DIR = TRAFFICAI_ROOT / "data" / "snapshots"
MAX_IMAGE_BYTES = 15 * 1024 * 1024


def _parse_local_day(day: date, zone_name: str) -> tuple[datetime, datetime]:
    zone = ZoneInfo(zone_name)
    start = datetime.combine(day, time.min, zone).astimezone(timezone.utc)
    end = datetime.combine(day + timedelta(days=1), time.min, zone).astimezone(timezone.utc)
    return start, end


def _latest_for_roads(db: Session, roads: list[TrafficRoad]) -> dict[str, TrafficObservation]:
    latest: dict[str, TrafficObservation] = {}
    for road in roads:
        observation = db.scalar(
            select(TrafficObservation)
            .where(TrafficObservation.road_id == road.road_id)
            .order_by(TrafficObservation.observed_at.desc())
            .limit(1)
        )
        if observation:
            latest[road.road_id] = observation
    return latest


@router.get("/roads")
def list_traffic_roads(db: Db, location_id: str | None = None):
    query = select(TrafficRoad).order_by(TrafficRoad.road_name).limit(5_000)
    if location_id:
        query = query.where(TrafficRoad.location_id == location_id)
    roads = list(db.scalars(query).all())
    latest = _latest_for_roads(db, roads)
    return {
        "type": "FeatureCollection",
        "features": [road_as_feature(road, latest.get(road.road_id)) for road in roads],
        "count": len(roads),
        "source_notice": "Road geometry is from OpenStreetMap; traffic fields are separate timestamped observations.",
    }


@router.get("/traffic/current")
def current_traffic(db: Db, road_id: str | None = None, limit: int = Query(default=500, ge=1, le=2_000)):
    roads = list(db.scalars(select(TrafficRoad).order_by(TrafficRoad.road_name)).all())
    if road_id:
        roads = [road for road in roads if road.road_id == road_id]
    latest = _latest_for_roads(db, roads[:limit])
    return {
        "observations": [observation_as_dict(latest[road.road_id], road) for road in roads if road.road_id in latest],
        "count": len(latest),
        "notice": "Latest stored readings only. Synthetic demo values are labeled simulated; no live feed is implied.",
    }


@router.get("/traffic/history")
def traffic_history(
    db: Db,
    road_id: str | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    limit: int = Query(default=2_000, ge=1, le=10_000),
):
    end_utc = end.astimezone(timezone.utc) if end and end.tzinfo else (end.replace(tzinfo=timezone.utc) if end else now_utc())
    start_utc = start.astimezone(timezone.utc) if start and start.tzinfo else (start.replace(tzinfo=timezone.utc) if start else end_utc - timedelta(days=1))
    if end_utc <= start_utc:
        raise HTTPException(status_code=422, detail="end must be later than start")
    query = select(TrafficObservation).where(
        TrafficObservation.observed_at >= start_utc,
        TrafficObservation.observed_at <= end_utc,
    )
    if road_id:
        query = query.where(TrafficObservation.road_id == road_id)
    rows = list(db.scalars(query.order_by(TrafficObservation.observed_at).limit(limit)).all())
    roads = {road.road_id: road for road in db.scalars(select(TrafficRoad)).all()}
    return {
        "observations": [observation_as_dict(row, roads.get(row.road_id)) for row in rows],
        "count": len(rows),
        "start": start_utc.isoformat(),
        "end": end_utc.isoformat(),
    }


@router.get("/traffic/congested")
def congested_roads(db: Db, limit: int = Query(default=10, ge=1, le=100), minimum_index: float = Query(default=0, ge=0, le=100)):
    roads = list(db.scalars(select(TrafficRoad).order_by(TrafficRoad.road_name)).all())
    latest = _latest_for_roads(db, roads)
    rows = [
        observation_as_dict(latest[road.road_id], road)
        for road in roads
        if road.road_id in latest
        and latest[road.road_id].congestion_index is not None
        and latest[road.road_id].congestion_index >= minimum_index
    ]
    rows.sort(key=lambda item: item["congestion_index"], reverse=True)
    return {"roads": rows[:limit], "count": min(len(rows), limit)}


@router.get("/traffic/compare")
def compare_traffic_days(db: Db, date_a: date, date_b: date, road_id: str | None = None):
    roads = list(db.scalars(select(TrafficRoad)).all())
    road_map = {road.road_id: road for road in roads}
    if road_id and road_id not in road_map:
        raise HTTPException(status_code=404, detail="Road not found")
    location = db.get(MonitoringLocation, road_map[road_id].location_id) if road_id and road_map[road_id].location_id else None
    zone_name = location.timezone_name if location else "Asia/Kolkata"
    groups: dict[str, dict[str, list[float]]] = {"a": {}, "b": {}}
    simulation_flags: dict[str, dict[str, list[bool]]] = {"a": {}, "b": {}}
    for label, day in (("a", date_a), ("b", date_b)):
        start, end = _parse_local_day(day, zone_name)
        query = select(TrafficObservation).where(
            TrafficObservation.observed_at >= start,
            TrafficObservation.observed_at < end,
            TrafficObservation.congestion_index.is_not(None),
        )
        if road_id:
            query = query.where(TrafficObservation.road_id == road_id)
        for row in db.scalars(query).all():
            groups[label].setdefault(row.road_id or "unmatched", []).append(row.congestion_index)
            simulation_flags[label].setdefault(row.road_id or "unmatched", []).append(row.simulated)
    rows = []
    for current_road_id in set(groups["a"]) | set(groups["b"]):
        road = road_map.get(current_road_id)
        a_values, b_values = groups["a"].get(current_road_id, []), groups["b"].get(current_road_id, [])
        rows.append(
            {
                "road_id": current_road_id,
                "road_name": road.road_name if road else "Unmatched image observation",
                "date_a": date_a.isoformat(),
                "date_a_average_congestion_index": round(mean(a_values), 1) if a_values else None,
                "date_a_observations": len(a_values),
                "date_b": date_b.isoformat(),
                "date_b_average_congestion_index": round(mean(b_values), 1) if b_values else None,
                "date_b_observations": len(b_values),
                "difference_b_minus_a": round(mean(b_values) - mean(a_values), 1) if a_values and b_values else None,
                "simulated": all(simulation_flags[label].get(current_road_id, []) for label in ("a", "b") if groups[label].get(current_road_id)),
            }
        )
    return {"comparison": rows, "timezone": zone_name, "notice": "Daily means use stored observations only; missing dates are returned as null."}


@router.get("/snapshots")
def list_traffic_snapshots(
    db: Db,
    location_id: str | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    limit: int = Query(default=200, ge=1, le=1_000),
):
    query = select(TrafficSnapshot)
    if location_id:
        query = query.where(TrafficSnapshot.location_id == location_id)
    if start:
        query = query.where(TrafficSnapshot.captured_at >= start)
    if end:
        query = query.where(TrafficSnapshot.captured_at <= end)
    rows = db.scalars(query.order_by(TrafficSnapshot.captured_at).limit(limit)).all()
    return {
        "snapshots": [
            {
                "snapshot_id": row.id,
                "location_id": row.location_id,
                "captured_at": row.captured_at.isoformat(),
                "source": row.source_provider,
                "simulated": row.source_provider == "synthetic_demo",
                "status": row.status,
                "analysis": row.analysis,
                "observations": row.observations,
                "has_image": bool(row.asset_uri and not row.asset_uri.startswith("synthetic://")),
                "image_url": f"/api/snapshots/{row.id}/image" if row.asset_uri and not row.asset_uri.startswith("synthetic://") else None,
            }
            for row in rows
        ],
        "count": len(rows),
    }


@router.get("/snapshots/{snapshot_id}/image")
def snapshot_image(snapshot_id: str, db: Db):
    snapshot = db.get(TrafficSnapshot, snapshot_id)
    if snapshot is None or not snapshot.asset_uri or snapshot.asset_uri.startswith("synthetic://"):
        raise HTTPException(status_code=404, detail="Snapshot image is not available")
    snapshot_root = SNAPSHOT_DIR.resolve()
    image_path = Path(snapshot.asset_uri).resolve()
    if not image_path.is_relative_to(snapshot_root) or not image_path.is_file():
        raise HTTPException(status_code=404, detail="Snapshot image file not found")
    return FileResponse(image_path)


@router.get("/predictions")
def traffic_predictions(db: Db, at: datetime | None = None, minimum_days: int = Query(default=3, ge=1, le=30)):
    rows = build_predictions(db, at or now_utc(), minimum_days=minimum_days)
    return {
        "predictions": rows,
        "count": len(rows),
        "horizons_minutes": [15, 30, 45, 60],
        "notice": "Historical-average baseline only. Predictions show insufficient_history until repeated observations exist; sample values remain marked synthetic.",
    }


class ExtractRoadsInput(BaseModel):
    location: str = Field(min_length=2, max_length=300)
    distance_m: int = Field(default=2_000, ge=100, le=20_000)


@router.post("/roads/extract")
def extract_roads(body: ExtractRoadsInput, db: Db):
    traffic_root = TRAFFICAI_ROOT.resolve()
    if str(traffic_root) not in sys.path:
        sys.path.insert(0, str(traffic_root))
    try:
        module = importlib.import_module("geospatial.road_network")
        extractor = module.RoadNetworkExtractor(body.location, body.distance_m)
        result = extractor.run()
    except ImportError as error:
        raise HTTPException(status_code=503, detail="Install TrafficAI GIS dependencies with `python -m pip install -r TrafficAI/requirements-geo.txt`.") from error
    except Exception as error:
        raise HTTPException(status_code=502, detail=f"Road extraction failed: {error}") from error

    location = db.scalar(select(MonitoringLocation).where(MonitoringLocation.name == body.location))
    if location is None:
        location = MonitoringLocation(
            name=body.location,
            latitude=float(result["center_latitude"]),
            longitude=float(result["center_longitude"]),
            selection_method="map",
            timezone_name="UTC",
        )
        db.add(location)
        db.flush()

    geojson_path = module.OUTPUT_DIR / result["outputs"]["roads_geojson"]
    payload = json.loads(geojson_path.read_text(encoding="utf-8"))
    added = 0
    for feature in payload.get("features", []):
        props = feature.get("properties", {})
        base_id = str(props.get("road_id") or f"ROAD_{added + 1:05d}")
        road_id = f"{location.id[:8]}_{base_id}"
        road = db.get(TrafficRoad, road_id)
        if road is None:
            road = TrafficRoad(road_id=road_id, location_id=location.id, geometry=feature.get("geometry") or {})
            db.add(road)
            added += 1
        road.road_name = str(props.get("road_name") or "Unknown")
        road.road_type = str(props.get("road_type") or "Unknown")
        road.osm_way_id = str(props.get("osm_way_id")) if props.get("osm_way_id") else None
        road.edge_u = str(props.get("u")) if props.get("u") is not None else None
        road.edge_v = str(props.get("v")) if props.get("v") is not None else None
        road.edge_key = str(props.get("key")) if props.get("key") is not None else None
        road.length_m = float(props.get("length_m") or 0)
        road.geometry = feature.get("geometry") or {}
        road.geometry_source = "OpenStreetMap"
    db.commit()
    return {"location_id": location.id, "location": location.name, "roads_added": added, "road_count": len(payload.get("features", [])), "outputs": result["outputs"], "attribution": result["attribution"]}


@router.post("/upload/image")
async def upload_traffic_image(
    db: Db,
    file: UploadFile = File(...),
    location_id: str | None = Form(default=None),
    location_name: str | None = Form(default=None),
    latitude: float | None = Form(default=None),
    longitude: float | None = Form(default=None),
    captured_at: datetime | None = Form(default=None),
):
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(status_code=415, detail="Upload a PNG, JPG, JPEG, or WEBP image.")
    content = await file.read(MAX_IMAGE_BYTES + 1)
    if not content or len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be nonempty and no larger than 15 MB.")
    if not location_id:
        if latitude is None or longitude is None or not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise HTTPException(status_code=422, detail="Select a location or provide valid latitude and longitude.")
        location = MonitoringLocation(
            name=(location_name or "Uploaded image location")[:200],
            latitude=latitude,
            longitude=longitude,
            selection_method="map",
            timezone_name="UTC",
        )
        db.add(location)
        db.flush()
        location_id = location.id
    else:
        location = db.get(MonitoringLocation, location_id)
        if location is None or not location.is_active:
            raise HTTPException(status_code=404, detail="Selected monitoring location not found.")

    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid4().hex}{suffix}"
    target = SNAPSHOT_DIR / filename
    target.write_bytes(content)
    image_time = captured_at or now_utc()
    if image_time.tzinfo is None:
        image_time = image_time.replace(tzinfo=timezone.utc)
    image_time = image_time.astimezone(timezone.utc)
    snapshot = TrafficSnapshot(
        location_id=location_id,
        captured_at=image_time,
        asset_uri=str(target.resolve()),
        source_provider="user_uploaded_image",
        status="uploaded",
        observations=[],
        analysis={"status": "pending", "source_notice": "User-provided image; no traffic truth is inferred until analyzed."},
    )
    db.add(snapshot)
    db.commit()
    db.refresh(snapshot)
    return {"snapshot_id": snapshot.id, "location_id": location_id, "captured_at": image_time.isoformat(), "status": snapshot.status, "image_url": f"/api/snapshots/{snapshot.id}/image", "next_step": "POST /api/traffic/analyze with this snapshot_id"}


class AnalyzeSnapshotInput(BaseModel):
    snapshot_id: str
    roi_xywh: list[int] | None = Field(default=None, min_length=4, max_length=4)
    map_bounds_north_south_east_west: list[float] | None = Field(default=None, min_length=4, max_length=4)
    max_snap_distance_m: float = Field(default=40, gt=0, le=500)


class AssistantChatInput(BaseModel):
    message: str = Field(min_length=1, max_length=1_000)


@router.post("/traffic/analyze")
def analyze_traffic_image(body: AnalyzeSnapshotInput, db: Db):
    snapshot = db.get(TrafficSnapshot, body.snapshot_id)
    if snapshot is None:
        raise HTTPException(status_code=404, detail="Snapshot not found")
    if not snapshot.asset_uri or snapshot.asset_uri.startswith("synthetic://"):
        raise HTTPException(status_code=422, detail="This sample snapshot has no image to analyze.")
    image_path = Path(snapshot.asset_uri).resolve()
    if not image_path.is_relative_to(SNAPSHOT_DIR.resolve()) or not image_path.is_file():
        raise HTTPException(status_code=404, detail="Uploaded image file is unavailable")

    traffic_root = TRAFFICAI_ROOT.resolve()
    if str(traffic_root) not in sys.path:
        sys.path.insert(0, str(traffic_root))
    try:
        detector_module = importlib.import_module("vision.road_detector")
        detector = detector_module.RoadSegmentDetector(image_path, tuple(body.roi_xywh) if body.roi_xywh else None)
        components = detector.detect()
    except ImportError as error:
        raise HTTPException(status_code=503, detail="Install vision dependencies with `python -m pip install -e apps/api[vision]`.") from error
    except (ValueError, OSError) as error:
        raise HTTPException(status_code=422, detail=f"Image analysis failed: {error}") from error

    if body.map_bounds_north_south_east_west:
        if len(body.map_bounds_north_south_east_west) != 4:
            raise HTTPException(status_code=422, detail="Provide four map bounds: north, south, east, west.")
        try:
            mapper_module = importlib.import_module("vision.road_mapper")
            components = mapper_module.map_components_to_osm(
                components,
                detector.roi,
                tuple(body.map_bounds_north_south_east_west),
                body.max_snap_distance_m,
            )
        except (ValueError, RuntimeError) as error:
            raise HTTPException(status_code=422, detail=f"Geospatial matching failed: {error}") from error
        except Exception as error:
            raise HTTPException(status_code=502, detail=f"OpenStreetMap matching failed: {error}") from error

    roads = list(db.scalars(select(TrafficRoad).where(TrafficRoad.location_id == snapshot.location_id)).all())
    road_by_osm = {road.osm_way_id: road for road in roads if road.osm_way_id}
    observations: list[dict[str, Any]] = []
    for component in components:
        match = component.get("osm_match") or {}
        way_id = match.get("osm_way_id")
        way_key = ", ".join(map(str, way_id)) if isinstance(way_id, list) else str(way_id) if way_id is not None else None
        road = road_by_osm.get(way_key) if match.get("status") == "matched" and way_key else None
        record = TrafficObservation(
            road_id=road.road_id if road else None,
            observed_at=snapshot.captured_at,
            congestion_level=component["class"],
            congestion_index=None,
            traffic_speed_kmh=None,
            free_flow_speed_kmh=None,
            source="image_color_heuristic",
            confidence=None,
            simulated=False,
            snapshot_id=snapshot.id,
            details={
                "component_id": component["id"],
                "area_pixels": component["area"],
                "bbox_xywh": [component["x"], component["y"], component["width"], component["height"]],
                "osm_match": match or None,
                "assignment_status": "candidate_road_association" if road else "unmatched",
                "notice": "Pixel colors are not calibrated traffic measurements; no speed or confidence was inferred.",
            },
        )
        db.add(record)
        observations.append({**component, "road_id": road.road_id if road else None, "road_name": road.road_name if road else None, "assignment_status": "candidate_road_association" if road else "unmatched"})

    analysis = {
        "status": "analyzed",
        "mode": "opencv_connected_color_components",
        "component_count": len(components),
        "matched_candidate_count": sum(item["road_id"] is not None for item in observations),
        "unmatched_component_count": sum(item["road_id"] is None for item in observations),
        "roi_xywh": list(detector.roi),
        "map_georeferencing_supplied": body.map_bounds_north_south_east_west is not None,
        "confidence": None,
        "notice": "Candidate color regions only. A nearest-road association does not verify that congestion is present on that road.",
    }
    snapshot.status = "analyzed"
    snapshot.observations = observations
    snapshot.analysis = analysis
    snapshot.model_name = "opencv-color-components"
    snapshot.model_version = "1"
    snapshot.analyzed_at = now_utc()
    db.commit()
    return {"snapshot_id": snapshot.id, "analysis": analysis, "observations": observations}


@router.post("/assistant/chat")
def traffic_assistant_chat(body: AssistantChatInput, db: Db):
    return answer_database_question(body.message.strip(), db)
