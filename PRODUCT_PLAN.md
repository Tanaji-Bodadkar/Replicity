# Replicity — AI Traffic Prediction and Forecasting

## Product goal

Build a location-independent traffic forecasting system that combines historical and permitted live traffic observations with road-network context. The system will forecast speed and congestion 15, 30, and 60 minutes ahead, estimate route travel time, show actual and forecast congestion on an interactive map, and later explain results with an LLM. It must identify low-data locations and communicate uncertainty rather than imply unsupported local accuracy.

## User capabilities

- Share current GPS location and enter/select a destination.
- View the road network and candidate routes.
- Compare historical patterns with current structured traffic readings where a permitted live source exists.
- Forecast speed/congestion at 15/30/60 minutes and estimate journey time.
- Highlight congested route segments and recommend an alternative route when route data coverage supports it.
- Ask for a plain-language explanation grounded in model outputs and data provenance.

## Data rules

- OSM/OSMnx provides roads, geometry, connectivity, and lengths; it does not provide historical/live traffic speed.
- Keep road data and traffic observations as distinct sources with source, license, timestamp, unit, segment ID, and quality metadata.
- TomTom traffic tiles in the current prototype are a visual layer only. Do not archive the live tile/feed for training unless the applicable license expressly permits it.
- The TomTom Traffic Stats trial is a candidate historical source for evaluation; confirm terms before long-term retention/model training. It is not a ten-minute live feed.
- Browser GPS identifies the user's position. It yields a traffic-speed observation only when the device is moving and reports usable speed; it does not observe surrounding roads.
- Do not use an LLM to generate numeric traffic forecasts. Numerical values come from validated observations and trained models.

## Proposed architecture

1. **Web UI:** React, Leaflet, device location, destination search, actual/forecast map overlays, route time estimates, confidence and source labels.
2. **Geospatial layer:** Python, OSMnx, GeoPandas, NetworkX; extract OSM road graph, map-match observations, generate candidate routes, and retain segment geometry/length/class.
3. **Data acquisition:** provider adapters for historical imports, authorized structured live traffic, optional weather, and user-owned GPS probe samples. Keep API keys server-side.
4. **Data engineering:** Pandas/NumPy cleaning, timestamp/unit normalization, missing-value handling, segment aggregation, temporal and road features, and source manifests.
5. **Storage:** SQLite for local prototype; PostgreSQL/PostGIS for larger spatial/time-series workloads.
6. **Forecasting:** historical-average baseline first; then Linear Regression, Random Forest, and XGBoost. Evaluate GRU/LSTM or graph/spatio-temporal models only after the baselines and local data support them.
7. **Route estimate:** sum predicted segment travel times (`length / predicted speed`) along candidate routes. Mark unknown segments and expose uncertainty.
8. **AI explanation (later):** optional hosted or local LLM explains structured prediction outputs and evidence; it does not replace the forecasting model.

## Forecasting and evaluation

- Targets: average segment speed, derived congestion class/index, optional traffic volume when available, and route travel time.
- Forecast horizons: 15, 30, and 60 minutes. The live observation polling interval is a separate configuration and will be selected based on provider limits and data availability.
- Features: recent live speed/flow lags, historical same-time/day profiles, time/day, road class, segment graph context, weather, and past prediction error where available.
- Compare every model with a historical-average baseline using chronological train/validation/test splits (no random time shuffling).
- Metrics: MAE/RMSE, R², classification accuracy, route-time error, and inference latency. Use MAPE only when targets are safely nonzero.
- Cross-city testing measures transfer, not guaranteed accuracy in a new city. Require local calibration and report uncertainty or insufficient evidence.

## Development phases and gates

1. **Research and data acquisition:** inventory sources, quality, coverage, license, schema, downloads, and limitations. Delivered in the [Phase 1 data-source report](docs/PHASE1_DATA_SOURCE_REPORT.md) with both selected benchmarks.
2. **Data engineering:** reproducible import/cleaning, missing values, EDA, normalized schema, temporal features, and chronological splits. Initial pipeline and artifacts are documented in [Phase 2 data engineering](docs/PHASE2_DATA_ENGINEERING.md); review this stage before Phase 3.
3. **Geospatial integration:** OSM road extraction, graph, sensor/road matching, GPS matching, route generation. Initial API and dashboard integration is documented in [Phase 3 geospatial integration](docs/PHASE3_GEOSPATIAL.md); OSM road operations are on-demand and require the optional `geo` dependencies.
4. **Machine learning:** baselines, Random Forest/XGBoost, evaluation, then deep/graph model experiments if justified. Initial baseline and XGBoost experiments on both benchmarks are documented in [Phase 4 model evaluation](docs/PHASE4_MODEL_EVALUATION.md); zero-shot cross-network results are included.
5. **Live location integration:** GPS, destinations, provider adapter, licensed live feed, and segment matching. Phase 5 adds an ephemeral TomTom nearest-segment read and ten-minute in-page refresh; details are in [Phase 5 live location](docs/PHASE5_LIVE_LOCATION.md).
6. **Hybrid forecasting:** combine historical context and current observations, compute journey time, handle missing readings, and display uncertainty. A validation-calibrated benchmark profile/live-speed blend, uncertainty estimates, and a link-coverage route-time API are documented in [Phase 6](docs/PHASE6_HYBRID_FORECASTING.md); the arbitrary-location dashboard is not yet connected to them.
7. **AI integration:** a grounded dashboard assistant is implemented in [Phase 7](docs/PHASE7_AI_ASSISTANT.md). It answers from the selected live segment and OSM route distances, with an optional server-side OpenAI-compatible LLM and a deterministic evidence-summary fallback. Historical snapshot retrieval and location-specific forecasts are still unavailable.
8. **Deployment and validation:** test multiple geographies, latency, operational limits, documentation, and deployment.

## Current implementation status

- The React/Leaflet dashboard and location selector exist. OSM is the basemap; a TomTom traffic-tile proxy is present but requires a key and is for display only.
- FastAPI stores monitoring locations and timestamped structured snapshots and computes a transparent speed-ratio congestion score.
- A prototype historical typical-pattern endpoint compares saved observations for the same local weekday and 15-minute slot. It is not a trained model and is not a live forecast.
- No permitted persistent live-traffic collector or arbitrary-location traffic-aware route-time flow is connected. A single-segment TomTom read is displayed ephemerally, subject to the configured key. Benchmark-only baseline, XGBoost, and hybrid calibrations are trained/evaluated; the benchmark hybrid endpoint and generic link-coverage route-time endpoint are not yet wired to the dashboard. Phase 7 adds `/assistant/ask` and the dashboard chat; the external LLM is optional and requires server-side `LLM_API_KEY` and `LLM_MODEL` configuration.
- Phase 1 research is documented. METR-LA, PEMS-BAY, PEMS-BAY metadata, and the Bay Area adjacency matrix are downloaded in `data/raw/` and checksum-verified against Zenodo; see `data/raw/README.md`.
- Phase 2 preprocessing is implemented in `scripts/preprocess_benchmarks.py`; generated Parquet matrices, temporal features, sensor metadata, and split manifests are under `data/processed/` and excluded from version control. Zero sentinels are masked as missing, and no imputation is applied.
- Phase 3 provides benchmark sensor GeoJSON, GPS-to-OSM edge snapping, on-demand sensor edge matching, distance-ranked OSM route candidates, and a dashboard route planner. It does not produce traffic-aware travel times; those require Phase 4 predictions.
- Phase 4 trained per-horizon XGBoost benchmark models and compared them with persistence and a training-only time-of-week baseline. Results are mixed at 60 minutes; zero-shot transfer beats target-network persistence in MAE in only one of six cases and remains worse than that target's time-of-week baseline. Models remain research artifacts and are not local/live traffic predictions.
- Phase 5 adds `/traffic/flow-segment`, which returns current data for the nearest segment to one selected point. The dashboard replaces the latest in-memory result every 10 minutes and does not retain it for history/training. The API key is not present in `apps/api/.env` in the workspace inspected; a server-injected key may still be set separately.
- Phase 6 adds a historical-profile/live-speed residual blend, validation-calibrated uncertainty intervals, and full-link-coverage route-time calculation. The benchmark backtest beats persistence at all six horizons, but does not beat XGBoost at 15 minutes. Neither the calibrated models nor route-time endpoint produce local forecasts for arbitrary locations until local history and road-link forecasts are available.
- Phase 7 adds an evidence-grounded dashboard chat with visible evidence facts and an explicit deterministic fallback. It can discuss the current selected TomTom segment and OSM route distances only; it cannot answer historical trend, local forecast, or traffic ETA questions until those data flows are available.

## Phase 1 source note

The recommended initial research benchmarks are METR-LA and PEMS-BAY. They are free downloadable California freeway sensor datasets at five-minute cadence, suitable for baseline forecasting and cross-network evaluation, but they do not validate India-specific or general worldwide performance. For detailed dataset properties, live-feed limitations, and fallback options, see [docs/PHASE1_DATA_SOURCE_REPORT.md](docs/PHASE1_DATA_SOURCE_REPORT.md).
