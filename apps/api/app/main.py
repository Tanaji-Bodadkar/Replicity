from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
import secrets
import threading
import time
from typing import Annotated, Literal
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import desc, inspect, select
from sqlalchemy.orm import Session

from app.db import Base, SessionLocal, engine, get_db
from app.congestion import analyze_segment_observations
from app.historical import estimate_historical_profile
from app.hybrid_forecast import calibrated_benchmark_forecast, estimate_route_time
from app.assistant import answer_traffic_question
from app.geospatial import (
    match_sensor_collection_to_roads,
    route_candidates,
    sensor_collection,
    snap_location_to_road,
)
from app.models import AuditEvent, Invitation, Membership, MonitoringLocation, OrgRole, Organization, Project, TrafficSnapshot, User, now_utc
from app.security import create_access_token, hash_password, read_access_token, verify_password
from app.traffic_provider import TrafficProviderError, fetch_tomtom_flow_segment
from app.traffic_api import router as trafficai_router
from app.traffic_models import TrafficObservation, TrafficPrediction, TrafficRoad
from app.traffic_service import seed_demo_data

oauth2 = OAuth2PasswordBearer(tokenUrl="/auth/login")
Db = Annotated[Session, Depends(get_db)]


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    with engine.begin() as connection:
        for table, column, column_type in (
            ("monitoring_locations", "boundary_geojson", "JSON"),
            ("traffic_snapshots", "observations", "JSON"),
        ):
            existing = {item["name"] for item in inspect(connection).get_columns(table)}
            if column not in existing:
                connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {column} {column_type}")
    with SessionLocal() as session:
        seed_demo_data(session)
    yield


app = FastAPI(title="Transportation Network Intelligence API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
app.include_router(trafficai_router)


@app.get("/network/sensors/{dataset}")
def get_benchmark_sensor_points(dataset: str):
    """Return published benchmark sensor coordinates as GeoJSON points."""
    try:
        return sensor_collection(dataset)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except FileNotFoundError as error:
        raise HTTPException(status_code=404, detail="Benchmark sensor geometry has not been prepared.") from error


@app.get("/network/sensors/{dataset}/road-matches")
def get_benchmark_sensor_road_matches(dataset: str):
    """Match one benchmark's sensor points to the nearest OSM road edges."""
    try:
        return match_sensor_collection_to_roads(dataset)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="Install the optional geospatial dependencies with `pip install -e .[geo]`.",
        ) from error
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail="Could not match the sensor points to OSM roads. Check Overpass availability.",
        ) from error


@app.get("/network/route-candidates")
def get_route_candidates(
    origin_lat: float = Query(ge=-90, le=90),
    origin_lon: float = Query(ge=-180, le=180),
    destination_lat: float = Query(ge=-90, le=90),
    destination_lon: float = Query(ge=-180, le=180),
    alternatives: int = Query(default=3, ge=1, le=3),
):
    """Generate distance-shortest routes on OSM roads; traffic time is added later."""
    try:
        return route_candidates(
            origin_lat, origin_lon, destination_lat, destination_lon, alternatives
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="Install the optional geospatial dependencies with `pip install -e .[geo]`.",
        ) from error
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail="Could not retrieve an OSM road graph or calculate routes.",
        ) from error


@app.get("/network/snap-location")
def snap_gps_location_to_road(
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
):
    """Match a GPS/map point to the nearest mapped driveable edge."""
    try:
        return snap_location_to_road(lat, lon)
    except ImportError as error:
        raise HTTPException(
            status_code=503,
            detail="Install the optional geospatial dependencies with `pip install -e .[geo]`.",
        ) from error
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail="Could not match this point to an OSM road. Check the network connection and location.",
        ) from error

_geocode_cache: dict[tuple[float, float], str] = {}
_place_search_cache: dict[str, dict[str, float | str]] = {}
_geocode_lock = threading.Lock()
_last_geocode_request = 0.0


@app.get("/traffic/provider-status")
def traffic_provider_status():
    return {"provider": "tomtom", "configured": bool(os.environ.get("TOMTOM_API_KEY"))}


@app.get("/traffic/flow-segment")
def get_live_flow_segment(
    response: Response,
    lat: float = Query(ge=-90, le=90),
    lon: float = Query(ge=-180, le=180),
):
    """Get current speeds for the TomTom road segment nearest the selected point; do not save it."""
    try:
        result = fetch_tomtom_flow_segment(lat, lon)
        response.headers["Cache-Control"] = "no-store"
        return result
    except TrafficProviderError as error:
        raise HTTPException(status_code=error.status_code, detail=str(error)) from error


class RouteSegmentForecastInput(BaseModel):
    segment_id: str | None = Field(default=None, max_length=200)
    length_m: float = Field(gt=0, le=1_000_000)
    forecast_speed_kmh: float | None = Field(default=None, ge=0, le=200)
    road_closed: bool = False


class RouteTravelTimeInput(BaseModel):
    segments: list[RouteSegmentForecastInput] = Field(min_length=1, max_length=2_000)


class HybridSpeedInput(BaseModel):
    dataset: str = Field(pattern="^(METR-LA|PEMS-BAY|METR_LA|PEMS_BAY)$")
    horizon_minutes: Literal[15, 30, 60]
    historical_speed_at_origin_kmh: float = Field(ge=0, le=200)
    historical_speed_at_target_kmh: float = Field(ge=0, le=200)
    observed_speed_at_origin_kmh: float = Field(ge=0, le=200)


class AssistantLiveEvidence(BaseModel):
    current_speed_kmh: float | None = Field(default=None, ge=0, le=200)
    free_flow_speed_kmh: float | None = Field(default=None, ge=0, le=200)
    congestion_index: float | None = Field(default=None, ge=0, le=100)
    congestion_level: str | None = Field(default=None, max_length=40)
    confidence: float | None = Field(default=None, ge=0, le=1)
    road_closure: bool = False
    fetched_at: datetime | None = None


class AssistantRouteEvidence(BaseModel):
    route_id: int = Field(ge=1, le=3)
    distance_km: float = Field(ge=0, le=10_000)
    segment_count: int = Field(ge=0, le=20_000)


class TrafficAssistantInput(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    live_reading: AssistantLiveEvidence | None = None
    routes: list[AssistantRouteEvidence] = Field(default_factory=list, max_length=3)


@app.post("/forecast/route-time")
def get_route_travel_time(body: RouteTravelTimeInput):
    """Estimate route time from supplied link forecasts and report length coverage."""
    try:
        return estimate_route_time([segment.model_dump() for segment in body.segments])
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/forecast/benchmark-hybrid-speed")
def get_benchmark_hybrid_speed(body: HybridSpeedInput):
    """Apply validation-calibrated historical/live blend; benchmark-only scope."""
    try:
        return calibrated_benchmark_forecast(
            body.dataset,
            body.horizon_minutes,
            body.historical_speed_at_origin_kmh,
            body.historical_speed_at_target_kmh,
            body.observed_speed_at_origin_kmh,
        )
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@app.post("/assistant/ask")
def ask_traffic_assistant(body: TrafficAssistantInput):
    """Explain only the current dashboard's structured evidence; never forecast numbers."""
    context = {
        "live_reading": body.live_reading.model_dump(mode="json", exclude_none=True) if body.live_reading else None,
        "routes": [route.model_dump() for route in body.routes],
    }
    return answer_traffic_question(body.question.strip(), context)


@app.get("/locations/reverse-geocode")
def reverse_geocode_location(lat: float = Query(ge=-90, le=90), lon: float = Query(ge=-180, le=180)):
    """Resolve a selected map point to a nearby OSM place name."""
    global _last_geocode_request
    cache_key = (round(lat, 5), round(lon, 5))
    if cache_key in _geocode_cache:
        return {"name": _geocode_cache[cache_key], "source": "OpenStreetMap Nominatim"}

    # Nominatim's public endpoint asks applications to stay at or below one request per second.
    with _geocode_lock:
        if cache_key in _geocode_cache:
            return {"name": _geocode_cache[cache_key], "source": "OpenStreetMap Nominatim"}
        delay = 1.1 - (time.monotonic() - _last_geocode_request)
        if delay > 0:
            time.sleep(delay)
        params = urlencode({"format": "jsonv2", "lat": lat, "lon": lon, "zoom": 16, "addressdetails": 1})
        request = Request(
            f"https://nominatim.openstreetmap.org/reverse?{params}",
            headers={"User-Agent": "TransportationNetworkIntelligence/0.1 (local dashboard)", "Accept": "application/json"},
        )
        try:
            with urlopen(request, timeout=10) as upstream:
                payload = json.loads(upstream.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, ValueError) as error:
            raise HTTPException(status_code=502, detail="Could not resolve a place name for this point.") from error
        finally:
            _last_geocode_request = time.monotonic()

        address = payload.get("address", {})
        parts: list[str] = []
        for keys in (("road", "pedestrian", "footway"), ("neighbourhood", "suburb", "quarter"), ("city", "town", "village", "municipality", "county"), ("state",)):
            value = next((address.get(key) for key in keys if address.get(key)), None)
            if value and value not in parts:
                parts.append(value)
        label = ", ".join(parts[:3]) or payload.get("name") or payload.get("display_name", "").split(", ")[0]
        if not label:
            label = f"Location {lat:.4f}, {lon:.4f}"
        _geocode_cache[cache_key] = label
        return {"name": label, "source": "OpenStreetMap Nominatim"}


@app.get("/locations/search")
def search_place(q: str = Query(min_length=2, max_length=200)):
    """Search for one place after an explicit user submit (no autocomplete)."""
    global _last_geocode_request
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(status_code=422, detail="Enter at least two characters to search.")
    cache_key = query.casefold()
    if cache_key in _place_search_cache:
        return _place_search_cache[cache_key]

    with _geocode_lock:
        if cache_key in _place_search_cache:
            return _place_search_cache[cache_key]
        delay = 1.1 - (time.monotonic() - _last_geocode_request)
        if delay > 0:
            time.sleep(delay)
        params = urlencode({"format": "jsonv2", "q": query, "limit": 1, "addressdetails": 1})
        request = Request(
            f"https://nominatim.openstreetmap.org/search?{params}",
            headers={"User-Agent": "TransportationNetworkIntelligence/0.1 (local dashboard)", "Accept": "application/json"},
        )
        try:
            with urlopen(request, timeout=10) as upstream:
                results = json.loads(upstream.read().decode("utf-8"))
        except (HTTPError, URLError, TimeoutError, ValueError) as error:
            raise HTTPException(status_code=502, detail="Could not search for that place right now.") from error
        finally:
            _last_geocode_request = time.monotonic()

        if not results:
            raise HTTPException(status_code=404, detail="No matching place was found.")
        result = results[0]
        address = result.get("address", {})
        parts: list[str] = []
        for keys in (("road", "pedestrian", "footway"), ("neighbourhood", "suburb", "quarter"), ("city", "town", "village", "municipality", "county"), ("state",)):
            value = next((address.get(key) for key in keys if address.get(key)), None)
            if value and value not in parts:
                parts.append(value)
        label = ", ".join(parts[:3]) or result.get("name") or result.get("display_name", query)
        found: dict[str, float | str] = {
            "name": label,
            "latitude": float(result["lat"]),
            "longitude": float(result["lon"]),
            "source": "OpenStreetMap Nominatim",
        }
        _place_search_cache[cache_key] = found
        return found


@app.get("/traffic/tiles/flow/{z}/{x}/{y}")
def tomtom_flow_tile(z: int, x: int, y: int):
    """Proxy current TomTom flow tiles so the API key stays on the server."""
    api_key = os.environ.get("TOMTOM_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="TomTom traffic is not configured. Set TOMTOM_API_KEY in apps/api/.env.")
    if not (0 <= z <= 22 and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(status_code=404, detail="Invalid tile coordinates.")
    url = f"https://api.tomtom.com/maps/orbis/traffic/flow/raster/tile/{z}/{x}/{y}?apiVersion=2&style=dark&tileSize=256"
    request = Request(url, headers={"TomTom-Api-Key": api_key, "Accept": "image/png"})
    try:
        with urlopen(request, timeout=15) as upstream:
            return Response(content=upstream.read(), media_type="image/png", headers={"Cache-Control": "no-store"})
    except HTTPError as error:
        if error.code in (403, 429):
            raise HTTPException(status_code=502, detail=f"TomTom traffic request failed ({error.code}). Check the API key and usage quota.") from error
        raise HTTPException(status_code=502, detail="TomTom traffic service returned an error.") from error
    except (URLError, TimeoutError) as error:
        raise HTTPException(status_code=502, detail="Could not reach TomTom traffic service.") from error


class LoginInput(BaseModel):
    email: str
    password: str


class OrganizationInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class MemberInviteInput(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    role: OrgRole


class AcceptInviteInput(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=12, max_length=256)


class MemberRoleInput(BaseModel):
    role: OrgRole


class ProjectInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    study_area_name: str | None = Field(default=None, max_length=200)
    study_area_geojson: dict | None = None


class ProjectOutput(ProjectInput):
    model_config = ConfigDict(from_attributes=True)
    id: str
    org_id: str


class MonitoringLocationInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    boundary_geojson: dict | None = None
    selection_method: str = Field(default="map", pattern="^(map|device)$")
    timezone_name: str = Field(default="UTC", min_length=1, max_length=64)


class MonitoringLocationOutput(MonitoringLocationInput):
    model_config = ConfigDict(from_attributes=True)
    id: str
    is_active: bool
    created_at: datetime


class SnapshotInput(BaseModel):
    captured_at: datetime
    asset_uri: str | None = Field(default=None, max_length=2000)
    source_provider: str = Field(min_length=1, max_length=100)
    observations: list[dict] | None = None
    analysis: dict | None = None

    @model_validator(mode="after")
    def require_snapshot_data(self):
        if self.asset_uri is None and self.observations is None:
            raise ValueError("Provide an asset_uri or structured observations")
        return self

    @field_validator("captured_at")
    @classmethod
    def require_timezone(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone offset")
        return value.astimezone(timezone.utc)


class SnapshotOutput(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    location_id: str
    captured_at: datetime
    asset_uri: str | None
    source_provider: str
    status: str
    observations: list[dict] | None
    analysis: dict | None
    model_name: str | None
    model_version: str | None
    analyzed_at: datetime | None


def current_user(db: Db, token: Annotated[str, Depends(oauth2)]) -> User:
    user_id = read_access_token(token)
    user = db.get(User, user_id) if user_id else None
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def selected_org(db: Db, user: CurrentUser, org_id: str) -> tuple[Organization, Membership | None]:
    if user.is_platform_admin:
        org = db.get(Organization, org_id)
        if org is None:
            raise HTTPException(status_code=404, detail="Organization not found")
        return org, None
    membership = db.scalar(select(Membership).where(Membership.org_id == org_id, Membership.user_id == user.id))
    if membership is None:
        raise HTTPException(status_code=404, detail="Organization not found")
    return db.get(Organization, org_id), membership


def audit(db: Session, user: User, org_id: str | None, action: str, resource: str, resource_id: str | None, details: dict | None = None) -> None:
    db.add(AuditEvent(org_id=org_id, actor_user_id=user.id, action=action, resource_type=resource, resource_id=resource_id, details=details or {}))


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/locations", response_model=list[MonitoringLocationOutput])
def list_monitoring_locations(db: Db) -> list[MonitoringLocation]:
    return list(db.scalars(select(MonitoringLocation).where(MonitoringLocation.is_active.is_(True)).order_by(MonitoringLocation.name)).all())


@app.post("/locations", response_model=MonitoringLocationOutput, status_code=201)
def create_monitoring_location(body: MonitoringLocationInput, db: Db) -> MonitoringLocation:
    location = MonitoringLocation(
        name=body.name.strip(),
        latitude=body.latitude,
        longitude=body.longitude,
        boundary_geojson=body.boundary_geojson,
        selection_method=body.selection_method,
        timezone_name=body.timezone_name,
    )
    db.add(location)
    db.commit()
    db.refresh(location)
    return location


@app.get("/locations/{location_id}/snapshots", response_model=list[SnapshotOutput])
def list_snapshots(
    location_id: str,
    db: Db,
    start: datetime = Query(),
    end: datetime = Query(),
) -> list[TrafficSnapshot]:
    location = db.get(MonitoringLocation, location_id)
    if location is None or not location.is_active:
        raise HTTPException(status_code=404, detail="Monitoring location not found")
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(status_code=422, detail="start and end must include timezone offsets")
    start_utc, end_utc = start.astimezone(timezone.utc), end.astimezone(timezone.utc)
    if end_utc <= start_utc:
        raise HTTPException(status_code=422, detail="end must be later than start")
    return list(db.scalars(
        select(TrafficSnapshot)
        .where(TrafficSnapshot.location_id == location_id, TrafficSnapshot.captured_at >= start_utc, TrafficSnapshot.captured_at < end_utc)
        .order_by(TrafficSnapshot.captured_at)
    ).all())


@app.post("/locations/{location_id}/snapshots", response_model=SnapshotOutput, status_code=201)
def record_snapshot(location_id: str, body: SnapshotInput, db: Db) -> TrafficSnapshot:
    location = db.get(MonitoringLocation, location_id)
    if location is None or not location.is_active:
        raise HTTPException(status_code=404, detail="Monitoring location not found")
    analysis = body.analysis
    if analysis is None and body.observations is not None:
        analysis = analyze_segment_observations(body.observations)
    analysis_status = analysis.get("status") if analysis else "captured"
    snapshot = TrafficSnapshot(
        location_id=location_id,
        captured_at=body.captured_at,
        asset_uri=body.asset_uri or "structured://traffic-observation",
        source_provider=body.source_provider.strip(),
        observations=body.observations,
        analysis=analysis,
        status=analysis_status,
        model_name="speed-ratio-baseline" if analysis else None,
        model_version="v1" if analysis else None,
        analyzed_at=now_utc() if analysis else None,
    )
    db.add(snapshot)
    db.commit()
    db.refresh(snapshot)
    return snapshot


@app.get("/locations/{location_id}/historical-profile")
def historical_profile(
    location_id: str,
    db: Db,
    at: datetime = Query(description="Target time with timezone offset, for example 2026-12-12T08:30:00+05:30"),
) -> dict:
    """Return typical same-weekday, same-15-minute-slot congestion from saved history."""
    location = db.get(MonitoringLocation, location_id)
    if location is None or not location.is_active:
        raise HTTPException(status_code=404, detail="Monitoring location not found")
    if at.tzinfo is None or at.utcoffset() is None:
        raise HTTPException(status_code=422, detail="at must include a timezone offset")
    try:
        ZoneInfo(location.timezone_name)
    except ZoneInfoNotFoundError as error:
        raise HTTPException(status_code=422, detail="The saved location has an invalid timezone name") from error

    target_utc = at.astimezone(timezone.utc)
    snapshots = list(db.scalars(
        select(TrafficSnapshot)
        .where(TrafficSnapshot.location_id == location_id, TrafficSnapshot.captured_at < target_utc)
        .order_by(TrafficSnapshot.captured_at)
    ).all())
    return estimate_historical_profile(snapshots, at, location.timezone_name)


@app.post("/auth/login")
def login(body: LoginInput, db: Db) -> dict[str, str]:
    user = db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if user is None or not user.is_active or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {"access_token": create_access_token(user.id), "token_type": "bearer"}


@app.post("/auth/accept-invite", status_code=201)
def accept_invite(body: AcceptInviteInput, db: Db) -> dict[str, str]:
    email = body.email.strip().lower()
    invitation = db.scalar(select(Invitation).where(Invitation.token_hash == hashlib.sha256(body.token.encode()).hexdigest()))
    if invitation is None or invitation.accepted_at is not None or invitation.expires_at < int(time.time()):
        raise HTTPException(status_code=400, detail="Invitation is invalid or expired")
    if invitation.email != email:
        raise HTTPException(status_code=400, detail="Invitation email does not match")
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email, password_hash=hash_password(body.password))
        db.add(user)
        db.flush()
    else:
        raise HTTPException(status_code=409, detail="This email already has an account. Sign in and ask an organization administrator to add you.")
    membership = Membership(org_id=invitation.org_id, user_id=user.id, role=invitation.role)
    db.add(membership)
    invitation.accepted_at = int(time.time())
    audit(db, user, invitation.org_id, "member.joined", "membership", membership.id, {"email": email, "role": invitation.role})
    db.commit()
    return {"status": "accepted", "email": email}


@app.get("/organizations")
def list_organizations(db: Db, user: CurrentUser) -> list[dict[str, str]]:
    if user.is_platform_admin:
        organizations = db.scalars(select(Organization).order_by(Organization.name)).all()
    else:
        organizations = db.scalars(select(Organization).join(Membership).where(Membership.user_id == user.id).order_by(Organization.name)).all()
    rows = []
    for org in organizations:
        membership = db.scalar(select(Membership).where(Membership.org_id == org.id, Membership.user_id == user.id))
        rows.append({"id": org.id, "name": org.name, "role": "platform_admin" if user.is_platform_admin and membership is None else membership.role})
    return rows


@app.post("/organizations", status_code=201)
def create_organization(body: OrganizationInput, db: Db, user: CurrentUser) -> dict[str, str]:
    if not user.is_platform_admin:
        raise HTTPException(status_code=403, detail="Platform administrator role required")
    normalized_name = body.name.strip()
    if db.scalar(select(Organization.id).where(Organization.name == normalized_name)):
        raise HTTPException(status_code=409, detail="Organization name already exists")
    org = Organization(name=normalized_name)
    db.add(org)
    db.flush()
    audit(db, user, org.id, "organization.created", "organization", org.id, {"name": org.name})
    db.commit()
    return {"id": org.id, "name": org.name}


@app.get("/organizations/{org_id}/members")
def list_members(org_id: str, db: Db, user: CurrentUser) -> list[dict[str, str]]:
    selected_org(db, user, org_id)
    rows = db.execute(select(Membership, User).join(User, User.id == Membership.user_id).where(Membership.org_id == org_id).order_by(User.email)).all()
    return [{"id": membership.id, "email": member.email, "role": membership.role} for membership, member in rows]


@app.get("/organizations/{org_id}/audit-events")
def list_audit_events(
    org_id: str,
    db: Db,
    user: CurrentUser,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[dict]:
    _, membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and membership.role != OrgRole.ORG_ADMIN:
        raise HTTPException(status_code=403, detail="Organization administrator role required")
    events = db.scalars(
        select(AuditEvent).where(AuditEvent.org_id == org_id).order_by(desc(AuditEvent.created_at)).limit(limit)
    ).all()
    return [
        {
            "id": event.id,
            "actor_user_id": event.actor_user_id,
            "action": event.action,
            "resource_type": event.resource_type,
            "resource_id": event.resource_id,
            "details": event.details,
            "created_at": event.created_at.isoformat(),
        }
        for event in events
    ]


@app.post("/organizations/{org_id}/members", status_code=201)
def invite_member(org_id: str, body: MemberInviteInput, db: Db, user: CurrentUser) -> dict[str, str]:
    _, membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and membership.role != OrgRole.ORG_ADMIN:
        raise HTTPException(status_code=403, detail="Organization administrator role required")
    email = body.email.strip().lower()
    if "@" not in email or "." not in email.rsplit("@", 1)[-1]:
        raise HTTPException(status_code=422, detail="A valid email address is required")
    existing_user = db.scalar(select(User).where(User.email == email))
    if existing_user:
        if not existing_user.is_active:
            raise HTTPException(status_code=409, detail="This account is inactive")
        existing_membership = db.scalar(select(Membership).where(Membership.org_id == org_id, Membership.user_id == existing_user.id))
        if existing_membership:
            raise HTTPException(status_code=409, detail="User is already a member")
        new_membership = Membership(org_id=org_id, user_id=existing_user.id, role=body.role)
        db.add(new_membership)
        audit(db, user, org_id, "member.added", "membership", new_membership.id, {"email": email, "role": body.role})
        db.commit()
        return {"status": "member_added", "email": email, "role": body.role}
    pending_invitation = db.scalar(
        select(Invitation.id).where(
            Invitation.org_id == org_id,
            Invitation.email == email,
            Invitation.accepted_at.is_(None),
            Invitation.expires_at > int(time.time()),
        )
    )
    if pending_invitation:
        raise HTTPException(status_code=409, detail="An invitation is already pending for this email")
    raw_token = secrets.token_urlsafe(32)
    invitation = Invitation(
        org_id=org_id,
        email=email,
        role=body.role,
        token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
        created_by=user.id,
        expires_at=int(time.time()) + 3 * 24 * 60 * 60,
    )
    db.add(invitation)
    db.flush()
    audit(db, user, org_id, "member.invited", "invitation", invitation.id, {"email": email, "role": body.role})
    db.commit()
    return {"status": "invited", "email": email, "role": body.role, "token": raw_token}


@app.patch("/organizations/{org_id}/members/{membership_id}")
def change_member_role(org_id: str, membership_id: str, body: MemberRoleInput, db: Db, user: CurrentUser) -> dict[str, str]:
    _, actor_membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and actor_membership.role != OrgRole.ORG_ADMIN:
        raise HTTPException(status_code=403, detail="Organization administrator role required")
    target = db.scalar(select(Membership).where(Membership.org_id == org_id, Membership.id == membership_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")
    if target.role == OrgRole.ORG_ADMIN and body.role != OrgRole.ORG_ADMIN:
        admin_count = len(db.scalars(select(Membership.id).where(Membership.org_id == org_id, Membership.role == OrgRole.ORG_ADMIN)).all())
        if admin_count <= 1:
            raise HTTPException(status_code=409, detail="The organization must keep at least one administrator")
    target.role = body.role
    audit(db, user, org_id, "member.role_changed", "membership", target.id, {"role": body.role})
    db.commit()
    return {"id": target.id, "role": target.role}


@app.delete("/organizations/{org_id}/members/{membership_id}", status_code=204)
def remove_member(org_id: str, membership_id: str, db: Db, user: CurrentUser) -> Response:
    _, actor_membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and actor_membership.role != OrgRole.ORG_ADMIN:
        raise HTTPException(status_code=403, detail="Organization administrator role required")
    target = db.scalar(select(Membership).where(Membership.org_id == org_id, Membership.id == membership_id))
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")
    if target.role == OrgRole.ORG_ADMIN:
        admin_count = len(db.scalars(select(Membership.id).where(Membership.org_id == org_id, Membership.role == OrgRole.ORG_ADMIN)).all())
        if admin_count <= 1:
            raise HTTPException(status_code=409, detail="The organization must keep at least one administrator")
    audit(db, user, org_id, "member.removed", "membership", target.id, {"user_id": target.user_id})
    db.delete(target)
    db.commit()
    return Response(status_code=204)


@app.get("/organizations/{org_id}/projects", response_model=list[ProjectOutput])
def list_projects(org_id: str, db: Db, user: CurrentUser) -> list[Project]:
    selected_org(db, user, org_id)
    return list(db.scalars(select(Project).where(Project.org_id == org_id).order_by(Project.name)).all())


@app.post("/organizations/{org_id}/projects", response_model=ProjectOutput, status_code=201)
def create_project(org_id: str, body: ProjectInput, db: Db, user: CurrentUser) -> Project:
    _, membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and membership.role not in {OrgRole.ORG_ADMIN, OrgRole.PROJECT_MANAGER}:
        raise HTTPException(status_code=403, detail="Project management role required")
    project = Project(
        org_id=org_id,
        name=body.name.strip(),
        description=body.description,
        study_area_name=body.study_area_name.strip() if body.study_area_name else None,
        study_area_geojson=body.study_area_geojson,
        created_by=user.id,
    )
    db.add(project)
    db.flush()
    audit(db, user, org_id, "project.created", "project", project.id, {"name": project.name})
    db.commit()
    db.refresh(project)
    return project


@app.get("/organizations/{org_id}/projects/{project_id}", response_model=ProjectOutput)
def get_project(org_id: str, project_id: str, db: Db, user: CurrentUser) -> Project:
    selected_org(db, user, org_id)
    project = db.scalar(select(Project).where(Project.org_id == org_id, Project.id == project_id))
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


@app.patch("/organizations/{org_id}/projects/{project_id}", response_model=ProjectOutput)
def update_project(org_id: str, project_id: str, body: ProjectInput, db: Db, user: CurrentUser) -> Project:
    _, membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and membership.role not in {OrgRole.ORG_ADMIN, OrgRole.PROJECT_MANAGER}:
        raise HTTPException(status_code=403, detail="Project management role required")
    project = db.scalar(select(Project).where(Project.org_id == org_id, Project.id == project_id))
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    project.name, project.description = body.name.strip(), body.description
    project.study_area_name = body.study_area_name.strip() if body.study_area_name else None
    project.study_area_geojson = body.study_area_geojson
    audit(db, user, org_id, "project.updated", "project", project.id, {"name": project.name})
    db.commit()
    db.refresh(project)
    return project


@app.delete("/organizations/{org_id}/projects/{project_id}", status_code=204)
def delete_project(org_id: str, project_id: str, db: Db, user: CurrentUser) -> Response:
    _, membership = selected_org(db, user, org_id)
    if not user.is_platform_admin and membership.role not in {OrgRole.ORG_ADMIN, OrgRole.PROJECT_MANAGER}:
        raise HTTPException(status_code=403, detail="Project management role required")
    project = db.scalar(select(Project).where(Project.org_id == org_id, Project.id == project_id))
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    audit(db, user, org_id, "project.deleted", "project", project.id, {"name": project.name})
    db.delete(project)
    db.commit()
    return Response(status_code=204)
