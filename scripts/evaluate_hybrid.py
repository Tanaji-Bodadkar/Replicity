"""Calibrate and evaluate a historical-profile plus current-speed hybrid."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from xgboost import XGBRegressor

from train_benchmarks import (
    DATASETS,
    HORIZONS,
    MAX_VALIDATION_SAMPLES,
    RANDOM_SEED,
    calculate_metrics,
    make_features,
    sample_pairs,
    seasonal_predictions,
    seasonal_profile,
)


def score_dataset(dataset: str, data_dir: Path, artifact_dir: Path) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    base = data_dir / dataset
    manifest = json.loads((base / "summary.json").read_text(encoding="utf-8"))
    values = pd.read_parquet(base / "speed_kmh.parquet").iloc[:, 1:].to_numpy(dtype=np.float32, copy=True)
    calendar = pd.read_parquet(base / "time_features.parquet")
    train_end = manifest["splits"]["train"]["end_row_exclusive"]
    validation_start = manifest["splits"]["validation"]["start_row_inclusive"]
    validation_end = manifest["splits"]["validation"]["end_row_exclusive"]
    test_start = manifest["splits"]["test"]["start_row_inclusive"]
    profile = seasonal_profile(values, calendar, train_end)
    results: list[dict[str, Any]] = []
    calibration: dict[str, Any] = {"dataset": dataset, "method": "train-only time-of-week profile + validation-calibrated current-speed residual blend", "horizons": {}}

    for horizon_minutes, horizon_steps in HORIZONS.items():
        val_rows, val_sensors = sample_pairs(
            values,
            validation_start,
            validation_end,
            horizon_steps,
            MAX_VALIDATION_SAMPLES,
            RANDOM_SEED + 200 + horizon_steps,
        )
        test_rows, test_sensors = sample_pairs(
            values, test_start, len(values), horizon_steps, None, RANDOM_SEED
        )
        val_origins = val_rows - horizon_steps
        test_origins = test_rows - horizon_steps

        val_historical_future = seasonal_predictions(profile, calendar, val_rows)[np.arange(len(val_rows)), val_sensors]
        val_historical_now = seasonal_predictions(profile, calendar, val_origins)[np.arange(len(val_rows)), val_sensors]
        val_current = values[val_origins, val_sensors]
        val_actual = values[val_rows, val_sensors]
        val_live_residual = val_current - val_historical_now
        val_target_residual = val_actual - val_historical_future
        denominator = float(np.dot(val_live_residual, val_live_residual))
        alpha = float(np.clip(np.dot(val_live_residual, val_target_residual) / denominator, 0.0, 1.0)) if denominator > 0 else 0.0
        val_hybrid = val_historical_future + alpha * val_live_residual
        abs_validation_error = np.abs(val_actual - val_hybrid)
        interval_radius = float(np.quantile(abs_validation_error, 0.90))

        test_historical_future = seasonal_predictions(profile, calendar, test_rows)[np.arange(len(test_rows)), test_sensors]
        test_historical_now = seasonal_predictions(profile, calendar, test_origins)[np.arange(len(test_rows)), test_sensors]
        test_current = values[test_origins, test_sensors]
        test_actual = values[test_rows, test_sensors]
        test_hybrid = test_historical_future + alpha * (test_current - test_historical_now)
        interval_covered = np.abs(test_actual - test_hybrid) <= interval_radius
        model = XGBRegressor()
        model.load_model(artifact_dir / dataset / f"xgboost_{horizon_minutes}min.json")
        xgb_prediction = model.predict(
            make_features(values, test_rows, test_sensors, horizon_steps, calendar)
        )

        predictions = (
            ("train_only_time_of_week_average", test_historical_future),
            ("persistence", test_current),
            ("xgboost_global", xgb_prediction),
            ("historical_plus_live_residual_hybrid", test_hybrid),
        )
        for name, prediction in predictions:
            metric = calculate_metrics(test_actual, prediction, name, "test")
            metric.update({"dataset": dataset, "horizon_minutes": horizon_minutes, "horizon_steps": horizon_steps})
            if name == "historical_plus_live_residual_hybrid":
                metric.update(
                    {
                        "validation_calibration_alpha": alpha,
                        "validation_90pct_interval_radius_kmh": interval_radius,
                        "test_90pct_interval_coverage": float(np.mean(interval_covered)),
                        "test_mean_interval_width_kmh": 2 * interval_radius,
                    }
                )
            results.append(metric)

        calibration["horizons"][str(horizon_minutes)] = {
            "steps": horizon_steps,
            "alpha": alpha,
            "validation_90pct_absolute_error_kmh": interval_radius,
            "validation_rows_scored": len(val_actual),
        }
    return results, calibration


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--processed-dir", type=Path, default=root / "data" / "processed")
    parser.add_argument("--model-dir", type=Path, default=root / "data" / "processed" / "model_artifacts")
    parser.add_argument("--output-dir", type=Path, default=root / "data" / "processed" / "hybrid_artifacts")
    args = parser.parse_args()

    results = []
    calibrations = []
    for dataset in DATASETS:
        dataset_results, calibration = score_dataset(dataset, args.processed_dir, args.model_dir)
        results.extend(dataset_results)
        calibrations.append(calibration)
        print(f"{dataset}: calibrated three hybrid horizons and scored the held-out test period")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    frame = pd.DataFrame(results).sort_values(["dataset", "horizon_minutes", "model"])
    frame.to_csv(args.output_dir / "metrics.csv", index=False)
    (args.output_dir / "metrics.json").write_text(json.dumps(frame.to_dict(orient="records"), indent=2), encoding="utf-8")
    (args.output_dir / "calibration.json").write_text(json.dumps(calibrations, indent=2), encoding="utf-8")
    print(f"Saved hybrid evaluation to {args.output_dir}")


if __name__ == "__main__":
    main()
