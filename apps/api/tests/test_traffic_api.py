from __future__ import annotations

import os
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest
from PIL import Image
from pydantic import ValidationError

TEST_ROOT = Path(__file__).resolve().parents[1] / ".test-data"
TEST_ROOT.mkdir(parents=True, exist_ok=True)
os.environ["DATABASE_URL"] = f"sqlite:///{(TEST_ROOT / 'trafficai-test.db').as_posix()}"
os.environ.setdefault("SECRET_KEY", "trafficai-test-secret-key-do-not-use-outside-tests")

from app import traffic_api  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import MonitoringLocation, TrafficSnapshot, new_id  # noqa: E402
from app.traffic_api import AnalyzeSnapshotInput, AssistantChatInput  # noqa: E402
from app.traffic_service import seed_demo_data  # noqa: E402


@pytest.fixture(scope="module")
def db():
    traffic_api.SNAPSHOT_DIR = TEST_ROOT / "snapshots"
    Base.metadata.create_all(bind=engine)
    session = SessionLocal()
    seed_demo_data(session)
    yield session
    session.close()


def test_health_and_seeded_roads(db):
    assert "/health" in app.openapi()["paths"]
    payload = traffic_api.list_traffic_roads(db)
    assert payload["count"] > 0
    assert payload["features"][0]["geometry"]["type"] in {"LineString", "MultiLineString"}


def test_current_history_congestion_and_compare(db):
    current = traffic_api.current_traffic(db, limit=500)
    assert current["count"] > 0
    first = current["observations"][0]
    history = traffic_api.traffic_history(db, road_id=first["road_id"], start=datetime.now(timezone.utc) - timedelta(days=2), limit=2_000)
    assert history["count"] > 0
    congested = traffic_api.congested_roads(db, limit=5, minimum_index=0)
    assert len(congested["roads"]) <= 5
    compared = traffic_api.compare_traffic_days(db, date.today() - timedelta(days=2), date.today() - timedelta(days=1))
    assert compared["comparison"]


def test_snapshots_predictions_and_assistant(db):
    snapshots = traffic_api.list_traffic_snapshots(db, limit=50)
    assert snapshots["count"] > 0
    assert snapshots["snapshots"][0]["simulated"] is True
    predictions = traffic_api.traffic_predictions(db, minimum_days=3)
    assert {row["horizon_minutes"] for row in predictions["predictions"]} == {15, 30, 45, 60}
    assert all(row["confidence"] is None for row in predictions["predictions"])
    answer = traffic_api.traffic_assistant_chat(AssistantChatInput(message="Which roads are currently congested?"), db)
    assert answer["evidence"]["tool"] == "current_traffic"
    assert answer["evidence"]["records"]


def test_uploaded_image_analysis_and_road_extract_validation(db):
    location = MonitoringLocation(name="Test image location", latitude=19.9975, longitude=73.7898, timezone_name="UTC")
    db.add(location)
    db.flush()
    traffic_api.SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    image_path = traffic_api.SNAPSHOT_DIR / "test-traffic.png"
    image = Image.new("RGB", (100, 80), (25, 25, 25))
    for x in range(10, 90):
        for y in range(35, 43):
            image.putpixel((x, y), (230, 20, 25))
    image.save(image_path, format="PNG")
    snapshot = TrafficSnapshot(
        id=new_id(),
        location_id=location.id,
        captured_at=datetime.now(timezone.utc),
        asset_uri=str(image_path.resolve()),
        source_provider="user_uploaded_image",
        status="uploaded",
        observations=[],
        analysis={"status": "pending"},
    )
    db.add(snapshot)
    db.commit()

    analysis = traffic_api.analyze_traffic_image(AnalyzeSnapshotInput(snapshot_id=snapshot.id), db)
    assert analysis["analysis"]["component_count"] >= 1
    assert analysis["analysis"]["confidence"] is None
    assert analysis["observations"][0]["assignment_status"] == "unmatched"

    with pytest.raises(ValidationError):
        traffic_api.ExtractRoadsInput.model_validate({"location": "X", "distance_m": 2_000})
