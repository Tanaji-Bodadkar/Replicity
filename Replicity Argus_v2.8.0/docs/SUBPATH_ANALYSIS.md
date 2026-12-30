# Subpath analysis (Links → Subpaths)

Added 2026-12-18 at the user's request: import subpaths (start and end coordinates) from a workbook such as
`lucknow/Phase1_Subpaths_Start_End_LatLong.xlsx`, or type them in, and analyse them with the traffic observations Argus
already stores for every snapshot.

## What it does

A **subpath** is a path between a start and an end coordinate, for example a travel-time subpath of a traffic model,
a survey route or a corridor section. For every subpath Argus:

1. finds the path on the project's OpenStreetMap road network (one-way streets respected);
2. compares the route length with the reference length from the file (within 5 %, review 5–10 %, mismatch over 10 %);
3. reads the traffic colour of every 20 m stretch of the route in every snapshot of the selection (dates, time window,
   weekdays from the filter bar);
4. reports, per snapshot and as a summary, how much of the route was observed, how much of the observed part was slow,
   heavy or severe, how often the subpath was congested, and where along the route congestion recurs.

**What it does not do:** subpath results are traffic **colour classes** along the route. They are not travel time,
speed or delay, which need a routing service with traffic data or probe data. Travel-time columns in an imported file
(for example `travel_time`, `historic`, `api_distance` from a Mapbox collection) are not imported as Argus results.
Argus makes no network requests for this feature: it uses the stored OSM network and the stored snapshots only.

## Using it

Open **Links**, press **Subpaths** in the header.

* **Import…** — choose an `.xlsx`, `.xlsm`, `.csv`, `.tsv` or `.txt` file. Argus finds the header row and the columns,
  shows a preview with the rows it will import and the rows it skips (with the reason), and lets you change the
  sheet, the header row, every column and the length unit. If a subpath ID exists already you choose to update it, add
  the row as a new subpath, or skip it. Old `.xls` files must be saved as `.xlsx` or `.csv` first.
* **Add** — type the start and end as `latitude, longitude` (decimal degrees, WGS84), degrees-minutes-seconds, or a
  Google Maps link; or pick them on the map (crosshair buttons; Esc cancels). Pasting a Google Maps **directions** link
  (`…/maps/dir/<lat,lon>/<lat,lon>/…`) into either field fills the start, the end and any stops in between. Numbers
  that only fall inside the study area the other way round are read as `longitude, latitude` and flagged. Via points
  force the route through another road. The route is previewed while you type. Tick *Also add the opposite direction*
  to add B → A at the same time.
* Click a subpath (list or map) for its route check, the roads it follows, the chart of congested share per snapshot,
  the snapshot table and the Argus links along it. Click a point in the chart or a row in the table to colour the
  route by that snapshot; otherwise the route is coloured by how often each stretch was congested.
* **Edit**, **Reverse** (adds the opposite direction), **Remove** (the subpath is moved aside, not erased).
* **Export → Subpaths** (title bar) — one row per subpath and snapshot (CSV), one row per subpath (CSV), routes with results (GeoJSON), or a
  blank template (CSV).
* The sliders button sets the joining distance (10–200 m, default 50 m) and the route choice (prefer main roads,
  default; or shortest). Validity and congestion thresholds and class weights are the link settings in
  *Analysis settings*, so subpaths and links are judged alike.

## Input files

Argus looks for a header row in the first 25 rows of each sheet and recognises these columns (case, spaces,
underscores and units in brackets are ignored):

| Role | Header examples |
|---|---|
| Start latitude / longitude | `Start Lat`, `Start Long`, `start_lat`, `start_lon`, `Origin Latitude`, `lat1`, `y1` / `x1` |
| End latitude / longitude | `End Lat`, `End Long`, `end_lat`, `end_lon`, `Destination Longitude`, `lat2`, `y2` / `x2` |
| Two header rows | `Start` over `Latitude`, `Longitude`; `End` over `Latitude`, `Longitude` (merged cells) |
| Start / end in one cell | `Start` / `End`, `Origin coordinates` holding `26.900392, 80.873282` |
| Subpath ID | `Subpath`, `Subpath ID`, `subpath_id`, `Subpath Name`, `Link ID`, `ID`, `Sr No` |
| Route / corridor | `Route`, `Route name`, `Corridor` |
| Direction / description | `Direction`, `Description`, `Name` |
| From / to (names) | `From`, `To`, `Origin`, `Destination` |
| Reference length | `Length (km)`, `Distance(m)`, `distance`, `Route length`; not `api_distance`, `straight…`, `deviation…`, `speed…` |
| Map link | `Google Maps (start to end)`, `Map link`, `URL` — used when there are no coordinate columns |

* The length unit comes from the header (`km`, `m`) or, without one, from the values (a median above 50 means metres);
  the preview says which and you can change it. When both a metres and a kilometres column exist, metres is used.
* Merged cells (for example a route name shared by both directions) are filled from the merged range.
* Rows repeating the same subpath ID and coordinates (a results file with one row per collection time) become one
  subpath.
* Latitude and longitude written the wrong way round are swapped when only the swapped point is valid or inside the
  study area; the preview says so.
* Rows without valid coordinates, with the same start and end, or out of range are skipped and listed with the reason.

Checked with the three layouts in the project folder: `Phase1_Subpaths_Start_End_LatLong.xlsx` (title rows above the
header, merged route cells, length in km), `Subpath_coordinates_v4.5.xlsx` (two header rows, length in m and km) and
the Mapbox results CSV (one row per collection time, length in m).

## Method

**Storage.** `<project>/subpaths/subpaths.json` holds the definitions (Argus ID `SP0001`…, your ID, route, name,
from / to, start, end, via points, reference length, notes, source file and row), the settings, removed items with the
time, and a log of the imports. It is written atomically (temporary file, then rename). Existing project files are not
changed; projects without the folder work as before.

**Routing** (`app/modules/subpaths/lib/subpaths.js`, `buildGraph`, `route`). The OSM ways of `context/network.json` form a directed graph
in the local projection used for the observation bins (forward edges always, backward edges unless the way is one-way).
Each point joins the nearest road within the joining distance; when several roads are near, the joining distance
counts double against road length in the choice. The least-cost path is found with an A* search (straight-line
distance as the lower bound). With *prefer main roads*, the cost of unclassified roads is length × 1.1, residential and
living streets × 1.25, service and unknown roads × 2 (other roads × 1); *shortest* uses length only. Turn restrictions
and access restrictions are not modelled. The route is a list of way pieces with chainage, in the same 20 m bins as
the observations.

**Length check.** `deviation = 100 × (L_argus − L_ref) ÷ L_ref`; |deviation| ≤ 5 % within, ≤ 10 % review, otherwise
mismatch. These are the bands of the distance check in `mapbox_collector_phase1_v3.py`, so both checks read alike.

**Measurement** (`measure`, `analyse`). For each snapshot whose observations were matched to the current road network,
every 20 m bin on the route has a class: not observed, free, slow, heavy or severe. Per snapshot:

| Figure | Definition |
|---|---|
| coverage | observed length ÷ route length |
| valid | coverage ≥ link coverage threshold (default 0.5) |
| congested share | (slow + heavy + severe) length ÷ observed length |
| heavy share | (heavy + severe) length ÷ observed length |
| congestion index | 100 × Σ wₖ·lengthₖ ÷ observed length, w = 0 / 0.4 / 0.75 / 1 (link and ward weights) |
| congested | valid and congested share ≥ link congested-share threshold (default 0.3) |
| longest congested stretch | longest run of slow-or-worse bins (an unobserved or free bin ends a run) |

Summary over the selection: congestion frequency = congested ÷ valid; means of congested share, heavy share and index
over valid snapshots; maximum index and its snapshot; mean coverage over snapshots with observations; congestion hours
= congested × interval ÷ 60 (interval = median gap between snapshots of the same day); peak hour = hour with the highest
congested ÷ valid ratio among hours with at least 2 valid snapshots; sufficiency high with ≥ 10 valid snapshots, medium
with ≥ 3. The profile along the route gives, for each 20 m bin, the share of valid snapshots with that bin slow or worse
among those in which it was observed.

**Missing data.** A bin without colour is *not observed*; it is never counted as free flow. Snapshots without
observations, or matched to an older road network, are listed as such and not used. The metric definitions are in the
metric registry (`app/modules/explain/lib/metrics/registry.js`, category *Subpaths*, IDs `sp.*`).

## Exports

`<project>_subpaths_by_snapshot_<date>.csv` — one row per subpath and snapshot. Definition columns first, so the file
can be joined to other subpath tables by `subpath_id` and time:

`subpath_id, argus_id, route, subpath, from, to, start_lat, start_lon, end_lat, end_lon, reference_length_m,
argus_route_length_m, length_deviation_pct, length_check, snap_start_m, snap_end_m, one_way_share_pct, via_roads,
snapshot_date, snapshot_time, snapshot_local (ISO 8601 with the project's UTC offset), captured_at_utc, observation,
valid, congested, coverage_pct, observed_m, unobserved_m, free_m, slow_m, heavy_m, severe_m, congested_m,
congested_share_pct, heavy_share_pct, congestion_index, worst_class, longest_congested_m`

`<project>_subpaths_summary_<date>.csv` — one row per subpath: the definition columns plus `snapshots,
with_observations, valid, congested, congestion_frequency_pct, mean_congested_share_pct, mean_heavy_share_pct,
mean_congestion_index, max_congestion_index, max_index_at, mean_coverage_pct, congestion_hours, peak_hour, sufficiency`.

`<project>_subpaths_routes_<date>.geojson` — the routes as LineStrings (RFC 7946) with the summary as properties and a
note that the values are colour classes, not travel time.

## Check on the Lucknow data (copy of the project, 17 snapshots)

Run on a copy of `Documents/Replicity Argus/Projects/lucknow` (the project itself was not changed) with
`lucknow/Phase1_Subpaths_Start_End_LatLong.xlsx`: 8 subpaths imported, all routed, all within 5 % of the reference
length. Snapshots: 2026-12-17 18:38 and 2026-12-18 12:55–14:05 and 18:35 (17 in all).

| Subpath | Direction | Ref. (m) | Argus (m) | Dev. | Valid | Congested | Mean cong. share | Mean index | Cov. |
|---|---|---|---|---|---|---|---|---|---|
| 143952 | Prakash fuel station → Kudiya Ghat | 5670 | 5658.7 | −0.20 % | 16 | 0 | 0.1 % | 0.1 | 87.6 % |
| 143955 | Kudiya Ghat → Prakash fuel station | 5670 | 5664.0 | −0.11 % | 16 | 0 | 1.4 % | 1.1 | 84.1 % |
| 143956 | Kudiya Ghat → Daliganj Chauraha | 1460 | 1436.8 | −1.59 % | 16 | 0 | 7.5 % | 4.4 | 87.5 % |
| 143957 | Daliganj Chauraha → Kudiya Ghat | 1500 | 1531.8 | +2.12 % | 16 | 1 | 18.4 % | 9.7 | 78.0 % |
| 143958 | Daliganj Chauraha → HSM | 1550 | 1546.8 | −0.21 % | 16 | 0 | 8.0 % | 5.2 | 77.0 % |
| 143959 | HSM → Daliganj Chauraha | 1500 | 1498.6 | −0.09 % | 17 | 3 | 17.4 % | 9.6 | 71.1 % |
| 143960 | HSM → CA | 3200 | 3202.3 | +0.07 % | 17 | 0 | 9.3 % | 7.4 | 89.4 % |
| 143961 | CA → HSM | 3180 | 3176.1 | −0.12 % | 17 | 0 | 9.8 % | 8.2 | 66.1 % |

In the 2026-12-17 18:38 snapshot the first three routes had too little colour to be valid (coverage below 50 %); they
are left out, not counted as free flow. These figures describe 17 snapshots on two days; they are not a typical day.

## Limitations

* Turn restrictions, U-turn bans and access restrictions are not modelled; add via points where the route differs
  from the intended path (the length check shows where).
* On two-way roads drawn as a single line the map colour cannot be told apart by direction; both directions of a
  subpath read the same colour there. The detail view shows the share on one-way roads.
* Roads missing from OpenStreetMap cannot be used; a point farther than the joining distance from every road is not
  routed.
* All limitations of the colour observations apply (provider categories, 22 m matching, parallel roads and flyovers).

## Tests

* `test/unit/subpaths/subpaths.test.js` — XLSX reading (shared strings, merged cells, title rows), the three header layouts,
  CSV quoting, swapped coordinates, map links, the store (update by ID, reverse, removal), routing on a synthetic grid
  (one-way streets, same-road path, via point, snap distance, errors), the measurement (lengths by class, unobserved ≠
  free, thresholds, missing and stale snapshots, profile) and the exports.
* `test/unit/explain/metrics-registry.test.js` — the `sp.*` entries name functions that exist.
* `test/e2e/run-e2e-subpaths.js` — drives the real app: empty state, import dialog, list, detail, snapshot colouring,
  directions link and swapped coordinates in the form, adding by hand with the reverse, exports checked independently.
  Run without arguments for a synthetic test project (labelled synthetic), or with
  `--project <copy of a project> --table <xlsx|csv>` for real data (the source folder is only read).
