# Phase 3 — geospatial integration

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Geospatial foundation implemented; review before Phase 4  
**Prepared:** 12 December 2026

## What is included

1. `scripts/build_sensor_geojson.py` joins the Phase 2 sensor IDs to benchmark coordinates and writes map-ready points in longitude/latitude order. It verifies that every sensor has valid coordinates and marks each as not road-matched until an actual OSM match is requested.
2. `apps/api/app/geospatial.py` provides OSM drive-graph extraction, nearest-edge GPS snapping, benchmark sensor-to-road matching, and distance-based route candidates.
3. The FastAPI endpoints expose those functions. The dashboard now has origin/destination inputs that accept place names or `latitude, longitude`, can use the selected map point as the origin, and draws returned route candidates.
4. `apps/api/pyproject.toml` adds the optional OSMnx dependency group. The normal API startup does not require OSMnx; install the extra to enable route and road-matching calls.

## Prepare benchmark sensor map points

Run from the repository root:

```powershell
python .\scripts\build_sensor_geojson.py
```

Outputs are in `data/processed/geospatial/`:

- `metr_la_sensors.geojson` — 207 sensor points from the [DCRNN METR-LA location file](https://github.com/liyaguang/DCRNN/blob/master/data/sensor_graph/graph_sensor_locations.csv).
- `pems_bay_sensors.geojson` — 325 sensor points from `PEMS-BAY-META.csv`.
- `index.json` — dataset/source summary.

The point geometry describes detector coordinates; it does not claim that an OSM road edge has already been matched. Retrieve the points through `GET /network/sensors/METR-LA` or `GET /network/sensors/PEMS-BAY`.

## Enable OSM road operations

From `apps/api` in PowerShell:

```powershell
python -m pip install -e ".[geo]"
```

Then restart the API. Calls query OpenStreetMap's Overpass service through OSMnx and cache road graphs in memory for the running API process.

| Endpoint | Result |
|---|---|
| `GET /network/snap-location?lat=...&lon=...` | Nearest driveable OSM road edge, snapped coordinate, and snap distance for a selected/device point |
| `GET /network/sensors/METR-LA/road-matches` | GeoJSON sensor points enriched with nearest OSM road name/type/way and match distance |
| `GET /network/sensors/PEMS-BAY/road-matches` | Same operation for Bay Area sensors |
| `GET /network/route-candidates?origin_lat=...&origin_lon=...&destination_lat=...&destination_lon=...&alternatives=3` | Up to three routes ranked by mapped distance, returned as per-road-link GeoJSON |

Routing is currently limited to origin/destination pairs within 50 km. It uses mapped driveable roads and shortest distance; it does not have observed or predicted traffic speeds, and the API deliberately returns no travel-time estimate. The dashboard shows that limitation beside the route results. Phase 4 forecasts will supply link speeds before travel-time ranking is meaningful.

The public OSM/Overpass services have their own usage limits and availability. Avoid frequent repeated regional downloads; route graphs are cached only while the API process is running. The map layer remains separate from traffic observations. Include [OpenStreetMap attribution and ODbL notice](https://www.openstreetmap.org/copyright) wherever OSM-derived data is displayed or distributed.

## Phase 4 gate

The Phase 3 code now contains the generic location-to-road and route workflows and the benchmark sensor geometry needed for spatial inspection. The point/road match and route endpoints make live Overpass calls only when invoked; they were not bulk-run during preparation. Before Phase 4, review whether the 50 km route bound, road-match distance fields, and California-only sensor overlays are suitable. Forecasting and traffic-aware route-time calculation are next; no traffic model is trained in this phase.
