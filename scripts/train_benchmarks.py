"""Train benchmark forecasting baselines and pooled XGBoost models.

Run from the repository root:
    python scripts/train_benchmarks.py

Targets are scored only when observed. Zero sentinel readings were converted to
null in Phase 2 and remain excluded here. Input features use values at or before
the forecast origin; train/validation/test boundaries apply to target timestamps.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from xgboost import XGBRegressor

DATASETS = ("METR-LA", "PEMS-BAY")
HORIZONS = {15: 3, 30: 6, 60: 12}
LAGS = (0, 1, 3, 6, 12)  # forecast origin, then 5/15/30/60 minutes earlier
RANDOM_SEED = 41
MAX_TRAIN_SAMPLES = 250_000
MAX_VALIDATION_SAMPLES = 60_000
FEATURE_NAMES = [
    "speed_now_kmh",
    "speed_lag_5m_kmh",
    "speed_lag_15m_kmh",
    "speed_lag_30m_kmh",
    "speed_lag_60m_kmh",
    "target_hour_sin",
    "target_hour_cos",
    "target_weekday_sin",
    "target_weekday_cos",
    "target_is_weekend",
]


def sample_pairs(
    values: np.ndarray,
    target_start: int,
    target_stop: int,
    horizon_steps: int,
    max_samples: int | None,
    seed: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Select observed targets with an observed forecast-origin speed."""
    target_rows = np.arange(max(target_start, horizon_steps), target_stop, dtype=np.int32)
    origin_rows = target_rows - horizon_steps
    eligible = np.isfinite(values[target_rows]) & np.isfinite(values[origin_rows])
    pairs = np.argwhere(eligible)
    pairs[:, 0] = target_rows[pairs[:, 0]]
    if max_samples is not None and len(pairs) > max_samples:
        rng = np.random.default_rng(seed)
        chosen = rng.choice(len(pairs), size=max_samples, replace=False)
        pairs = pairs[chosen]
    return pairs[:, 0].astype(np.int32, copy=False), pairs[:, 1].astype(np.int32, copy=False)


def make_features(
    values: np.ndarray,
    target_rows: np.ndarray,
    sensor_indices: np.ndarray,
    horizon_steps: int,
    calendar: pd.DataFrame,
) -> np.ndarray:
    origin_rows = target_rows - horizon_steps
    columns = [values[origin_rows - lag, sensor_indices] for lag in LAGS]
    for name in ("hour_sin", "hour_cos", "weekday_sin", "weekday_cos", "is_weekend"):
        columns.append(calendar[name].to_numpy(dtype=np.float32)[target_rows])
    return np.column_stack(columns).astype(np.float32, copy=False)


def seasonal_profile(values: np.ndarray, calendar: pd.DataFrame, train_end: int) -> np.ndarray:
    """Per-sensor average for each 5-minute weekday slot, computed on train only."""
    dow = calendar["day_of_week"].to_numpy(dtype=np.int16)
    minute = calendar["minute_of_day"].to_numpy(dtype=np.int16)
    slots = dow[:train_end] * 288 + minute[:train_end] // 5
    train = values[:train_end]
    slot_means = np.full((7 * 288, values.shape[1]), np.nan, dtype=np.float32)
    for slot in np.unique(slots):
        slot_values = train[slots == slot]
        with np.errstate(invalid="ignore"):
            slot_means[slot] = np.nanmean(slot_values, axis=0)
    with np.errstate(invalid="ignore"):
        sensor_means = np.nanmean(train, axis=0)
    slot_means = np.where(np.isfinite(slot_means), slot_means, sensor_means[None, :])
    return slot_means


def seasonal_predictions(profile: np.ndarray, calendar: pd.DataFrame, rows: np.ndarray) -> np.ndarray:
    slots = (
        calendar["day_of_week"].to_numpy(dtype=np.int16)[rows] * 288
        + calendar["minute_of_day"].to_numpy(dtype=np.int16)[rows] // 5
    )
    return profile[slots]


def calculate_metrics(actual: np.ndarray, predicted: np.ndarray, model_name: str, split: str) -> dict[str, Any]:
    valid = np.isfinite(actual) & np.isfinite(predicted)
    y = actual[valid].astype(np.float64)
    p = predicted[valid].astype(np.float64)
    error = p - y
    return {
        "split": split,
        "model": model_name,
        "evaluated_observations": int(len(y)),
        "mae_kmh": float(np.mean(np.abs(error))) if len(y) else None,
        "rmse_kmh": float(np.sqrt(np.mean(error**2))) if len(y) else None,
    }


def evaluate_dataset(dataset: str, processed_dir: Path, output_dir: Path) -> list[dict[str, Any]]:
    base = processed_dir / dataset
    summary = json.loads((base / "summary.json").read_text(encoding="utf-8"))
    speed_frame = pd.read_parquet(base / "speed_kmh.parquet")
    calendar = pd.read_parquet(base / "time_features.parquet")
    values = speed_frame.iloc[:, 1:].to_numpy(dtype=np.float32, copy=True)
    total_rows = len(values)
    train_end = summary["splits"]["train"]["end_row_exclusive"]
    validation_start = summary["splits"]["validation"]["start_row_inclusive"]
    validation_end = summary["splits"]["validation"]["end_row_exclusive"]
    test_start = summary["splits"]["test"]["start_row_inclusive"]
    profile = seasonal_profile(values, calendar, train_end)

    model_dir = output_dir / dataset
    model_dir.mkdir(parents=True, exist_ok=True)
    results: list[dict[str, Any]] = []

    for horizon_minutes, horizon_steps in HORIZONS.items():
        train_rows, train_sensors = sample_pairs(
            values, 0, train_end, horizon_steps, MAX_TRAIN_SAMPLES, RANDOM_SEED + horizon_steps
        )
        validation_rows, validation_sensors = sample_pairs(
            values,
            validation_start,
            validation_end,
            horizon_steps,
            MAX_VALIDATION_SAMPLES,
            RANDOM_SEED + 100 + horizon_steps,
        )
        test_rows, test_sensors = sample_pairs(
            values, test_start, total_rows, horizon_steps, None, RANDOM_SEED
        )

        x_train = make_features(values, train_rows, train_sensors, horizon_steps, calendar)
        y_train = values[train_rows, train_sensors]
        x_validation = make_features(values, validation_rows, validation_sensors, horizon_steps, calendar)
        y_validation = values[validation_rows, validation_sensors]
        x_test = make_features(values, test_rows, test_sensors, horizon_steps, calendar)
        y_test = values[test_rows, test_sensors]

        model = XGBRegressor(
            objective="reg:squarederror",
            eval_metric="mae",
            n_estimators=400,
            learning_rate=0.05,
            max_depth=6,
            min_child_weight=5,
            subsample=0.8,
            colsample_bytree=0.9,
            reg_lambda=1.0,
            tree_method="hist",
            n_jobs=-1,
            random_state=RANDOM_SEED,
            early_stopping_rounds=25,
        )
        model.fit(
            x_train,
            y_train,
            eval_set=[(x_validation, y_validation)],
            verbose=False,
        )
        model_file = model_dir / f"xgboost_{horizon_minutes}min.json"
        model.save_model(model_file)

        for split_name, rows, sensors, actual, features in (
            ("validation", validation_rows, validation_sensors, y_validation, x_validation),
            ("test", test_rows, test_sensors, y_test, x_test),
        ):
            origin_rows = rows - horizon_steps
            persistence = values[origin_rows, sensors]
            seasonal = seasonal_predictions(profile, calendar, rows)[np.arange(len(rows)), sensors]
            model_prediction = model.predict(features)
            for name, prediction in (
                ("persistence", persistence),
                ("train_only_time_of_week_average", seasonal),
                ("xgboost_global", model_prediction),
            ):
                metric = calculate_metrics(actual, prediction, name, split_name)
                metric.update(
                    {
                        "dataset": dataset,
                        "horizon_minutes": horizon_minutes,
                        "horizon_steps": horizon_steps,
                    }
                )
                results.append(metric)

        print(
            f"{dataset} {horizon_minutes}m: trained on {len(y_train):,} samples; "
            f"best iteration {model.best_iteration}; test targets {len(y_test):,}"
        )

    (model_dir / "model_card.json").write_text(
        json.dumps(
            {
                "dataset": dataset,
                "model": "Pooled XGBoost regressor with causal speed lags and target-time calendar features",
                "features": FEATURE_NAMES,
                "source_unit": "km/h",
                "forecast_horizons_minutes": list(HORIZONS),
                "split_rows": summary["splits"],
                "training_sample_cap_per_horizon": MAX_TRAIN_SAMPLES,
                "validation_sample_cap_per_horizon": MAX_VALIDATION_SAMPLES,
                "random_seed": RANDOM_SEED,
                "missing_values": "zero sentinels are null; XGBoost handles missing lag features; missing target/current speeds are masked from metrics",
                "limitations": [
                    "California freeway benchmarks only; this is not validation for Indian or arbitrary city traffic.",
                    "No live traffic provider observations are included.",
                    "No sensor identity or road graph features are used in this pooled tabular baseline.",
                    "The 60-minute forecast is a direct-horizon model, not a recursively rolled prediction.",
                ],
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return results


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--processed-dir", type=Path, default=root / "data" / "processed")
    parser.add_argument("--output-dir", type=Path, default=root / "data" / "processed" / "model_artifacts")
    args = parser.parse_args()
    all_results: list[dict[str, Any]] = []
    for dataset in DATASETS:
        all_results.extend(evaluate_dataset(dataset, args.processed_dir, args.output_dir))
    args.output_dir.mkdir(parents=True, exist_ok=True)
    results = pd.DataFrame(all_results)
    results = results[
        [
            "dataset",
            "split",
            "horizon_minutes",
            "model",
            "evaluated_observations",
            "mae_kmh",
            "rmse_kmh",
        ]
    ].sort_values(["dataset", "split", "horizon_minutes", "model"])
    results.to_csv(args.output_dir / "metrics.csv", index=False)
    (args.output_dir / "metrics.json").write_text(
        json.dumps(results.to_dict(orient="records"), indent=2), encoding="utf-8"
    )
    print(f"Saved benchmark metrics to {args.output_dir / 'metrics.csv'}")


if __name__ == "__main__":
    main()
