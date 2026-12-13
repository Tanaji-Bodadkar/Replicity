"""OSM road-network routing and benchmark sensor geometry helpers."""

from __future__ import annotations

from functools import lru_cache
from math import ceil, cos, radians, sin, sqrt
from pathlib import Path
from threading import Lock
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[3]
_graph_lock = Lock()


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    earth_radius_m = 6_371_000.0
    d_lat = radians(lat2 - lat1)
    d_lon = radians(lon2 - lon1)
    a = sin(d_lat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(d_lon / 2) ** 2
    return 2 * earth_radius_m * sqrt(a)


def sensor_collection(dataset: str) -> dict[str, Any]:
    normalized = dataset.upper().replace("_", "-")
    filenames = {"METR-LA": "metr_la_sensors.geojson", "PEMS-BAY": "pems_bay_sensors.geojson"}
    if normalized not in filenames:
        raise ValueError("dataset must be METR-LA or PEMS-BAY")
    path = REPO_ROOT / "data" / "processed" / "geospatial" / filenames[normalized]
    if not path.is_file():
        raise FileNotFoundError(path)
    import json

    return json.loads(path.read_text(encoding="utf-8"))


def _nearest_node(graph: Any, latitude: float, longitude: float) -> tuple[Any, float]:
    distance, node = min(
        (
            (haversine_m(latitude, longitude, float(data["y"]), float(data["x"])), node)
            for node, data in graph.nodes(data=True)
        ),
        key=lambda item: item[0],
    )
    return node, distance


@lru_cache(maxsize=4)
def _download_drive_graph(center_lat: float, center_lon: float, radius_m: int):
    import osmnx as ox

    ox.settings.use_cache = True
    ox.settings.log_console = False
    ox.settings.requests_timeout = 180
    # OSM's drive graph is road geometry/routing context, not a traffic feed.
    return ox.graph.graph_from_point(
        (center_lat, center_lon),
        dist=radius_m,
        dist_type="bbox",
        network_type="drive",
        simplify=True,
        retain_all=True,
    )


def route_candidates(
    origin_lat: float,
    origin_lon: float,
    destination_lat: float,
    destination_lon: float,
    alternatives: int = 3,
) -> dict[str, Any]:
    """Return distance-shortest OSM route candidates as per-edge GeoJSON."""
    import networkx as nx
    import osmnx as ox

    straight_distance = haversine_m(origin_lat, origin_lon, destination_lat, destination_lon)
    if straight_distance < 1:
        raise ValueError("Origin and destination are too close to route.")
    if straight_distance > 50_000:
        raise ValueError("For this prototype, both points must be within 50 km of each other.")

    center_lat = (origin_lat + destination_lat) / 2
    center_lon = (origin_lon + destination_lon) / 2
    radius_m = int(ceil(straight_distance / 2 + 3_000))
    # OSMnx graph retrieval is cached; serialize a cache miss to avoid duplicate Overpass calls.
    with _graph_lock:
        graph = _download_drive_graph(round(center_lat, 5), round(center_lon, 5), radius_m)

    origin_node, origin_snap_m = _nearest_node(graph, origin_lat, origin_lon)
    destination_node, destination_snap_m = _nearest_node(graph, destination_lat, destination_lon)
    if origin_snap_m > 1_500 or destination_snap_m > 1_500:
        raise ValueError("A selected point is more than 1.5 km from a mapped driveable road.")

    try:
        paths = list(ox.routing.k_shortest_paths(
            graph, origin_node, destination_node, k=alternatives, weight="length"
        ))
    except (nx.NetworkXNoPath, nx.NodeNotFound) as error:
        raise ValueError("No drivable OSM route connects these points.") from error
    if not paths:
        raise ValueError("No drivable OSM route connects these points.")

    features: list[dict[str, Any]] = []
    summaries: list[dict[str, Any]] = []
    for route_number, path in enumerate(paths, start=1):
        route_length = 0.0
        route_names: list[str] = []
        edge_count = 0
        for sequence, (u, v) in enumerate(zip(path, path[1:]), start=1):
            edges = graph.get_edge_data(u, v)
            if not edges:
                continue
            edge = min(edges.values(), key=lambda item: float(item.get("length", float("inf"))))
            length_m = float(edge.get("length", 0.0))
            route_length += length_m
            edge_count += 1
            name = edge.get("name")
            highway = edge.get("highway")
            osmid = edge.get("osmid")
            for value in name if isinstance(name, list) else [name]:
                if value and value not in route_names:
                    route_names.append(str(value))

            geometry = edge.get("geometry")
            if geometry is None:
                node_u, node_v = graph.nodes[u], graph.nodes[v]
                coordinates = [[float(node_u["x"]), float(node_u["y"])], [float(node_v["x"]), float(node_v["y"])]]
            else:
                coordinates = [[float(x), float(y)] for x, y in geometry.coords]
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": coordinates},
                    "properties": {
                        "route_id": route_number,
                        "sequence": sequence,
                        "osm_way_id": osmid,
                        "road_name": name,
                        "highway": highway,
                        "length_m": length_m,
                    },
                }
            )
        summaries.append(
            {
                "route_id": route_number,
                "distance_m": round(route_length, 1),
                "distance_km": round(route_length / 1000, 3),
                "segment_count": edge_count,
                "road_names": route_names,
                "routing_objective": "shortest mapped distance",
                "estimated_travel_time_minutes": None,
                "travel_time_note": "No traffic-aware travel time is available in Phase 3.",
            }
        )

    return {
        "type": "FeatureCollection",
        "features": features,
        "routes": summaries,
        "source": "OpenStreetMap road graph via OSMnx/Overpass",
        "attribution": "© OpenStreetMap contributors (ODbL)",
        "snap_distance_m": {
            "origin": round(float(origin_snap_m), 1),
            "destination": round(float(destination_snap_m), 1),
        },
    }


def snap_location_to_road(latitude: float, longitude: float) -> dict[str, Any]:
    """Snap a GPS coordinate to the nearest OSM driveable edge in the local graph."""
    import osmnx as ox
    from shapely.geometry import LineString, Point
    from shapely.ops import nearest_points

    with _graph_lock:
        graph = _download_drive_graph(round(latitude, 5), round(longitude, 5), 3_000)
    projected = ox.projection.project_graph(graph)
    point_projected, _ = ox.projection.project_geometry(
        Point(longitude, latitude), crs="EPSG:4326", to_crs=projected.graph["crs"]
    )
    edge_id, distance_m = ox.distance.nearest_edges(
        projected, X=point_projected.x, Y=point_projected.y, return_dist=True
    )
    u, v, key = edge_id
    edge = projected.get_edge_data(u, v)[key]
    geometry = edge.get("geometry")
    if geometry is None:
        node_u, node_v = projected.nodes[u], projected.nodes[v]
        geometry = LineString([(node_u["x"], node_u["y"]), (node_v["x"], node_v["y"])])
    snapped_projected = nearest_points(point_projected, geometry)[1]
    snapped_wgs84, _ = ox.projection.project_geometry(
        snapped_projected, crs=projected.graph["crs"], to_crs="EPSG:4326"
    )
    return {
        "type": "Feature",
        "geometry": {
            "type": "Point",
            "coordinates": [float(snapped_wgs84.x), float(snapped_wgs84.y)],
        },
        "properties": {
            "source": "OpenStreetMap drive network via OSMnx/Overpass",
            "snap_distance_m": round(float(distance_m), 1),
            "osm_way_id": edge.get("osmid"),
            "road_name": edge.get("name"),
            "highway": edge.get("highway"),
            "length_m": float(edge.get("length", 0.0)),
            "attribution": "© OpenStreetMap contributors (ODbL)",
        },
    }


def match_sensor_collection_to_roads(dataset: str) -> dict[str, Any]:
    """Match benchmark sensor points to their nearest OSM driveable road edge."""
    import osmnx as ox
    from geopandas import GeoSeries
    from shapely.geometry import LineString, Point
    from shapely.ops import nearest_points

    collection = sensor_collection(dataset)
    features = collection["features"]
    coordinates = [feature["geometry"]["coordinates"] for feature in features]
    center_lon = sum(point[0] for point in coordinates) / len(coordinates)
    center_lat = sum(point[1] for point in coordinates) / len(coordinates)
    radius_m = int(ceil(max(haversine_m(center_lat, center_lon, lat, lon) for lon, lat in coordinates) + 3_000))
    with _graph_lock:
        graph = _download_drive_graph(round(center_lat, 5), round(center_lon, 5), radius_m)
    projected = ox.projection.project_graph(graph)
    points = GeoSeries(
        [Point(longitude, latitude) for longitude, latitude in coordinates], crs="EPSG:4326"
    ).to_crs(projected.graph["crs"])
    edge_ids, distances = ox.distance.nearest_edges(
        projected, X=points.x.to_numpy(), Y=points.y.to_numpy(), return_dist=True
    )

    matched_features = []
    for original, point, edge_id, distance in zip(features, points, edge_ids, distances):
        u, v, key = edge_id
        edge = projected.get_edge_data(u, v)[key]
        attributes = original["properties"].copy()
        geometry = edge.get("geometry")
        if geometry is None:
            node_u, node_v = projected.nodes[u], projected.nodes[v]
            geometry = LineString([(node_u["x"], node_u["y"]), (node_v["x"], node_v["y"])])
        snapped = nearest_points(point, geometry)[1]
        snapped_wgs84, _ = ox.projection.project_geometry(
            snapped, crs=projected.graph["crs"], to_crs="EPSG:4326"
        )
        attributes.update(
            {
                "road_match_status": "matched" if float(distance) <= 250 else "review_distance",
                "snap_distance_m": round(float(distance), 1),
                "osm_way_id": edge.get("osmid"),
                "matched_road_name": edge.get("name"),
                "matched_highway_type": edge.get("highway"),
                "matched_edge_length_m": float(edge.get("length", 0.0)),
                "snapped_longitude": float(snapped_wgs84.x),
                "snapped_latitude": float(snapped_wgs84.y),
            }
        )
        matched_features.append(
            {"type": "Feature", "geometry": original["geometry"], "properties": attributes}
        )

    return {
        "type": "FeatureCollection",
        "features": matched_features,
        "source": "OpenStreetMap drive network via OSMnx/Overpass",
        "matching": "nearest mapped driveable edge in projected coordinates",
        "matched_within_250m": sum(f["properties"]["road_match_status"] == "matched" for f in matched_features),
        "review_over_250m": sum(f["properties"]["road_match_status"] != "matched" for f in matched_features),
        "attribution": "© OpenStreetMap contributors (ODbL)",
    }
