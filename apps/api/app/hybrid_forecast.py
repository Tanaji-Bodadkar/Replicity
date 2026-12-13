"""Simple, transparent helpers for hybrid speed and route-time estimates."""

from __future__ import annotations

import json
from math import isfinite
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]


def blend_historical_and_live(
    historical_speed_at_origin_kmh: float,
    historical_speed_at_target_kmh: float,
    observed_speed_at_origin_kmh: float,
    alpha: float,
) -> float:
    """Shift a typical target profile by a calibrated share of the live residual."""
    if not 0 <= alpha <= 1:
        raise ValueError("alpha must be between 0 and 1")
    if any(
        not isfinite(value) or value < 0
        for value in (
            historical_speed_at_origin_kmh,
            historical_speed_at_target_kmh,
            observed_speed_at_origin_kmh,
        )
    ):
        raise ValueError("speed values must be finite and nonnegative")
    return historical_speed_at_target_kmh + alpha * (
        observed_speed_at_origin_kmh - historical_speed_at_origin_kmh
    )


def calibrated_benchmark_forecast(
    dataset: str,
    horizon_minutes: int,
    historical_speed_at_origin_kmh: float,
    historical_speed_at_target_kmh: float,
    observed_speed_at_origin_kmh: float,
) -> dict[str, Any]:
    """Apply benchmark calibration to caller-supplied historical/live speed values."""
    normalized_dataset = dataset.upper().replace("_", "-")
    if normalized_dataset not in {"METR-LA", "PEMS-BAY"}:
        raise ValueError("dataset must be METR-LA or PEMS-BAY")
    if horizon_minutes not in {15, 30, 60}:
        raise ValueError("horizon_minutes must be 15, 30, or 60")
    calibration_path = REPO_ROOT / "data" / "processed" / "hybrid_artifacts" / "calibration.json"
    try:
        entries = json.loads(calibration_path.read_text(encoding="utf-8"))
        dataset_calibration = next(item for item in entries if item["dataset"] == normalized_dataset)
        horizon = dataset_calibration["horizons"][str(horizon_minutes)]
    except (FileNotFoundError, StopIteration, KeyError, json.JSONDecodeError) as error:
        raise FileNotFoundError("Run scripts/evaluate_hybrid.py to generate hybrid calibration artifacts.") from error

    point = blend_historical_and_live(
        historical_speed_at_origin_kmh,
        historical_speed_at_target_kmh,
        observed_speed_at_origin_kmh,
        float(horizon["alpha"]),
    )
    radius = float(horizon["validation_90pct_absolute_error_kmh"])
    return {
        "dataset_calibration": normalized_dataset,
        "horizon_minutes": horizon_minutes,
        "forecast_speed_kmh": round(point, 2),
        "interval_90pct_kmh": [round(max(0.0, point - radius), 2), round(point + radius, 2)],
        "validation_calibrated_alpha": float(horizon["alpha"]),
        "validation_90pct_error_radius_kmh": round(radius, 2),
        "model_scope": "California benchmark calibration; not validated for an arbitrary local road network.",
        "method": "historical target profile + alpha × (observed current speed − historical current profile)",
    }


def estimate_route_time(segments: list[dict[str, Any]]) -> dict[str, Any]:
    """Sum forecast link times, withholding a full ETA when any link is unknown/closed."""
    if not segments:
        raise ValueError("At least one route segment is required")
    total_length = 0.0
    covered_length = 0.0
    partial_time_minutes = 0.0
    unknown_count = 0
    closed_count = 0

    for index, segment in enumerate(segments):
        try:
            length_m = float(segment["length_m"])
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f"Segment {index + 1} is missing a valid length_m") from error
        if not isfinite(length_m) or length_m <= 0:
            raise ValueError(f"Segment {index + 1} length_m must be positive and finite")
        total_length += length_m

        if segment.get("road_closed"):
            closed_count += 1
            unknown_count += 1
            continue
        speed = segment.get("forecast_speed_kmh")
        if speed is None:
            unknown_count += 1
            continue
        try:
            speed_kmh = float(speed)
        except (TypeError, ValueError) as error:
            raise ValueError(f"Segment {index + 1} forecast_speed_kmh must be numeric or null") from error
        if not isfinite(speed_kmh) or speed_kmh <= 0:
            unknown_count += 1
            continue
        covered_length += length_m
        partial_time_minutes += (length_m / 1000.0) / speed_kmh * 60.0

    coverage_ratio = covered_length / total_length if total_length else 0.0
    complete = unknown_count == 0
    return {
        "status": "estimated" if complete else "incomplete_coverage",
        "route_length_m": round(total_length, 1),
        "covered_length_m": round(covered_length, 1),
        "speed_coverage_fraction": round(coverage_ratio, 4),
        "estimated_travel_time_minutes": round(partial_time_minutes, 2) if complete else None,
        "covered_segments_partial_time_minutes": round(partial_time_minutes, 2),
        "unknown_or_closed_segment_count": unknown_count,
        "closed_segment_count": closed_count,
        "method": "sum(length_km / forecast_speed_kmh * 60)",
        "note": None if complete else "Full route time withheld because one or more links lack a usable forecast speed.",
    }
