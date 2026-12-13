"""Road, observation, and prediction records for the TrafficAI dashboard."""

from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models import new_id, now_utc


class TrafficRoad(Base):
    __tablename__ = "traffic_roads"
    __table_args__ = (Index("ix_traffic_road_location_name", "location_id", "road_name"),)

    road_id: Mapped[str] = mapped_column(String(100), primary_key=True, default=new_id)
    location_id: Mapped[str | None] = mapped_column(ForeignKey("monitoring_locations.id"), nullable=True, index=True)
    road_name: Mapped[str] = mapped_column(String(300), default="Unknown")
    road_type: Mapped[str] = mapped_column(String(100), default="Unknown")
    osm_way_id: Mapped[str | None] = mapped_column(String(300), nullable=True, index=True)
    edge_u: Mapped[str | None] = mapped_column(String(100), nullable=True)
    edge_v: Mapped[str | None] = mapped_column(String(100), nullable=True)
    edge_key: Mapped[str | None] = mapped_column(String(50), nullable=True)
    length_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    geometry: Mapped[dict] = mapped_column(JSON)
    geometry_source: Mapped[str] = mapped_column(String(100), default="OpenStreetMap")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class TrafficObservation(Base):
    __tablename__ = "traffic_observations"
    __table_args__ = (
        Index("ix_traffic_observation_road_time", "road_id", "observed_at"),
        Index("ix_traffic_observation_source_time", "source", "observed_at"),
    )

    observation_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    road_id: Mapped[str | None] = mapped_column(ForeignKey("traffic_roads.road_id"), nullable=True, index=True)
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    congestion_level: Mapped[str | None] = mapped_column(String(24), nullable=True)
    congestion_index: Mapped[float | None] = mapped_column(Float, nullable=True)
    traffic_speed_kmh: Mapped[float | None] = mapped_column(Float, nullable=True)
    free_flow_speed_kmh: Mapped[float | None] = mapped_column(Float, nullable=True)
    source: Mapped[str] = mapped_column(String(100), index=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    simulated: Mapped[bool] = mapped_column(default=False)
    snapshot_id: Mapped[str | None] = mapped_column(ForeignKey("traffic_snapshots.id"), nullable=True)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)


class TrafficPrediction(Base):
    __tablename__ = "traffic_predictions"
    __table_args__ = (
        UniqueConstraint("road_id", "target_at", "horizon_minutes", "model_version", name="uq_traffic_prediction_run"),
        Index("ix_traffic_prediction_target", "road_id", "target_at"),
    )

    prediction_id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    road_id: Mapped[str] = mapped_column(ForeignKey("traffic_roads.road_id"), index=True)
    target_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    horizon_minutes: Mapped[int]
    predicted_congestion: Mapped[str | None] = mapped_column(String(24), nullable=True)
    predicted_speed_kmh: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    source: Mapped[str] = mapped_column(String(100))
    model_version: Mapped[str] = mapped_column(String(100))
    evidence_count: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now_utc)
