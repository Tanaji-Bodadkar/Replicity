"""Optionally map image-component centers to nearby OpenStreetMap road edges."""

from __future__ import annotations

import math
from typing import Any


def _lat_to_mercator_y(latitude: float) -> float:
    latitude_radians = math.radians(latitude)
    return math.log(math.tan(math.pi / 4 + latitude_radians / 2))


def pixel_to_lon_lat(
    pixel_x: float,
    pixel_y: float,
    roi: tuple[int, int, int, int],
    bounds: tuple[float, float, float, float],
) -> tuple[float, float]:
    """Convert pixel coordinates to WGS84 using known Web Mercator viewport bounds.

    `bounds` order: north, south, east, west. Bounds must describe the map-only ROI.
    """
    north, south, east, west = bounds
    x, y, width, height = roi
    if north <= south or east <= west:
        raise ValueError("Map bounds must have north > south and east > west.")
    if max(abs(north), abs(south)) >= 85.05112878:
        raise ValueError("Web Mercator map bounds must stay between 85.0511° N and S.")
    fraction_x = min(max((pixel_x - x) / max(width - 1, 1), 0.0), 1.0)
    fraction_y = min(max((pixel_y - y) / max(height - 1, 1), 0.0), 1.0)
    longitude = west + fraction_x * (east - west)
    north_y = _lat_to_mercator_y(north)
    south_y = _lat_to_mercator_y(south)
    mercator_y = north_y + fraction_y * (south_y - north_y)
    latitude = math.degrees(2 * math.atan(math.exp(mercator_y)) - math.pi / 2)
    return longitude, latitude


def map_components_to_osm(
    segments: list[dict[str, Any]],
    roi: tuple[int, int, int, int],
    bounds: tuple[float, float, float, float],
    max_snap_distance_m: float = 40.0,
) -> list[dict[str, Any]]:
    """Attach nearest mapped drive-road metadata where a component center is close.

    A nearest-edge match is only a spatial association; it does not prove that the
    component is traffic on that road. OSMnx queries public Overpass services.
    """
    if not segments:
        return []
    if max_snap_distance_m <= 0:
        raise ValueError("Maximum road snap distance must be positive.")
    north, south, east, west = bounds
    if north <= south or east <= west:
        raise ValueError("Map bounds must have north > south and east > west.")

    try:
        import osmnx as ox
        from shapely.geometry import LineString, Point
    except ImportError as error:
        raise RuntimeError(
            "OSM mapping requires the optional package: python -m pip install -r requirements-geo.txt"
        ) from error

    # OSMnx v2 expects (west, south, east, north).
    graph = ox.graph.graph_from_bbox((west, south, east, north), network_type="drive", simplify=True)
    projected = ox.projection.project_graph(graph)
    coordinates = [pixel_to_lon_lat(*segment["center"], roi, bounds) for segment in segments]
    projected_points = [
        ox.projection.project_geometry(Point(lon, lat), crs="EPSG:4326", to_crs=projected.graph["crs"])[0]
        for lon, lat in coordinates
    ]
    edge_ids, distances = ox.distance.nearest_edges(
        projected,
        X=[point.x for point in projected_points],
        Y=[point.y for point in projected_points],
        return_dist=True,
    ) if projected_points else ([], [])

    mapped: list[dict[str, Any]] = []
    for segment, (longitude, latitude), edge_id, distance in zip(
        segments, coordinates, edge_ids, distances, strict=True
    ):
        u, v, key = edge_id
        edge = projected.get_edge_data(u, v)[key]
        geometry = edge.get("geometry")
        if geometry is None:
            node_u, node_v = projected.nodes[u], projected.nodes[v]
            geometry = LineString([(node_u["x"], node_u["y"]), (node_v["x"], node_v["y"])])
        road_wgs84, _ = ox.projection.project_geometry(
            geometry,
            crs=projected.graph["crs"],
            to_crs="EPSG:4326",
        )
        road_coordinates = [[float(lon), float(lat)] for lon, lat in road_wgs84.coords]
        snap_distance = float(distance)
        match = {
            "status": "matched" if snap_distance <= max_snap_distance_m else "too_far",
            "osm_way_id": edge.get("osmid"),
            "road_name": edge.get("name"),
            "highway": edge.get("highway"),
            "snap_distance_m": round(snap_distance, 1),
            "component_center_lon_lat": [round(longitude, 7), round(latitude, 7)],
            "nearest_road_geometry": {"type": "LineString", "coordinates": road_coordinates},
            "attribution": "© OpenStreetMap contributors (ODbL)",
            "notice": "Nearest mapped road only; not verification that traffic pixels belong to this road.",
        }
        enriched = dict(segment)
        enriched["osm_match"] = match
        mapped.append(enriched)
    return mapped
