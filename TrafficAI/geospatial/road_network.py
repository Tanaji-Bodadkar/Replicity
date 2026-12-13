"""Download and export an OSM drive network around a user-entered place."""

from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "geospatial" / "output"


def normalize_tag(value: Any) -> str:
    if value is None:
        return "Unknown"
    if isinstance(value, (list, tuple, set)):
        return ", ".join(str(item) for item in value) if value else "Unknown"
    try:
        import pandas as pd

        if pd.isna(value):
            return "Unknown"
    except (ImportError, TypeError, ValueError):
        pass
    return str(value)


class RoadNetworkExtractor:
    def __init__(self, location: str, distance_m: int = 2_000) -> None:
        location = location.strip()
        if not location:
            raise ValueError("Enter a place name, address, or coordinates recognized by OpenStreetMap.")
        if isinstance(distance_m, bool) or not isinstance(distance_m, int) or not 100 <= distance_m <= 20_000:
            raise ValueError("Distance must be between 100 and 20,000 metres.")
        self.location = location
        self.distance_m = distance_m
        self.graph = None
        self.nodes = None
        self.edges = None
        self.center_lat_lon: tuple[float, float] | None = None

    def download_network(self):
        try:
            import osmnx as ox
        except ImportError as error:
            raise RuntimeError(
                "Install GIS dependencies with: python -m pip install -r requirements-geo.txt"
            ) from error

        print(f"\n[INFO] Geocoding {self.location!r} and downloading drive roads…")
        ox.settings.use_cache = True
        ox.settings.log_console = False
        ox.settings.requests_timeout = 180
        ox.settings.log_file = False

        # Match the requested OSMnx behavior: distance is the half-width of a
        # rectangular bounding box around the geocoded place, not a circular radius.
        self.graph = ox.graph.graph_from_address(
            self.location,
            dist=self.distance_m,
            dist_type="bbox",
            network_type="drive",
            simplify=True,
            retain_all=True,
        )
        if not self.graph or self.graph.number_of_edges() == 0:
            raise RuntimeError("OpenStreetMap returned no drivable road edges for this location.")
        self.center_lat_lon = ox.geocoder.geocode(self.location)
        print(f"[SUCCESS] Retrieved {self.graph.number_of_edges()} directed road edges.")
        return self.graph

    def extract_roads(self):
        if self.graph is None:
            raise RuntimeError("Download the road network before extracting it.")
        import osmnx as ox

        self.nodes, self.edges = ox.convert.graph_to_gdfs(self.graph, nodes=True, edges=True)
        return self.nodes, self.edges

    def process_roads(self):
        if self.edges is None:
            raise RuntimeError("Extract the road network before processing it.")
        roads = self.edges.reset_index().copy()
        roads["road_id"] = [f"ROAD_{index:05d}" for index in range(1, len(roads) + 1)]
        for tag in ("name", "highway", "osmid"):
            if tag not in roads.columns:
                roads[tag] = None
        roads["road_name"] = roads["name"].map(normalize_tag)
        roads["road_type"] = roads["highway"].map(normalize_tag)
        roads["length_m"] = roads["length"].astype(float).round(1)
        roads["length_km"] = (roads["length_m"] / 1_000).round(3)

        # Preserve source OSM identifiers because sequential ROAD_* IDs are unique
        # only within a given extraction and are not stable across fresh downloads.
        if "osmid" not in roads:
            roads["osmid"] = None
        roads["osm_way_id"] = roads["osmid"].map(normalize_tag)
        roads["road_id_scope"] = "unique within this extraction; use osm_way_id and edge IDs for cross-run matching"
        return roads

    def save_data(self, roads, tag: str) -> tuple[Path, Path, Path, Path]:
        import geopandas as gpd
        import pandas as pd

        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        csv_path = OUTPUT_DIR / f"roads_{tag}.csv"
        geojson_path = OUTPUT_DIR / f"roads_{tag}.geojson"
        nodes_csv_path = OUTPUT_DIR / f"road_nodes_{tag}.csv"
        nodes_geojson_path = OUTPUT_DIR / f"road_nodes_{tag}.geojson"

        tabular_columns = [
            column
            for column in (
                "road_id", "osm_way_id", "u", "v", "key", "road_name", "road_type",
                "length_m", "length_km", "road_id_scope",
            )
            if column in roads.columns
        ]
        pd.DataFrame(roads[tabular_columns]).to_csv(csv_path, index=False, encoding="utf-8-sig")

        roads_gdf = gpd.GeoDataFrame(roads, geometry="geometry", crs=self.edges.crs).to_crs("EPSG:4326")
        geo_columns = [
            column
            for column in ("road_id", "osm_way_id", "road_name", "road_type", "length_m", "length_km", "u", "v", "key")
            if column in roads_gdf.columns
        ]
        roads_gdf[geo_columns + ["geometry"]].to_file(geojson_path, driver="GeoJSON", index=False)

        nodes = self.nodes.reset_index().copy()
        node_columns = [column for column in ("osmid", "y", "x", "street_count", "highway") if column in nodes.columns]
        pd.DataFrame(nodes[node_columns]).to_csv(nodes_csv_path, index=False, encoding="utf-8-sig")
        nodes_gdf = gpd.GeoDataFrame(nodes, geometry="geometry", crs=self.nodes.crs).to_crs("EPSG:4326")
        nodes_gdf[node_columns + ["geometry"]].to_file(nodes_geojson_path, driver="GeoJSON", index=False)
        return csv_path, geojson_path, nodes_csv_path, nodes_geojson_path

    def create_map(self, roads, map_path: Path) -> Path:
        import geopandas as gpd
        import folium

        if self.center_lat_lon is None:
            raise RuntimeError("Place geocoding is required before creating the map.")
        center_lat, center_lon = self.center_lat_lon
        road_map = folium.Map(location=[center_lat, center_lon], zoom_start=15, tiles="OpenStreetMap")
        roads_gdf = gpd.GeoDataFrame(roads, geometry="geometry", crs=self.edges.crs).to_crs("EPSG:4326")
        properties = [
            column
            for column in ("road_id", "road_name", "road_type", "length_km", "osm_way_id")
            if column in roads_gdf.columns
        ]
        folium.GeoJson(
            roads_gdf[properties + ["geometry"]].to_json(),
            name="OpenStreetMap drive-road edges",
            tooltip=folium.GeoJsonTooltip(
                fields=properties,
                aliases=["Road ID:", "Name:", "Type:", "Length (km):", "OSM way ID:"],
                sticky=False,
            ),
            style_function=lambda _: {"color": "#16a085", "weight": 3, "opacity": 0.8},
        ).add_to(road_map)
        folium.LayerControl().add_to(road_map)
        map_path.parent.mkdir(parents=True, exist_ok=True)
        road_map.save(str(map_path))
        return map_path

    def run(self) -> dict[str, Any]:
        self.download_network()
        self.extract_roads()
        roads = self.process_roads()
        tag = datetime.now().astimezone().strftime("%Y%m%d_%H%M%S_%f")
        csv_path, geojson_path, nodes_csv_path, nodes_geojson_path = self.save_data(roads, tag)
        map_path = self.create_map(roads, OUTPUT_DIR / "road_network.html")
        metadata_path = OUTPUT_DIR / f"metadata_{tag}.json"

        metadata = {
            "query_location": self.location,
            "center_latitude": self.center_lat_lon[0] if self.center_lat_lon else None,
            "center_longitude": self.center_lat_lon[1] if self.center_lat_lon else None,
            "network_type": "drive",
            "distance_m": self.distance_m,
            "distance_method": "OSMnx bounding box with the requested distance as half-width",
            "captured_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "node_count": int(len(self.nodes)),
            "directed_edge_count": int(len(roads)),
            "attribution": "© OpenStreetMap contributors (ODbL)",
            "road_id_note": "ROAD_* identifiers are extraction-local; retain OSM IDs and graph edge IDs for source matching.",
            "outputs": {
                "roads_csv": csv_path.name,
                "roads_geojson": geojson_path.name,
                "nodes_csv": nodes_csv_path.name,
                "nodes_geojson": nodes_geojson_path.name,
                "interactive_map": map_path.name,
            },
            "notice": "OSM provides road network geometry and tags, not traffic observations or congestion speeds.",
        }
        metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
        return {**metadata, "metadata": metadata_path.name}


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract OSM road-network geometry for a place.")
    parser.add_argument("--location", help="Place name/address, such as Nashik, Maharashtra, India.")
    parser.add_argument("--distance", type=int, help="Network distance in metres (100–20,000; default: 2,000).")
    args = parser.parse_args()

    try:
        location = (args.location or input("Enter location: ")).strip()
        distance_text = args.distance if args.distance is not None else input("Enter bounding-box half-width in metres [2000]: ").strip()
        distance_m = int(distance_text or 2_000)
        extractor = RoadNetworkExtractor(location, distance_m)
        result = extractor.run()
        print("\nROAD NETWORK EXTRACTION COMPLETE")
        print(f"Place: {result['query_location']}")
        print(f"Road nodes: {result['node_count']} | Directed road edges: {result['directed_edge_count']}")
        print(f"Road CSV: {OUTPUT_DIR / result['outputs']['roads_csv']}")
        print(f"Road GeoJSON: {OUTPUT_DIR / result['outputs']['roads_geojson']}")
        print(f"Nodes CSV/GeoJSON: {OUTPUT_DIR / result['outputs']['nodes_csv']} | {OUTPUT_DIR / result['outputs']['nodes_geojson']}")
        print(f"Interactive map: {OUTPUT_DIR / result['outputs']['interactive_map']}")
        print(f"Metadata: {OUTPUT_DIR / result['metadata']}")
        print("Attribution: © OpenStreetMap contributors (ODbL)")
        return 0
    except Exception as error:
        print(f"[ERROR] {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
