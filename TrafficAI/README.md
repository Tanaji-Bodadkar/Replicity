# TrafficAI — Version 1

TrafficAI opens a map URL you are authorized to use in Chromium, captures the visible viewport, and counts red, orange, and green pixels with OpenCV. It saves the original screenshot, an annotated copy, and a JSON report.

The `vision/road_detector.py` module also cleans each color mask, groups connected pixels, filters tiny components, and draws numbered bounding boxes. These are **candidate colored components**, not verified roads or complete road segments. The JSON uses that wording and does not assign a confidence score.

## Install on Windows (PowerShell)

From `E:\Replicity\TrafficAI`:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
playwright install chromium
```

## Run

```powershell
python main.py
```

Paste an authorized traffic-map URL when prompted. Chromium opens visibly, waits eight seconds for tiles to render, then waits for you to press Enter in the terminal before capturing a 1920 × 1080 viewport. This gives you time to sign in, dismiss a consent prompt, and adjust the map. Playwright uses a fresh browser context and does not reuse your normal Chrome login. You can also pass the URL directly:

```powershell
python main.py --url "https://example.com/authorized-traffic-map"
```

By default the analysis scans the whole viewport, including controls and labels. To focus on the map area, pass a crop in screenshot pixels as `X,Y,W,H`:

```powershell
python main.py --roi 120,80,1500,900
```

The ROI coordinates are specific to the viewport and map layout. The annotated image outlines a non-default ROI.

### Optional OpenStreetMap road matching

If you know the exact geographic bounds visible inside the selected ROI, you can convert component centers to coordinates and query the nearest OSM drive-road edge. Install the optional GIS dependencies:

```powershell
python -m pip install -r requirements-geo.txt
```

Then provide bounds in `NORTH,SOUTH,EAST,WEST` order (decimal degrees):

```powershell
python main.py --roi 120,80,1500,900 --bounds 20.02,19.98,73.82,73.76
```

The bounds must describe the map-only ROI, not the entire browser viewport. Mapping assumes that the screenshot is an unrotated Web Mercator map at those exact bounds. It queries OpenStreetMap through OSMnx/Overpass and associates each colored component center with its nearest driveable road within 40 m by default; change that threshold with `--max-snap-distance`. Check the OSM/Overpass usage policies and include OSM attribution.

This is only a nearest-road association. A color blob can come from a map label/control, and even a blob near a road is not proof that the road is congested. The report records the OSM road geometry and match distance, but does not assign a calibrated confidence.

## Extract a road network for any place

The separate Phase 3 extractor downloads OSM drive-road edges around a user-entered place and writes road/node tables, GeoJSON, metadata, and an interactive Folium map. It does not add congestion values to those roads.

Install GIS dependencies if you have not already:

```powershell
python -m pip install -r requirements-geo.txt
```

From the `TrafficAI` folder, run interactively:

```powershell
python -m geospatial.road_network
```

Or provide the location and network distance directly:

```powershell
python -m geospatial.road_network --location "Nashik, Maharashtra, India" --distance 2000
```

The distance is the half-width of a rectangular bounding box around the geocoded location: `2000` requests an area about 4 km wide and 4 km tall, not a circular 2 km radius. The extractor supports any place name/address that OpenStreetMap can resolve. Output goes to `geospatial/output/`: timestamped road and node CSV/GeoJSON files, metadata JSON, and `road_network.html`.

`ROAD_00001` identifiers are unique only within one extraction. The CSV/GeoJSON retain OSM IDs and graph edge IDs for source-level matching. OSM roads and lengths are data from OpenStreetMap, not traffic-speed observations. The map uses OSM tiles and includes contributor attribution.

## Outputs

- `screenshots/traffic_<timestamp>.png` — original captured viewport.
- `results/analysis_<timestamp>.png` — screenshot annotated with the experimental color summary.
- `results/road_segments_<timestamp>.png` — bounding boxes around candidate colored components.
- `results/report_<timestamp>.json` — source host, capture time, ROI, pixel counts/shares, component detections, and limitations. If `--bounds` is supplied, it also includes nearest-OSM-road associations.

## Interpret results carefully

This version detects image colors and connected components; it does **not** recognize road geometry or measure vehicle speed. One road may split into several components, and nearby roads may merge into one box. It can count red controls, labels, or map features as traffic, while map themes, zoom, and provider styling can change the result. The reported classification is experimental and has no calibrated confidence. Do not treat it as actual congestion percentage, an official traffic measurement, or a forecast. Road identification requires map calibration and GIS matching, then evaluation against independently labeled observations.

Use only map views and traffic visualizations for which you have permission to capture and analyze screenshots. This script does not bypass login, access controls, or provider restrictions. It does not save browser cookies or credentials.
