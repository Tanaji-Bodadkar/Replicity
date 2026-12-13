"""Join benchmark sensor coordinates to the processed sensor IDs and emit GeoJSON."""

from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Any


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def build_dataset(dataset: str, raw_dir: Path, processed_dir: Path, output_dir: Path) -> dict[str, Any]:
    metadata_path = processed_dir / dataset / "sensor_metadata.csv"
    sensors = read_rows(metadata_path)
    if dataset == "METR-LA":
        locations_path = raw_dir / "METR-LA-SENSOR-LOCATIONS.csv"
        locations = {row["sensor_id"]: row for row in read_rows(locations_path)}
        coordinate_source = "DCRNN METR-LA sensor location file"
    else:
        locations = {row["sensor_id"]: row for row in sensors}
        coordinate_source = "PEMS-BAY benchmark metadata"

    features = []
    for sensor in sensors:
        sensor_id = str(sensor["sensor_id"])
        location = locations.get(sensor_id)
        if location is None:
            raise ValueError(f"No coordinates found for {dataset} sensor {sensor_id}")
        latitude = float(location["latitude"] if dataset == "METR-LA" else location["Latitude"])
        longitude = float(location["longitude"] if dataset == "METR-LA" else location["Longitude"])
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise ValueError(f"Invalid coordinates for {dataset} sensor {sensor_id}")

        properties: dict[str, Any] = {
            "dataset": dataset,
            "sensor_id": sensor_id,
            "coordinate_source": coordinate_source,
            "road_match_status": "not_matched",
        }
        for field in ("Fwy", "Dir", "County", "Length", "Type", "Lanes", "Name"):
            value = sensor.get(field)
            if value:
                properties[field.lower()] = value
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [longitude, latitude]},
                "properties": properties,
            }
        )

    collection = {"type": "FeatureCollection", "features": features}
    output_dir.mkdir(parents=True, exist_ok=True)
    output_path = output_dir / f"{dataset.lower().replace('-', '_')}_sensors.geojson"
    output_path.write_text(json.dumps(collection, separators=(",", ":")), encoding="utf-8")
    return {
        "dataset": dataset,
        "sensor_count": len(features),
        "coordinate_source": coordinate_source,
        "geojson": output_path.name,
    }


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw-dir", type=Path, default=root / "data" / "raw")
    parser.add_argument("--processed-dir", type=Path, default=root / "data" / "processed")
    parser.add_argument("--output-dir", type=Path, default=root / "data" / "processed" / "geospatial")
    args = parser.parse_args()
    reports = [
        build_dataset(name, args.raw_dir, args.processed_dir, args.output_dir)
        for name in ("METR-LA", "PEMS-BAY")
    ]
    (args.output_dir / "index.json").write_text(json.dumps(reports, indent=2), encoding="utf-8")
    for report in reports:
        print(f"{report['dataset']}: {report['sensor_count']} coordinate points -> {args.output_dir / report['geojson']}")


if __name__ == "__main__":
    main()
