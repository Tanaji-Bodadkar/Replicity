# Phase 1 — Feasibility and data-source report

**Project:** Replicity — location-independent traffic prediction and forecasting  
**Status:** Research and data acquisition only  
**Prepared:** 12 December 2026

## Executive assessment

The requested product is technically feasible as a modular research system, but there is no identified free, open, global feed that supplies live road speeds everywhere and also grants permission to retain the feed for training. The project can start now with public California sensor datasets to build and evaluate forecasting methods. Those benchmarks cannot be presented as validated traffic predictions for an unobserved city such as Aurangabad.

The central data gap is local live traffic observations. OpenStreetMap supplies the road graph and geometry, not traffic speeds. A live provider must return structured observations and explicitly permit the intended storage and model-training use, or the project must gather its own moving-vehicle GPS samples. A browser's current coordinate alone identifies the user's position; it does not measure traffic on surrounding roads.

### Feasibility by requested feature

| Feature | Feasibility | What the data must contain |
|---|---|---|
| Historical pattern analysis | Feasible for covered sensor networks | Timestamped speed or flow, stable sensor/segment ID, and preferably coordinates |
| Live congestion | Feasible only where a structured live feed or sensors exist | Current speed/flow observations matched to road segments |
| 15/30/60-minute forecasts | Feasible where enough local history and live samples exist | Chronological observations, with gaps, units, and provenance preserved |
| Journey-time estimate | Feasible for a route through a mapped road graph | Route segment lengths and observed/predicted speeds; unsupported segments need a marked fallback |
| New-city generalization | Researchable, not guaranteed | Geographic features plus local calibration; report uncertainty and withhold claims where local evidence is absent |
| Alternative routes | Feasible after geospatial routing and segment forecasts | Several candidate routes and a predicted time/cost per traversed edge |

## Data inventory

### 1. METR-LA — recommended first benchmark

- **Coverage:** 207 freeway loop-detector locations in Los Angeles County.
- **Time span and cadence:** 34,272 time steps, approximately March–June 2012, at five-minute intervals.
- **Measures:** traffic speed time series (the common benchmark files use mph); sensor graph/adjacency and sensor-location metadata are distributed separately from some CSV mirrors.
- **Observed CSV schema:** first column is timestamp; remaining columns are sensor IDs whose values are speed readings. Sensor coordinates are not in this CSV; use the separately distributed sensor-location file.
- **Download:** [Zenodo record: METR-LA and PEMS-BAY CSVs](https://zenodo.org/records/5146275), [METR-LA.csv](https://zenodo.org/records/5146275/files/METR-LA.csv?download=1), and [DCRNN sensor graph/location files](https://github.com/liyaguang/DCRNN/tree/master/data/sensor_graph).
- **Size:** Zenodo lists the CSV at about 72.8 MB.
- **License/access:** the Zenodo record lists CC BY 4.0. Keep the citation and attribution with derived data. The DCRNN repository's MIT license applies to its code; it is not a substitute for the dataset's own license.
- **Use here:** baseline model development and short-horizon evaluation on a fixed freeway sensor graph.
- **Limit:** old, freeway-only, one US region; no evidence it represents Indian urban roads, motorcycles, mixed traffic, or current local conditions.

### 2. PEMS-BAY — recommended second benchmark

- **Coverage:** 325 freeway sensors in the San Francisco Bay Area.
- **Time span and cadence:** 52,116 time steps, approximately January–May 2017, at five-minute intervals.
- **Measures:** traffic speed time series; the download record also contains a Bay Area metadata CSV and a precomputed adjacency matrix.
- **Observed CSV schema:** first column is timestamp; remaining columns are sensor IDs with speed readings. `PEMS-BAY-META.csv` includes sensor IDs, coordinates, freeway/direction, length, lanes, and names.
- **Download:** [Zenodo record](https://zenodo.org/records/5146275), [PEMS-BAY.csv](https://zenodo.org/records/5146275/files/PEMS-BAY.csv?download=1), [PEMS-BAY-META.csv](https://zenodo.org/records/5146275/files/PEMS-BAY-META.csv?download=1), and [adj_mx_bay.pkl](https://zenodo.org/records/5146275/files/adj_mx_bay.pkl?download=1).
- **Size:** Zenodo lists the CSV at about 85.7 MB, metadata at about 43.9 KB, and adjacency at about 1.7 MB.
- **License/access:** the Zenodo record lists CC BY 4.0; retain attribution and source metadata.
- **Use here:** second-network benchmark to test whether a model transfers between two sensor graphs.
- **Limit:** still California freeway data; it is not a live feed and does not provide traffic labels for arbitrary OSM roads.

The dataset record lists both CSVs and the license. DCRNN documents the five-minute HDF5 representation and separate sensor locations, and reports standard 5/15/30/60-minute forecasting horizons. See the [Zenodo record](https://zenodo.org/records/5146275) and [DCRNN repository](https://github.com/liyaguang/DCRNN).

### 3. California PeMS — strongest free regional operational source

- Caltrans describes PeMS as near-real-time data from nearly 40,000 detectors and an archive with more than ten years of data. It includes detectors, incidents, lane closures, counts, and roadway inventory.
- **Access:** free account required; Caltrans says approvals typically take one to two business days.
- **Use here:** valuable source for California real-time/historical experiments and a practical live-feed integration study.
- **Limit:** California only; detector coverage is concentrated on managed freeway networks, not all roads or all countries. Check PeMS data-use terms before redistribution or model training.
- **Source:** [Caltrans PeMS data source](https://dot.ca.gov/programs/traffic-operations/mpr/pems-source).

### 4. TomTom Traffic Stats — historical commercial evaluation

- Provides route and area historical traffic analysis, including segment speeds, travel times, and traffic density; the MOVE Portal/API offers a 30-day evaluation and Batch offers a 60-day evaluation.
- The available data is historical, not a current ten-minute live archive; reports can lag recent conditions. The trial currently shown in the user's account is limited to 1–31 July 2026.
- **Use here:** evaluate a selected region and inspect a real historical report format; confirm terms for retaining results and model training before importing them into a long-lived training store.
- **Limit:** trial is temporary/limited; continued access and broader use are not a free/open data foundation.
- **Sources:** [Traffic Stats documentation](https://docs.tomtom.com/traffic-stats/documentation/product-information/introduction), [archive timing](https://docs.tomtom.com/traffic-stats/documentation/user-guide/how-it-works/data-archive-process), [pricing/products](https://docs.tomtom.com/pricing).

### 5. TomTom live traffic — current-segment display; retention needs product-specific confirmation

- The current API pricing lists 200,000 free monthly requests for traffic flow and incident tiles.
- Tiles are suitable for a visual current-traffic layer. The separate Flow Segment Data API returns structured current speed, free-flow speed, travel time, confidence, closure, and nearby segment geometry for one coordinate.
- **Use here:** current map display and single-segment status, returned ephemerally by the Phase 5 adapter.
- **Limit:** do not assume that the key's plan permits long-term retention or model training. Confirm the exact product/account terms before making an archive; see [Phase 5 live-location notes](PHASE5_LIVE_LOCATION.md).
- **Sources:** [TomTom pricing](https://docs.tomtom.com/pricing), [Flow Segment Data](https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/flow-segment-data), [TomTom product terms](https://www.tomtom.com/en-gb/legal/third-party-product-terms/).

### 6. OpenStreetMap / OSMnx — road geometry, not traffic

- OSM is global road-network data; OSMnx can download road networks and represent them as graphs for routing and geometry analysis.
- **License:** ODbL with attribution and share-alike obligations for qualifying derived databases.
- **Use here:** road geometry, length, connectivity, road class, map matching, route candidates, and rendering.
- **Limit:** OSM tags do not provide historical/live traffic speed or reliable current journey times. Public Overpass/Nominatim services have usage policies; for larger/offline extracts use a regional PBF provider such as Geofabrik or host services.
- **Sources:** [OSM copyright/license](https://www.openstreetmap.org/copyright), [OSMnx documentation](https://osmnx.readthedocs.io/).

### 7. Open-Meteo — optional weather feature

- Global weather forecast and historical weather are available through a no-key API. Free use is limited to non-commercial applications (currently under 10,000 calls/day) and data requires CC BY 4.0 attribution.
- **Use here:** optional context feature (rain/temperature) once local traffic data is available.
- **Limit:** weather is not a traffic measurement; it cannot substitute for speed/flow labels. Self-hosting is available if service limits become a problem.
- **Sources:** [Open-Meteo terms](https://open-meteo.com/en/terms), [data license](https://open-meteo.com/en/license).

### 8. Personal GPS observations — free, but sparse

- Browser/device geolocation can record the user's own position and, when available and actually moving, device-reported speed along that user's travelled path.
- **Use here:** opt-in personal probe observations for roads the user drives and as a way to validate location/matching.
- **Limit:** one device does not measure surrounding roads, traffic volume, or roads not travelled. A stationary coordinate is not a traffic observation. It should not be represented as a region-wide live feed.

### India-specific availability finding

The initial research did not identify a broadly reusable, open, nationwide Indian road-speed time series comparable to PeMS. Indian city open-data catalogs surfaced transport/accident, bus, or administrative datasets, but not a consistent global-format five-minute road-speed archive. City-specific traffic feeds should be evaluated individually for coverage, sampling, API access, and retention/training rights. This is a data gap, not proof that no local feed exists.

## Recommended Phase 1 acquisition

1. **Acquired:** `METR-LA.csv` (72,802,450 bytes) and `PEMS-BAY.csv` (85,718,439 bytes), plus `PEMS-BAY-META.csv` and `adj_mx_bay.pkl`. Their MD5 checksums match Zenodo's published values; see [data/raw/README.md](../data/raw/README.md). The separate 244 MB pretrained pickle was not downloaded.
2. Apply for a free PeMS account only if we decide California operational data is useful; it does not solve the global live-feed problem.
3. Finish one small TomTom Traffic Stats evaluation report (the available trial date range is July 2026) to inspect the report schema. Treat it as an evaluation source until its retention/training terms are confirmed.
4. Keep OSM road data and traffic observation data in separate datasets with explicit provider, license, timestamp, units, and location identifiers.

## Feasibility and modeling recommendation

1. Start with a time-of-week historical-average baseline and linear/RF/XGBoost models on a chronological 70/10/20 split. Report MAE/RMSE for speed and travel time; avoid MAPE when target values approach zero. Compare every learned model to the baseline.
2. Evaluate transfer by training on one California network and testing/fine-tuning on the other. This measures cross-network transfer, not global-city generalization.
3. Add a local city only after licensed local observations are available. For a new or sparse location, return a road-class/time-of-day prior with a clear low-confidence or insufficient-evidence status; do not claim a reliable local prediction.
4. Add 15/30/60-minute forecasts from timestamped segment observations. Use a numerical ML model for values; reserve an LLM for later grounded explanations.
5. Compute route travel time from the route's segment lengths and predicted speeds. Show coverage/uncertainty when some segments lack observations. Use OSMnx/NetworkX for route candidates, not for traffic speeds.
6. Consider GRU or a spatio-temporal graph model only after baselines are established. The classic DCRNN code is TensorFlow 1-era; prefer a maintained PyTorch implementation or a modern baseline rather than adopting that old environment as the app stack.

## Proposed modular architecture

```text
React + Leaflet UI
  ├── device GPS + destination search
  ├── OSM road/route graph (OSMnx/NetworkX)
  └── actual vs forecast congestion overlay + uncertainty
          ↓
FastAPI provider adapters
  ├── historical dataset import (license/provenance tracked)
  ├── live structured observations (approved source only)
  └── optional weather observations
          ↓
PostgreSQL/PostGIS (when local SQLite prototype outgrows it)
  ├── road segments and route graph references
  ├── timestamped observations and data-source/license metadata
  └── predictions, model versions, evaluation records
          ↓
Forecast pipeline: baseline → RF/XGBoost → GRU/GNN if justified
          ↓
Route time estimator + alternative-route ranker
          ↓
LLM explanation later; never the numeric forecasting model
```

## Phase gates and current state

- **Phase 1 acceptance:** METR-LA and PEMS-BAY were selected, downloaded, and checksum-verified; license/provenance, sampled schemas, coverage gaps, and live-source limits are recorded in this report and `data/raw/README.md`.
- **Phase 2:** preprocessing, missing-data treatment, unit normalization, temporal features, and chronological split manifests are implemented; see [Phase 2 data-engineering notes](PHASE2_DATA_ENGINEERING.md).
- Later phases remain geospatial matching, model training/evaluation, live-location/data integration, hybrid forecasting, AI explanations, and end-to-end deployment/testing.
- The existing UI/API contain earlier scaffolding and a historical profile prototype. They are not evidence of a trained model, a live traffic collector, or verified predictions.

## Phase 1 review gate

The user selected METR-LA and PEMS-BAY as the initial California-only research benchmarks. Phase 1 is ready for review. Phase 2 preprocessing/model development remains gated on the user's approval; the benchmarks do not provide local Indian traffic observations.
