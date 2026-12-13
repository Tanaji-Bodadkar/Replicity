"""Prepare the METR-LA and PEMS-BAY speed benchmarks for forecasting work.

Run from the repository root with:
    python scripts/preprocess_benchmarks.py

This preserves source timestamps as timezone-naive local wall times because the
published files do not encode a timezone. Missing/invalid speeds remain null;
no interpolation is performed in this data preparation step.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

SCRIPT_VERSION = "1.0.0"
DATASETS = ("METR-LA", "PEMS-BAY")
MPH_TO_KMH = 1.609344
MAX_PLAUSIBLE_SPEED_MPH = 100.0


def file_md5(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def temporal_features(timestamps: pd.Series) -> pd.DataFrame:
    """Calendar features from source-local timestamps, with no UTC assumption."""
    hour = timestamps.dt.hour + timestamps.dt.minute / 60.0
    weekday = timestamps.dt.dayofweek
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "minute_of_day": timestamps.dt.hour * 60 + timestamps.dt.minute,
            "day_of_week": weekday.astype("int8"),  # Monday=0
            "is_weekend": (weekday >= 5).astype("int8"),
            "hour_sin": np.sin(2 * np.pi * hour / 24).astype("float32"),
            "hour_cos": np.cos(2 * np.pi * hour / 24).astype("float32"),
            "weekday_sin": np.sin(2 * np.pi * weekday / 7).astype("float32"),
            "weekday_cos": np.cos(2 * np.pi * weekday / 7).astype("float32"),
        }
    )


def split_ranges(timestamps: pd.Series) -> dict[str, dict[str, Any]]:
    count = len(timestamps)
    train_end = int(count * 0.70)
    validation_end = int(count * 0.80)
    boundaries = {
        "train": (0, train_end),
        "validation": (train_end, validation_end),
        "test": (validation_end, count),
    }
    result: dict[str, dict[str, Any]] = {}
    for name, (start, stop) in boundaries.items():
        result[name] = {
            "start_row_inclusive": start,
            "end_row_exclusive": stop,
            "rows": stop - start,
            "first_timestamp": timestamps.iloc[start].isoformat(),
            "last_timestamp": timestamps.iloc[stop - 1].isoformat(),
        }
    return result


def sensor_metadata(dataset: str, sensor_ids: list[str], raw_dir: Path) -> pd.DataFrame:
    base = pd.DataFrame({"sensor_id": sensor_ids})
    base.insert(0, "dataset", dataset)
    if dataset == "PEMS-BAY":
        metadata_path = raw_dir / "PEMS-BAY-META.csv"
        source = pd.read_csv(metadata_path, dtype={"sensor_id": "string"})
        source["sensor_id"] = source["sensor_id"].astype(str)
        base = base.merge(source, on="sensor_id", how="left", validate="one_to_one")
    else:
        base["metadata_note"] = "Sensor coordinates are distributed separately in DCRNN sensor graph files."
    return base


def process_dataset(dataset: str, raw_dir: Path, output_dir: Path) -> dict[str, Any]:
    raw_path = raw_dir / f"{dataset}.csv"
    if not raw_path.is_file():
        raise FileNotFoundError(f"Required benchmark file not found: {raw_path}")

    frame = pd.read_csv(raw_path, low_memory=False)
    if frame.shape[1] < 2:
        raise ValueError(f"{raw_path} must contain a timestamp and at least one sensor column")

    timestamp_column = frame.columns[0]
    timestamps = pd.to_datetime(frame.pop(timestamp_column), errors="coerce")
    if timestamps.isna().any():
        raise ValueError(f"{raw_path} contains {int(timestamps.isna().sum())} invalid timestamps")
    if timestamps.duplicated().any():
        raise ValueError(f"{raw_path} contains duplicate timestamps")
    if not timestamps.is_monotonic_increasing:
        raise ValueError(f"{raw_path} timestamps are not in increasing order")

    sensor_ids = [str(column) for column in frame.columns]
    if len(sensor_ids) != len(set(sensor_ids)):
        raise ValueError(f"{raw_path} has duplicate sensor identifiers after string normalization")
    frame.columns = sensor_ids

    source_values = frame.apply(pd.to_numeric, errors="coerce")
    source_missing = int(source_values.isna().to_numpy().sum())
    invalid_range = (source_values < 0) | (source_values > MAX_PLAUSIBLE_SPEED_MPH)
    invalid_range_count = int(invalid_range.to_numpy().sum())
    speeds_mph = source_values.mask(invalid_range)
    zero_mask = speeds_mph == 0
    zero_count = int(zero_mask.to_numpy().sum())
    speeds_mph = speeds_mph.mask(zero_mask)
    speeds_kmh = (speeds_mph * MPH_TO_KMH).astype("float32")
    speeds_kmh.insert(0, "timestamp", timestamps)

    features = temporal_features(timestamps)
    output = output_dir / dataset
    output.mkdir(parents=True, exist_ok=True)
    speeds_kmh.to_parquet(output / "speed_kmh.parquet", index=False, compression="zstd")
    features.to_parquet(output / "time_features.parquet", index=False, compression="zstd")
    sensor_metadata(dataset, sensor_ids, raw_dir).to_csv(output / "sensor_metadata.csv", index=False)

    deltas = timestamps.diff().dropna()
    cadence = deltas.value_counts().sort_index()
    cadence_summary = {str(delta): int(rows) for delta, rows in cadence.items()}
    missing_after_range = int(speeds_mph.isna().to_numpy().sum())
    total_values = int(source_values.size)
    per_sensor_missing = speeds_mph.isna().mean(axis=0)
    splits = split_ranges(timestamps)
    summary = {
        "dataset": dataset,
        "preprocessor_version": SCRIPT_VERSION,
        "source_file": raw_path.name,
        "source_md5": file_md5(raw_path),
        "source_timestamp_column": str(timestamp_column),
        "source_timezone": "unspecified; timestamps preserved as timezone-naive source-local wall times",
        "source_speed_unit": "mph (dataset benchmark convention)",
        "output_speed_unit": "km/h",
        "conversion": "km/h = mph * 1.609344",
        "raw_rows": len(timestamps),
        "sensor_count": len(sensor_ids),
        "first_timestamp": timestamps.iloc[0].isoformat(),
        "last_timestamp": timestamps.iloc[-1].isoformat(),
        "duplicate_timestamp_count": int(timestamps.duplicated().sum()),
        "cadence_counts": cadence_summary,
        "source_numeric_missing_count": source_missing,
        "zero_sentinel_count_treated_as_missing": zero_count,
        "invalid_speed_outside_0_to_100_mph_count": invalid_range_count,
        "missing_speed_count_after_validation": missing_after_range,
        "missing_speed_fraction_after_validation": missing_after_range / total_values,
        "zero_speed_handling": "zero is treated as the benchmark missing-value sentinel and converted to null",
        "sensors_with_any_missing_speed": int((per_sensor_missing > 0).sum()),
        "sensors_with_missing_speed_fraction": {
            "minimum": float(per_sensor_missing.min()),
            "median": float(per_sensor_missing.median()),
            "maximum": float(per_sensor_missing.max()),
        },
        "observed_speed_kmh_quantiles": {
            str(q): float(v)
            for q, v in speeds_kmh.iloc[:, 1:].stack().quantile([0.01, 0.25, 0.5, 0.75, 0.99]).items()
        },
        "imputation": "none; zero sentinel and other null speeds are preserved as null",
        "feature_columns": list(features.columns[1:]),
        "split_method": "chronological row boundaries: first 70% train, next 10% validation, final 20% test",
        "splits": splits,
        "artifacts": [
            "speed_kmh.parquet: timestamp plus one km/h column per sensor",
            "time_features.parquet: timestamp and calendar/cyclic features",
            "sensor_metadata.csv: sensor identifiers and available metadata",
        ],
    }
    (output / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    root = Path(__file__).resolve().parents[1]
    parser.add_argument("--raw-dir", type=Path, default=root / "data" / "raw")
    parser.add_argument("--output-dir", type=Path, default=root / "data" / "processed")
    args = parser.parse_args()

    reports = [process_dataset(name, args.raw_dir, args.output_dir) for name in DATASETS]
    index = {
        "preprocessor_version": SCRIPT_VERSION,
        "datasets": [report["dataset"] for report in reports],
        "speed_unit": "km/h",
        "artifacts_root": str(args.output_dir),
    }
    args.output_dir.mkdir(parents=True, exist_ok=True)
    (args.output_dir / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    for report in reports:
        print(
            f"{report['dataset']}: {report['raw_rows']:,} rows, "
            f"{report['sensor_count']} sensors, "
            f"{report['missing_speed_count_after_validation']:,} missing speeds, "
            f"outputs in {args.output_dir / report['dataset']}"
        )


if __name__ == "__main__":
    main()
