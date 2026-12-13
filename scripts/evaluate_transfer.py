"""Evaluate California-network transfer without fitting on the target network."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from xgboost import XGBRegressor

from train_benchmarks import (
    HORIZONS,
    RANDOM_SEED,
    calculate_metrics,
    make_features,
    sample_pairs,
    seasonal_predictions,
    seasonal_profile,
)

DATASETS = ("METR-LA", "PEMS-BAY")


def evaluate_transfer(source: str, target: str, data_dir: Path, model_dir: Path) -> list[dict[str, Any]]:
    target_dir = data_dir / target
    target_summary = json.loads((target_dir / "summary.json").read_text(encoding="utf-8"))
    speed = pd.read_parquet(target_dir / "speed_kmh.parquet")
    calendar = pd.read_parquet(target_dir / "time_features.parquet")
    values = speed.iloc[:, 1:].to_numpy(dtype=np.float32, copy=True)
    test_start = target_summary["splits"]["test"]["start_row_inclusive"]
    train_end = target_summary["splits"]["train"]["end_row_exclusive"]
    profile = seasonal_profile(values, calendar, train_end)
    results = []

    for horizon_minutes, horizon_steps in HORIZONS.items():
        rows, sensors = sample_pairs(values, test_start, len(values), horizon_steps, None, RANDOM_SEED)
        features = make_features(values, rows, sensors, horizon_steps, calendar)
        actual = values[rows, sensors]
        model = XGBRegressor()
        model_path = model_dir / source / f"xgboost_{horizon_minutes}min.json"
        model.load_model(model_path)
        predictions = model.predict(features)

        for name, prediction in (
            (f"xgboost_zero_shot_from_{source}", predictions),
            ("target_network_persistence", values[rows - horizon_steps, sensors]),
            (
                "target_network_train_only_time_of_week_average",
                seasonal_predictions(profile, calendar, rows)[np.arange(len(rows)), sensors],
            ),
        ):
            metric = calculate_metrics(actual, prediction, name, "test")
            metric.update(
                {
                    "dataset": target,
                    "trained_on_dataset": source if name.startswith("xgboost") else None,
                    "evaluation_type": "zero_shot_cross_network_transfer",
                    "horizon_minutes": horizon_minutes,
                    "horizon_steps": horizon_steps,
                }
            )
            results.append(metric)
    return results


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--processed-dir", type=Path, default=root / "data" / "processed")
    parser.add_argument("--model-dir", type=Path, default=root / "data" / "processed" / "model_artifacts")
    args = parser.parse_args()
    results = []
    for source, target in (("METR-LA", "PEMS-BAY"), ("PEMS-BAY", "METR-LA")):
        results.extend(evaluate_transfer(source, target, args.processed_dir, args.model_dir))
    frame = pd.DataFrame(results).sort_values(["dataset", "horizon_minutes", "model"])
    frame.to_csv(args.model_dir / "transfer_metrics.csv", index=False)
    (args.model_dir / "transfer_metrics.json").write_text(
        json.dumps(frame.to_dict(orient="records"), indent=2), encoding="utf-8"
    )
    print(f"Saved zero-shot transfer metrics to {args.model_dir / 'transfer_metrics.csv'}")


if __name__ == "__main__":
    main()
