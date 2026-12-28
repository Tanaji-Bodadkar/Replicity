# Methodology & References — reference register

Generated from the metric registry (`app/modules/explain/lib/metrics/registry.js`, methodology version **AM-2026.13**) by `scripts/gen-metric-docs.js`. Do not edit by hand.

## How to read this register

Argus separates four things for every figure (Methodology & References screen):

1. **Data source** — where the observation came from (traffic map tiles, OpenStreetMap, an imported survey, user GIS data, project-generated data).
2. **Calculation source** — the computation (percentage, length-weighted mean, spatial intersection, pixel classification, temporal aggregation, statistics, clustering).
3. **Scientific or technical reference** — a publication or official document that supports a named part of the method. Listed below with its verification status.
4. **Argus-specific methodology** — custom formulas, weights, thresholds and algorithms developed for Argus. They are labelled as such; no reference below makes them an industry standard.

Reference status:

* **verified** — bibliographic details and the cited content were checked on a primary or official source on the access date;
* **bibliographic** — the publication exists as cited, but the specific content was not checked;
* **pending** — not checked yet; not used as support for any method.

Argus does **not** derive vehicle counts, traffic volume, demand, capacity, measured speed, travel time or level of service from traffic colours. Those figures are listed in the calculation inventory as *not supported*, with the reason. The travel times, delays and speeds of subpaths are not among them: they have another source, the Mapbox Directions API (entries `tt.*`).

## Methodology labels

| Label | Entries |
|---|---|
| Verified external methodology | 2 |
| Standard mathematical calculation | 100 |
| Argus-specific derived metric | 35 |
| Configurable empirical threshold | 28 |
| Estimated value | 13 |
| Experimental methodology | 1 |
| External reference pending verification | 1 |
| Setting of the project or of Argus | 43 |

## Data types

| Type | Meaning | Entries |
|---|---|---|
| Observed | Read directly from the captured traffic map (colour classes of pixels), the clock, or the downloaded files. Not measured speed or volume. | 17 |
| Derived (calculated) | Calculated by Argus from observed data with a stated formula. | 145 |
| Estimated | An approximation with stated assumptions (for example storage per capture, spot length, peak hour limited to captured hours). | 13 |
| Proxy indicator | Stands in for a quantity Argus cannot observe (colour classes as a proxy for speed relative to normal conditions). | 3 |
| Assumed value | A fixed parameter chosen by Argus or the user (weights, thresholds). | 0 |
| Simulated | Produced by the development tile simulator; never real traffic. | 0 |
| Calibrated | Tuned against sample data (the colour bands were calibrated on Google traffic tiles over Chh. Sambhajinagar on 12/12/2026). | 0 |
| Setting | A value you can change. It is not a measurement. | 43 |
| From Mapbox | Returned by the Mapbox Directions API and stored without change. Mapbox estimates it from traffic data; it is not a measured vehicle run. | 2 |

## References

| Key | Reference | Author or organisation | Year | Edition / version | Section verified | URL or DOI | Accessed | Status | Relevance | Cited by |
|---|---|---|---|---|---|---|---|---|---|---|
| `gmaps-traffic-help` | Use layers to find places, traffic, terrain, biking & transit (Google Maps Help) | Google LLC | online, undated | web page | Traffic layer colours | https://support.google.com/maps/answer/3092439 | 2026-12-18 | verified | States the meaning of the traffic colours Argus classifies: green = no traffic delays, orange = medium amount of traffic, red = traffic delays; the darker the red, the slower the traffic. It gives no speed thresholds. | `px.traffic`, `px.free`, `px.slow`, `px.heavy`, `px.severe`, `ci`, `slowShare`, `ward.wci`, `param.provider` |
| `gmp-tiles-policy` | Map Tiles API Policies; Google Maps Platform Terms of Service §3.2.3 | Google LLC | online | web pages | §3.2.3 data handling | https://developers.google.com/maps/documentation/tile/policies | 2026-12-18 | verified | Google Maps content must not be exported, extracted or scraped for use outside the Services (examples: pre-fetching, indexing, bulk downloading tiles); caching only as expressly permitted; Map Tiles API not for image analysis. Relevant to the permission basis of the "google" traffic source. | – (listed for context only) |
| `tomtom-flow-tiles` | Traffic API — Raster Flow Tiles | TomTom | online | Traffic API v4 documentation | styles absolute / relative / relative0 | https://developer.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles | 2026-12-18 | verified | Relative styles colour roads by speed relative to free-flow speed (relative0 recommended). The band limits and colours were not re-checked; Argus has not calibrated its colour bands on TomTom tiles. | `link.speed`, `param.provider` |
| `osm-highway` | Key:highway | OpenStreetMap Wiki contributors | online | wiki page | highway values | https://wiki.openstreetmap.org/wiki/Key:highway | 2026-12-18 | verified | Defines the road classes (motorway, trunk, primary, secondary, tertiary, unclassified, residential…) as a hierarchy of importance. Argus ranks and groups them. | `sa.roadKmByClass`, `congKm`, `link.length`, `link.dir`, `sp.routeLength`, `sp.oneway` |
| `osm-tiles` | Slippy map tilenames | OpenStreetMap Wiki contributors | online | wiki page | tile numbers ↔ lon/lat | https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames | 2026-12-18 | verified | Web Mercator (EPSG:3857) z/x/y tiles of 256 px, latitude limit ±85.0511°: the tile grid Argus captures. | `sa.tiles`, `sa.viewTiles` |
| `overpass` | Overpass API | OpenStreetMap Wiki contributors | online | wiki page | – | https://wiki.openstreetmap.org/wiki/Overpass_API | – | pending | Service Argus uses to download OSM roads, junctions, land use and places. | `param.contextAge` |
| `worldcover` | ESA WorldCover 10 m 2021 v200 | Zanaga, D. et al. (VITO, Brockmann Consult, Gamma Remote Sensing, IIASA, Wageningen University, ESA) | 2022 | v200 | – | https://doi.org/10.5281/zenodo.7254221 | 2026-12-18 | verified | Land-cover classes at 10 m for 2021 (11 classes, CC BY 4.0) used for land-cover shares. | `sa.landcover`, `ctx.landcover` |
| `cohen1960` | A coefficient of agreement for nominal scales | Cohen, J. | 1960 | Educational and Psychological Measurement 20(1), 37–46 | – | https://doi.org/10.1177/001316446002000104 | 2026-12-18 | verified | Defines kappa, agreement corrected for chance, used in Validation. | `val.kappa` |
| `smith1978` | Color gamut transform pairs | Smith, A. R. | 1978 | SIGGRAPH ’78 Proceedings (Computer Graphics 12(3)), 12–19 | hexcone (HSV) model | https://doi.org/10.1145/800248.807361 | 2026-12-18 | verified | Introduces the HSV (hexcone) colour model Argus uses to classify traffic colours. The hue, saturation and value bands themselves are Argus calibrations. | `px.free`, `px.slow`, `px.heavy`, `px.severe` |
| `rosenfeld1966` | Sequential operations in digital picture processing | Rosenfeld, A. and Pfaltz, J. L. | 1966 | Journal of the ACM 13(4), 471–494 | connected components | https://doi.org/10.1145/321356.321357 | 2026-12-18 | verified | Connected-component labelling of digital images, the operation used to remove small coloured fragments and to group congested blocks into spots. | `spots` |
| `chamberlain2007` | Some algorithms for polygons on a sphere | Chamberlain, R. G. and Duquette, W. H. | 2007 | JPL preprint (NASA NTRS 20210005701) | – | https://ntrs.nasa.gov/citations/20210005701 | 2026-12-18 | bibliographic | Spherical polygon area. The record exists; the exact correspondence with the formula Argus uses was not checked against the full text. | `sa.area` |
| `snyder1987` | Map projections: a working manual | Snyder, J. P. | 1987 | U.S. Geological Survey Professional Paper 1395 | authalic latitude | https://doi.org/10.3133/pp1395 | 2026-12-18 | bibliographic | Authalic latitude (equal-area mapping of the ellipsoid to a sphere) used in the area calculation. Page not checked. | `sa.area` |
| `moritz2000` | Geodetic Reference System 1980 | Moritz, H. | 2000 | Journal of Geodesy 74, 128–133 | derived constants | https://doi.org/10.1007/s001900050278 | 2026-12-18 | verified | Mean Earth radius R1 ≈ 63,71,008.77 m (lengths) and authalic radius ≈ 63,71,007.18 m (areas) used by Argus. | `sa.area`, `sa.perimeter` |
| `nchrp398` | Quantifying Congestion (NCHRP Report 398) | Lomax, T., Turner, S., Shunk, G., Levinson, H. S., Pratt, R. H., Bay, P. N. and Douglas, G. B. | 1997 | Transportation Research Board, 2 volumes | – | https://trid.trb.org/view/475257 | 2026-12-18 | bibliographic | Background on describing congestion by duration, extent and intensity. Not checked against the full text; it does not define any Argus formula. | `congKmh` |
| `indohcm2017` | Indian Highway Capacity Manual (Indo-HCM) | CSIR-Central Road Research Institute | 2017 | – | – | https://trid.trb.org/View/1509422 | 2026-12-18 | bibliographic | NOT USED. Indo-HCM level of service needs volumes, speeds or capacities; Argus observes map colours only and therefore does not compute level of service. | `link.speed`, `los` |
| `mapbox-directions` | Directions API | Mapbox | online, undated | API documentation | Route object, route leg object, annotations, restrictions and limits, errors | https://docs.mapbox.com/api/navigation/directions/ | 2026-12-24 | verified | Defines duration (estimated travel time, seconds), distance (metres), duration_typical (duration “under typical conditions (not taking into account live traffic)”, driving-traffic only), the congestion levels, and the limit of 300 requests per minute. It documents no free-flow time. | `tt.reading`, `tt.travelTime`, `tt.typical`, `tt.delay`, `tt.delayPct`, `tt.distance`, `tt.ratio`, `tt.speed`, `tt.flowSpeed`, `tt.congShare`, `tt.slowShare`, `tt.consistent`, `tt.median`, `tt.range`, `tt.sd`, `tt.p95`, `tt.refTime`, `tt.deviation`, `tt.mainRoute`, `tt.trip`, `tt.compare`, `tt.byTime`, `tt.byDay`, `tt.heat`, `tt.overTime`, `tt.ranking`, `tt.routes`, `tt.map`, `tt.records`, `param.ratePerMin`, `param.mbCongestion` |
| `mapbox-traffic` | How Mapbox Directions services work | Mapbox | online, undated | help page | Traffic data, Traffic coverage | https://docs.mapbox.com/help/dive-deeper/directions/ | 2026-12-25 | verified | Describes typical traffic as “an estimate for traffic speeds at a specific location, at a specific time, based on historical observations” that “reflects normal traffic conditions during a typical week”. It is used where real-time traffic (speeds observed in the last 15 minutes) is not available. For the countries on its list, India among them, the travel time is calculated “using both real-time and typical traffic data along the requested route”. | `tt.reading`, `tt.typical`, `tt.delay`, `tt.delayPct` |
| `mapbox-pricing` | Pricing by product | Mapbox | online, undated | web page | Directions API | https://docs.mapbox.com/accounts/guides/pricing/ | 2026-12-24 | verified | The Directions API is billed by request. | `param.requestLimit` |
| `mapbox-tokens` | Tokens API | Mapbox | online, undated | API documentation | Retrieve a token | https://docs.mapbox.com/api/accounts/tokens/ | 2026-12-24 | verified | The check Argus runs before it saves an access token. | `param.mapboxToken` |
| `fhwa-ttr` | Travel Time Reliability: Making It There On Time, All The Time | Federal Highway Administration (US) | – | web publication | Travel time index, planning time index, buffer index | https://ops.fhwa.dot.gov/publications/tt_reliability/ttr_report.htm | – | pending | Commonly cited for these three indices. The page could not be opened on 24/12/2026 (server error), so its wording was not compared with Argus. | `tt.buffer`, `tt.tti`, `tt.pti` |

## Methodology version history

| Version | Date | Changes |
|---|---|---|
| AM-2026.13 | 2026-12-24 | Travel times from the Mapbox Directions API (docs/TRAVEL_TIMES.md), captures, and entries for the settings a user can change. Two corrections for the traffic map: snapshots without any traffic colour are missing data and are left out of every mean, share, peak and recurrence (before, they counted as zero and lowered them); completeness compares the snapshots with the captures that were really planned, not with the present daily schedule. Everything else is calculated as before. New and changed figures are marked in their explanations. |
| AM-2026.12 | 2026-12-18 | First registry (V3). Documents the methods of Argus 0.2/0.3 unchanged: pixel classes, congestion index, map matching in 20 m bins, ward and link metrics (docs/methodology-links-wards.md), dashboard figures (docs/methodology-dashboard.md), validation (docs/methodology-validation.md). Adds the collection-plan capture count (window-start aligned) and the derived share of observed road length that is congested. |

Exports and the explanation panels state the methodology version a result was produced with, so older results keep their method when the registry changes.

