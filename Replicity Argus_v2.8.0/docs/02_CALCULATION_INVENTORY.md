# Replicity Argus — 02 Calculation Inventory

Generated from the metric registry (`app/modules/explain/lib/metrics/registry.js`, methodology version **AM-2026.13**, entries verified against the code on 2026-12-18) by `scripts/gen-metric-docs.js`. Do not edit by hand: change the registry and run `npm run docs:metrics`. A unit test fails when this file is out of date.

Every entry was written by reading the function named under *Function* in the file named under *Source file*; no calculation is inferred from its displayed name. Entries marked **not supported** are figures Argus deliberately does not produce, with the reason.

## Summary

* 223 entries in 17 categories; 43 of them settings; 3 not supported.
* Methodology labels: Verified external methodology 2 · Standard mathematical calculation 100 · Argus-specific derived metric 35 · Configurable empirical threshold 28 · Estimated value 13 · Experimental methodology 1 · External reference pending verification 1 · Setting of the project or of Argus 43.
* Data types: Observed 17 · Derived (calculated) 145 · Estimated 13 · Proxy indicator 3 · Assumed value 0 · Simulated 0 · Calibrated 0 · Setting 43 · From Mapbox 2.
* Reference status of the entries: verified 55 · partly verified 2 · bibliographic only 2 · pending 4 · none (Argus method or standard arithmetic) 160.

A reference listed with an entry supports the part of the method its *relevance* names (see the reference register); it never turns an Argus-specific formula or threshold into an external standard.

### Not supported

* **Average speed, travel time and delay** (`link.speed`): Not available for road links: the traffic map shows colours, not speeds. For subpaths, travel time, delay and speed come from a Mapbox capture (Travel times screen).
* **Level of service (LOS)** (`los`): Not available: level of service needs traffic volumes, capacities or a measured free-flow speed.
* **Travel time, speed and delay from the traffic map** (`sp.travelTime`): Not measured by Argus on the traffic map: these results are colour classes along the route, not minutes or km/h. Travel times of the same subpath come from a Mapbox capture (Travel times screen).

## Index

### Study area

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`sa.area`](#m-sa-area) | Study area size | km² | New project; Project cards; Capture → Study area; Reports | ArgusAoi.area / ringArea | Standard mathematical calculation | Derived (calculated) | partly verified |
| [`sa.perimeter`](#m-sa-perimeter) | Perimeter | km | Start Capture → Area; Capture → Study area; Reports | ArgusAoi.perimeter | Standard mathematical calculation | Derived (calculated) | verified |
| [`sa.bbox`](#m-sa-bbox) | Bounding coordinates | ° (WGS84) | Capture → Study area; Capture confirmation | ArgusAoi.bbox | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.centroid`](#m-sa-centroid) | Centre of the study area | ° (WGS84) | Capture → Study area; Reports | ArgusAoi.centroid | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.tiles`](#m-sa-tiles) | Map tiles per snapshot | tiles | Start Capture → Area; Capture → Traffic map settings | geo.gridFor | Verified external methodology | Derived (calculated) | verified |
| [`sa.viewTiles`](#m-sa-viewtiles) | Map tiles for display | tiles | Start Capture → Area; Capture → Traffic map settings | ArgusMapLevels.plan | Argus-specific derived metric | Derived (calculated) | verified |
| [`sa.resolution`](#m-sa-resolution) | Ground length of one pixel | m per pixel | Snapshots → Georeferencing | geo.metresPerPx | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.insideShare`](#m-sa-insideshare) | Analysed share of captured extent | % | Capture → Traffic map settings; Snapshots | aoi.rasterSpans / aoi.insidePixels | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.storagePerCapture`](#m-sa-storagepercapture) | Disk space per snapshot (estimate) | MB | Start Capture → Area; Capture → Traffic map settings | ArgusSchedule.snapshotMb | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`sa.secondsPerCapture`](#m-sa-secondspercapture) | Time per snapshot (estimate) | s | Start Capture → Area; Capture → Traffic map settings | ArgusSchedule.snapshotSec | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`sa.roadKmByClass`](#m-sa-roadkmbyclass) | Road length by class | km | Reports (study area composition); Exports | Context.composition → aoi.lengthInside(step 20 m) | Standard mathematical calculation | Derived (calculated) | verified |
| [`sa.junctions`](#m-sa-junctions) | Junction count | junctions | Reports; Spatial → Junctions by control | Context.composition | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.landuse`](#m-sa-landuse) | Land-use distribution | % | Spatial → Land use; Reports | Context.composition | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sa.landcover`](#m-sa-landcover) | Land-cover distribution | % | Spatial → Land cover; Reports | Context.composition / lcAt | Standard mathematical calculation | Derived (calculated) | verified |
| [`sa.wards`](#m-sa-wards) | Wards in the study area | wards | Capture → Study area; Spatial → Wards; Project cards | wards.save / wards.summary | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |

### Data collection

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`col.snapshots`](#m-col-snapshots) | Snapshots analysed | snapshots | Dashboard key figures; Dashboard → tables; Dashboard → Data quality | projects.analysisFrames + dataset.selectFrames, dashboard.build (kpis.snapshots) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`col.days`](#m-col-days) | Days behind an hour | days | Dashboard → By hour of day (table) | dataset.build (hourly.days) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`col.expected`](#m-col-expected) | Expected rounds | rounds | Start Capture → Summary; Capture → Captures of this project | ArgusSchedule.summarize / expand | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`col.status`](#m-col-status) | Outcome of a round (collected, failed, missed, skipped) | rounds | Capture → History of a capture | CaptureRunner.record / history | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`col.duration`](#m-col-duration) | Time taken by a snapshot or round | s | Snapshots; Exports | capture.captureFrame (frame.captureMs) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`col.missingTiles`](#m-col-missingtiles) | Missing tiles | tiles | Dashboard → Data quality; Snapshots; Data quality | capture.fetchGrid / imaging.stitch | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`px.traffic`](#m-px-traffic) | Traffic pixels | pixels | Snapshots; Exports (per-snapshot table) | imaging.stats | Standard mathematical calculation | Observed | verified |
| [`px.free`](#m-px-free) | Free-flow pixels | pixels | Network (legend); Exports | imaging.classOf / stats | Configurable empirical threshold | Observed | verified |
| [`px.slow`](#m-px-slow) | Slow pixels | pixels | Network (legend); Exports | imaging.classOf / stats | Configurable empirical threshold | Observed | verified |
| [`px.heavy`](#m-px-heavy) | Heavy pixels | pixels | Network (legend); Exports | imaging.classOf / stats | Configurable empirical threshold | Observed | verified |
| [`px.severe`](#m-px-severe) | Severe pixels | pixels | Network (legend); Exports | imaging.classOf / stats | Configurable empirical threshold | Observed | verified |

### Congestion (per snapshot)

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`ci`](#m-ci) | Congestion index (pixel) | index 0–3 | Network (snapshot figures); Dashboard key figure "Congestion index" (mean); Exports | imaging.stats | Argus-specific derived metric | Derived (calculated) | verified |
| [`slowShare`](#m-slowshare) | Slow-moving (congested) share of traffic pixels | % | Network (snapshot figures); Dashboard key figure "Congested share of traffic pixels" (mean); Exports | imaging.stats | Standard mathematical calculation | Observed | verified |
| [`congKm`](#m-congkm) | Congested road length | km | Network (snapshot figures); Dashboard key figure "Congested road length" (mean); Dashboard chart "per snapshot"; Exports | Context.matchFrame (linkSummary.congKm) | Argus-specific derived metric | Derived (calculated) | verified |
| [`heavyKm`](#m-heavykm) | Heavy and severe road length | km | Exports; Calculation explorer | Context.matchFrame (linkSummary.heavyKm) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`severeKm`](#m-severekm) | Severe road length | km | Exports with severity filter "severe" | dataset.build (minSeverity = severe) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`coveredKm`](#m-coveredkm) | Road length with traffic colour (observed length) | km | Exports; Calculation explorer; Data quality | Context.matchFrame (linkSummary.coveredKm) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`congPctObserved`](#m-congpctobserved) | Congested share of observed road length | % | Network (snapshot figures); Calculation explorer | explain.breakdown (congPctObserved) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`spots`](#m-spots) | Congested spots | spots | Network; Dashboard key figure "Congestion spots" | imaging.findSpots, capture.SENS | Configurable empirical threshold | Derived (calculated) | verified |
| [`spot.index`](#m-spot-index) | Spot severity index and level | index 1–3 | Network spot panel; Hotspots; Exports | imaging.findSpots | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`spot.estLength`](#m-spot-estlength) | Spot length (estimate) | m | Exports (hotspots) | dataset.build (hotspots.estLengthM) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`spot.strip`](#m-spot-strip) | Congestion of an area through the day | weighted pixels | Spot window | analysis.boxTimeline | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`severityMix`](#m-severitymix) | Severity mix | % | Dashboard chart "Severity mix" | dashboard.build (severity) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |

### Temporal analysis

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`kpi.meanCongKm`](#m-kpi-meancongkm) | Congested road length (mean per snapshot) | km | Dashboard key figures | dashboard.build (kpis.meanCongKm) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`kpi.meanCi`](#m-kpi-meanci) | Congestion index (mean per snapshot) | index 0–3 | Dashboard key figures | dashboard.build (kpis.meanCi) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`kpi.slowShare`](#m-kpi-slowshare) | Congested share of traffic pixels (mean) | % | Dashboard key figures | dashboard.build (kpis.slowShare) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`kpi.meanSpots`](#m-kpi-meanspots) | Congestion spots (mean per snapshot) | spots | Dashboard key figures | dashboard.build (kpis.meanSpots) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`kpi.peakHour`](#m-kpi-peakhour) | Peak hour | hour of day | Dashboard key figures | dashboard.build (kpis.peakHour) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`hourly.meanCongKm`](#m-hourly-meancongkm) | Hourly profile (mean congested length by hour) | km | Dashboard chart "By hour of day"; Exports | dataset.build (hourly) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`daily.meanCongKm`](#m-daily-meancongkm) | Daily profile (mean, maximum and peak time) | km | Dashboard chart "By day"; Exports | dataset.build (daily) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`congKmh`](#m-congkmh) | Congestion km-hours | km·h | Dashboard "By day" table; Hotspots; Exports | dataset.build (daily/hourly/period congKmh; corridor kmh) | Argus-specific derived metric | Derived (calculated) | bibliographic only |
| [`peaks.standard`](#m-peaks-standard) | Standard periods (AM peak, Midday, PM peak) | km | Hotspots time windows; Exports | dataset.build (peaks) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`peaks.observed`](#m-peaks-observed) | Observed peak hour (60-minute window) | km | Exports; Reports | dataset.build (peaks, "Observed peak hour") | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`dq.interval`](#m-dq-interval) | Snapshot interval used in calculations | min | Dashboard key figure "Snapshots analysed" (sub-line); Calculation explorer | analysis.intervalMin | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |

### Corridors

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`corridor.kmh`](#m-corridor-kmh) | Corridor congestion km-hours | km·h | Hotspots → Corridors; Dashboard → Corridors; Exports | dataset.build (corridors) / analysis.hotspots | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.heavyKmh`](#m-corridor-heavykmh) | Corridor heavy km-hours | km·h | Hotspots → CSV file; Exports | dataset.build (corridors.heavyKmh) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.severeKmh`](#m-corridor-severekmh) | Corridor severe km-hours | km·h | Exports | dataset.build (corridors.severeKmh) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.recurrence`](#m-corridor-recurrence) | Corridor recurrence (congestion frequency) | % | Hotspots; Dashboard → Corridors; Exports | dataset.build / analysis.hotspots | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.days`](#m-corridor-days) | Days with congestion on a road | days | Dashboard → Corridors; Exports | dataset.build (corridors.days) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.peak`](#m-corridor-peak) | Peak congested length and worst stretch | m | Hotspots; Exports | dataset.build (peakDate, peakTime, peakCongM, worstLat/Lon) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`corridor.series`](#m-corridor-series) | Congested length of a road through the selection | m | Hotspots | analysis.hotspots (series) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |

### Junctions

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`junction.frames`](#m-junction-frames) | Junction congestion (snapshots congested) | snapshots | Hotspots → Junction hotspots; Exports | dataset.build (junctions) / analysis.hotspots | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`junction.recurrence`](#m-junction-recurrence) | Junction recurrence | % | Hotspots; Exports | dataset.build (junctions.recurrence) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`junction.weight`](#m-junction-weight) | Junction severity (spot weight) | weight | Hotspots; Exports | dataset.build (junctions.spotWeight) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |

### Hotspots and recurring congestion

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`hotspot.frequency`](#m-hotspot-frequency) | Hotspot frequency (recurring congestion point) | % | Exports (hotspots); Reports | dataset.build (hotspots) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`hotspot.severity`](#m-hotspot-severity) | Hotspot severity (mean and worst spot level) | index 1–3 | Exports; Reports | dataset.build (hotspots) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`recurring.share`](#m-recurring-share) | Recurring congested stretch (share of snapshots) | % | Spatial → Recurrence over the day; Exports | dataset.build (recurring) / main analysis:recurrence | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |

### Wards

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`ward.wci`](#m-ward-wci) | Ward congestion index (WCI) | index 0–100 | Wards (map, ranking, detail); Dashboard → Wards chart | linkanalytics.analyse (wardRows.wci) | Argus-specific derived metric | Derived (calculated) | verified |
| [`ward.pctCongested`](#m-ward-pctcongested) | Ward congested share | % | Wards | linkanalytics.analyse (pctCongested) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.frequency`](#m-ward-frequency) | Ward congestion frequency | % | Wards | linkanalytics.analyse (frequency) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.coverage`](#m-ward-coverage) | Ward traffic coverage | % | Wards | linkanalytics.analyse (coverage) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.valid`](#m-ward-valid) | Valid ward snapshots | snapshots | Wards | linkanalytics.analyse (valid) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.congestedKm`](#m-ward-congestedkm) | Ward congested length (mean per valid snapshot) | km | Wards; Dashboard → Wards table | linkanalytics.analyse (congestedKm) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.severity`](#m-ward-severity) | Ward severity distribution (heavy and severe shares) | % | Wards detail; Exports | linkanalytics.analyse (pctHeavy, pctSevere) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.peakHour`](#m-ward-peakhour) | Ward peak hour | hour | Wards | linkanalytics.analyse (peakHour) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`ward.peak`](#m-ward-peak) | Worst snapshot of a ward | date and time | Wards | linkanalytics.analyse (peak) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.byTime`](#m-ward-bytime) | Ward congested share by hour, weekday and day | % | Wards | linkanalytics.analyse (hourly, dow, daily) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.byClass`](#m-ward-byclass) | Ward congested share by road class | % | Wards | linkanalytics.analyse (byClass) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.byLanduse`](#m-ward-bylanduse) | Ward congested share by land use | % | Wards | linkanalytics.analyse (byLanduse) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.spots`](#m-ward-spots) | Ward hotspot density (spots per snapshot) | spots/snapshot | Wards detail | linkanalytics.analyse (spots, spotsPerSnapshot) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ward.rank`](#m-ward-rank) | Ward ranking | rank | Wards; Dashboard | linkanalytics.analyse (rank) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`area.wci`](#m-area-wci) | Area congestion index (WCI of the study area) | index 0–100 | Dashboard key figures | linkanalytics.analyse (totals.wci) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |

### Links

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`link.count`](#m-link-count) | Road links | links | Links | linkanalytics.analyse (totals.links) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.length`](#m-link-length) | Link length | m | Links | links.derive | Standard mathematical calculation | Derived (calculated) | verified |
| [`link.freq`](#m-link-freq) | Link congestion frequency | % | Links table; Dashboard → Most frequently congested links | linkanalytics.analyse (freq) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.valid`](#m-link-valid) | Valid link observations | snapshots | Links table (Obs.) | linkanalytics.analyse (valid) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.index`](#m-link-index) | Link congestion index | index 0–100 | Links table (Index) | linkanalytics.analyse (index) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.meanCong`](#m-link-meancong) | Link mean congested share | % | Links inspector; Dashboard → Congested share by road class | linkanalytics.analyse (meanCong) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.coverage`](#m-link-coverage) | Link traffic coverage | % | Links inspector | linkanalytics.analyse (coverage) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.heavyFreq`](#m-link-heavyfreq) | Link share of heavy or severe snapshots | % | Links inspector | linkanalytics.analyse (heavyFreq) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.peak`](#m-link-peak) | Worst snapshot of a link | date and time | Links inspector | linkanalytics.analyse (peak) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.congHours`](#m-link-conghours) | Link congestion hours | h | Links inspector | linkanalytics.analyse (congHours) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.peakHour`](#m-link-peakhour) | Link peak hour | hour | Links table (Peak) | linkanalytics.analyse (peakHour) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`link.conf`](#m-link-conf) | Link confidence | high / medium / low | Links table (Conf.) | linkanalytics.analyse (conf); links.derive (match, amb) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.amb`](#m-link-amb) | Direction / matching ambiguity | % | Links inspector; Data quality | links.derive (amb, match) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.dir`](#m-link-dir) | Link direction | one-way / both | Links inspector | links.derive | Standard mathematical calculation | Observed | verified |
| [`ext.match`](#m-ext-match) | Match of an external link | % | Links → External links | extlinks.autoMatch / statusOf | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ext.freq`](#m-ext-freq) | Congestion frequency of an external link | % | Links → External links; Exports | extlinks.metricsOf | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ext.meanCong`](#m-ext-meancong) | Mean congested share of an external link | % | Links → External links; Exports | extlinks.metricsOf | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ext.observed`](#m-ext-observed) | Observed length of an external link | m | Links → External links; Exports | extlinks.metricsOf | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ext.valid`](#m-ext-valid) | Valid observations of an external link | snapshots | Links → External links; Exports | extlinks.metricsOf | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`kpi.recurringLinks`](#m-kpi-recurringlinks) | Recurring congested links | links | Dashboard key figures | linkanalytics.analyse (totals.linksRecurring) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`byClass.meanCong`](#m-byclass-meancong) | Congested share by road class | % | Dashboard chart "Congested share by road class" | dashboard.build (byClass) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`byClass.links`](#m-byclass-links) | Observed links of a road class | links | Dashboard → Congested share by road class (table) | dashboard.build (byClass) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`byClass.length`](#m-byclass-length) | Observed length of a road class | km | Dashboard → Congested share by road class (table) | dashboard.build (byClass) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`link.speed`](#m-link-speed) | Average speed, travel time and delay *(not supported)* | – | Glossary; Methodology | — | – (not produced) | – | partly verified |
| [`los`](#m-los) | Level of service (LOS) *(not supported)* | – | Glossary; Methodology | — | – (not produced) | – | bibliographic only |

### Surroundings of a place

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`ctx.junctions`](#m-ctx-junctions) | Junctions nearby | m | Network → spot window; Spatial; Hotspots | Context.profile (junctions) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ctx.landuse`](#m-ctx-landuse) | Land use around a place | % | Network → spot window; Spatial; Hotspots | Context.profile (landuse) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ctx.landcover`](#m-ctx-landcover) | Land cover around a place | % | Network → spot window; Spatial; Hotspots | Context.profile (landcover) | Standard mathematical calculation | Derived (calculated) | verified |
| [`ctx.places`](#m-ctx-places) | Places nearby | places | Network → spot window; Spatial; Hotspots | Context.profile (pois) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`ctx.signals`](#m-ctx-signals) | Context signals | possible / moderate / strong | Network → spot window; Spatial; Hotspots | signals | Experimental methodology | Proxy indicator | none (Argus method or standard arithmetic) |

### Data quality

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`dq.completeness`](#m-dq-completeness) | Collection completeness | % | Data quality; Dashboard → Data quality | planned.plan / completeness, dashboard.build (quality.completeness) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`dq.noData`](#m-dq-nodata) | Snapshots without traffic colour | snapshots | Data quality; Dashboard → Data quality; Exports | dataset.build (noData), dashboard.build (quality.noData) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`dq.matchCoverage`](#m-dq-matchcoverage) | Road matching coverage | % | Data quality | linkanalytics.analyse (totals.linkSeenKm, totals.linkAreaKm) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`dq.unobservedKm`](#m-dq-unobservedkm) | Unobserved road length | km | Data quality | linkanalytics.analyse (totals.linkAreaKm, totals.linkSeenKm) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`dq.obsMissing`](#m-dq-obsmissing) | Snapshots without road observations | snapshots | Dashboard → Data quality; Data quality | linkanalytics.analyse (missingObs, staleObs) | Standard mathematical calculation | Observed | none (Argus method or standard arithmetic) |
| [`dq.status`](#m-dq-status) | Quality of a snapshot | no issues / warning / problem | Snapshots; Validation → Capture quality; Dashboard → Validation | snapqa.evaluate | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |

### Validation

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`val.agreement`](#m-val-agreement) | Class agreement | % | Validation | validation.metrics | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`val.kappa`](#m-val-kappa) | Cohen's kappa | −1 to 1 | Validation | validation.metrics | Verified external methodology | Derived (calculated) | verified |
| [`val.f1`](#m-val-f1) | Precision, recall and F1 by class; macro F1 | 0–1 | Validation | validation.metrics | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`val.verdict`](#m-val-verdict) | Acceptance verdict | pass / fail / insufficient | Validation; Dashboard → Validation card | validation.verdict | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`val.assign`](#m-val-assign) | Road or carriageway errors | road stretches | Validation → Source consistency | validation-ipc (assign) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |

### Scheduling

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`sch.perWindow`](#m-sch-perwindow) | Rounds per time window | rounds per day | Start Capture → Times | ArgusSchedule.windowCount | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sch.days`](#m-sch-days) | Collection days of a capture | days | Start Capture → Summary | ArgusSchedule.collectionDays | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sch.total`](#m-sch-total) | Rounds of a capture in total | rounds | Start Capture → Summary; Capture → Captures of this project | ArgusSchedule.summarize | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sch.storage`](#m-sch-storage) | Disk space of a capture (estimate) | MB | Start Capture → Summary | capturejob.estimate (diskMB) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`sch.sessions`](#m-sch-sessions) | Sessions of a capture | sessions | Start Capture → Summary | capturejob.sessions | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sch.requests`](#m-sch-requests) | Requests to Mapbox | requests | Start Capture → Summary | capturejob.estimate (requests) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sch.roundTime`](#m-sch-roundtime) | Time per round (estimate) | s | Start Capture → Summary | capturejob.estimate (roundSec) | Estimated value | Estimated | none (Argus method or standard arithmetic) |

### Subpaths

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`sp.count`](#m-sp-count) | Subpaths and routed subpaths | subpaths | Links → Subpaths | subpaths.route (ok) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.routeLength`](#m-sp-routelength) | Subpath route length (Argus) | m | Links → Subpaths (list Length, detail Route); Subpath CSV argus_route_length_m | subpaths.route | Argus-specific derived metric | Derived (calculated) | verified |
| [`sp.lengthCheck`](#m-sp-lengthcheck) | Subpath length check | % / band | Links → Subpaths (Check column, detail Route); Subpath CSV length_deviation_pct, length_check | subpaths.lengthCheck | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.snap`](#m-sp-snap) | Joining distance | m | Links → Subpaths detail (Joins the roads); Subpath CSV snap_start_m, snap_end_m | subpaths.candidates | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.oneway`](#m-sp-oneway) | Share of the subpath on one-way roads | % | Links → Subpaths detail (On one-way roads); Subpath CSV one_way_share_pct | subpaths.route (onewayShare) | Standard mathematical calculation | Derived (calculated) | verified |
| [`sp.detour`](#m-sp-detour) | Detour factor | × | Links → Subpaths detail (Straight line) | subpaths.route (detour) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.coverage`](#m-sp-coverage) | Subpath coverage | % | Links → Subpaths (Cov. column, detail); Subpath CSV coverage_pct, mean_coverage_pct | subpaths.measure (coverage) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.valid`](#m-sp-valid) | Valid subpath snapshot | snapshots | Links → Subpaths (snapshot table, KPIs); Subpath CSV valid | subpaths.analyse (valid) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.congShare`](#m-sp-congshare) | Subpath congested share | % | Links → Subpaths (Cong. column, chart, snapshot table); Subpath CSV congested_share_pct, mean_congested_share_pct | subpaths.measure (congShare) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.heavyShare`](#m-sp-heavyshare) | Subpath heavy share | % | Links → Subpaths detail; Subpath CSV heavy_share_pct, mean_heavy_share_pct | subpaths.measure (heavyShare) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.index`](#m-sp-index) | Subpath congestion index | index 0–100 | Links → Subpaths detail; Subpath CSV congestion_index, mean_congestion_index, max_congestion_index | subpaths.measure (index) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.freq`](#m-sp-freq) | Subpath congestion frequency | % | Links → Subpaths (Freq. column, map colour, KPIs); Subpath CSV congestion_frequency_pct | subpaths.analyse (freq) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.congHours`](#m-sp-conghours) | Subpath congestion hours | h | Links → Subpaths detail; Subpath CSV congestion_hours | subpaths.analyse (congHours) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.peakHour`](#m-sp-peakhour) | Subpath peak hour | hour | Links → Subpaths detail; Subpath CSV peak_hour | subpaths.analyse (peakHour) | Estimated value | Estimated | none (Argus method or standard arithmetic) |
| [`sp.profile`](#m-sp-profile) | Congestion along the subpath | % per 20 m | Links → Subpaths map (selected subpath); Subpath GeoJSON | subpaths.analyse (profile) | Argus-specific derived metric | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.longest`](#m-sp-longest) | Longest congested stretch | m | Subpath CSV longest_congested_m | subpaths.measure (longestM) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.sufficiency`](#m-sp-sufficiency) | Subpath data sufficiency | high / medium / low | Links → Subpaths detail; Subpath CSV sufficiency | subpaths.analyse (sufficiency) | Configurable empirical threshold | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`sp.travelTime`](#m-sp-traveltime) | Travel time, speed and delay from the traffic map *(not supported)* | – | Links → Subpaths ("What Argus measures on a subpath") | — | – (not produced) | – | none (Argus method or standard arithmetic) |

### Travel times (Mapbox)

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`tt.reading`](#m-tt-reading) | Reading | min, km | Travel times → Records; Capture → History | mapbox.fetchSubpath / parseAnswer | Standard mathematical calculation | From Mapbox | verified |
| [`tt.travelTime`](#m-tt-traveltime) | Average travel time | min | Travel times; Dashboard | ttanalysis.means (travel) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.typical`](#m-tt-typical) | Typical travel time | min | Travel times; Dashboard | ttanalysis.means (typical) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.delay`](#m-tt-delay) | Average delay | min | Travel times; Dashboard | ttmath.derive (delayMin), ttanalysis.means (delay) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.delayPct`](#m-tt-delaypct) | Delay in percent | % | Travel times; Dashboard | ttanalysis.means (delayPct) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.distance`](#m-tt-distance) | Length of the route | km | Travel times → Subpaths | ttanalysis.means (distM) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.ratio`](#m-tt-ratio) | Ratio to the typical time | × | Travel times → Details of a subpath; Travel-time CSV current_to_typical_ratio | ttanalysis.means (ratio) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.speed`](#m-tt-speed) | Average speed | km/h | Travel times; Dashboard | ttmath.derive (speedKmh), ttanalysis.means (speed) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.flowSpeed`](#m-tt-flowspeed) | Speed over the whole distance | km/h | Travel times → Details of a subpath; Travel-time CSV | ttanalysis.means (flowSpeed) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.congShare`](#m-tt-congshare) | Congested length | % | Travel times; Dashboard | ttmath.congestionSummary, ttanalysis.means (congShare) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.coverage`](#m-tt-coverage) | Coverage | % | Travel times | ttanalysis.analyse (coverage, expected) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`tt.slowShare`](#m-tt-slowshare) | Share of slow readings | % | Travel times | ttanalysis.analyse (slowShare) | Configurable empirical threshold | Derived (calculated) | verified |
| [`tt.consistent`](#m-tt-consistent) | Consistently slow subpaths | subpaths | Travel times; Dashboard | ttanalysis.analyse (consistent) | Configurable empirical threshold | Derived (calculated) | verified |
| [`tt.median`](#m-tt-median) | Median travel time | min | Travel times | ttmath.percentile (0.5) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.range`](#m-tt-range) | Shortest and longest travel time | min | Travel times → Details of a subpath | ttanalysis.sums (min, max) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.sd`](#m-tt-sd) | Spread (standard deviation) | min | Travel times | ttmath.stdev | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.p95`](#m-tt-p95) | 95th percentile | min | Travel times | ttmath.percentile (0.95) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.buffer`](#m-tt-buffer) | Buffer index | % | Travel times | ttanalysis.analyse (buffer) | External reference pending verification | Derived (calculated) | pending |
| [`tt.refTime`](#m-tt-reftime) | Low-traffic reference time | min | Travel times | ttstore.lowTraffic, ttanalysis.analyse (refTime) | Estimated value | Estimated | verified |
| [`tt.tti`](#m-tt-tti) | Travel Time Index (estimated) | × | Travel times | ttanalysis.analyse (tti) | Estimated value | Estimated | pending |
| [`tt.pti`](#m-tt-pti) | Planning time index (estimated) | × | Travel times | ttanalysis.analyse (pti) | Estimated value | Estimated | pending |
| [`tt.deviation`](#m-tt-deviation) | Length check | % | Travel times | ttmath.validateDistance | Configurable empirical threshold | Derived (calculated) | verified |
| [`tt.mainRoute`](#m-tt-mainroute) | Share of the main route | % | Travel times | ttanalysis.analyse (mainRouteShare) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.trip`](#m-tt-trip) | Trip over several subpaths | min | Travel times → Routes | ttanalysis.chains / overlapM | Argus-specific derived metric | Derived (calculated) | verified |
| [`tt.compare`](#m-tt-compare) | Difference between two periods | min, % | Travel times | ttanalysis.compare | Argus-specific derived metric | Derived (calculated) | verified |
| [`tt.byTime`](#m-tt-bytime) | Travel time by time of day | min | Travel times | ttanalysis.analyse (hours) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.byDay`](#m-tt-byday) | Delay by day | % | Travel times | ttanalysis.analyse (days) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.heat`](#m-tt-heat) | Subpaths by time of day | % | Travel times | ttanalysis.analyse (heat) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.overTime`](#m-tt-overtime) | Travel time per round | min | Travel times | ttanalysis.analyse (slots) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.ranking`](#m-tt-ranking) | Table of subpaths | – | Travel times | ttanalysis.analyse (items) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.routes`](#m-tt-routes) | Routes | – | Travel times | ttanalysis.analyse (routes) | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.map`](#m-tt-map) | Map of subpaths | – | Travel times | traveltimes.js MEASURES | Standard mathematical calculation | Derived (calculated) | verified |
| [`tt.records`](#m-tt-records) | Records | – | Travel times | ttworker.records | Standard mathematical calculation | From Mapbox | verified |

### Captures

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`cap.observations`](#m-cap-observations) | Collected readings or snapshots | count | Capture | CaptureRunner.run (counts.ok) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`cap.failed`](#m-cap-failed) | Failed readings | count | Capture | CaptureRunner.run (counts.failed) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`cap.missed`](#m-cap-missed) | Missed rounds | rounds | Capture | CaptureRunner.pass (missed) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |
| [`cap.duration`](#m-cap-duration) | Capture duration | time | Capture | CaptureRunner.view (durationMs) | Standard mathematical calculation | Derived (calculated) | none (Argus method or standard arithmetic) |

### Settings

| ID | Metric | Unit | Shown in | Function | Label | Data type | References |
|---|---|---|---|---|---|---|---|
| [`param.mapboxToken`](#m-param-mapboxtoken) | Mapbox access token | – | Start Capture; Settings | mapbox.checkToken | Setting of the project or of Argus | Setting | verified |
| [`param.captureInterval`](#m-param-captureinterval) | Capture interval | min | Start Capture → Times | capturejob.normalize (intervalMin) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.duration`](#m-param-duration) | End of a capture | – | Start Capture → Times | capturejob.burstLast | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.ratePerMin`](#m-param-ratepermin) | Requests per minute | requests/min | Settings; Start Capture → Summary | mapbox.RateLimiter | Setting of the project or of Argus | Setting | verified |
| [`param.maxAttempts`](#m-param-maxattempts) | Attempts per request | attempts | Settings | mapbox.fetchSubpath | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.requestLimit`](#m-param-requestlimit) | Request limit per capture | requests | Settings | CaptureRunner (requestLimit) | Setting of the project or of Argus | Setting | verified |
| [`param.slowPct`](#m-param-slowpct) | Slow from | % over typical | Travel times → Settings | ttanalysis.analyse (slowPct) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.consistentPct`](#m-param-consistentpct) | Consistently slow from | % of the readings | Travel times → Settings | ttanalysis.analyse (consistentPct) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.minReadings`](#m-param-minreadings) | Readings needed for a judgement | readings | Travel times → Settings | ttanalysis.analyse (minReadings) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.refHours`](#m-param-refhours) | Low-traffic hours | time of day | Travel times → Settings | ttstore.lowTraffic | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.refMin`](#m-param-refmin) | Readings needed for the reference | readings | Travel times → Settings | ttanalysis.analyse (refMin) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.p95Min`](#m-param-p95min) | Readings needed for the 95th percentile | readings | Travel times → Settings | ttanalysis.analyse (p95Min) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.sensitivity`](#m-param-sensitivity) | Spot detection sensitivity | – | Capture → Traffic map settings | imaging.findSpots | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.zoom`](#m-param-zoom) | Capture zoom | – | New project; Capture → Traffic map settings | geo.gridFor | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.linkMinCoverage`](#m-param-linkmincoverage) | Valid link observation | % | Wards and Links → Analysis settings | linkanalytics.analyse (linkMinCoverage) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.linkCongShare`](#m-param-linkcongshare) | Congested link observation | % | Wards and Links → Analysis settings | linkanalytics.analyse (linkCongShare) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.minValidObs`](#m-param-minvalidobs) | Minimum observations to rank | snapshots | Wards and Links → Analysis settings | linkanalytics.analyse (minValidObs) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.wardMinCoverage`](#m-param-wardmincoverage) | Valid ward snapshot | % | Wards and Links → Analysis settings | linkanalytics.analyse (wardMinCoverage) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.wardCongShare`](#m-param-wardcongshare) | Congested ward snapshot | % | Wards and Links → Analysis settings | linkanalytics.analyse (wardCongShare) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.wciWeights`](#m-param-wciweights) | Weights of the ward congestion index | 0 to 1 | Wards and Links → Analysis settings | linkanalytics.analyse (weights) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.roadWeights`](#m-param-roadweights) | Weights by road class | 0 to 5 | Wards and Links → Analysis settings | linkanalytics.analyse (roadWeights) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.snapRadius`](#m-param-snapradius) | Search distance to the road | m | Links → Subpaths → Settings | subpaths.settingsOf (snapRadius) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.routePrefer`](#m-param-routeprefer) | Route choice | – | Links → Subpaths → Settings | subpaths.settingsOf (prefer) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.provider`](#m-param-provider) | Traffic source | – | New project; Capture → Traffic map settings | providers.PROVIDERS | Setting of the project or of Argus | Setting | verified |
| [`param.labels`](#m-param-labels) | Map labels | – | New project; Capture → Traffic map settings | providers.PROVIDERS (labels) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.timezone`](#m-param-timezone) | Time zone of the project | – | New project → Advanced; Project details; Start Capture | schedule.localParts | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.mbCongestion`](#m-param-mbcongestion) | Congestion along the route | – | Settings → Mapbox travel times | mapbox.buildUrl (congestion) | Setting of the project or of Argus | Setting | verified |
| [`param.contextAge`](#m-param-contextage) | Age of the OpenStreetMap data | days | Settings → Context data | contextjobs.check (maxAgeDays) | Setting of the project or of Argus | Setting | pending |
| [`param.contextRadius`](#m-param-contextradius) | Radius of the surroundings | m | Network → spot window; Spatial | Context.profile (radius) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.extTolerance`](#m-param-exttolerance) | Matching distance for external links | m | Links → External links → Import | extlinks.autoMatch (tol) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.severityFilter`](#m-param-severityfilter) | Congestion severity of an export | – | Export | dataset.normFilters (minSeverity) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valDt`](#m-param-valdt) | Largest time difference | min | Validation → Settings | validation.compareRef (maxDtMin) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valPointTol`](#m-param-valpointtol) | Distance tolerance for points | m | Validation → Settings | validation.nearestLink (pointTolM) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valLineTol`](#m-param-vallinetol) | Corridor for lines | m | Validation → Settings | validation.compareRef (lineTolM) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valRadius`](#m-param-valradius) | Stretch read around a point | ± m | Validation → Settings | validation.compareRef (radiusM) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valMinObsShare`](#m-param-valminobsshare) | Minimum observed share | 0 to 1 | Validation → Settings | validation.compareRef (minObsShare) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valMinSample`](#m-param-valminsample) | Minimum comparisons | comparisons | Validation → Settings | validation.verdict (minSample) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valMinAgreement`](#m-param-valminagreement) | Required class agreement | 0 to 1 | Validation → Settings | validation.verdict (minAgreement) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valThin`](#m-param-valthin) | Thin stratum below | comparisons | Validation → Settings | validation.metrics (minPerStratum) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valSample`](#m-param-valsample) | Sample size | road stretches | Validation → Settings | validation.drawSample (size) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valWindow`](#m-param-valwindow) | Stretch length | m | Validation → Settings | analytics-worker valSample (windowM) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valRatio`](#m-param-valratio) | Speed ratio class limits | – | Validation → Import reference data | validation.classify (thresholds) | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |
| [`param.valPeaks`](#m-param-valpeaks) | Peak periods | local time | Validation → Settings | validation.parsePeaks / periodOf | Setting of the project or of Argus | Setting | none (Argus method or standard arithmetic) |

## Entries

### Study area

<a id="m-sa-area"></a>
#### Study area size — `sa.area`

How big the area you selected is.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | New project; Project cards; Capture → Study area; Reports |
| Internal variable / ID | `sa.area` |
| Source file | `app/core/lib/aoi.js` |
| Function | `ArgusAoi.area / ringArea` |
| Purpose | Sets the scale of the study and drives the number of map tiles to capture. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Geodesic area of the study-area polygon(s) on the WGS84 authalic sphere, holes subtracted. |
| Formula | `A = \|Σᵢ (λᵢ₊₁ − λᵢ₋₁) · sin βᵢ\| · R_q² / 2 − area of holes` |
| Measurement unit | km² |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | Whole boundary; MultiPolygon parts summed |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | Shown with 2 decimals below 10 km², 1 decimal below 100 km², whole numbers above |
| Interpretation | – |
| Worked example | A 10 km × 5 km rectangle is about 50 km². |
| Calculation method | Spherical polygon area on the authalic sphere |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | partly verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Input variables:

  - `boundary vertices` — longitude/latitude of every corner

Assumptions:

  - The ground is taken as even: slopes add neither area nor length.

Limitations:

  - Overlapping parts of a MultiPolygon are counted twice by area(); the capture mask treats them as one union.
  - The result follows the outline as drawn or imported. A coarse outline gives a coarse result.

Existing references:

  - Chamberlain, R. G. and Duquette, W. H. (2007). *Some algorithms for polygons on a sphere*, JPL preprint (NASA NTRS 20210005701). https://ntrs.nasa.gov/citations/20210005701 — bibliographic, accessed 2026-12-18
  - Snyder, J. P. (1987). *Map projections: a working manual*, U.S. Geological Survey Professional Paper 1395. https://doi.org/10.3133/pp1395 — bibliographic, accessed 2026-12-18
  - Moritz, H. (2000). *Geodetic Reference System 1980*, Journal of Geodesy 74, 128–133. https://doi.org/10.1007/s001900050278 — verified, accessed 2026-12-18

<a id="m-sa-perimeter"></a>
#### Perimeter — `sa.perimeter`

The length of the boundary line around your area.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Start Capture → Area; Capture → Study area; Reports |
| Internal variable / ID | `sa.perimeter` |
| Source file | `app/core/lib/aoi.js` |
| Function | `ArgusAoi.perimeter` |
| Purpose | Helps check the drawn shape and compare areas. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Sum of great-circle (haversine) distances along every ring of the boundary, including holes, with the IUGG mean radius. |
| Formula | `P = Σ 2R·asin(√(sin²(Δφ/2) + cos φ₁ cos φ₂ sin²(Δλ/2)))` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A rectangle of 10 km by 5 km has a perimeter of 2 × (10 + 5) = 30 km. |
| Calculation method | Haversine great-circle distance |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Input variables:

  - `boundary vertices` — consecutive corner pairs

Assumptions:

  - The ground is taken as even: slopes add neither area nor length.

Limitations:

  - The result follows the outline as drawn or imported. A coarse outline gives a coarse result.

Existing references:

  - Moritz, H. (2000). *Geodetic Reference System 1980*, Journal of Geodesy 74, 128–133. https://doi.org/10.1007/s001900050278 — verified, accessed 2026-12-18

<a id="m-sa-bbox"></a>
#### Bounding coordinates — `sa.bbox`

The north, south, east and west edges of a box that contains your area.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Capture → Study area; Capture confirmation |
| Internal variable / ID | `sa.bbox` |
| Source file | `app/core/lib/aoi.js` |
| Function | `ArgusAoi.bbox` |
| Purpose | Map pictures and roads are downloaded for this box. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Minimum and maximum latitude and longitude over all boundary vertices. |
| Formula | `S = min φ, N = max φ, W = min λ, E = max λ` |
| Measurement unit | ° (WGS84) |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Corners at latitudes 19.85, 19.90 and 19.88 give south 19.85 and north 19.90. |
| Calculation method | Min/max |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The area does not cross the 180° meridian.

Limitations:

  - The box is larger than the area, unless the area is itself a rectangle.

<a id="m-sa-centroid"></a>
#### Centre of the study area — `sa.centroid`

The middle of your area: the point at which a cut-out of it would balance.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Capture → Study area; Reports |
| Internal variable / ID | `sa.centroid` |
| Source file | `app/core/lib/aoi.js` |
| Function | `ArgusAoi.centroid` |
| Purpose | Gives the place of the study as one coordinate, for reports and for finding the area on another map. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Area-weighted centroid of the outer outlines, with longitude and latitude used as flat coordinates. |
| Formula | `lon = Σ (xᵢ + xᵢ₊₁)(xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ) ÷ (3 · Σ (xᵢ·yᵢ₊₁ − xᵢ₊₁·yᵢ)), lat in the same way` |
| Measurement unit | ° (WGS84) |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A rectangle from 78.00° to 78.10° east has its middle at (78.00 + 78.10) ÷ 2 = 78.05° east. |
| Calculation method | Centroid of a polygon |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Within one study area the grid of degrees can be treated as flat.

Limitations:

  - Holes are not taken out. The middle of a bent area can lie outside it.

<a id="m-sa-tiles"></a>
#### Map tiles per snapshot — `sa.tiles`

How many map pieces make up the picture that Argus analyses in every traffic snapshot of this area.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Start Capture → Area; Capture → Traffic map settings |
| Internal variable / ID | `sa.tiles` |
| Source file | `app/core/lib/geo.js` |
| Function | `geo.gridFor` |
| Purpose | The more pieces there are, the longer a snapshot takes and the more disk space it needs. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Number of 256 × 256 px Web Mercator tiles at the capture zoom covering the bounding box: nx × ny. The picture has nx × 256 by ny × 256 pixels. |
| Formula | `nx = ⌊x(E)⌋ − ⌊x(W)⌋ + 1, ny = ⌊y(S)⌋ − ⌊y(N)⌋ + 1, tiles = nx · ny; x(λ) = (λ+180)/360·2^z, y(φ) = (1 − asinh(tan φ)/π)/2·2^z` |
| Measurement unit | tiles |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Lucknow (54.1 km², zoom 16): 19 × 11 = 209 tiles. |
| Calculation method | Web Mercator tile maths |
| Methodology label | Verified external methodology |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sa.viewTiles`](#m-sa-viewtiles) |

Input variables:

  - `bounding box` — study-area extent
  - `z` — capture zoom (14–16) (Collection settings)

Assumptions:

  - The map source delivers square tiles of 256 pixels in the Web Mercator grid.

Limitations:

  - The rectangle of tiles is captured even for a polygon; pixels outside the boundary are excluded from analysis.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Slippy map tilenames*, wiki page. https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames — verified, accessed 2026-12-18

<a id="m-sa-viewtiles"></a>
#### Map tiles for display — `sa.viewTiles`

How many more map pieces are loaded so that a snapshot looks like the map of its service at every zoom.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Start Capture → Area; Capture → Traffic map settings |
| Internal variable / ID | `sa.viewTiles` |
| Source file | `app/modules/trafficmap/lib/maplevels.js` |
| Function | `ArgusMapLevels.plan` |
| Purpose | Explains the size and the duration of a snapshot. The tiles are only shown: no figure is taken from them. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Tiles of 512 × 512 px at every zoom level from up to two levels closer than the capture zoom (Settings → Look of the snapshots) out to the one that shows the whole study area in a small window, with the surroundings a window shows. A map service draws every level anew, with its own names and road widths; a reduced picture of one level never looks the same. |
| Formula | `tiles for display = Σ over the zoom levels (nx · ny)` |
| Measurement unit | tiles |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Zoom 15 with 11 × 7 tiles, zoom 14 and 13 with 7 × 5 each: 77 + 35 + 35 = 147 tiles. |
| Calculation method | Web Mercator tile maths |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.8.0. |
| Related metrics | [`sa.tiles`](#m-sa-tiles), [`sa.storagePerCapture`](#m-sa-storagepercapture), [`sa.secondsPerCapture`](#m-sa-secondspercapture) |

Input variables:

  - `nx, ny` — columns and rows of tiles at one zoom level (Study area and capture zoom)

Assumptions:

  - A window of the screen shows at most about 1,560 × 900 pixels of map around the study area.

Limitations:

  - Sources that offer no such tiles (TomTom) have none: their snapshots are shown from the analysed picture.
  - On a larger map the edges stay empty.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Slippy map tilenames*, wiki page. https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames — verified, accessed 2026-12-18

<a id="m-sa-resolution"></a>
#### Ground length of one pixel — `sa.resolution`

How many metres on the ground one pixel of the traffic picture covers.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Snapshots → Georeferencing |
| Internal variable / ID | `sa.resolution` |
| Source file | `app/core/lib/geo.js` |
| Function | `geo.metresPerPx` |
| Purpose | Shows how fine the picture is: details smaller than a pixel cannot be seen. |
| Input dataset | Zoom and tile grid of the stored snapshot (frame.json) |
| Actual calculation | Length of the equator divided by the width of the world map in pixels at this zoom, times the cosine of the latitude in the middle of the picture. Web Mercator stretches the map away from the equator, so a pixel covers less ground there. |
| Formula | `m per pixel = 2πR · cos φ ÷ (256 · 2^z), with R = 63,78,137 m` |
| Measurement unit | m per pixel |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | At zoom 15 and latitude 19.87°: 4,00,75,017 m × 0.9405 ÷ (256 × 2^15) = 4,00,75,017 m × 0.9405 ÷ 83,88,608 = 4.49 m per pixel. |
| Calculation method | Scale of the Web Mercator projection |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sa.tiles`](#m-sa-tiles), [`spot.estLength`](#m-spot-estlength) |

Input variables:

  - `φ` — latitude in the middle of the picture (Tile grid of the snapshot)
  - `z` — zoom of the snapshot (Tile grid of the snapshot)

Assumptions:

  - The map tiles follow the Web Mercator projection with 256 pixels per tile.

Limitations:

  - It is taken for the middle of the picture. North and south of it the value differs slightly.

<a id="m-sa-insideshare"></a>
#### Analysed share of captured extent — `sa.insideShare`

How much of the downloaded image lies inside your boundary and is analysed.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Capture → Traffic map settings; Snapshots |
| Internal variable / ID | `sa.insideShare` |
| Source file | `app/core/lib/aoi.js` |
| Function | `aoi.rasterSpans / aoi.insidePixels` |
| Purpose | Shows how much download is spent outside the study area. |
| Input dataset | Study-area boundary (project.json studyArea) |
| Actual calculation | Pixels of the capture mosaic inside the boundary (non-zero winding rasterisation) divided by all mosaic pixels. |
| Formula | `inside pixels ÷ (nx·256 · ny·256)` |
| Measurement unit | % |
| Numerator | pixels inside the boundary |
| Denominator | all pixels of the captured mosaic |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 12,00,000 of 20,00,000 captured pixels lie inside the boundary: 12,00,000 ÷ 20,00,000 = 60%. |
| Calculation method | Polygon rasterisation (scanline spans) |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A pixel belongs to the area when its centre lies inside the boundary.

Limitations:

  - It describes the picture, not the traffic. A small area inside large tiles has a small share.

<a id="m-sa-storagepercapture"></a>
#### Disk space per snapshot (estimate) — `sa.storagePerCapture`

About how much disk space one traffic snapshot of this area needs.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Start Capture → Area; Capture → Traffic map settings |
| Internal variable / ID | `sa.storagePerCapture` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.snapshotMb` |
| Purpose | Shows how much disk space a longer capture will need. |
| Input dataset | Argus constant |
| Actual calculation | Argus rule of thumb: 0.045 MB per analysed tile for the original image, previews, mask and analysis files, and 0.02 MB per tile for display, of which only the difference to the shared base map is stored. |
| Formula | `MB per snapshot = 0.045 × tiles + 0.02 × tiles for display` |
| Measurement unit | MB |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 100 analysed tiles and 150 for display: 0.045 × 100 + 0.02 × 150 = 7.5 MB per snapshot. |
| Calculation method | Linear estimate |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.8.0: The map tiles for display are included. Before, a snapshot had none. |
| Related metrics | – |

Input variables:

  - `tiles` — analysed map tiles per snapshot (sa.tiles)
  - `tiles for display` — further tiles for the look of the map (sa.viewTiles)

Assumptions:

  - Real sizes depend on how busy the map is (PNG compression).

Limitations:

  - Check: Lucknow 13:00, 18/12/2026, 209 tiles without tiles for display → 9.0 MB on disk (0.043 MB/tile) against 9.4 MB estimated.
  - The base map for display is stored once per project, about 0.05 MB per tile.

<a id="m-sa-secondspercapture"></a>
#### Time per snapshot (estimate) — `sa.secondsPerCapture`

Roughly how long one snapshot takes to download and analyse.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Start Capture → Area; Capture → Traffic map settings |
| Internal variable / ID | `sa.secondsPerCapture` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.snapshotSec` |
| Purpose | Shows whether a snapshot is finished long before the next one is due. |
| Input dataset | Argus constant |
| Actual calculation | Heuristic: 5 s fixed plus 0.35 s per batch of 8 tiles (8 parallel downloads), with the tiles for display. |
| Formula | `t ≈ 5 + (tiles + tiles for display) / 8 × 0.35` |
| Measurement unit | s |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 80 analysed tiles and 80 for display: 5 + 160 ÷ 8 × 0.35 = 12 s. |
| Calculation method | Heuristic |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.8.0: The map tiles for display are included. Before, a snapshot had none. |
| Related metrics | – |

Assumptions:

  - Eight tiles are loaded at the same time, and each group of eight takes 0.35 s.

Limitations:

  - Network speed dominates; the Lucknow log shows 9.7–22.9 s for 209 tiles without tiles for display, where the formula gives 14 s.
  - The tiles for display come last. Those that have not arrived when another round needs the time are left out, so that no round is late because of them.

<a id="m-sa-roadkmbyclass"></a>
#### Road length by class — `sa.roadKmByClass`

How many kilometres of each kind of road (highway, main road, local street…) lie inside the area.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Reports (study area composition); Exports |
| Internal variable / ID | `sa.roadKmByClass` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.composition → aoi.lengthInside(step 20 m)` |
| Purpose | Describes the road network the study covers. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Length of every OSM way inside the boundary, by highway tag, measured by sampling each way every 20 m and testing the boundary. |
| Formula | `Σ (length of way inside boundary), grouped by highway class` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Three primary roads with 1.2, 0.8 and 2.0 km inside the boundary: primary = 4.0 km. |
| Calculation method | Line clipping by sampling |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - OpenStreetMap shows the roads as they are today.

Limitations:

  - Depends on OSM completeness; boundary error up to 10 m per crossing.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-sa-junctions"></a>
#### Junction count — `sa.junctions`

How many road junctions OpenStreetMap shows inside the area, and how they are controlled.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Reports; Spatial → Junctions by control |
| Internal variable / ID | `sa.junctions` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.composition` |
| Purpose | Describes the road network: every junction is a place where traffic can be held up. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | OSM junction nodes (shared by ≥ 3 arms of mapped roads, as built in osm.js) inside the boundary, counted by control (signal, roundabout, uncontrolled) and shape. |
| Formula | `count of junctions with position inside the boundary` |
| Measurement unit | junctions |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 50 junctions found, 8 of them outside the boundary: 50 − 8 = 42 junctions. |
| Calculation method | Point-in-polygon count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - OpenStreetMap shows the roads as they are today.

Limitations:

  - Signal control is only known where mapped in OSM.

<a id="m-sa-landuse"></a>
#### Land-use distribution — `sa.landuse`

What the land in the area is used for (homes, shops, industry…), as shares.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Spatial → Land use; Reports |
| Internal variable / ID | `sa.landuse` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.composition` |
| Purpose | Helps to understand the pattern of congestion: homes, shops and offices bring traffic at different times. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Share of lattice sample points inside the boundary that fall in each OSM land-use polygon class (smallest polygon wins); step = max(12 m, √(area/80,000)). |
| Formula | `share(class) = points in class ÷ all sample points` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 of 200 sample points lie in residential areas: 30 ÷ 200 = 15%. |
| Calculation method | Lattice sampling |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Where mapped areas overlap, the smallest one shows the real use.

Limitations:

  - Unmapped land is reported as "Not mapped in OSM", not as any class.
  - The share comes from sample points, not from exact areas.

<a id="m-sa-landcover"></a>
#### Land-cover distribution — `sa.landcover`

What covers the ground (built-up, trees, water…), from satellite-based ESA WorldCover.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Spatial → Land cover; Reports |
| Internal variable / ID | `sa.landcover` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.composition / lcAt` |
| Purpose | Shows how built-up the area is. Helps to compare study areas and to read the maps. |
| Input dataset | ESA WorldCover 2021 v200 (CC BY 4.0) |
| Actual calculation | Share of lattice sample points inside the boundary by ESA WorldCover 2021 class (10 m pixels). |
| Formula | `share(class) = points in class ÷ points with a land-cover value` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 120 of 160 points with a land-cover value are built-up: 120 ÷ 160 = 75%. |
| Calculation method | Lattice sampling of a raster |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The land cover of 2021 still holds.

Limitations:

  - 2021 map; land cover may have changed.
  - The share comes from sample points, not from exact areas.

Existing references:

  - Zanaga, D. et al. (VITO, Brockmann Consult, Gamma Remote Sensing, IIASA, Wageningen University, ESA) (2022). *ESA WorldCover 10 m 2021 v200*, v200. https://doi.org/10.5281/zenodo.7254221 — verified, accessed 2026-12-18

<a id="m-sa-wards"></a>
#### Wards in the study area — `sa.wards`

How many ward boundaries were imported and used for ward-level results.

| Field | Value |
|---|---|
| Module (category) | Study area |
| UI location | Capture → Study area; Spatial → Wards; Project cards |
| Internal variable / ID | `sa.wards` |
| Source file | `app/modules/wards/lib/wards.js` |
| Function | `wards.save / wards.summary` |
| Purpose | Shows for how many wards Argus can give results of their own. |
| Input dataset | Imported boundary file (wards/wards.geojson) |
| Actual calculation | Number of valid polygon features kept from the imported boundary file; the study area is their dissolved union. |
| Formula | `count of selected valid polygons` |
| Measurement unit | wards |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A file with 12 valid polygons of which 2 were left out gives 10 wards. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Every polygon of the imported file is one ward.

Limitations:

  - Argus does not compare the outlines with official ward boundaries.

### Data collection

<a id="m-col-snapshots"></a>
#### Snapshots analysed — `col.snapshots`

How many traffic snapshots are included in the results you are looking at.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Dashboard key figures; Dashboard → tables; Dashboard → Data quality |
| Internal variable / ID | `col.snapshots` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `projects.analysisFrames + dataset.selectFrames, dashboard.build (kpis.snapshots)` |
| Purpose | The more snapshots there are, the more reliable are averages and shares. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Stored snapshots in the selection (dates, time window, weekdays) that show at least one traffic-coloured pixel, excluding those marked invalid on the Snapshots screen. Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Formula | `N = selected snapshots − snapshots with 0 traffic pixels` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 snapshots selected, 2 of them without any traffic colour: 30 − 2 = 28 analysed. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are counted separately. Before, they were part of this number. |
| Related metrics | [`dq.noData`](#m-dq-nodata), [`dq.completeness`](#m-dq-completeness) |

Assumptions:

  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - It says how many snapshots there are, not how they are spread over the day.

<a id="m-col-days"></a>
#### Days behind an hour — `col.days`

On how many different days there are snapshots in this hour.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Dashboard → By hour of day (table) |
| Internal variable / ID | `col.days` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (hourly.days)` |
| Purpose | An hour seen on several days says more about a usual day than one seen once. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Number of different dates among the snapshots of the hour that show a traffic colour. |
| Formula | `number of different dates` |
| Measurement unit | days |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Snapshots at 09:00 and 09:30 on Monday and at 09:00 on Tuesday are 3 snapshots from 2 days. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`hourly.meanCongKm`](#m-hourly-meancongkm) |

Assumptions:

  - Every date is a day of its own, with the date in the time zone of the project.

Limitations:

  - It says nothing about the kind of day: a Sunday counts like a Monday.

<a id="m-col-expected"></a>
#### Expected rounds — `col.expected`

How many rounds a capture should produce.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Start Capture → Summary; Capture → Captures of this project |
| Internal variable / ID | `col.expected` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.summarize / expand` |
| Purpose | Shows how many rounds there should be, so that gaps are noticed. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Collection plan: number of different points in time over all enabled date ranges, eligible weekdays (not excluded) and applicable time windows, each window counted floor((end − start)/interval) + 1 times per collection day, the same point in time counted once. An immediate or later capture: ⌊duration ÷ I⌋ + 1. |
| Formula | `Σ_days \|⋃_windows {start + k·I : k = 0…⌊(end − start)/I⌋}\|` |
| Measurement unit | rounds |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 13:00–14:00 every 5 min → 13 rounds; 5 weekdays × (08:00–11:00 + 17:00–20:00) every 5 min → 5 × 74 = 370. |
| Calculation method | Set union of the points in time |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Each day is compared with the plan that was valid on that day. Before, all days were compared with the present daily schedule. |
| Related metrics | [`sch.perWindow`](#m-sch-perwindow), [`sch.total`](#m-sch-total) |

Input variables:

  - `date ranges` — from, to, weekdays, excluded dates
  - `time windows` — start, end, interval, applicability

Assumptions:

  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - A capture without an end has no total.
  - It is a planned number, not what will be stored in the end.

<a id="m-col-status"></a>
#### Outcome of a round (collected, failed, missed, skipped) — `col.status`

For every planned time: whether it was collected, collected in part, failed, was missed (Argus closed or computer asleep) or skipped.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Capture → History of a capture |
| Internal variable / ID | `col.status` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner.record / history` |
| Purpose | Shows for each planned time whether there is data and, if not, why. |
| Input dataset | capture/history.jsonl |
| Actual calculation | One line per round in capture/history.jsonl with the planned time, the actual start and end, and the reason of a failure. Missed rounds are never filled with later observations. |
| Formula | `count(status = s)` |
| Measurement unit | rounds |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 20 planned rounds 17 were collected, 1 failed and 2 were missed: 17 + 1 + 2 = 20. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`cap.missed`](#m-cap-missed), [`cap.failed`](#m-cap-failed), [`dq.completeness`](#m-dq-completeness) |

Assumptions:

  - The clock of the computer is right.

Limitations:

  - Days captured with Argus 2.6 or earlier have no history of single rounds; their failures are only in the capture log.
  - Argus collects only while it is running and the computer is awake.

<a id="m-col-duration"></a>
#### Time taken by a snapshot or round — `col.duration`

How long one snapshot took from the first download to the saved files. In the history of a capture: how long a whole round took.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Snapshots; Exports |
| Internal variable / ID | `col.duration` |
| Source file | `app/modules/trafficmap/lib/capture.js` |
| Function | `capture.captureFrame (frame.captureMs)` |
| Purpose | Shows whether a round fits into the capture interval. A round that takes too long costs the next one. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | captureMs stored in frame.json: wall-clock time of captureFrame (tiles, stitching, classification, files). |
| Formula | `end time − start time of captureFrame` |
| Measurement unit | s |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Started at 08:00:02 and ended at 08:00:21: 19 s. |
| Calculation method | Clock measurement |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The clock of the computer is not changed during the snapshot.

Limitations:

  - It contains the waiting time for the network. It says nothing about the traffic.

<a id="m-col-missingtiles"></a>
#### Missing tiles — `col.missingTiles`

Map pieces that could not be downloaded for a snapshot (shown grey; never read as traffic).

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Dashboard → Data quality; Snapshots; Data quality |
| Internal variable / ID | `col.missingTiles` |
| Source file | `app/modules/trafficmap/lib/capture.js` |
| Function | `capture.fetchGrid / imaging.stitch` |
| Purpose | Shows how complete the picture is. Roads in a missing piece have no data. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Tiles whose download failed after 3 attempts; filled with neutral grey RGB(205, 205, 205). A snapshot with more than 25 % missing tiles fails. |
| Formula | `count of failed tile downloads` |
| Measurement unit | tiles |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | the snapshot fails above 25 % of tiles |
| Missing data handling | Grey tiles contain no traffic colour, so roads there are unobserved, not free-flowing. |
| Rounding | – |
| Interpretation | – |
| Worked example | 209 tiles requested, 206 received: 3 tiles missing. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A tile that fails three times is not available for this snapshot.

Limitations:

  - The number does not say which roads are affected; the grey areas in the picture do.

<a id="m-px-traffic"></a>
#### Traffic pixels — `px.traffic`

How many image pixels show a traffic colour (green, orange, red or dark red) inside your area.

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Snapshots; Exports (per-snapshot table) |
| Internal variable / ID | `px.traffic` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.stats` |
| Purpose | Shares of colours are taken from this number. If it is zero, the snapshot holds no traffic data. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Mosaic pixels inside the study-area mask classified free, slow, heavy or severe after removal of icons and fragments. |
| Formula | `traffic = free + slow + heavy + severe` |
| Measurement unit | pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Lucknow 13:00, 18/12/2026: 2,70,558 traffic pixels. |
| Calculation method | Pixel count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Input variables:

  - `class mask` — class of every pixel (0–4)

Assumptions:

  - A pixel shows traffic when its colour lies in one of the four bands and differs from the map without traffic by at least 30 (red, green and blue differences added up). On the transparent TomTom layer it must be at least 43% opaque instead (110 of 255).
  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.

Existing references:

  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-px-free"></a>
#### Free-flow pixels — `px.free`

Pixels coloured green (no delay).

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Network (legend); Exports |
| Internal variable / ID | `px.free` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.classOf / stats` |
| Purpose | One of the four counts from which the congested share and the congestion index are calculated. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Pixels with hue 125–180°, saturation ≥ 0.40, value ≥ 0.45. |
| Formula | `count(class = 1)` |
| Measurement unit | pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | H 125–180°, S ≥ 0.40, V ≥ 0.45 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 10,000 traffic pixels 8,000 are green: 8,000 free pixels, 80% of all. |
| Calculation method | HSV classification |
| Methodology label | Configurable empirical threshold |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.
  - Every coloured pixel counts the same.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.

Existing references:

  - Smith, A. R. (1978). *Color gamut transform pairs*, SIGGRAPH ’78 Proceedings (Computer Graphics 12(3)), 12–19. https://doi.org/10.1145/800248.807361 — verified, accessed 2026-12-18
  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-px-slow"></a>
#### Slow pixels — `px.slow`

Pixels coloured orange/yellow (medium traffic).

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Network (legend); Exports |
| Internal variable / ID | `px.slow` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.classOf / stats` |
| Purpose | One of the four counts from which the congested share and the congestion index are calculated. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Pixels with hue 38–60°, saturation ≥ 0.45, value ≥ 0.80. |
| Formula | `count(class = 2)` |
| Measurement unit | pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | H 38–60°, S ≥ 0.45, V ≥ 0.80 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 10,000 traffic pixels 1,200 are amber: 12% of all. |
| Calculation method | HSV classification |
| Methodology label | Configurable empirical threshold |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.
  - Every coloured pixel counts the same.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.

Existing references:

  - Smith, A. R. (1978). *Color gamut transform pairs*, SIGGRAPH ’78 Proceedings (Computer Graphics 12(3)), 12–19. https://doi.org/10.1145/800248.807361 — verified, accessed 2026-12-18
  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-px-heavy"></a>
#### Heavy pixels — `px.heavy`

Pixels coloured red (traffic delays).

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Network (legend); Exports |
| Internal variable / ID | `px.heavy` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.classOf / stats` |
| Purpose | One of the four counts from which the congested share and the congestion index are calculated. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Pixels with hue < 15° or ≥ 345°, saturation ≥ 0.66, value ≥ 0.72. |
| Formula | `count(class = 3)` |
| Measurement unit | pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | H < 15° or ≥ 345°, S ≥ 0.66, V ≥ 0.72 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 10,000 traffic pixels 500 are red: 5% of all. |
| Calculation method | HSV classification |
| Methodology label | Configurable empirical threshold |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.
  - Every coloured pixel counts the same.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.

Existing references:

  - Smith, A. R. (1978). *Color gamut transform pairs*, SIGGRAPH ’78 Proceedings (Computer Graphics 12(3)), 12–19. https://doi.org/10.1145/800248.807361 — verified, accessed 2026-12-18
  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-px-severe"></a>
#### Severe pixels — `px.severe`

Pixels coloured dark red (slowest traffic).

| Field | Value |
|---|---|
| Module (category) | Data collection |
| UI location | Network (legend); Exports |
| Internal variable / ID | `px.severe` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.classOf / stats` |
| Purpose | One of the four counts from which the congested share and the congestion index are calculated. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Pixels with hue < 15° or ≥ 345°, saturation ≥ 0.55, value 0.30–0.72 (and not heavy). |
| Formula | `count(class = 4)` |
| Measurement unit | pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | H < 15° or ≥ 345°, S ≥ 0.55, 0.30 ≤ V < 0.72 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 10,000 traffic pixels 300 are dark red: 3% of all. |
| Calculation method | HSV classification |
| Methodology label | Configurable empirical threshold |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.
  - Every coloured pixel counts the same.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.

Existing references:

  - Smith, A. R. (1978). *Color gamut transform pairs*, SIGGRAPH ’78 Proceedings (Computer Graphics 12(3)), 12–19. https://doi.org/10.1145/800248.807361 — verified, accessed 2026-12-18
  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

### Congestion (per snapshot)

<a id="m-ci"></a>
#### Congestion index (pixel) — `ci`

One number for how bad traffic looks on the map: 0 = everything green, 3 = everything dark red.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network (snapshot figures); Dashboard key figure "Congestion index" (mean); Exports |
| Internal variable / ID | `ci` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.stats` |
| Purpose | Compares overall congestion between snapshots of the same area, zoom and source. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Severity-weighted mean class of coloured pixels: slow pixels weigh 1, heavy 2, severe 3, free flow 0, divided by all traffic pixels. Rounded to 3 decimals when stored. |
| Formula | `CI = (slow + 2 × heavy + 3 × severe) ÷ (free + slow + heavy + severe)` |
| Measurement unit | index 0–3 |
| Numerator | slow + 2·heavy + 3·severe pixels |
| Denominator | all traffic pixels |
| Aggregation method | Dashboard: arithmetic mean of snapshot CIs |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Weights 0 / 1 / 2 / 3 are fixed ordinal weights chosen by Argus (no external source). |
| Missing data handling | CI is stored as 0 when there are no traffic pixels (no colour at all). Screens and exports then show "no data" and leave the snapshot out of every average. Missing tiles add no pixels. |
| Rounding | toFixed(3) at storage; dashboard mean rounded to 3 decimals, shown with 2 |
| Interpretation | 0 = only green; 1 ≈ on average "slow"; values above 1 need heavy or severe pixels. Lucknow 13:00 (0.178) means mostly free-flowing coloured roads with about 13 % congested pixels. |
| Worked example | Lucknow 13:00, 18/12/2026: (26,455 + 2 × 3,794 + 3 × 4,694) ÷ 2,70,558 = 48,125 ÷ 2,70,558 = 0.17787 → 0.178. |
| Calculation method | Weighted ratio of pixel counts |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`slowShare`](#m-slowshare), [`px.traffic`](#m-px-traffic), [`ward.wci`](#m-ward-wci) |

Input variables:

  - `slow, heavy, severe, free` — pixel counts by class inside the study area

Assumptions:

  - The colour classes are ordered (free < slow < heavy < severe) and equally spaced.
  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - A ratio of pixels: long roads at higher zoom weigh more; not comparable across zooms or sources.
  - Not a level of service.

Existing references:

  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-slowshare"></a>
#### Slow-moving (congested) share of traffic pixels — `slowShare`

Out of all coloured road pixels, the share that is orange, red or dark red.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network (snapshot figures); Dashboard key figure "Congested share of traffic pixels" (mean); Exports |
| Internal variable / ID | `slowShare` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.stats` |
| Purpose | Simple congestion share of the coloured network in one snapshot. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Share of traffic pixels classified slow, heavy or severe. Rounded to 4 decimals when stored. |
| Formula | `slow share = (slow + heavy + severe) ÷ (free + slow + heavy + severe)` |
| Measurement unit | % |
| Numerator | slow + heavy + severe pixels |
| Denominator | all traffic pixels |
| Aggregation method | Dashboard: arithmetic mean of snapshot shares (not the ratio of sums) |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Stored as 0 when there are no traffic pixels; screens then say "No data". |
| Rounding | toFixed(4) at storage |
| Interpretation | – |
| Worked example | Lucknow 13:00: (26,455 + 3,794 + 4,694) ÷ 2,70,558 = 34,943 ÷ 2,70,558 = 0.12915 → 0.1292 (12.92 %). |
| Calculation method | Ratio of pixel counts |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ci`](#m-ci), [`congPctObserved`](#m-congpctobserved) |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Pixel share, not road-length share; see "Congested share of observed road length".

Existing references:

  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-congkm"></a>
#### Congested road length — `congKm`

How many kilometres of road were coloured orange, red or dark red in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network (snapshot figures); Dashboard key figure "Congested road length" (mean); Dashboard chart "per snapshot"; Exports |
| Internal variable / ID | `congKm` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.matchFrame (linkSummary.congKm)` |
| Purpose | Extent of congestion in kilometres of road, comparable across zooms better than pixel counts. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours); OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Every coloured mask pixel (2×2 px) is matched to the nearest OSM way within 22 m (a higher road class wins ties by 1.2 m per rank). Each way is divided into 20 m chainage bins; a bin takes the worst class matched to it. Congested length = number of bins with class ≥ slow × 20 m, summed over all ways. |
| Formula | `congKm = Σ_ways count(bins with class ≥ 2) × 20 m ÷ 1000` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | Dashboard: arithmetic mean per snapshot; corridors: km × hours |
| Spatial calculation | 20 m bins along OSM ways; matching radius 22 m |
| Temporal calculation | – |
| Thresholds / classification | Matching distance 22 m; bin 20 m (fixed constants) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Lucknow 13:00: 1,548 congested bins × 20 m = 30.96 km. |
| Calculation method | Nearest-road map matching into 20 m bins |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`heavyKm`](#m-heavykm), [`coveredKm`](#m-coveredkm), [`congPctObserved`](#m-congpctobserved) |

Input variables:

  - `class mask` — 2×2-pooled pixel classes (Traffic map tiles of the project's traffic source (observed colours))
  - `OSM ways` — geometry and class (OpenStreetMap road network (Overpass API, ODbL))

Assumptions:

  - Coloured pixels belong to the nearest mapped road.
  - One coloured pixel makes its whole 20 m bin take that class (worst class wins).

Limitations:

  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.
  - Roads closer than about 27 m at zoom 15 (14 m at zoom 16) share pixels; parallel carriageways can swap colour.
  - Unmapped roads lose their colour.
  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-heavykm"></a>
#### Heavy and severe road length — `heavyKm`

Kilometres of road coloured red or dark red.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Exports; Calculation explorer |
| Internal variable / ID | `heavyKm` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.matchFrame (linkSummary.heavyKm)` |
| Purpose | Separates heavy congestion from traffic that is only a little slower. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours); OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Same matching as congested length, counting bins whose worst class is heavy or severe. |
| Formula | `heavyKm = Σ_ways count(bins with class ≥ 3) × 20 m ÷ 1000` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Lucknow 13:00: 10.18 km. |
| Calculation method | Map matching (see congested road length) |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`congKm`](#m-congkm) |

Assumptions:

  - A coloured pixel belongs to the nearest mapped road within 22 m.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.
  - Roads close together can take each other’s colour.

<a id="m-severekm"></a>
#### Severe road length — `severeKm`

Kilometres of road coloured dark red.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Exports with severity filter "severe" |
| Internal variable / ID | `severeKm` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (minSeverity = severe)` |
| Purpose | Shows how much road was in the worst condition the map can show. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Sum of severeM over the ways stored in frame.links (ways with at least 40 m congested). |
| Formula | `Σ_{ways with ≥ 40 m congested} count(bins with class 4) × 20 m ÷ 1000` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 85 road steps of 20 m are dark red: 85 × 20 m = 1.70 km. |
| Calculation method | Sum over stored ways |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A coloured pixel belongs to the nearest mapped road within 22 m.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - Ways with less than 40 m congested are not stored in frame.links, so isolated severe bins on them are not counted (small undercount).
  - Roads close together can take each other’s colour.
  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.

<a id="m-coveredkm"></a>
#### Road length with traffic colour (observed length) — `coveredKm`

Kilometres of road that showed any traffic colour, i.e. roads Argus could observe in this snapshot.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Exports; Calculation explorer; Data quality |
| Internal variable / ID | `coveredKm` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.matchFrame (linkSummary.coveredKm)` |
| Purpose | Shares of road length are taken from this number. It also shows how much of the network could be seen. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours); OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Bins with any class 1–4 after map matching × 20 m. Roads without colour are not observed. |
| Formula | `coveredKm = Σ_ways count(bins with class ≥ 1) × 20 m ÷ 1000` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Uncoloured roads are excluded (unobserved). |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | Lucknow 13:00: 7,850 bins × 20 m = 157.0 km. |
| Calculation method | Map matching |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`congKm`](#m-congkm), [`congPctObserved`](#m-congpctobserved) |

Assumptions:

  - A coloured pixel belongs to the nearest mapped road within 22 m.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.
  - Roads close together can take each other’s colour.

<a id="m-congpctobserved"></a>
#### Congested share of observed road length — `congPctObserved`

Of the roads Argus could see in a snapshot, the percentage that was congested.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network (snapshot figures); Calculation explorer |
| Internal variable / ID | `congPctObserved` |
| Source file | `app/modules/explain/lib/explain.js` |
| Function | `explain.breakdown (congPctObserved)` |
| Purpose | Shows what part of the visible road network was congested. Kilometres alone depend on the size of the area. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Congested road length divided by road length with traffic colour, for one snapshot. A standard percentage of two Argus figures; not the congestion index. |
| Formula | `congested share = congKm ÷ coveredKm × 100` |
| Measurement unit | % |
| Numerator | congested road length (km) |
| Denominator | road length with traffic colour (km) |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Undefined when coveredKm = 0. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Lucknow 13:00: 30.96 ÷ 157.0 × 100 = 19.72 %. |
| Calculation method | Percentage |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.12 |
| Related metrics | [`congKm`](#m-congkm), [`coveredKm`](#m-coveredkm), [`ward.pctCongested`](#m-ward-pctcongested) |

Assumptions:

  - The roads with traffic colour stand for the place.

Limitations:

  - The coloured length is stored rounded to 0.1 km (coveredKm in frame.json). The calculation shown here uses the road sections of the snapshot (obs.bin), so it is more exact.
  - Roads without traffic colour are not part of the figure.

<a id="m-spots"></a>
#### Congested spots — `spots`

Separate places where congested pixels cluster in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network; Dashboard key figure "Congestion spots" |
| Internal variable / ID | `spots` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.findSpots, capture.SENS` |
| Purpose | Shows where in the city to look. Places that are congested again and again are found from these spots. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | The image is cut into 8 × 8 px blocks; block weight = Σ pixel weights (slow 1, heavy 2, severe 3). Blocks with weight ≥ minBlockWeight are marked, dilated by 3 blocks, grouped into 4-connected components; components with weight ≥ minSpotWeight are spots. |
| Formula | `spots = components of dilated {blocks : Σ w ≥ minBlockWeight} with Σ w ≥ minSpotWeight` |
| Measurement unit | spots |
| Numerator | – |
| Denominator | – |
| Aggregation method | Dashboard: mean per snapshot |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Sensitivity high: 3 / 55; normal: 4 / 90; low: 6 / 160 (minBlockWeight / minSpotWeight). |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Normal sensitivity: three clusters with weights 420, 95 and 60. The limit is 90, so 2 spots are kept. |
| Calculation method | Block grid, threshold, dilation, connected components |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`spot.index`](#m-spot-index), [`hotspot.frequency`](#m-hotspot-frequency) |

Assumptions:

  - Congested pixels close together are one spot.
  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - Depends on the detection sensitivity setting; sensitivity changes only spots, not pixel classes, CI or road lengths.
  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.

Existing references:

  - Rosenfeld, A. and Pfaltz, J. L. (1966). *Sequential operations in digital picture processing*, Journal of the ACM 13(4), 471–494. https://doi.org/10.1145/321356.321357 — verified, accessed 2026-12-18

<a id="m-spot-index"></a>
#### Spot severity index and level — `spot.index`

How severe one congested spot is: Moderate, Heavy or Severe.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Network spot panel; Hotspots; Exports |
| Internal variable / ID | `spot.index` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.findSpots` |
| Purpose | Puts the spots in order, so that you can look at the worst one first. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Mean class weight of the spot's congested pixels; level Severe ≥ 2.2, Heavy ≥ 1.5, else Moderate. |
| Formula | `index = (slow + 2 heavy + 3 severe) ÷ (slow + heavy + severe)` |
| Measurement unit | index 1–3 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Severe ≥ 2.2; Heavy ≥ 1.5 (Argus v0.1 thresholds) |
| Missing data handling | – |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 60 slow, 30 heavy and 10 severe pixels: (60 + 2 × 30 + 3 × 10) ÷ 100 = 1.50, level Heavy. |
| Calculation method | Weighted mean |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Slow, heavy and severe are equal steps: 1, 2, 3.

Limitations:

  - The limits of the levels (1.5 and 2.2) are a fixed choice of Argus, not a standard.

<a id="m-spot-estlength"></a>
#### Spot length (estimate) — `spot.estLength`

Rough length of road covered by a congested spot.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Exports (hotspots) |
| Internal variable / ID | `spot.estLength` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (hotspots.estLengthM)` |
| Purpose | Gives an idea of how far a congested spot reaches along the road. |
| Input dataset | Traffic map tiles of the project's traffic source (observed colours) |
| Actual calculation | Congested pixels of the spot ÷ 5 (assumed traffic-line width in pixels) × ground metres per pixel at its latitude and zoom. |
| Formula | `L ≈ (slow + heavy + severe px) ÷ 5 × 2πR cos φ ÷ (256 · 2^z)` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 500 congested pixels at 4.5 m per pixel: 500 ÷ 5 × 4.5 = 450 m. |
| Calculation method | Pixel-to-length conversion |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Traffic lines are 5 px wide.

Limitations:

  - All congested pixels of the spot count, also those of crossing roads and of the other direction. It is not the length of one queue.

<a id="m-spot-strip"></a>
#### Congestion of an area through the day — `spot.strip`

One cell per snapshot of the day for the area shown: the darker the cell, the more congestion was in it.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Spot window |
| Internal variable / ID | `spot.strip` |
| Source file | `app/modules/hotspots/lib/analysis.js` |
| Function | `analysis.boxTimeline` |
| Purpose | Shows whether a spot is a passing event or comes back. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Weighted count of the coloured pixels inside the area, at half image resolution: slow 1, heavy 2, severe 3. The shading is scaled to the highest cell of the day. An area without one coloured pixel is shown hatched: no data, not clear. |
| Formula | `w_t = slow + 2 × heavy + 3 × severe (pixels in the area)` |
| Measurement unit | weighted pixels |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 80 slow, 30 heavy and 10 severe pixels in the area: 80 + 2 × 30 + 3 × 10 = 170. |
| Calculation method | Weighted pixel count |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Times without traffic data are shown as such. Before, they were called free-flowing. |
| Related metrics | [`spot.index`](#m-spot-index), [`spot.estLength`](#m-spot-estlength) |

Assumptions:

  - Slow, heavy and severe are equal steps: 1, 2, 3.

Limitations:

  - The area is the box around the spot. Another road crossing it counts too.
  - The steps are a choice of Argus, not a standard.

<a id="m-severitymix"></a>
#### Severity mix — `severityMix`

Of the congested pixels, how many were slow, heavy and severe.

| Field | Value |
|---|---|
| Module (category) | Congestion (per snapshot) |
| UI location | Dashboard chart "Severity mix" |
| Internal variable / ID | `severityMix` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (severity)` |
| Purpose | Shows whether congestion was mostly slow traffic or mostly heavy, day by day. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Per day: Σ slow, Σ heavy, Σ severe pixels over the day's snapshots, as shares of their sum. |
| Formula | `share(class) = Σ class px ÷ Σ (slow + heavy + severe) px` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 600 slow, 300 heavy and 100 severe pixels: slow = 600 ÷ 1,000 = 60%. |
| Calculation method | Ratio of sums |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - Shares of pixels, not of road length.
  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.

### Temporal analysis

<a id="m-kpi-meancongkm"></a>
#### Congested road length (mean per snapshot) — `kpi.meanCongKm`

On average, how many kilometres were congested in each snapshot of your selection.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.meanCongKm` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (kpis.meanCongKm)` |
| Purpose | Answers the first question of most studies: how much road is congested? |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Arithmetic mean of congKm over the selected snapshots that have road matching. |
| Formula | `mean = Σ congKm ÷ N(matched)` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | Arithmetic mean |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without road matching are left out of the mean. Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Three snapshots with 10, 14 and 18 km: (10 + 14 + 18) ÷ 3 = 14.00 km. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | [`congKm`](#m-congkm) |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - With few snapshots one unusual moment changes the result.
  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.

<a id="m-kpi-meanci"></a>
#### Congestion index (mean per snapshot) — `kpi.meanCi`

The average of the snapshots' congestion indices.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.meanCi` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (kpis.meanCi)` |
| Purpose | Sums up in one number how severe the congestion was, not only how much road it covered. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Arithmetic mean of stored CI values over the selection. |
| Formula | `mean = Σ CI ÷ N` |
| Measurement unit | index 0–3 |
| Numerator | – |
| Denominator | – |
| Aggregation method | Arithmetic mean |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 3 decimals, shown with 2 |
| Interpretation | – |
| Worked example | Three snapshots with 0.10, 0.20 and 0.30: 0.60 ÷ 3 = 0.200. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | [`ci`](#m-ci) |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.
  - Slow, heavy and severe are equal steps: 1, 2, 3.

Limitations:

  - It comes from pixels: not comparable across zooms or sources.
  - With few snapshots one unusual moment changes the result.
  - The steps are a choice of Argus, not a standard.

<a id="m-kpi-slowshare"></a>
#### Congested share of traffic pixels (mean) — `kpi.slowShare`

The average share of coloured pixels that were congested.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.slowShare` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (kpis.slowShare)` |
| Purpose | Sums up in one number how congested the coloured roads were, whatever the size of the area. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Arithmetic mean of snapshot slow shares. |
| Formula | `mean = Σ slowShare ÷ N` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | Arithmetic mean of ratios |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 4 decimals |
| Interpretation | – |
| Worked example | Two snapshots with 12% and 18%: (12 + 18) ÷ 2 = 15.0%. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | [`slowShare`](#m-slowshare) |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - It is the mean of the shares of the single snapshots, not the share of all their pixels together.
  - With few snapshots one unusual moment changes the result.

<a id="m-kpi-meanspots"></a>
#### Congestion spots (mean per snapshot) — `kpi.meanSpots`

The average number of congested spots per snapshot.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.meanSpots` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (kpis.meanSpots)` |
| Purpose | Tells whether congestion is spread over many places or gathers in a few. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Arithmetic mean of spot counts (after the severity filter). |
| Formula | `mean = Σ spots ÷ N` |
| Measurement unit | spots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | Four snapshots with 6, 8, 10 and 12 spots: 36 ÷ 4 = 9.0 spots. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | [`spots`](#m-spots) |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.
  - Congested pixels close together are one spot.

Limitations:

  - With few snapshots one unusual moment changes the result.
  - The number depends on the setting “Spot detection sensitivity”.

<a id="m-kpi-peakhour"></a>
#### Peak hour — `kpi.peakHour`

The hour of the day when, on average, the most road was congested.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.peakHour` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (kpis.peakHour)` |
| Purpose | Tells at which time of day the study area should be looked at first. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Hour (00–23) with the highest mean congested length among hours with at least 2 snapshots with traffic data (all hours when there are fewer than 12 of them). Shown only if that mean is above 0. |
| Formula | `argmax_h mean(congKm \| hour = h)` |
| Measurement unit | hour of day |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | ≥ 2 snapshots per hour (any when N < 12) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Hourly means of 12 km (17:00), 19 km (18:00) and 15 km (19:00): the peak hour is 18:00 with 19 km. |
| Calculation method | Arg-max of hourly means |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The averages leave out snapshots without any traffic colour. Before, such snapshots counted as zero and lowered the average of their hour. |
| Related metrics | [`hourly.meanCongKm`](#m-hourly-meancongkm), [`peaks.observed`](#m-peaks-observed) |

Assumptions:

  - The hours with snapshots contain the real peak.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - Only hours in which snapshots were taken can be the peak.
  - Not a verified local peak period.

<a id="m-hourly-meancongkm"></a>
#### Hourly profile (mean congested length by hour) — `hourly.meanCongKm`

For each hour of the day, the average congested kilometres.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard chart "By hour of day"; Exports |
| Internal variable / ID | `hourly.meanCongKm` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (hourly)` |
| Purpose | Shows at which time of day the roads fill up and when they clear again. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Snapshots grouped by hour of their slot time; mean, max of congKm; also mean CI, slow share, spots. |
| Formula | `mean_h = Σ_{snapshots in hour h} congKm ÷ n_h` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | Snapshots at 18:00, 18:20 and 18:40 with 16, 20 and 21 km: 57 ÷ 3 = 19.00 km for the hour 18. |
| Calculation method | Group by hour, mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | – |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - The hours can hold different days and numbers of snapshots.
  - With few snapshots one unusual moment changes the result.
  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.

<a id="m-daily-meancongkm"></a>
#### Daily profile (mean, maximum and peak time) — `daily.meanCongKm`

For each day, the average and highest congested kilometres and when the highest occurred.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard chart "By day"; Exports |
| Internal variable / ID | `daily.meanCongKm` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (daily)` |
| Purpose | Shows which days were worse than others, for example weekdays against the weekend. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Snapshots grouped by date; mean and max congKm; peak time = snapshot with the largest congKm (CI when no matching). |
| Formula | `mean_d = Σ congKm ÷ n_d; max_d = max congKm` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | – |
| Interpretation | – |
| Worked example | A day with 8, 12 and 25 km: mean 45 ÷ 3 = 15.00 km, maximum 25 km. |
| Calculation method | Group by day |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | – |

Assumptions:

  - Every snapshot counts the same, and together they stand for the time you want to describe.
  - A snapshot without any traffic colour is a failed picture, not an empty road.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - Days captured at different hours are not directly comparable.
  - With few snapshots one unusual moment changes the result.
  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.

<a id="m-congkmh"></a>
#### Congestion km-hours — `congKmh`

How much road was congested and for how long. If 2 km stay congested for 3 hours, that is 6 km-hours.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard "By day" table; Hotspots; Exports |
| Internal variable / ID | `congKmh` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (daily/hourly/period congKmh; corridor kmh)` |
| Purpose | Combines how much road was congested and for how long, so that days and roads can be compared in one number. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Rectangle-rule time integration: Σ over snapshots of congested length (km) × I (hours). I = median gap in minutes between consecutive snapshots of the same day (analysis.intervalMin), in hours; with mixed intervals every snapshot is weighted by the median. |
| Formula | `km·h = Σ_snapshots congKm × I` |
| Measurement unit | km·h |
| Numerator | – |
| Denominator | – |
| Aggregation method | Sum |
| Spatial calculation | – |
| Temporal calculation | Each snapshot represents I hours |
| Thresholds / classification | – |
| Missing data handling | A missed snapshot, or one without any traffic colour, contributes nothing (no interpolation), so gaps lower the total. |
| Rounding | – |
| Interpretation | – |
| Worked example | 2 km congested in each of 36 snapshots at 5-minute intervals: 2 × 36 × 5/60 = 6 km·h. |
| Calculation method | Temporal integration (rectangle rule) |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | bibliographic only |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: A period without any snapshot has no value. Before, it was 0. |
| Related metrics | [`corridor.kmh`](#m-corridor-kmh) |

Input variables:

  - `congKm` — per snapshot
  - `I` — interval in hours (analysis.intervalMin)

Assumptions:

  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - Sensitive to the interval and to missed rounds; compare totals only over equal sampling.
  - The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.

Existing references:

  - Lomax, T., Turner, S., Shunk, G., Levinson, H. S., Pratt, R. H., Bay, P. N. and Douglas, G. B. (1997). *Quantifying Congestion (NCHRP Report 398)*, Transportation Research Board, 2 volumes. https://trid.trb.org/view/475257 — bibliographic, accessed 2026-12-18

<a id="m-peaks-standard"></a>
#### Standard periods (AM peak, Midday, PM peak) — `peaks.standard`

Average congestion in three fixed periods of the day: 08:00–11:00, 11:00–16:00 and 17:00–21:00.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Hotspots time windows; Exports |
| Internal variable / ID | `peaks.standard` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (peaks)` |
| Purpose | Gives periods that can be compared between days, areas and studies. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Fixed windows in dataset.PERIODS; mean and max congested km, mean CI, km·h and top corridors of the snapshots inside each window. |
| Formula | `statistics over snapshots with start ≤ time ≤ end` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Windows fixed by Argus (not verified local peaks) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Morning window 08:00 to 11:00 with 10, 14, 12 and 8 km: mean 44 ÷ 4 = 11.00 km. |
| Calculation method | Windowed statistics |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result. |
| Related metrics | – |

Assumptions:

  - The usual peaks lie in these windows.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - The windows (08:00–11:00, 11:00–16:00, 17:00–21:00) are a fixed choice of Argus. They are not verified local peaks.

<a id="m-peaks-observed"></a>
#### Observed peak hour (60-minute window) — `peaks.observed`

The 60-minute period with the highest average congestion in the data.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Exports; Reports |
| Internal variable / ID | `peaks.observed` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (peaks, "Observed peak hour")` |
| Purpose | Finds the real peak in your data instead of assuming one. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | For every snapshot time m0, the mean congested km of snapshots with time in [m0, m0 + 60); the window with the highest mean (all days pooled). |
| Formula | `argmax_{m0} mean(congKm \| m0 ≤ t < m0 + 60 min)` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without traffic data, or without road matching when lengths are used, are left out. |
| Rounding | – |
| Interpretation | – |
| Worked example | Every 20 minutes: 18:10 to 19:10 holds 18, 21 and 24 km, mean 63 ÷ 3 = 21.00 km, more than any other hour. |
| Calculation method | Sliding window |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The averages leave out snapshots without any traffic colour. Before, such snapshots counted as zero and lowered the average of their hour. |
| Related metrics | – |

Assumptions:

  - The hours with snapshots contain the real peak.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - Limited to captured hours.

<a id="m-dq-interval"></a>
#### Snapshot interval used in calculations — `dq.interval`

The time step Argus assumes between snapshots when adding up durations.

| Field | Value |
|---|---|
| Module (category) | Temporal analysis |
| UI location | Dashboard key figure "Snapshots analysed" (sub-line); Calculation explorer |
| Internal variable / ID | `dq.interval` |
| Source file | `app/modules/hotspots/lib/analysis.js` |
| Function | `analysis.intervalMin` |
| Purpose | Every congested snapshot stands for this length of time when hours and km-hours are added up. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | I = median gap in minutes between consecutive snapshots of the same day (analysis.intervalMin), in hours; with mixed intervals every snapshot is weighted by the median. Default 15 min with fewer than 2 snapshots. |
| Formula | `I = median of (t_{k+1} − t_k) over same-day pairs` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Gaps of 10, 10, 10, 20 and 10 minutes between snapshots: the middle value is 10 min. |
| Calculation method | Median |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The usual gap between two snapshots of a day is the planned interval.

Limitations:

  - One value stands for all days, also when the interval was changed.

### Corridors

<a id="m-corridor-kmh"></a>
#### Corridor congestion km-hours — `corridor.kmh`

For one named road, how much of it was congested and for how long, added over the selection.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Hotspots → Corridors; Dashboard → Corridors; Exports |
| Internal variable / ID | `corridor.kmh` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (corridors) / analysis.hotspots` |
| Purpose | Ranks roads by their total burden: a long queue for a short time can weigh as much as a short queue for a long time. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Corridor = all OSM ways with the same name (or ref; unnamed ways separately). Σ over snapshots of the corridor's congested length (km) × I (h). |
| Formula | `km·h(c) = Σ_snapshots Σ_{ways of c} congM/1000 × I` |
| Measurement unit | km·h |
| Numerator | – |
| Denominator | – |
| Aggregation method | Sum |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | A road with 1.2, 1.8 and 0.6 km congested in snapshots 30 minutes apart: 3.6 km × 0.5 h = 1.80 km·h. |
| Calculation method | Group by road name, temporal integration |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`congKmh`](#m-congkmh), [`corridor.recurrence`](#m-corridor-recurrence) |

Assumptions:

  - Pieces of road with the same name, or the same number, are one road.
  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.

Limitations:

  - Roads with the same name in different places are one corridor.
  - Only ways with ≥ 40 m congested are stored per snapshot.

<a id="m-corridor-heavykmh"></a>
#### Corridor heavy km-hours — `corridor.heavyKmh`

Like congestion km-hours, counting only red and dark red.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Hotspots → CSV file; Exports |
| Internal variable / ID | `corridor.heavyKmh` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (corridors.heavyKmh)` |
| Purpose | Ranks roads by heavy congestion only, without traffic that is just a little slower. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Σ heavyM/1000 × I over snapshots. |
| Formula | `Σ heavyM/1000 × I` |
| Measurement unit | km·h |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 0.4 and 0.8 km heavy or severe in snapshots 30 minutes apart: 1.2 km × 0.5 h = 0.60 km·h. |
| Calculation method | Temporal integration |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Pieces of road with the same name, or the same number, are one road.
  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.

Limitations:

  - Roads with the same name in different places are one corridor.
  - Missed snapshots add nothing, so gaps lower the total.
  - Only ways with ≥ 40 m congested are stored per snapshot.

<a id="m-corridor-severekmh"></a>
#### Corridor severe km-hours — `corridor.severeKmh`

Like congestion km-hours, counting only dark red.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Exports |
| Internal variable / ID | `corridor.severeKmh` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (corridors.severeKmh)` |
| Purpose | Ranks roads by the worst congestion only. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Σ severeM/1000 × I. |
| Formula | `Σ severeM/1000 × I` |
| Measurement unit | km·h |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 0.2 km severe in one of the snapshots 30 minutes apart: 0.2 km × 0.5 h = 0.10 km·h. |
| Calculation method | Temporal integration |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Pieces of road with the same name, or the same number, are one road.
  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.

Limitations:

  - Roads with the same name in different places are one corridor.
  - Missed snapshots add nothing, so gaps lower the total.
  - Only ways with ≥ 40 m congested are stored per snapshot.

<a id="m-corridor-recurrence"></a>
#### Corridor recurrence (congestion frequency) — `corridor.recurrence`

In what share of snapshots the road had at least 100 m congested.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Hotspots; Dashboard → Corridors; Exports |
| Internal variable / ID | `corridor.recurrence` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build / analysis.hotspots` |
| Purpose | Separates roads that are congested regularly from roads with a single bad day. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Snapshots with ≥ 100 m congested on the corridor ÷ N, the selected snapshots that have traffic data and are matched to the roads. |
| Formula | `recurrence = n(congM ≥ 100 m) ÷ N` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | 100 m (fixed) |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | At least 100 m congested in 9 of 12 snapshots: 9 ÷ 12 = 75%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The share is taken over the snapshots that have traffic colours and are matched to roads. Before, all snapshots counted, so missing data lowered the share. |
| Related metrics | – |

Assumptions:

  - 100 m of congestion is enough to call a road congested.
  - Pieces of road with the same name, or the same number, are one road.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - A long road reaches 100 m more easily than a short one.
  - Roads with the same name in different places are one corridor.

<a id="m-corridor-days"></a>
#### Days with congestion on a road — `corridor.days`

On how many days at least 100 m of the road were congested in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Dashboard → Corridors; Exports |
| Internal variable / ID | `corridor.days` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (corridors.days)` |
| Purpose | Tells congestion that comes back every day from a single event. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Number of different dates among the snapshots with at least 100 m congested on the road. |
| Formula | `number of different dates with congM ≥ 100 m` |
| Measurement unit | days |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | 100 m (fixed) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | At least 100 m were congested in 4 snapshots: three on 14/12 and one on 15/12. That makes 2 days. |
| Calculation method | Count |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`corridor.recurrence`](#m-corridor-recurrence) |

Assumptions:

  - At least 100 m of congestion in one snapshot make a day with congestion.

Limitations:

  - It is limited by when snapshots were taken: a day with few snapshots shows congestion less often.

<a id="m-corridor-peak"></a>
#### Peak congested length and worst stretch — `corridor.peak`

The snapshot when the road was worst, how much was congested then, and where.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Hotspots; Exports |
| Internal variable / ID | `corridor.peak` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (peakDate, peakTime, peakCongM, worstLat/Lon)` |
| Purpose | Tells when, and where on this road, to look first. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Snapshot with the largest congested length on the corridor; worst stretch = longest congested stretch of its most congested way in that snapshot (its midpoint is profiled). |
| Formula | `argmax_snapshot congM(c)` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested lengths of 600 m, 1,450 m and 900 m: the peak is 1,450 m. |
| Calculation method | Arg-max |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Pieces of road with the same name, or the same number, are one road.
  - The captured times contain the worst moment.

Limitations:

  - Roads with the same name in different places are one corridor.
  - Only times that were captured can be found.

<a id="m-corridor-series"></a>
#### Congested length of a road through the selection — `corridor.series`

How many metres of the road were congested in each snapshot, one after another. Darker (or higher) means longer.

| Field | Value |
|---|---|
| Module (category) | Corridors |
| UI location | Hotspots |
| Internal variable / ID | `corridor.series` |
| Source file | `app/modules/hotspots/lib/analysis.js` |
| Function | `analysis.hotspots (series)` |
| Purpose | Shows when congestion builds up and dissolves. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Congested length (class ≥ slow) of all ways with the road's name, per snapshot. The shading of a row is scaled to the longest value of that road, so rows cannot be compared by colour. A snapshot without traffic data, or not matched to the roads yet, is a gap. |
| Formula | `ℓ_t(class ≥ slow), for every snapshot t` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 steps of 20 m are slow or worse in one snapshot: 30 × 20 m = 600 m. |
| Calculation method | Length per snapshot |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: A snapshot without any traffic colour leaves a gap. Before, it was drawn as 0. |
| Related metrics | [`corridor.kmh`](#m-corridor-kmh), [`corridor.peak`](#m-corridor-peak) |

Assumptions:

  - Pieces of road with the same name, or the same number, are one road.
  - Less than 40 m of congestion on a road is too little to count.

Limitations:

  - Roads with the same name in different places are one corridor.
  - Only ways with ≥ 40 m congested are stored per snapshot.

### Junctions

<a id="m-junction-frames"></a>
#### Junction congestion (snapshots congested) — `junction.frames`

In how many snapshots a congested spot was found next to this junction.

| Field | Value |
|---|---|
| Module (category) | Junctions |
| UI location | Hotspots → Junction hotspots; Exports |
| Internal variable / ID | `junction.frames` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (junctions) / analysis.hotspots` |
| Purpose | Finds the junctions where congestion comes back. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json); OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | A spot is attributed to the nearest OSM junction of its anchor (the congested point on its main road nearest the spot centre) when within 150 m and inside the study area; counted once per snapshot. |
| Formula | `frames(j) = \|{snapshots with a spot whose nearest junction is j and distance ≤ 150 m}\|` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Influence radius 150 m (fixed) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A congested spot lay within 150 m of the junction at 08:00, 08:30 and 18:00: 3 snapshots. |
| Calculation method | Nearest-junction attribution |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`junction.recurrence`](#m-junction-recurrence) |

Assumptions:

  - Congestion within 150 m of a junction belongs to this junction.

Limitations:

  - Approach-level (per arm) congestion is not computed: Argus has no approach geometry per junction.
  - A spot between two junctions counts only for the nearest.
  - The distance of 150 m is a fixed choice of Argus, not a standard.

<a id="m-junction-recurrence"></a>
#### Junction recurrence — `junction.recurrence`

Share of snapshots in which the junction had a congested spot nearby.

| Field | Value |
|---|---|
| Module (category) | Junctions |
| UI location | Hotspots; Exports |
| Internal variable / ID | `junction.recurrence` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (junctions.recurrence)` |
| Purpose | Shows which junctions are congested again and again, not just once. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | frames(j) ÷ N, the selected snapshots that have traffic data and are matched to the roads. |
| Formula | `recurrence = frames(j) ÷ N` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | 3 of 12 snapshots: 3 ÷ 12 = 25%. |
| Calculation method | Frequency |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The share is taken over the snapshots that have traffic colours and are matched to roads. Before, all snapshots counted, so missing data lowered the share. |
| Related metrics | – |

Assumptions:

  - Congestion within 150 m of a junction belongs to this junction.
  - Every snapshot counts the same, and together they stand for the time you want to describe.

Limitations:

  - A junction counts only through spots. Short queues that form no spot are not seen.
  - The distance of 150 m is a fixed choice of Argus, not a standard.
  - With few snapshots one unusual moment changes the result.

<a id="m-junction-weight"></a>
#### Junction severity (spot weight) — `junction.weight`

Total size and severity of the spots attributed to the junction.

| Field | Value |
|---|---|
| Module (category) | Junctions |
| UI location | Hotspots; Exports |
| Internal variable / ID | `junction.weight` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (junctions.spotWeight)` |
| Purpose | Puts junctions that are congested equally often in order: larger and worse spots come first. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Σ spot weights (block-weight sums of slow 1, heavy 2, severe 3) attributed to the junction. |
| Formula | `Σ spot.weight` |
| Measurement unit | weight |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Spots of weight 120, 90 and 200 at the junction: 120 + 90 + 200 = 410. |
| Calculation method | Sum |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Congestion within 150 m of a junction belongs to this junction.
  - Slow, heavy and severe are equal steps: 1, 2, 3.

Limitations:

  - The weight grows with the number of pixels: wide lines and a higher zoom weigh more.
  - The distance of 150 m is a fixed choice of Argus, not a standard.
  - The steps are a choice of Argus, not a standard.

### Hotspots and recurring congestion

<a id="m-hotspot-frequency"></a>
#### Hotspot frequency (recurring congestion point) — `hotspot.frequency`

How often congestion appeared at the same place: share of snapshots with a spot within about 150 m.

| Field | Value |
|---|---|
| Module (category) | Hotspots and recurring congestion |
| UI location | Exports (hotspots); Reports |
| Internal variable / ID | `hotspot.frequency` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (hotspots)` |
| Purpose | Finds the places where congestion comes back: the first candidates for a site visit. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Spots of all snapshots are clustered greedily within 150 m (weighted centre); occurrences = snapshots with a spot in the cluster; frequency = occurrences ÷ N, the selected snapshots with traffic data. |
| Formula | `frequency = occurrences ÷ N` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Clustering radius 150 m (fixed) |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | Spots within 150 m of each other occurred in 6 of 15 snapshots: 6 ÷ 15 = 40%. |
| Calculation method | Greedy spatial clustering |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The share is taken over the snapshots that have traffic colours and are matched to roads. Before, all snapshots counted, so missing data lowered the share. |
| Related metrics | [`hotspot.severity`](#m-hotspot-severity), [`recurring.share`](#m-recurring-share) |

Assumptions:

  - Spots within 150 m of each other are the same place.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - Greedy clustering depends on order; clusters may drift by up to the radius.
  - The distance of 150 m is a fixed choice of Argus, not a standard.

<a id="m-hotspot-severity"></a>
#### Hotspot severity (mean and worst spot level) — `hotspot.severity`

How severe the spots at this place were on average and at worst.

| Field | Value |
|---|---|
| Module (category) | Hotspots and recurring congestion |
| UI location | Exports; Reports |
| Internal variable / ID | `hotspot.severity` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (hotspots)` |
| Purpose | Tells whether the congestion that comes back at this place is light or heavy. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Mean and max of spot indices in the cluster, with levels Severe ≥ 2.2, Heavy ≥ 1.5; severe share = share of occurrences at level Severe; typical hours = hours when the place is congested in ≥ 50 % of that hour's snapshots. |
| Formula | `meanIndex = Σ index ÷ n` |
| Measurement unit | index 1–3 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Spot indices of 1.4, 1.8 and 2.2: 5.4 ÷ 3 = 1.80 on average, 2.2 at worst. |
| Calculation method | Mean, max |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Spots within 150 m of each other are the same place.
  - Slow, heavy and severe are equal steps: 1, 2, 3.

Limitations:

  - The limits of the levels (1.5 and 2.2) are a fixed choice of Argus, not a standard.
  - The distance of 150 m is a fixed choice of Argus, not a standard.

<a id="m-recurring-share"></a>
#### Recurring congested stretch (share of snapshots) — `recurring.share`

Road stretches that were congested in many snapshots, with the share of snapshots.

| Field | Value |
|---|---|
| Module (category) | Hotspots and recurring congestion |
| UI location | Spatial → Recurrence over the day; Exports |
| Internal variable / ID | `recurring.share` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (recurring) / main analysis:recurrence` |
| Purpose | Shows the exact part of a road that is congested again and again. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Count per 20 m bin of snapshots in which it lay in a congested stretch; adjacent bins merged while counts differ by ≤ max(1, 10 % of N); stretches with mean share ≥ 5 % kept. N = selected snapshots that have traffic data and are matched to the roads. |
| Formula | `share = mean bin count ÷ N` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | merge tolerance max(1, 0.1 N); keep ≥ 5 % |
| Missing data handling | Snapshots without a single traffic-coloured pixel hold no observation. They are left out, not counted as zero, and their number is shown. |
| Rounding | – |
| Interpretation | – |
| Worked example | The 20 m steps of a stretch were congested in 9, 10 and 11 of 20 snapshots: mean 10 ÷ 20 = 50%. |
| Calculation method | Bin counting and run merging |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: The share is taken over the snapshots that have traffic colours and are matched to roads. Before, all snapshots counted, so missing data lowered the share. |
| Related metrics | – |

Assumptions:

  - Neighbouring 20 m pieces with nearly the same number of congested snapshots are one stretch.
  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - Stretches congested in less than 5% of the snapshots are not listed.

### Wards

<a id="m-ward-wci"></a>
#### Ward congestion index (WCI) — `ward.wci`

A 0–100 score for how congested the observed roads of a ward were, giving more weight to worse colours.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards (map, ranking, detail); Dashboard → Wards chart |
| Internal variable / ID | `ward.wci` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (wardRows.wci)` |
| Purpose | Compares wards in one number in which heavy congestion counts more than slow traffic. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | 100 × Σ w(class) · length · road weight ÷ Σ length · road weight over the observed bins of valid ward snapshots. Default class weights: free 0, slow 0.4, heavy 0.75, severe 1; road weights 1 unless set. |
| Formula | `WCI = 100 × Σ (w_k · ℓ · r) ÷ Σ (ℓ · r)` |
| Measurement unit | index 0–100 |
| Numerator | severity-weighted observed length |
| Denominator | observed length |
| Aggregation method | Pooled over valid ward snapshots (ratio of sums) |
| Spatial calculation | Bins clipped exactly to ward polygons |
| Temporal calculation | – |
| Thresholds / classification | Class weights 0 / 0.4 / 0.75 / 1 (configurable); a ward snapshot is valid when observed length ≥ 50 % of the ward's analysed length |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. Invalid ward snapshots are left out. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | If 10 km were observed of which 1 km slow and 0.5 km heavy: 100 × (0.4 × 1 + 0.75 × 0.5) ÷ 10 = 7.75. |
| Calculation method | Length-weighted mean of class weights |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.pctCongested`](#m-ward-pctcongested), [`ci`](#m-ci), [`area.wci`](#m-area-wci) |

Input variables:

  - `ℓ` — observed length per bin piece in the ward
  - `w_k` — class weight (Ward/link settings)
  - `r` — road-class weight (default 1) (Ward/link settings)

Assumptions:

  - Class weights express relative severity; they are Argus defaults, not from a standard.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - Not a level of service.
  - What happens on the part without colour is not known.

Existing references:

  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18

<a id="m-ward-pctcongested"></a>
#### Ward congested share — `ward.pctCongested`

Of the ward's observed road length, the share that was congested.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.pctCongested` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (pctCongested)` |
| Purpose | Shows how much of the ward is affected, so that large and small wards can be compared. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Σ congested length ÷ Σ observed length over valid ward snapshots (ratio of sums). |
| Formula | `Σ ℓ(class ≥ slow) ÷ Σ ℓ(observed)` |
| Measurement unit | % |
| Numerator | congested length |
| Denominator | observed length |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | 6 km congested of 24 km observed, added over all valid snapshots: 6 ÷ 24 = 25%. |
| Calculation method | Ratio of sums |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.wci`](#m-ward-wci) |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - Longer roads weigh more than short ones.
  - What happens on the part without colour is not known.
  - A short queue counts with the whole 20 m piece it lies on.

<a id="m-ward-frequency"></a>
#### Ward congestion frequency — `ward.frequency`

Share of valid snapshots in which at least 10 % of the ward's observed roads were congested.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.frequency` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (frequency)` |
| Purpose | Separates wards that are congested regularly from wards with a single bad day. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Valid ward snapshots with congested share ≥ wardCongShare (default 0.10) and congested length > 0 ÷ valid ward snapshots. |
| Formula | `n(share ≥ 0.10) ÷ n(valid)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | wardCongShare = 0.10 (configurable) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | At least 10% of the observed road congested in 14 of 20 valid snapshots: 14 ÷ 20 = 70%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.

<a id="m-ward-coverage"></a>
#### Ward traffic coverage — `ward.coverage`

How much of the ward's mapped roads showed traffic colour at least once.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.coverage` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (coverage)` |
| Purpose | Shows how much of the ward the figures describe. With a low value they stand for a few roads only. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin); OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Analysed length (observed in ≥ 1 selected snapshot) ÷ OSM road length in the ward. |
| Formula | `analysedKm ÷ roadKm` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 12 km of the 80 km of road in the ward showed a colour at least once: 12 ÷ 80 = 15%. |
| Calculation method | Ratio |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`dq.matchCoverage`](#m-dq-matchcoverage) |

Assumptions:

  - The road length in OpenStreetMap is the real road length of the ward.

Limitations:

  - A road counts as covered after one single snapshot with colour.

<a id="m-ward-valid"></a>
#### Valid ward snapshots — `ward.valid`

Snapshots in which enough of the ward was observed to be used.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.valid` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (valid)` |
| Purpose | Shows how many snapshots the figures of the ward rest on. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Snapshots whose observed length in the ward ≥ wardMinCoverage (0.5) × the ward's analysed length. |
| Formula | `n(observed ≥ 0.5 × analysed)` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | wardMinCoverage = 0.5 (configurable) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 20 snapshots, 18 coloured at least half of the ward’s analysed road: 18 valid snapshots. |
| Calculation method | Count |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.

<a id="m-ward-congestedkm"></a>
#### Ward congested length (mean per valid snapshot) — `ward.congestedKm`

Average congested kilometres in the ward per usable snapshot.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards; Dashboard → Wards table |
| Internal variable / ID | `ward.congestedKm` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (congestedKm)` |
| Purpose | Shows how much road is affected in the ward, in kilometres instead of per cent. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Σ congested length ÷ valid ward snapshots. |
| Formula | `Σ ℓ(class ≥ slow) ÷ n(valid)` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 km congested, added over 20 valid snapshots: 30 ÷ 20 = 1.50 km. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - What happens on the part without colour is not known.
  - A short queue counts with the whole 20 m piece it lies on.

<a id="m-ward-severity"></a>
#### Ward severity distribution (heavy and severe shares) — `ward.severity`

Of the observed roads, the shares that were red-or-worse and dark red.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards detail; Exports |
| Internal variable / ID | `ward.severity` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (pctHeavy, pctSevere)` |
| Purpose | Separates wards where traffic is a little slower from wards with heavy congestion. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Σ heavy-or-worse length ÷ Σ observed; Σ severe length ÷ Σ observed (valid snapshots). |
| Formula | `pctHeavy = Σ ℓ(≥ heavy) ÷ Σ ℓ; pctSevere = Σ ℓ(severe) ÷ Σ ℓ` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 40 km observed, 6 km were heavy or severe: 6 ÷ 40 = 15% heavy share. |
| Calculation method | Ratio of sums |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.
  - The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.

Limitations:

  - What happens on the part without colour is not known.
  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.

<a id="m-ward-peakhour"></a>
#### Ward peak hour — `ward.peakHour`

Hour when the ward's congested share was highest on average.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.peakHour` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (peakHour)` |
| Purpose | Tells at which time of day the ward should be looked at first. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Hour with the highest mean congested share among hours with ≥ 2 valid snapshots (any hour when the ward has fewer than 6). |
| Formula | `argmax_h mean(share \| h)` |
| Measurement unit | hour |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Mean congested share of 20% (17:00), 34% (18:00) and 28% (19:00): peak hour 18:00 with 34%. |
| Calculation method | Arg-max |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The hours with snapshots contain the real peak.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Only hours in which snapshots were taken can be the peak.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-ward-peak"></a>
#### Worst snapshot of a ward — `ward.peak`

The valid snapshot in which the most kilometres of the ward were congested.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.peak` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (peak)` |
| Purpose | Tells which snapshot to open on the map to see the ward at its worst. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Snapshot with the largest length of class ≥ slow in the ward, among its valid snapshots; the earliest one when several are equal. |
| Formula | `argmax_t ℓ(class ≥ slow, t)` |
| Measurement unit | date and time |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested lengths of 1.1, 2.6 and 1.9 km: the worst snapshot is the one with 2.6 km. |
| Calculation method | Arg-max |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.congestedKm`](#m-ward-congestedkm) |

Assumptions:

  - The captured times contain the worst moment.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Only times that were captured can be found.

<a id="m-ward-bytime"></a>
#### Ward congested share by hour, weekday and day — `ward.byTime`

The average congested share of the ward in the snapshots of each hour, weekday or day.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.byTime` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (hourly, dow, daily)` |
| Purpose | Shows when congestion in the ward builds up: at which hour, on which weekday, on which day. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Mean of the congested shares (congested ÷ observed length) of the valid ward snapshots in the group. Every snapshot counts the same, so the values can differ slightly from the ward congested share, which adds up lengths. |
| Formula | `mean over the valid snapshots of the group of ℓ(≥ slow) ÷ ℓ(observed)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | Two valid snapshots in the hour 18 with shares of 30% and 38%: 68 ÷ 2 = 34%. |
| Calculation method | Mean of shares |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.peakHour`](#m-ward-peakhour), [`ward.pctCongested`](#m-ward-pctcongested) |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Groups with few snapshots are uncertain, and days captured at different hours are not directly comparable.
  - What happens on the part without colour is not known.

<a id="m-ward-byclass"></a>
#### Ward congested share by road class — `ward.byClass`

For each kind of road in the ward, how much of its observed length was congested.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.byClass` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (byClass)` |
| Purpose | Shows on which kind of road the congestion lies. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Per road class: congested length ÷ observed length, both added up over the valid ward snapshots. Observed km = mean per valid snapshot. |
| Formula | `Σ ℓ_class(≥ slow) ÷ Σ ℓ_class(observed)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | Arterial roads of the ward: 3 km congested of 10 km observed: 30%. |
| Calculation method | Length-weighted share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`byClass.meanCong`](#m-byclass-meancong) |

Assumptions:

  - The road classes in OpenStreetMap are right.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.

<a id="m-ward-bylanduse"></a>
#### Ward congested share by land use — `ward.byLanduse`

The average congested share of the ranked links beside each kind of land use.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards |
| Internal variable / ID | `ward.byLanduse` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (byLanduse)` |
| Purpose | Shows which surroundings the congested roads have. It does not show a cause. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Ranked links of the ward grouped by the land use mapped beside them (OpenStreetMap); mean congested share of the links, weighted by link length. |
| Formula | `Σ (meanCong × ℓ_link) ÷ Σ ℓ_link` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Links of 200 m (40%) and 300 m (20%) beside shops: (0.4 × 200 + 0.2 × 300) ÷ 500 = 28%. |
| Calculation method | Length-weighted mean |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.meanCong`](#m-link-meancong) |

Assumptions:

  - A link belongs to the land use mapped beside it.

Limitations:

  - Land use depends on how completely OpenStreetMap is mapped there.
  - It shows what occurs together, not the cause.

<a id="m-ward-spots"></a>
#### Ward hotspot density (spots per snapshot) — `ward.spots`

How many congested spots fell in the ward per snapshot.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards detail |
| Internal variable / ID | `ward.spots` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (spots, spotsPerSnapshot)` |
| Purpose | Shows in which wards congestion gathers at single places. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Spots whose anchor lies in the ward, summed over snapshots ÷ snapshots used. |
| Formula | `Σ spots in ward ÷ N` |
| Measurement unit | spots/snapshot |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 spots in the ward over 20 snapshots: 30 ÷ 20 = 1.50 spots per snapshot. |
| Calculation method | Point-in-polygon count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Congested pixels close together are one spot.

Limitations:

  - Per snapshot, not per km².
  - The number depends on the setting “Spot detection sensitivity”.

<a id="m-ward-rank"></a>
#### Ward ranking — `ward.rank`

Wards ordered from the highest WCI (1) down.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Wards; Dashboard |
| Internal variable / ID | `ward.rank` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (rank)` |
| Purpose | Shows which wards to look at first. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Wards with a WCI sorted descending; wards without valid snapshots are not ranked. |
| Formula | `rank by WCI, descending` |
| Measurement unit | rank |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Wards with a WCI of 18, 31 and 24: the ward with 31 has rank 1. |
| Calculation method | Sort |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.wci`](#m-ward-wci) |

Assumptions:

  - Class weights express relative severity; they are Argus defaults, not from a standard.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Wards with close values can change places with every new snapshot.
  - Indices with different weights cannot be compared.

<a id="m-area-wci"></a>
#### Area congestion index (WCI of the study area) — `area.wci`

The WCI of all wards together.

| Field | Value |
|---|---|
| Module (category) | Wards |
| UI location | Dashboard key figures |
| Internal variable / ID | `area.wci` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (totals.wci)` |
| Purpose | Sums up the whole study area in one number, so that days and periods can be compared. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Ratio of sums over all valid ward snapshots of all wards (same weights as WCI). |
| Formula | `100 × Σ_wards Σ w·ℓ·r ÷ Σ_wards Σ ℓ·r` |
| Measurement unit | index 0–100 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Two wards with weighted congested sums of 6 and 2 km and observed sums of 20 and 20 km: 100 × 8 ÷ 40 = 20.0. |
| Calculation method | Pooled ratio |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ward.wci`](#m-ward-wci) |

Assumptions:

  - Class weights express relative severity; they are Argus defaults, not from a standard.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Wards with more observed road weigh more than others.
  - Indices with different weights cannot be compared.

### Links

<a id="m-link-count"></a>
#### Road links — `link.count`

Number of road pieces in the study area. A link runs from one junction to the next, or to a place where the road changes.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links |
| Internal variable / ID | `link.count` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (totals.links)` |
| Purpose | Shows how large the road network behind the figures is. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Links derived from the OpenStreetMap ways, with at least part of their length inside the study area. |
| Formula | `count(links with length inside the study area)` |
| Measurement unit | links |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 520 links in the network, 40 of them outside the study area: 480 links. |
| Calculation method | Count |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.length`](#m-link-length), [`link.valid`](#m-link-valid) |

Assumptions:

  - A road is one link from one junction to the next, or to the place where its name, class or another attribute changes.
  - OpenStreetMap shows the roads as they are today.

Limitations:

  - Roads that are missing or wrong in OpenStreetMap are missing or wrong here too.

<a id="m-link-length"></a>
#### Link length — `link.length`

Length of the road link (between junctions or attribute changes).

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links |
| Internal variable / ID | `link.length` |
| Source file | `app/modules/links/lib/links.js` |
| Function | `links.derive` |
| Purpose | Shows how much road a result stands for. Averages over several links are weighted by it. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Sum of the way pieces assigned to the link, in the local projection; inArea = part inside the study area. |
| Formula | `Σ piece lengths` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A link made of pieces of 120, 80 and 45 m: 245 m. |
| Calculation method | Geometry |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The line in OpenStreetMap follows the middle of the road.

Limitations:

  - Roads that are missing or wrong in OpenStreetMap are missing or wrong here too.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-link-freq"></a>
#### Link congestion frequency — `link.freq`

Out of the snapshots where the link was properly observed, the share in which it was congested.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links table; Dashboard → Most frequently congested links |
| Internal variable / ID | `link.freq` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (freq)` |
| Purpose | Shows which road sections are congested regularly. The ranking of the links is based on it. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Valid observation: observed length ≥ 50 % of the link's observable length. Congested: slow-or-worse length ≥ 30 % of the observed length. Frequency = congested ÷ valid. |
| Formula | `freq = n(congested valid) ÷ n(valid)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | linkMinCoverage 0.5; linkCongShare 0.3 (configurable) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. Observations below the coverage rule are not valid and not counted. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | Congested in 6 of 10 valid observations: 6 ÷ 10 = 60%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.valid`](#m-link-valid), [`link.conf`](#m-link-conf), [`kpi.recurringLinks`](#m-kpi-recurringlinks) |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-link-valid"></a>
#### Valid link observations — `link.valid`

Snapshots in which at least half of the link showed traffic colour.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links table (Obs.) |
| Internal variable / ID | `link.valid` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (valid)` |
| Purpose | Shows how many snapshots the figures rest on. Links with too few are not ranked (setting). |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Snapshots with observed length ≥ max(1 m, 0.5 × observable length) (capped at the observable length). |
| Formula | `n(observed ≥ 0.5 × observable)` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | linkMinCoverage 0.5; minValidObs 3 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | At least half of the observable length was coloured in 10 of 12 snapshots: 10 valid. |
| Calculation method | Count |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.

<a id="m-link-index"></a>
#### Link congestion index — `link.index`

Average severity-weighted congestion of the link, 0–100.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links table (Index) |
| Internal variable / ID | `link.index` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (index)` |
| Purpose | Combines how much of the road section was congested and how badly, so that sections can be compared. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | 100 × mean over valid observations of Σ w(class)·ℓ ÷ observed length (same class weights as WCI). |
| Formula | `100 × (1/n) Σ_valid (Σ w_k ℓ ÷ Σ ℓ)` |
| Measurement unit | index 0–100 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | Two valid snapshots with weighted shares of 0.40 and 0.20: 100 × 0.60 ÷ 2 = 30.0. |
| Calculation method | Mean of weighted shares |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Class weights express relative severity; they are Argus defaults, not from a standard.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Indices with different weights cannot be compared.
  - What happens on the part without colour is not known.

<a id="m-link-meancong"></a>
#### Link mean congested share — `link.meanCong`

Average share of the link that was congested when observed.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector; Dashboard → Congested share by road class |
| Internal variable / ID | `link.meanCong` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (meanCong)` |
| Purpose | Shows how much of the road section is usually affected. The chart by road class is made from it. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Mean over valid observations of congested length ÷ observed length. |
| Formula | `(1/n) Σ_valid ℓ(≥ slow) ÷ ℓ(observed)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested shares of 50%, 20% and 80%: 150 ÷ 3 = 50%. |
| Calculation method | Mean of shares |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-link-coverage"></a>
#### Link traffic coverage — `link.coverage`

How much of the link was observed, on average, in valid snapshots.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector |
| Internal variable / ID | `link.coverage` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (coverage)` |
| Purpose | Shows how much of the road section the results rest on. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Mean over valid observations of min(1, observed ÷ observable). |
| Formula | `(1/n) Σ_valid min(1, ℓ_obs ÷ ℓ_observable)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Coloured shares of 100%, 80% and 60% of the observable length: 240 ÷ 3 = 80%. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The part of the link inside the study area is the part that can be observed.

Limitations:

  - Only valid snapshots are part of the mean; those that showed too little of the link are not.

<a id="m-link-heavyfreq"></a>
#### Link share of heavy or severe snapshots — `link.heavyFreq`

Out of the snapshots where the link was properly observed, the share in which much of it was red or dark red.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector |
| Internal variable / ID | `link.heavyFreq` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (heavyFreq)` |
| Purpose | Separates slow traffic from heavy congestion. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Valid observations with heavy-or-worse length ≥ 30 % of the observed length (the same limit as for a congested observation) ÷ valid observations. |
| Formula | `n(valid ∧ ℓ(≥ heavy) ÷ ℓ(observed) ≥ linkCongShare) ÷ n(valid)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | linkCongShare 0.3 (configurable) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | Heavy or severe on at least 30% of the link in 3 of 10 valid observations: 30%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.freq`](#m-link-freq), [`link.valid`](#m-link-valid) |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-link-peak"></a>
#### Worst snapshot of a link — `link.peak`

The valid snapshot in which the largest part of the link was congested.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector |
| Internal variable / ID | `link.peak` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (peak)` |
| Purpose | Tells which snapshot to open on the map to see the road section at its worst. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Snapshot with the largest congested share of the observed length, among the valid observations; the earliest one when several are equal. |
| Formula | `argmax_t ℓ(≥ slow, t) ÷ ℓ(observed, t)` |
| Measurement unit | date and time |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested shares of 40%, 90% and 70%: the worst snapshot is the one with 90%. |
| Calculation method | Arg-max |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.meanCong`](#m-link-meancong) |

Assumptions:

  - The captured times contain the worst moment.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Only times that were captured can be found.

<a id="m-link-conghours"></a>
#### Link congestion hours — `link.congHours`

How many hours the link was congested, counting each congested snapshot as one interval.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector |
| Internal variable / ID | `link.congHours` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (congHours)` |
| Purpose | Shows for how long the road section was congested in total, not only how often. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Congested valid observations × I / 60. |
| Formula | `n(congested) × I ÷ 60` |
| Measurement unit | h |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested in 9 snapshots taken every 20 minutes: 9 × 20 ÷ 60 = 3.0 h. |
| Calculation method | Temporal integration |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - I = median gap in minutes between consecutive snapshots of the same day (analysis.intervalMin), in hours; with mixed intervals every snapshot is weighted by the median.
  - Missed snapshots add nothing, so gaps lower the total.

<a id="m-link-peakhour"></a>
#### Link peak hour — `link.peakHour`

Hour when the link was congested most often.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links table (Peak) |
| Internal variable / ID | `link.peakHour` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (peakHour)` |
| Purpose | Tells at which time of day this road section should be looked at first. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Hour with the highest congested ÷ valid ratio among hours with ≥ 2 valid observations; shown only when > 0. |
| Formula | `argmax_h cong_h ÷ valid_h` |
| Measurement unit | hour |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested in 2 of 4 valid snapshots at 17:00 and in 3 of 4 at 18:00: peak hour 18:00 with 75%. |
| Calculation method | Arg-max |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The hours with snapshots contain the real peak.

Limitations:

  - Only hours in which snapshots were taken can be the peak.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-link-conf"></a>
#### Link confidence — `link.conf`

How much to trust the link's figures, from matching quality and the number of valid observations.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links table (Conf.) |
| Internal variable / ID | `link.conf` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (conf); links.derive (match, amb)` |
| Purpose | Tells which results you should check on the map before you use them. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | min(match quality, sufficiency); match quality high if ambiguous length < 10 %, medium < 40 %, else low; sufficiency high ≥ 10 valid, medium ≥ minValidObs (3), else low. Verified links: "verified" unless sufficiency is low; excluded links: "excluded". |
| Formula | `conf = min(match(amb), sufficiency(valid))` |
| Measurement unit | high / medium / low |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | amb 0.1 / 0.4; valid 3 / 10 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 5% of the link could belong to a road beside it (good match), but there are only 6 valid observations: medium, the lower of the two. |
| Calculation method | Rule-based grading |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.amb`](#m-link-amb) |

Assumptions:

  - Ten valid snapshots are enough for a reliable figure.

Limitations:

  - The limits (3 and 10 snapshots, 10% and 40% ambiguous length) are a choice of Argus. It is not a statistical confidence level.

<a id="m-link-amb"></a>
#### Direction / matching ambiguity — `link.amb`

Share of the link where another road runs alongside (within 10 m or on another level), so colours may belong to either.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector; Data quality |
| Internal variable / ID | `link.amb` |
| Source file | `app/modules/links/lib/links.js` |
| Function | `links.derive (amb, match)` |
| Purpose | Shows where a colour may belong to a neighbouring road, so that the figures need a check on the map. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Ambiguous length ÷ link length, from bins flagged during link derivation. |
| Formula | `ℓ(ambiguous bins) ÷ ℓ(link)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 40 m of a 200 m link lie within 10 m of another road: 40 ÷ 200 = 20%. |
| Calculation method | Geometric proximity test |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Parallel roads closer than 10 m that do not join nearby can take each other’s colour.

Limitations:

  - It shows where a mix-up is possible, not that it happened.

<a id="m-link-dir"></a>
#### Link direction — `link.dir`

Whether the link is one-way (its direction is known) or two-way (both directions share one result).

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links inspector |
| Internal variable / ID | `link.dir` |
| Source file | `app/modules/links/lib/links.js` |
| Function | `links.derive` |
| Purpose | Tells whether the result holds for one direction or for both together. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | One-way OSM ways and dual carriageways give directional links; two-way undivided roads are one link with direction "both"; their observations are "unresolved" because map colours do not separate directions on a single line. |
| Formula | `from OSM oneway tag and geometry` |
| Measurement unit | one-way / both |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | The tag oneway=yes gives one-way; without the tag the link is two-way and both directions share one colour. |
| Calculation method | Attribute |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The one-way tags in OpenStreetMap are right.

Limitations:

  - On two-way roads drawn as one line both directions have the same colour.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-ext-match"></a>
#### Match of an external link — `ext.match`

How much of an imported line runs along roads that Argus knows.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links → External links |
| Internal variable / ID | `ext.match` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.autoMatch / statusOf` |
| Purpose | Shows whether the values of the Argus links can be used for this line. |
| Input dataset | Your imported file and the link network (links/) |
| Actual calculation | A point every 5 m along the line matches when an Argus link with nearly the same direction (up to about 45° apart) lies within the matching distance. Links that are touched over less than 5% of the line and less than 20 m count for the share but are not listed. |
| Formula | `share = matching points ÷ all points of the line` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Matched from 80%, partial from 20%, otherwise unmatched (fixed) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A line of 1,000 m has 200 points, 170 of them on Argus links: 170 ÷ 200 = 85%, which is “matched”. |
| Calculation method | Comparison of lines, point by point |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`param.extTolerance`](#m-param-exttolerance) |

Assumptions:

  - Lines close together with the same direction are the same road.

Limitations:

  - Parallel roads closer than the matching distance can be mixed up. Check such places on the map, or set the links by hand.

<a id="m-ext-freq"></a>
#### Congestion frequency of an external link — `ext.freq`

How often the road under this imported line was congested.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links → External links; Exports |
| Internal variable / ID | `ext.freq` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.metricsOf` |
| Purpose | Gives your own links the results of Argus. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Mean congestion frequency of the matched Argus links with at least one valid observation. Each link counts with the length over which it runs along the line; a link chosen by hand that does not run along it counts with its own length. Excluded links are left out. |
| Formula | `frequency = Σ (common length × frequency of the link) ÷ Σ common length` |
| Measurement unit | % |
| Numerator | Σ common length × frequency |
| Denominator | Σ common length |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 300 m on a link congested in 40% and 100 m on a link congested in 20% of the snapshots: (300 × 40 + 100 × 20) ÷ 400 = 35%. |
| Calculation method | Mean weighted by length |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.freq`](#m-link-freq), [`ext.observed`](#m-ext-observed) |

Assumptions:

  - The matched links stand for the imported line.

Limitations:

  - It describes only the part of the line with valid observations; see the observed length.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-ext-meancong"></a>
#### Mean congested share of an external link — `ext.meanCong`

How much of the road under this imported line was congested on average.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links → External links; Exports |
| Internal variable / ID | `ext.meanCong` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.metricsOf` |
| Purpose | Gives your own links the results of Argus. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Mean of the congested shares of the matched Argus links, weighted in the same way as the congestion frequency. The index shown below it is the mean of the link indices with the same weights. |
| Formula | `share = Σ (common length × mean congested share of the link) ÷ Σ common length` |
| Measurement unit | % |
| Numerator | Σ common length × mean congested share |
| Denominator | Σ common length |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 300 m on a link with a mean share of 20% and 100 m on a link with 8%: (300 × 20 + 100 × 8) ÷ 400 = 17%. |
| Calculation method | Mean weighted by length |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.meanCong`](#m-link-meancong), [`link.index`](#m-link-index), [`ext.observed`](#m-ext-observed) |

Assumptions:

  - The matched links stand for the imported line.

Limitations:

  - It describes only the part of the line with valid observations; see the observed length.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-ext-observed"></a>
#### Observed length of an external link — `ext.observed`

How many metres of this imported line lie on Argus links with usable data.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links → External links; Exports |
| Internal variable / ID | `ext.observed` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.metricsOf` |
| Purpose | Shows on how much road the values of this line rest. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Common length of the line and its matched links, only for links with at least one valid observation that are not excluded. |
| Formula | `observed length = Σ common length of the links with a valid observation` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Three links share 300 m, 150 m and 50 m with the line; the last one has no valid observation: 300 + 150 = 450 m. |
| Calculation method | Sum |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ext.match`](#m-ext-match) |

Assumptions:

  - A link with one valid observation counts in full.

Limitations:

  - It does not say how often the road was observed; see the valid observations.

<a id="m-ext-valid"></a>
#### Valid observations of an external link — `ext.valid`

The smallest number of valid observations among the Argus links of this line.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Links → External links; Exports |
| Internal variable / ID | `ext.valid` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.metricsOf` |
| Purpose | Shows how far the values of this line can be trusted. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Minimum over the matched links with at least one valid observation. The peak hour shown below it is that of the link with the longest common length. |
| Formula | `smallest number of valid observations of its links` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Its links have 14, 9 and 21 valid observations: the smallest is 9. |
| Calculation method | Minimum |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.valid`](#m-link-valid), [`link.peakHour`](#m-link-peakhour) |

Assumptions:

  - The link with the fewest observations decides how far the values can be trusted.

Limitations:

  - One short link can lower the number for the whole line.

<a id="m-kpi-recurringlinks"></a>
#### Recurring congested links — `kpi.recurringLinks`

Ranked links that were congested in at least half of their valid snapshots.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Dashboard key figures |
| Internal variable / ID | `kpi.recurringLinks` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (totals.linksRecurring)` |
| Purpose | Shows how many road sections have a lasting problem, not just one bad day. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Ranked links (≥ minValidObs valid observations, not excluded) with frequency ≥ 0.5. |
| Formula | `count(ranked ∧ freq ≥ 0.5)` |
| Measurement unit | links |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | freq ≥ 0.5; minValidObs 3 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Ranked links with frequencies of 80%, 55%, 50% and 30%: 3 links reach 50%. |
| Calculation method | Count |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.freq`](#m-link-freq) |

Assumptions:

  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - The limit of 50% of the snapshots is a fixed choice of Argus, not a standard.
  - What happens on the part without colour is not known.

<a id="m-byclass-meancong"></a>
#### Congested share by road class — `byClass.meanCong`

For each kind of road, the average congested share, weighted by kilometres observed.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Dashboard chart "Congested share by road class" |
| Internal variable / ID | `byClass.meanCong` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (byClass)` |
| Purpose | Shows whether congestion lies on highways, main roads or local streets. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Σ (link meanCong × analysed length) ÷ Σ analysed length over links of the class with valid observations; classes with < 1 km or < 5 links are flagged as small samples. |
| Formula | `Σ meanCong·ℓ ÷ Σ ℓ` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | small sample: < 1 km or < 5 links |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Links of 400 m (30%) and 100 m (80%): (0.3 × 400 + 0.8 × 100) ÷ 500 = 40%. |
| Calculation method | Length-weighted mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The road classes in OpenStreetMap are right.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Classes with less than 1 km or fewer than 5 links are small samples.
  - What happens on the part without colour is not known.

<a id="m-byclass-links"></a>
#### Observed links of a road class — `byClass.links`

How many road links of this class have at least one usable reading.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Dashboard → Congested share by road class (table) |
| Internal variable / ID | `byClass.links` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (byClass)` |
| Purpose | Shows how many links stand behind the congested share of the class. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Links of the class with at least one valid observation in the selection. Excluded links are left out. |
| Formula | `n = number of links with valid observations ≥ 1` |
| Measurement unit | links |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A class has 40 links. 28 of them have at least one valid observation, and 2 of those are excluded: 28 − 2 = 26 links. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`byClass.meanCong`](#m-byclass-meancong), [`link.valid`](#m-link-valid) |

Assumptions:

  - The road class in OpenStreetMap is right.

Limitations:

  - A link with a single valid observation counts like one with many.

<a id="m-byclass-length"></a>
#### Observed length of a road class — `byClass.length`

How many kilometres of this road class showed a traffic colour at least once.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Dashboard → Congested share by road class (table) |
| Internal variable / ID | `byClass.length` |
| Source file | `app/modules/dashboard/lib/dashboard.js` |
| Function | `dashboard.build (byClass)` |
| Purpose | Shows on how much road the congested share of the class rests. It is also the weight of each link in it. |
| Input dataset | Link network (links/links.json.gz) and observations |
| Actual calculation | Sum over the links of the class with a valid observation: the parts of each link that showed a colour in at least one snapshot of the selection. |
| Formula | `length = Σ observed parts of the links` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Less than 1 km or fewer than 5 links: marked as a small sample |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Three links showed a colour on 0.8 km, 0.5 km and 0.3 km: 0.8 + 0.5 + 0.3 = 1.6 km. |
| Calculation method | Sum |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`byClass.meanCong`](#m-byclass-meancong) |

Assumptions:

  - The road class in OpenStreetMap is right.

Limitations:

  - It is the length that showed a colour at least once, not the whole length of the class.

<a id="m-link-speed"></a>
#### Average speed, travel time and delay — `link.speed`

**Not supported by Argus.**

Not available for road links: the traffic map shows colours, not speeds. For subpaths, travel time, delay and speed come from a Mapbox capture (Travel times screen).

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Glossary; Methodology |
| Internal variable / ID | `link.speed` |
| Source file | `—` |
| Function | `—` |
| Purpose | — |
| Input dataset | — |
| Actual calculation | Map colour classes cannot be converted into speeds without the provider's thresholds and validation, so Argus computes no speed, travel time or delay per road link. The travel times of subpaths are answers of the Mapbox Directions API for whole routes; they are not divided among the links of the route. |
| Formula | `—` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | — |
| Methodology label | – (not produced by Argus) |
| Data type | – |
| Confidence | low |
| Reference status | partly verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime), [`tt.speed`](#m-tt-speed), [`tt.delay`](#m-tt-delay) |

Existing references:

  - TomTom (online). *Traffic API — Raster Flow Tiles*, Traffic API v4 documentation. https://developer.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles — verified, accessed 2026-12-18
  - CSIR-Central Road Research Institute (2017). *Indian Highway Capacity Manual (Indo-HCM)*. https://trid.trb.org/View/1509422 — bibliographic, accessed 2026-12-18

<a id="m-los"></a>
#### Level of service (LOS) — `los`

**Not supported by Argus.**

Not available: level of service needs traffic volumes, capacities or a measured free-flow speed.

| Field | Value |
|---|---|
| Module (category) | Links |
| UI location | Glossary; Methodology |
| Internal variable / ID | `los` |
| Source file | `—` |
| Function | `—` |
| Purpose | — |
| Input dataset | — |
| Actual calculation | LOS as defined by Indo-HCM or the US HCM uses volume/capacity ratios or speeds compared with a free-flow speed. Argus has no volumes and no capacities, and Mapbox returns no free-flow speed, so Argus does not report LOS, also not from the travel times of subpaths. |
| Formula | `—` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | — |
| Methodology label | – (not produced by Argus) |
| Data type | – |
| Confidence | low |
| Reference status | bibliographic only |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - CSIR-Central Road Research Institute (2017). *Indian Highway Capacity Manual (Indo-HCM)*. https://trid.trb.org/View/1509422 — bibliographic, accessed 2026-12-18

### Surroundings of a place

<a id="m-ctx-junctions"></a>
#### Junctions nearby — `ctx.junctions`

The mapped junctions next to this place, nearest first, with their form, their control and their distance.

| Field | Value |
|---|---|
| Module (category) | Surroundings of a place |
| UI location | Network → spot window; Spatial; Hotspots |
| Internal variable / ID | `ctx.junctions` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.profile (junctions)` |
| Purpose | Helps to see whether a junction could have to do with a queue. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Junctions of the road network at most radius + 100 m away in a straight line, sorted by distance. The nearest four are shown. |
| Formula | `distance = √(Δx² + Δy²); listed when it is at most radius + 100 m` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | A junction 120 m east and 50 m north of the place: √(120² + 50²) = 130 m. |
| Calculation method | Straight-line distance |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`param.contextRadius`](#m-param-contextradius) |

Assumptions:

  - OpenStreetMap shows the roads as they are today.

Limitations:

  - The distance is a straight line, not the way along the road.
  - Roads that are missing or wrong in OpenStreetMap are missing or wrong here too.

<a id="m-ctx-landuse"></a>
#### Land use around a place — `ctx.landuse`

What the land around this place is used for, as shares of a circle.

| Field | Value |
|---|---|
| Module (category) | Surroundings of a place |
| UI location | Network → spot window; Spatial; Hotspots |
| Internal variable / ID | `ctx.landuse` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.profile (landuse)` |
| Purpose | Shows what lies around the place, for example shops or homes, which bring traffic at different times. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Share of the sample points in the circle that lie in each class of the land-use areas of OpenStreetMap. Points every 12 m, or every radius ÷ 18 when that is more. Where areas overlap, the smallest one counts. |
| Formula | `share = points in the class ÷ all points in the circle` |
| Measurement unit | % |
| Numerator | points in the class |
| Denominator | all points in the circle |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Land without a mapped use is shown as “Not mapped in OSM”. It is not empty land. |
| Rounding | – |
| Interpretation | – |
| Worked example | 450 of 1,000 sample points in the circle lie in residential areas: 450 ÷ 1,000 = 45%. |
| Calculation method | Sample points on a grid |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`param.contextRadius`](#m-param-contextradius), [`sa.landuse`](#m-sa-landuse) |

Assumptions:

  - Where mapped areas overlap, the smallest one shows the real use.

Limitations:

  - The share comes from sample points, not from exact areas.

<a id="m-ctx-landcover"></a>
#### Land cover around a place — `ctx.landcover`

What covers the ground around this place (buildings, trees, water), as shares of a circle.

| Field | Value |
|---|---|
| Module (category) | Surroundings of a place |
| UI location | Network → spot window; Spatial; Hotspots |
| Internal variable / ID | `ctx.landcover` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.profile (landcover)` |
| Purpose | Context, above all where OpenStreetMap has no land use. |
| Input dataset | ESA WorldCover 2021 v200 (CC BY 4.0) |
| Actual calculation | Share of the sample points in the circle by class of ESA WorldCover 2021 (pixels of about 10 m). Points at every pixel, or every radius ÷ 22 when that is more. |
| Formula | `share = points in the class ÷ points with a land-cover value` |
| Measurement unit | % |
| Numerator | points in the class |
| Denominator | points with a land-cover value |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 900 of 1,200 points with a land-cover value are built-up: 900 ÷ 1,200 = 75%. |
| Calculation method | Sample points on a grid |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`param.contextRadius`](#m-param-contextradius), [`sa.landcover`](#m-sa-landcover) |

Assumptions:

  - The land cover of 2021 still holds.

Limitations:

  - The share comes from sample points, not from exact areas.

Existing references:

  - Zanaga, D. et al. (VITO, Brockmann Consult, Gamma Remote Sensing, IIASA, Wageningen University, ESA) (2022). *ESA WorldCover 10 m 2021 v200*, v200. https://doi.org/10.5281/zenodo.7254221 — verified, accessed 2026-12-18

<a id="m-ctx-places"></a>
#### Places nearby — `ctx.places`

How many mapped schools, shops, bus stops and other places lie within the radius.

| Field | Value |
|---|---|
| Module (category) | Surroundings of a place |
| UI location | Network → spot window; Spatial; Hotspots |
| Internal variable / ID | `ctx.places` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.profile (pois)` |
| Purpose | Shows what could bring traffic to this place. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Places of OpenStreetMap at most one radius away in a straight line, counted by kind. The list names the nearest ten that have a name. |
| Formula | `number of places with distance ≤ radius, by kind` |
| Measurement unit | places |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 2 schools, 9 shops and 3 bus stops within 300 m: 2 + 9 + 3 = 14 places. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`param.contextRadius`](#m-param-contextradius) |

Assumptions:

  - OpenStreetMap shows the roads as they are today.

Limitations:

  - A place that nobody has entered in OpenStreetMap is missing. The number says nothing about its size or its visitors.

<a id="m-ctx-signals"></a>
#### Context signals — `ctx.signals`

What in the surroundings could contribute to congestion here. A list of points to check on site.

| Field | Value |
|---|---|
| Module (category) | Surroundings of a place |
| UI location | Network → spot window; Spatial; Hotspots |
| Internal variable / ID | `ctx.signals` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `signals` |
| Purpose | Gives a site visit a starting point. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Fixed rules for the road, the junctions, the places and the land use. Every finding has a basic weight of 1 to 3. Some get 1 more in the hours in which they usually matter, for example schools from 07:00 to 10:30, 12:00 to 14:30 and 16:00 to 18:00. |
| Formula | `strength = basic weight + 1 in its usual hours; 1 = possible, 2 = moderate, 3 or more = strong` |
| Measurement unit | possible / moderate / strong |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Signal within 180 m; uncontrolled junction with 4 or more arms, or roundabout, within 150 m; 8 shops or 20% commercial land; 6 places to eat; 5 offices; 15% industrial land (fixed) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Three schools within the radius have the basic weight 2. At 08:00, in school hours: 2 + 1 = 3, which is “strong”. |
| Calculation method | Fixed rules |
| Methodology label | Experimental methodology |
| Data type | Proxy indicator |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`ctx.junctions`](#m-ctx-junctions), [`ctx.landuse`](#m-ctx-landuse), [`ctx.places`](#m-ctx-places) |

Assumptions:

  - What is mapped nearby, and usual at this time of day, can matter here.

Limitations:

  - Signals are points to check, not causes: Argus does not observe why traffic is slow. Weights, limits and hours are a choice of Argus, not a standard.

### Data quality

<a id="m-dq-completeness"></a>
#### Collection completeness — `dq.completeness`

Share of the planned snapshots that were actually taken, on the days that have snapshots.

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Data quality; Dashboard → Data quality |
| Internal variable / ID | `dq.completeness` |
| Source file | `app/core/lib/planned.js` |
| Function | `planned.plan / completeness, dashboard.build (quality.completeness)` |
| Purpose | Averages of days with many gaps can mislead. This figure points to such days. |
| Input dataset | capture/history.jsonl; Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Mean over the days with at least one snapshot and a plan of (planned snapshots taken ÷ planned snapshots). Planned are all rounds that were due according to the history of the traffic-map captures, also missed, failed and skipped ones; days captured with Argus 2.6 or earlier use their daily schedule. With a time window only the rounds inside it count. Snapshots taken by hand between planned times are not counted; a snapshot marked invalid counts as missing. |
| Formula | `mean over days of (planned snapshots taken ÷ planned snapshots)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Without a plan the completeness is unknown and shown as “–”, not as 100 %. |
| Rounding | – |
| Interpretation | – |
| Worked example | Day one 36 of 40 planned snapshots (90%), day two 40 of 40 (100%): (90 + 100) ÷ 2 = 95%. |
| Calculation method | Ratio |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Each day is compared with the plan that was valid on that day. Before, all days were compared with the present daily schedule. |
| Related metrics | [`col.status`](#m-col-status), [`col.expected`](#m-col-expected) |

Assumptions:

  - The history of the captures lists every planned round.

Limitations:

  - Days without any snapshot are not counted.
  - For days captured with Argus 2.6 or earlier only the last daily schedule is known; it is applied to all of them.

<a id="m-dq-nodata"></a>
#### Snapshots without traffic colour — `dq.noData`

Snapshots in which the map showed no traffic colour at all. Nothing is known about the traffic at that time.

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Data quality; Dashboard → Data quality; Exports |
| Internal variable / ID | `dq.noData` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.build (noData), dashboard.build (quality.noData)` |
| Purpose | Separates missing data from free-flowing traffic. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Snapshots with 0 pixels in the classes free, slow, heavy and severe inside the study area. They stay stored and listed, but take part in no mean, share, peak or recurrence. |
| Formula | `count(traffic pixels = 0)` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 30 snapshots, 2 of them without a single traffic pixel: 2 snapshots. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`col.snapshots`](#m-col-snapshots), [`dq.matchCoverage`](#m-dq-matchcoverage) |

Assumptions:

  - A snapshot without any traffic colour is a failed picture, not an empty road.

Limitations:

  - A snapshot in which only part of the roads lost its colour is not recognised here; see road matching coverage.

<a id="m-dq-matchcoverage"></a>
#### Road matching coverage — `dq.matchCoverage`

Share of the mapped road network inside the area that showed traffic colour at least once.

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Data quality |
| Internal variable / ID | `dq.matchCoverage` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (totals.linkSeenKm, totals.linkAreaKm)` |
| Purpose | Shows how much of the road network the results describe. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Link length that showed a colour in at least one selected snapshot ÷ link length inside the study area. Links excluded by a manual correction and road classes outside the filter are left out of both. |
| Formula | `linkSeenKm ÷ linkAreaKm × 100` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 56 of 200 km of mapped road showed a colour at least once: 56 ÷ 200 = 28%. |
| Calculation method | Ratio |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`dq.unobservedKm`](#m-dq-unobservedkm), [`ward.coverage`](#m-ward-coverage) |

Assumptions:

  - A link that showed a colour once can be observed.

Limitations:

  - It counts a link after one single snapshot with colour. How often the link was visible is not part of it.

<a id="m-dq-unobservedkm"></a>
#### Unobserved road length — `dq.unobservedKm`

Kilometres of mapped road that never showed a traffic colour in the selection (no data, not "free").

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Data quality |
| Internal variable / ID | `dq.unobservedKm` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (totals.linkAreaKm, totals.linkSeenKm)` |
| Purpose | Shows for how much road the results say nothing. Traffic on these roads is unknown, not free. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Link length inside the study area − link length that showed a colour in at least one selected snapshot. |
| Formula | `linkAreaKm − linkSeenKm` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | 200 km mapped and 56 km seen: 200 − 56 = 144 km. |
| Calculation method | Difference |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - A link that showed a colour once can be observed.

Limitations:

  - It counts a link as observed after one single snapshot with colour.

<a id="m-dq-obsmissing"></a>
#### Snapshots without road observations — `dq.obsMissing`

Snapshots that have not been matched to the current road network yet.

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Dashboard → Data quality; Data quality |
| Internal variable / ID | `dq.obsMissing` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (missingObs, staleObs)` |
| Purpose | Figures of wards and links leave these snapshots out until they have been matched. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Snapshots whose obs.bin is missing or was matched to another network version (stale); prepared in the background. |
| Formula | `count(missing) + count(stale)` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 1 snapshot not matched yet and 2 matched to an older road network: 1 + 2 = 3 snapshots. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Observed |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.7.0: Snapshots that were matched to an older road network are counted, too. Before, they were not. |
| Related metrics | – |

Assumptions:

  - Observations made with an older road network do not fit the present one.

Limitations:

  - It counts snapshots, not roads. The snapshots stay stored and are prepared again in the background.

<a id="m-dq-status"></a>
#### Quality of a snapshot — `dq.status`

Whether a snapshot can be used: Argus checks that the picture is complete, correctly placed and processed.

| Field | Value |
|---|---|
| Module (category) | Data quality |
| UI location | Snapshots; Validation → Capture quality; Dashboard → Validation |
| Internal variable / ID | `dq.status` |
| Source file | `app/modules/snapshots/lib/snapqa.js` |
| Function | `snapqa.evaluate` |
| Purpose | Finds snapshots that could distort the results, so that you can mark them invalid. |
| Input dataset | Stored snapshots (frames/<date>/<HHMM>/frame.json) |
| Actual calculation | Nine checks: original image, tiles, traffic colours, extent, zoom, capture time, repeated image, georeferencing and processing. The worst result counts. |
| Formula | `problem = at least one failed check; warning = at least one warning and no failed check; otherwise no issues` |
| Measurement unit | no issues / warning / problem |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Problem: more than 5% of the tiles missing, no traffic colour, damaged or repeated image, study area changed since. Warning: any missing tile, less than 25% of the usual number of coloured pixels, taken more than 5 minutes late, a snapshot that took longer than 5 minutes, other zoom than the project. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 12 of 209 tiles missing: 12 ÷ 209 = 5.7%. That is more than 5%, so the snapshot is a problem. With 1 missing tile it would be a warning. |
| Calculation method | Rule-based checks |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`col.missingTiles`](#m-col-missingtiles), [`dq.noData`](#m-dq-nodata), [`dq.obsMissing`](#m-dq-obsmissing) |

Assumptions:

  - The median number of coloured pixels in the project is the usual one.

Limitations:

  - It says whether the picture can be used, not whether its traffic colours are right. The limits are a fixed choice of Argus, not a standard.

### Validation

<a id="m-val-agreement"></a>
#### Class agreement — `val.agreement`

Share of comparisons where Argus's class equals the reference class.

| Field | Value |
|---|---|
| Module (category) | Validation |
| UI location | Validation |
| Internal variable / ID | `val.agreement` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.metrics` |
| Purpose | Shows how far the colours read by Argus agree with independent observations. |
| Input dataset | Reference datasets (validation/) |
| Actual calculation | Observed agreement p_o over matched comparisons (Matched + Mismatch statuses), reviewer decisions overriding automatic results. |
| Formula | `p_o = Σ diagonal ÷ n` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 42 of 50 comparisons have the same class: 42 ÷ 50 = 84%. |
| Calculation method | Confusion matrix |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`val.kappa`](#m-val-kappa) |

Assumptions:

  - The reference observations are right and belong to the same place and time.

Limitations:

  - A high agreement can come from one frequent class; see Cohen’s kappa.
  - The result holds for the places and times that were checked, not for the whole project.

<a id="m-val-kappa"></a>
#### Cohen's kappa — `val.kappa`

Agreement after removing the agreement expected by chance (1 = perfect, 0 = chance).

| Field | Value |
|---|---|
| Module (category) | Validation |
| UI location | Validation |
| Internal variable / ID | `val.kappa` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.metrics` |
| Purpose | Two maps can also agree by chance. Kappa shows how much better than chance the agreement is. |
| Input dataset | Reference datasets |
| Actual calculation | κ = (p_o − p_e) ÷ (1 − p_e), p_e = Σ_k (row_k × col_k) ÷ n². |
| Formula | `κ = (p_o − p_e) ÷ (1 − p_e)` |
| Measurement unit | −1 to 1 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Agreement 0.84, expected by chance 0.36: (0.84 − 0.36) ÷ (1 − 0.36) = 0.75. |
| Calculation method | Cohen (1960) |
| Methodology label | Verified external methodology |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Map and reference were judged independently of each other.
  - The reference observations are right and belong to the same place and time.

Limitations:

  - When nearly all comparisons fall into one class, kappa can be low although the agreement is high.
  - The result holds for the places and times that were checked, not for the whole project.

Existing references:

  - Cohen, J. (1960). *A coefficient of agreement for nominal scales*, Educational and Psychological Measurement 20(1), 37–46. https://doi.org/10.1177/001316446002000104 — verified, accessed 2026-12-18

<a id="m-val-f1"></a>
#### Precision, recall and F1 by class; macro F1 — `val.f1`

For each class: how often Argus is right when it says that class (precision), how many of the reference cases it finds (recall), and their balance (F1).

| Field | Value |
|---|---|
| Module (category) | Validation |
| UI location | Validation |
| Internal variable / ID | `val.f1` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.metrics` |
| Purpose | Shows which colour class Argus reads well and which it mixes up. |
| Input dataset | Reference datasets |
| Actual calculation | P = TP ÷ (TP + FP), R = TP ÷ (TP + FN), F1 = 2PR ÷ (P + R); macro F1 = mean of class F1 with support > 0; also congested (slow or worse) vs free. |
| Formula | `F1 = 2PR ÷ (P + R)` |
| Measurement unit | 0–1 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Precision 0.90 and recall 0.60: 2 × 0.90 × 0.60 ÷ 1.50 = 0.72. |
| Calculation method | Confusion-matrix statistics |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The reference observations are right and belong to the same place and time.

Limitations:

  - Classes without a reference observation have no value and are left out of the macro F1.
  - The result holds for the places and times that were checked, not for the whole project.

<a id="m-val-verdict"></a>
#### Acceptance verdict — `val.verdict`

Whether agreement meets the criterion with enough comparisons.

| Field | Value |
|---|---|
| Module (category) | Validation |
| UI location | Validation; Dashboard → Validation card |
| Internal variable / ID | `val.verdict` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.verdict` |
| Purpose | Answers whether the agreement is good enough for the criterion you set. |
| Input dataset | Reference datasets |
| Actual calculation | Insufficient sample below the minimum number of comparisons; pass when the class agreement reaches the required value, otherwise below the criterion. |
| Formula | `pass if n ≥ minimum comparisons and p_o ≥ required class agreement` |
| Measurement unit | pass / fail / insufficient |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Minimum comparisons 30, required class agreement 0.8 (Validation → Settings) |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 50 comparisons with 84% agreement: at least 30 and at least 80%, so the result is a pass. With 12 comparisons it would be insufficient. |
| Calculation method | Rule |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The reference observations are right and belong to the same place and time.

Limitations:

  - The two limits are a choice of the project, not a standard.
  - The result holds for the places and times that were checked, not for the whole project.

<a id="m-val-assign"></a>
#### Road or carriageway errors — `val.assign`

How many of the reviewed road stretches lie on the wrong road or carriageway, or beside the road in the picture.

| Field | Value |
|---|---|
| Module (category) | Validation |
| UI location | Validation → Source consistency |
| Internal variable / ID | `val.assign` |
| Source file | `app/modules/validation/main.js` |
| Function | `validation-ipc (assign)` |
| Purpose | Shows errors in the matching of picture and road network. The class agreement does not show them. |
| Input dataset | Reviews on the Validation screen (validation/) |
| Actual calculation | Reviewed stretches of the present sample that the reviewer marked Wrong road, Wrong carriageway or Misaligned. A stretch with two of these marks counts once. |
| Formula | `reviewed stretches with at least one of the three marks, of all reviewed stretches` |
| Measurement unit | road stretches |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Of 40 reviewed stretches 2 were marked Wrong road and 1 Misaligned: 2 + 1 = 3 of 40. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`val.agreement`](#m-val-agreement), [`link.amb`](#m-link-amb) |

Assumptions:

  - The reviewer compared every stretch with the original picture.

Limitations:

  - It holds for the reviewed stretches, not for the whole road network.

### Scheduling

<a id="m-sch-perwindow"></a>
#### Rounds per time window — `sch.perWindow`

How many rounds one time window makes on one day.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Times |
| Internal variable / ID | `sch.perWindow` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.windowCount` |
| Purpose | Shows how closely a time window is covered. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Inclusive count of slots from the window start in steps of the interval up to the end; overnight windows (end ≤ start) run to the end on the next day. |
| Formula | `n = ⌊(end − start) ÷ I⌋ + 1` |
| Measurement unit | rounds per day |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 13:00–14:00 every 5 min: ⌊60 ÷ 5⌋ + 1 = 13. |
| Calculation method | Arithmetic |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Input variables:

  - `start, end` — window limits (HH:MM)
  - `I` — collection interval (min)

Assumptions:

  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - It is a planned number, not what will be stored in the end.

<a id="m-sch-days"></a>
#### Collection days of a capture — `sch.days`

Days on which Argus will collect: inside a date range, on a chosen weekday, and not excluded.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary |
| Internal variable / ID | `sch.days` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.collectionDays` |
| Purpose | Shows on how many days you will have data, for example whether there are enough weekdays for a comparison. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Union over enabled ranges of dates d with from ≤ d ≤ to, weekday(d) ∈ days, d ∉ excluded. |
| Formula | `\|⋃_ranges {d : from ≤ d ≤ to, dow(d) ∈ days, d ∉ excluded}\|` |
| Measurement unit | days |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Monday 7 to Sunday 20 December, Monday to Friday, one holiday taken out: 10 − 1 = 9 days. |
| Calculation method | Set union |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - It is a planned number, not what will be stored in the end.

<a id="m-sch-total"></a>
#### Rounds of a capture in total — `sch.total`

All rounds a capture will make, with overlapping time windows counted once.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary; Capture → Captures of this project |
| Internal variable / ID | `sch.total` |
| Source file | `app/core/lib/schedule.js` |
| Function | `ArgusSchedule.summarize` |
| Purpose | Shows how much the capture will collect, before you start it. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Number of different points in time (UTC) after expanding every collection day and applicable window in the time zone of the project. |
| Formula | `\|⋃ points in time of all windows and days\|` |
| Measurement unit | rounds |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 5 days × 74 = 370; excluding one day → 296. |
| Calculation method | Set union |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`col.expected`](#m-col-expected) |

Assumptions:

  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - It is a planned number, not what will be stored in the end.

<a id="m-sch-storage"></a>
#### Disk space of a capture (estimate) — `sch.storage`

About how much disk space a capture of the traffic map will use.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary |
| Internal variable / ID | `sch.storage` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.estimate (diskMB)` |
| Purpose | Shows before the start whether there is enough room on the disk. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Number of rounds × disk space per snapshot (0.045 MB per analysed tile and 0.02 MB per tile for display). |
| Formula | `rounds × (0.045 × tiles + 0.02 × tiles for display)` |
| Measurement unit | MB |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 100 rounds of 200 analysed tiles and 150 for display: 100 × (0.045 × 200 + 0.02 × 150) = 1,200 MB. |
| Calculation method | Product of estimates |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | Changed in Argus 2.8.0: The map tiles for display are included. Before, a snapshot had none. |
| Related metrics | [`sa.storagePerCapture`](#m-sa-storagepercapture), [`sch.total`](#m-sch-total) |

Assumptions:

  - A snapshot needs 0.045 MB per analysed tile and 0.02 MB per tile for display.
  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - Real sizes depend on how busy the map is.
  - It is a planned number, not what will be stored in the end.

<a id="m-sch-sessions"></a>
#### Sessions of a capture — `sch.sessions`

How many times Argus starts collecting. A session is one unbroken run of rounds, for example on Monday from 17:00 to 20:00.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary |
| Internal variable / ID | `sch.sessions` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.sessions` |
| Purpose | Shows how often Argus has to be running, and how many blocks of comparable data you get. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Number of intervals [first round, last round] of each time window on each collection day, after joining intervals that overlap or touch. A capture that starts now or once at a later time is one session. |
| Formula | `Σ_windows (collection days of the window) − joined windows` |
| Measurement unit | sessions |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Two separate time windows on each of 5 collection days: 2 × 5 = 10 sessions. |
| Calculation method | Union of intervals |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`sch.total`](#m-sch-total), [`sch.days`](#m-sch-days) |

Assumptions:

  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - It is a planned number, not what will be stored in the end.

<a id="m-sch-requests"></a>
#### Requests to Mapbox — `sch.requests`

How many times the capture will ask Mapbox for a route: once for each subpath in each round.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary |
| Internal variable / ID | `sch.requests` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.estimate (requests)` |
| Purpose | Mapbox counts and bills every request. A capture also stops at its own limit of requests. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Rounds × subpaths per round. Without an end: rounds on a usual day × subpaths. |
| Formula | `requests = rounds × subpaths per round` |
| Measurement unit | requests |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 91 rounds for 4 subpaths: 91 × 4 = 364 requests. |
| Calculation method | Product of counts |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`sch.total`](#m-sch-total), [`param.requestLimit`](#m-param-requestlimit), [`param.ratePerMin`](#m-param-ratepermin) |

Assumptions:

  - Every request is answered at the first try.
  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - Requests that are sent again after a failure are not included. For the bill, the count of Mapbox decides.
  - It is a planned number, not what will be stored in the end.

<a id="m-sch-roundtime"></a>
#### Time per round (estimate) — `sch.roundTime`

About how long Argus needs to ask for all subpaths once.

| Field | Value |
|---|---|
| Module (category) | Scheduling |
| UI location | Start Capture → Summary |
| Internal variable / ID | `sch.roundTime` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.estimate (roundSec)` |
| Purpose | A round should be much shorter than the capture interval, otherwise rounds come late or are missed. |
| Input dataset | Dates and times of the captures (capture/jobs.json) |
| Actual calculation | Subpaths per round ÷ requests per minute × 60 s, at least 1 s. The spacing between two requests decides, not the speed of the network. |
| Formula | `t = max(1 s; subpaths ÷ requests per minute × 60 s)` |
| Measurement unit | s |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 140 subpaths at 280 requests per minute: 140 ÷ 280 × 60 = 30 s. |
| Calculation method | Quotient of counts and a setting |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`param.ratePerMin`](#m-param-ratepermin), [`param.captureInterval`](#m-param-captureinterval) |

Assumptions:

  - Mapbox answers without a noticeable delay.
  - The capture runs as planned: no pause, no failure, and the computer is on.

Limitations:

  - Slow answers and repeated requests make a round longer.

### Subpaths

<a id="m-sp-count"></a>
#### Subpaths and routed subpaths — `sp.count`

Number of subpaths in this project, and for how many of them Argus found a way along the mapped roads.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths |
| Internal variable / ID | `sp.count` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.route (ok)` |
| Purpose | Shows which subpaths can be analysed on the traffic map. |
| Input dataset | Subpath definitions (subpaths/subpaths.json: start, end and via coordinates, reference length) and the per-snapshot road observations along each route |
| Actual calculation | Routed = both end points join a road within the joining distance and a route exists between them (one-way streets respected). A subpath without a route has no traffic colours; its travel times from Mapbox do not depend on this. |
| Formula | `n(subpaths); n(route found)` |
| Measurement unit | subpaths |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 8 subpaths in the list, one of them without a route: 7 routed subpaths. |
| Calculation method | Count |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.routeLength`](#m-sp-routelength), [`sp.lengthCheck`](#m-sp-lengthcheck) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - OpenStreetMap shows the roads as they are today.

Limitations:

  - Roads that are missing or wrong in OpenStreetMap are missing or wrong here too.

<a id="m-sp-routelength"></a>
#### Subpath route length (Argus) — `sp.routeLength`

Length of the path Argus finds on the mapped roads from the start point to the end point, through any via points.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (list Length, detail Route); Subpath CSV argus_route_length_m |
| Internal variable / ID | `sp.routeLength` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.route` |
| Purpose | Puts the subpath on the road network so the traffic colours along it can be read; the length is compared with the reference length. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Each point joins the nearest road within the joining distance (default 50 m, settable 10–200 m); when several roads are near, the joining distance counts double against road length in the choice. The least-cost path over the OSM ways is found with an A* search (straight-line distance as the lower bound). One-way streets are respected; turn restrictions are not modelled. "Prefer main roads" multiplies the length of unclassified roads by 1.1, residential and living streets by 1.25, service and unknown roads by 2 (main roads by 1) so that a route does not cut through lanes; "Shortest" uses length only. Lengths are measured in the same local projection as the 20 m observation bins. |
| Formula | `L = Σ lengths of the way pieces on the route (m)` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | 1 decimal (m) |
| Interpretation | – |
| Worked example | Road pieces of 640, 910 and 450 m along the route: 2,000 m. |
| Calculation method | Least-cost path search (A*) |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.lengthCheck`](#m-sp-lengthcheck), [`sp.snap`](#m-sp-snap) |

Input variables:

  - `start, end, via` — WGS84 coordinates from the imported file or typed in (Subpath definitions (subpaths/subpaths.json: start, end and via coordinates, reference length) and the per-snapshot road observations along each route)
  - `roads` — OSM ways with one-way flag and road rank

Assumptions:

  - The intended path is the least-cost path between the points under the chosen preference; add via points where it is not.

Limitations:

  - Turn restrictions, U-turn bans and access restrictions are not modelled.
  - Roads missing from OpenStreetMap cannot be used.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-sp-lengthcheck"></a>
#### Subpath length check — `sp.lengthCheck`

How far the Argus route length is from the reference length in the imported file, as a percentage, with a band: within 5 %, review (5–10 %) or mismatch (over 10 %).

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (Check column, detail Route); Subpath CSV length_deviation_pct, length_check |
| Internal variable / ID | `sp.lengthCheck` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.lengthCheck` |
| Purpose | Shows whether Argus follows the same path as the source of the subpath (model, survey or routing service). A mismatch usually means the route took another road: add a via point. |
| Input dataset | Subpath definitions (subpaths/subpaths.json: start, end and via coordinates, reference length) and the per-snapshot road observations along each route |
| Actual calculation | deviation = 100 × (L_argus − L_ref) ÷ L_ref. Band from \|deviation\|: ≤ 5 % within, ≤ 10 % review, otherwise mismatch. Without a reference length the check is "No reference length". The bands are the same as the distance check in the Phase-1 Mapbox collection script (mapbox_collector_phase1_v3.py) so both checks read alike. |
| Formula | `dev = 100 × (L_argus − L_ref) ÷ L_ref` |
| Measurement unit | % / band |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | 5 % and 10 % of the reference length |
| Missing data handling | No reference length: no check. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Argus route 2,080 m, reference 2,000 m: 100 × 80 ÷ 2,000 = +4.0%, within 5%. |
| Calculation method | Relative difference |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.routeLength`](#m-sp-routelength) |

Assumptions:

  - The reference length in your table is right and belongs to the same route.

Limitations:

  - A matching length does not prove that the route is the same. Check the line on the map.

<a id="m-sp-snap"></a>
#### Joining distance — `sp.snap`

How far each typed or imported point is from the road where the route starts or ends.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail (Joins the roads); Subpath CSV snap_start_m, snap_end_m |
| Internal variable / ID | `sp.snap` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.candidates` |
| Purpose | Large distances mean the point is off the road network or the coordinates are inaccurate. |
| Input dataset | Subpath definitions (subpaths/subpaths.json: start, end and via coordinates, reference length) and the per-snapshot road observations along each route |
| Actual calculation | Distance from the point to the nearest point of the chosen road piece, in the local projection. Points farther than the joining distance from every road cannot be routed. |
| Formula | `d = \|P − nearest point on the joined road\|` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | snapRadius 50 m (10–200 m, Subpath settings) |
| Missing data handling | – |
| Rounding | 1 decimal (m) |
| Interpretation | – |
| Worked example | The start point lies 12 m beside the road it was joined to: 12 m, inside the limit of 50 m. |
| Calculation method | Point-to-segment distance |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The road Argus joined is the one you meant.

Limitations:

  - With inaccurate coordinates a parallel road can be nearer.

<a id="m-sp-oneway"></a>
#### Share of the subpath on one-way roads — `sp.oneway`

How much of the route runs on roads mapped as one-way (including each carriageway of a divided road).

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail (On one-way roads); Subpath CSV one_way_share_pct |
| Internal variable / ID | `sp.oneway` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.route (onewayShare)` |
| Purpose | Tells whether the results of the subpath hold for your direction only. |
| Input dataset | OpenStreetMap road network (Overpass API, ODbL) |
| Actual calculation | Length of route pieces on OSM ways with oneway = yes ÷ route length. On two-way roads mapped as a single line the traffic map colour cannot be told apart by direction, so both directions of a subpath read the same colour there. |
| Formula | `ℓ(one-way pieces) ÷ L` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 1,500 m of a 2,000 m route follow one-way roads: 75%. |
| Calculation method | Length share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.dir`](#m-link-dir) |

Assumptions:

  - The one-way tags in OpenStreetMap are right.

Limitations:

  - On two-way roads drawn as one line both directions have the same colour.

Existing references:

  - OpenStreetMap Wiki contributors (online). *Key:highway*, wiki page. https://wiki.openstreetmap.org/wiki/Key:highway — verified, accessed 2026-12-18

<a id="m-sp-detour"></a>
#### Detour factor — `sp.detour`

How many times longer the route is than the straight line between its two ends.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail (Straight line) |
| Internal variable / ID | `sp.detour` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.route (detour)` |
| Purpose | A high value can point to a missing via point or a wrong one-way street. |
| Input dataset | Subpath definitions (subpaths/subpaths.json: start, end and via coordinates, reference length) and the per-snapshot road observations along each route |
| Actual calculation | Route length ÷ distance between the entered start and end points on the surface of the earth. |
| Formula | `detour factor = L ÷ straight distance from A to B` |
| Measurement unit | × |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | A route of 2,000 m between two points 1,600 m apart: 2,000 ÷ 1,600 = 1.25. |
| Calculation method | Ratio |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.routeLength`](#m-sp-routelength), [`sp.lengthCheck`](#m-sp-lengthcheck) |

Assumptions:

  - The route is meant to lead directly from A to B.

Limitations:

  - A route that is meant to go round an area has a high factor without being wrong.

<a id="m-sp-coverage"></a>
#### Subpath coverage — `sp.coverage`

In one snapshot, the share of the route that showed a traffic colour. The summary is the average over snapshots with road observations.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (Cov. column, detail); Subpath CSV coverage_pct, mean_coverage_pct |
| Internal variable / ID | `sp.coverage` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.measure (coverage)` |
| Purpose | Observation quality; decides whether a snapshot is valid for the subpath. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Every 20 m observation bin the route passes is read; bins with no colour are not observed. coverage = observed length ÷ route length. Summary: mean over snapshots that have observations for the current road network. |
| Formula | `ℓ(observed) ÷ L` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | 1,600 m of a 2,000 m route were coloured: 1,600 ÷ 2,000 = 80%. |
| Calculation method | Length share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.valid`](#m-sp-valid) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - The roads with traffic colour stand for the place.

Limitations:

  - Roads without traffic colour are not part of the figure.

<a id="m-sp-valid"></a>
#### Valid subpath snapshot — `sp.valid`

A snapshot counts for the subpath only when at least half of the route showed a traffic colour.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (snapshot table, KPIs); Subpath CSV valid |
| Internal variable / ID | `sp.valid` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (valid)` |
| Purpose | Keeps snapshots with too little observed road out of the frequencies and means. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | valid = coverage ≥ linkMinCoverage (Analysis settings, default 0.5), the same rule as for Argus links. Snapshots without observations, or matched to an older road network, are listed but not used. |
| Formula | `coverage ≥ linkMinCoverage` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | linkMinCoverage 0.5 (configurable) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | With the limit of 50%, snapshots with 80%, 55% and 40% coverage give 2 valid snapshots. |
| Calculation method | Threshold |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.valid`](#m-link-valid) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - What happens on the part without colour is not known.
  - The limit is a choice that you can change, not a standard.

<a id="m-sp-congshare"></a>
#### Subpath congested share — `sp.congShare`

In one snapshot, the share of the observed part of the route that showed slow, heavy or severe traffic colour. The summary is the average over valid snapshots.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (Cong. column, chart, snapshot table); Subpath CSV congested_share_pct, mean_congested_share_pct |
| Internal variable / ID | `sp.congShare` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.measure (congShare)` |
| Purpose | Shows how much of the subpath is affected. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | congShare = (ℓ slow + ℓ heavy + ℓ severe) ÷ ℓ observed per snapshot; mean over valid snapshots in the summary. |
| Formula | `Σ_{k≥2} ℓ_k ÷ Σ_{k≥1} ℓ_k` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | 400 m slow or worse of 1,600 m observed: 400 ÷ 1,600 = 25%. |
| Calculation method | Length share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.freq`](#m-sp-freq), [`link.meanCong`](#m-link-meancong) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - On two-way roads drawn as one line both directions have the same colour.

<a id="m-sp-heavyshare"></a>
#### Subpath heavy share — `sp.heavyShare`

In one snapshot, the share of the observed route that showed heavy or severe colour.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail; Subpath CSV heavy_share_pct, mean_heavy_share_pct |
| Internal variable / ID | `sp.heavyShare` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.measure (heavyShare)` |
| Purpose | Separates heavy congestion on the subpath from traffic that is only a little slower. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | (ℓ heavy + ℓ severe) ÷ ℓ observed per snapshot; mean over valid snapshots in the summary. |
| Formula | `Σ_{k≥3} ℓ_k ÷ Σ_{k≥1} ℓ_k` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | 160 m heavy or severe of 1,600 m observed: 160 ÷ 1,600 = 10%. |
| Calculation method | Length share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - On two-way roads drawn as one line both directions have the same colour.

<a id="m-sp-index"></a>
#### Subpath congestion index — `sp.index`

Severity-weighted congestion of the observed route, 0–100, with the same class weights as the link and ward index.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail; Subpath CSV congestion_index, mean_congestion_index, max_congestion_index |
| Internal variable / ID | `sp.index` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.measure (index)` |
| Purpose | Combines how much of the subpath was congested and how badly, in one number per snapshot. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | index = 100 × Σ w_k ℓ_k ÷ ℓ observed with w = free 0, slow 0.4, heavy 0.75, severe 1 (Analysis settings). Summary: mean over valid snapshots, and the maximum with its snapshot. |
| Formula | `100 × Σ w_k ℓ_k ÷ Σ ℓ_k` |
| Measurement unit | index 0–100 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | weights 0 / 0.4 / 0.75 / 1 (configurable) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 1,600 m observed: 240 m slow, 120 m heavy, 40 m severe. 100 × (0.4 × 240 + 0.75 × 120 + 1 × 40) ÷ 1,600 = 14.1. |
| Calculation method | Weighted length share |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.index`](#m-link-index) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - Class weights express relative severity; they are Argus defaults, not from a standard.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - On two-way roads drawn as one line both directions have the same colour.
  - Indices with different weights cannot be compared.

<a id="m-sp-freq"></a>
#### Subpath congestion frequency — `sp.freq`

Out of the valid snapshots, the share in which the subpath was congested (slow or worse on at least 30 % of its observed length).

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths (Freq. column, map colour, KPIs); Subpath CSV congestion_frequency_pct |
| Internal variable / ID | `sp.freq` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (freq)` |
| Purpose | How often the subpath congests; colours the routes on the map and in the list. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | congested = valid ∧ congShare ≥ linkCongShare (default 0.3), the same rule as for Argus links. freq = n(congested) ÷ n(valid). |
| Formula | `n(congested valid) ÷ n(valid)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | linkMinCoverage 0.5; linkCongShare 0.3 (configurable) |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. Snapshots below the coverage rule are not counted. |
| Rounding | 3 decimals |
| Interpretation | – |
| Worked example | At least 30% of the route congested in 9 of 12 valid snapshots: 9 ÷ 12 = 75%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.valid`](#m-sp-valid), [`sp.congShare`](#m-sp-congshare), [`link.freq`](#m-link-freq) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - On two-way roads drawn as one line both directions have the same colour.
  - The limit is a choice that you can change, not a standard.

<a id="m-sp-conghours"></a>
#### Subpath congestion hours — `sp.congHours`

Hours the subpath was congested, counting each congested snapshot as one collection interval.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail; Subpath CSV congestion_hours |
| Internal variable / ID | `sp.congHours` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (congHours)` |
| Purpose | Shows for how long the subpath was congested in total, not only how often. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | n(congested valid snapshots) × I ÷ 60. |
| Formula | `n(congested) × I ÷ 60` |
| Measurement unit | h |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 9 congested snapshots every 10 minutes: 9 × 10 ÷ 60 = 1.5 h. |
| Calculation method | Temporal integration |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.congHours`](#m-link-conghours) |

Assumptions:

  - Each snapshot stands for one interval, the usual gap between two snapshots of a day.
  - The route Argus found is the way the traffic takes. Add via points where it is not.

Limitations:

  - I = median gap in minutes between consecutive snapshots of the same day (analysis.intervalMin), in hours; with mixed intervals every snapshot is weighted by the median.
  - Missed snapshots add nothing, so gaps lower the total.

<a id="m-sp-peakhour"></a>
#### Subpath peak hour — `sp.peakHour`

Hour of the day in which the subpath was congested most often.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail; Subpath CSV peak_hour |
| Internal variable / ID | `sp.peakHour` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (peakHour)` |
| Purpose | Tells at which time of day the subpath should be looked at first. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Hour with the highest congested ÷ valid ratio among hours with at least 2 valid snapshots; shown only when that ratio is above 0. |
| Formula | `argmax_h n(congested)_h ÷ n(valid)_h` |
| Measurement unit | hour |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Congested in 1 of 4 valid snapshots at 17:00 and in 4 of 5 at 18:00: peak hour 18:00 with 80%. |
| Calculation method | Arg-max |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`link.peakHour`](#m-link-peakhour) |

Assumptions:

  - The hours with snapshots contain the real peak.
  - The route Argus found is the way the traffic takes. Add via points where it is not.

Limitations:

  - Only hours in which snapshots were taken can be the peak.
  - With few valid snapshots the value changes a lot with every new one.

<a id="m-sp-profile"></a>
#### Congestion along the subpath — `sp.profile`

Where along the route congestion recurs: for every 20 m, the share of valid snapshots in which that stretch was slow or worse.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths map (selected subpath); Subpath GeoJSON |
| Internal variable / ID | `sp.profile` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (profile)` |
| Purpose | Shows at which place along the subpath congestion comes back. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | For each 20 m bin on the route: n(valid snapshots with the bin slow, heavy or severe) ÷ n(valid snapshots with the bin observed). Bins never observed are drawn dashed as no data. |
| Formula | `p_bin = n(bin ≥ slow) ÷ n(bin observed), valid snapshots only` |
| Measurement unit | % per 20 m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Road without traffic colour is missing data, never counted as free flow. |
| Rounding | – |
| Interpretation | – |
| Worked example | One 20 m step was slow or worse in 6 of the 8 snapshots in which it was coloured: 75%. |
| Calculation method | Frequency per bin |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`sp.freq`](#m-sp-freq) |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - On two-way roads drawn as one line both directions have the same colour.
  - A short queue counts with the whole 20 m piece it lies on.

<a id="m-sp-longest"></a>
#### Longest congested stretch — `sp.longest`

In one snapshot, the longest continuous stretch of the route that was slow or worse.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Subpath CSV longest_congested_m |
| Internal variable / ID | `sp.longest` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.measure (longestM)` |
| Purpose | Gives an idea of how long a queue may have been, which the share alone does not show. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Longest run of consecutive 20 m bins with class ≥ slow along the route; an unobserved or free bin ends a run. |
| Formula | `max run length of bins with class ≥ 2` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | Runs of 5, 18 and 9 congested steps of 20 m: the longest is 18 × 20 m = 360 m. |
| Calculation method | Run length |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - The route Argus found is the way the traffic takes. Add via points where it is not.
  - A 20 m piece of road takes the worst colour found on it.

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.
  - It is not a measured queue length.
  - On two-way roads drawn as one line both directions have the same colour.

<a id="m-sp-sufficiency"></a>
#### Subpath data sufficiency — `sp.sufficiency`

Whether there are enough valid snapshots to rely on the subpath summary.

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths detail; Subpath CSV sufficiency |
| Internal variable / ID | `sp.sufficiency` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.analyse (sufficiency)` |
| Purpose | Warns you when a result rests on too few snapshots. |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | high with ≥ 10 valid snapshots, medium with ≥ minValidObs (default 3), otherwise low. |
| Formula | `n(valid) ≥ 10 → high; ≥ minValidObs → medium; else low` |
| Measurement unit | high / medium / low |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | 10; minValidObs 3 |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | 12 valid snapshots reach the 10 needed for high; 6 would be medium, 2 low. |
| Calculation method | Count |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Assumptions:

  - Ten valid snapshots are enough for a reliable figure.

Limitations:

  - The limits (3 and 10 snapshots) are a choice of Argus. They do not say whether the snapshots cover the whole day.

<a id="m-sp-traveltime"></a>
#### Travel time, speed and delay from the traffic map — `sp.travelTime`

**Not supported by Argus.**

Not measured by Argus on the traffic map: these results are colour classes along the route, not minutes or km/h. Travel times of the same subpath come from a Mapbox capture (Travel times screen).

| Field | Value |
|---|---|
| Module (category) | Subpaths |
| UI location | Links → Subpaths ("What Argus measures on a subpath") |
| Internal variable / ID | `sp.travelTime` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `—` |
| Purpose | — |
| Input dataset | Per-snapshot road observations (frames/<date>/<HHMM>/obs.bin) |
| Actual calculation | Travel time, speed and delay need a routing service with traffic data. Argus asks the Mapbox Directions API for them in a Mapbox capture and keeps them apart from the colour classes. Result files of the collector script are imported on the Travel times screen, not with the subpath table. |
| Formula | `—` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | — |
| Methodology label | – (not produced by Argus) |
| Data type | – |
| Confidence | low |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-18 |
| Methodology version | AM-2026.13 |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime), [`tt.delay`](#m-tt-delay), [`tt.speed`](#m-tt-speed), [`link.speed`](#m-link-speed) |

Limitations:

  - Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.

### Travel times (Mapbox)

<a id="m-tt-reading"></a>
#### Reading — `tt.reading`

One answer of Mapbox for one subpath at one time: how long the drive takes now, how long it typically takes, and how long the route is.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Records; Capture → History |
| Internal variable / ID | `tt.reading` |
| Source file | `app/modules/traveltimes/lib/mapbox.js` |
| Function | `mapbox.fetchSubpath / parseAnswer` |
| Purpose | Every other travel-time figure is calculated from readings. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | One request per subpath and round with the profile driving-traffic, from its start through its via points to its end. Argus stores duration, duration_typical and distance as returned (seconds, metres), the route line, the congestion levels, the request and response times, the number of tries and the status. |
| Formula | `travel time (min) = duration ÷ 60; typical time (min) = duration_typical ÷ 60; delay = travel time − typical time; delay % = delay ÷ typical time; speed (km/h) = distance ÷ travel time` |
| Measurement unit | min, km |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | Stored without rounding; rounded only for display |
| Interpretation | – |
| Worked example | duration 643.2 s is a travel time of 10.72 min. |
| Calculation method | Request to the Directions API |
| Methodology label | Standard mathematical calculation |
| Data type | From Mapbox |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds
  - `distance` — length of the route, metres

Assumptions:

  - The answer describes the traffic at the moment of the request.
  - The route Mapbox returned is the road you want to study.

Limitations:

  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.
  - Only the traffic at the time of the request can be read; past days cannot be collected afterwards.
  - Where Mapbox has no live traffic it uses the typical traffic, or an ordinary driving time, and does not say so. Argus marks readings whose travel time equals the typical time, or that have no typical time. A part of a route without live traffic cannot be recognised.
  - Mapbox can choose another road when that is faster; see the share of the main route.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24
  - Mapbox (online, undated). *How Mapbox Directions services work*, help page. https://docs.mapbox.com/help/dive-deeper/directions/ — verified, accessed 2026-12-25

<a id="m-tt-traveltime"></a>
#### Average travel time — `tt.travelTime`

How long a drive from the start to the end of a subpath takes on average.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.travelTime` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (travel)` |
| Purpose | The basic measure of how well traffic flows on the monitored routes. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Plain mean of the travel times of all valid readings in the selection. Over several subpaths it is the mean of all their readings, short and long subpaths alike. |
| Formula | `average = Σ (duration ÷ 60) ÷ N` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | Mean of the valid readings; each reading counts once |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Readings of 10.2, 11.4 and 10.6 min have an average of 10.73 min. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.typical`](#m-tt-typical), [`tt.delay`](#m-tt-delay) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.
  - An average over subpaths of different length describes no single trip. Compare subpaths by delay in percent or by speed.
  - With few readings one unusual value changes the result.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-typical"></a>
#### Typical travel time — `tt.typical`

How long the same drive usually takes, according to Mapbox.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.typical` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (typical)` |
| Purpose | A travel time alone does not say whether it is long. The typical time is the yardstick. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Plain mean of duration_typical over the valid readings that have one. Mapbox documents it as the duration of the route under typical conditions, not taking into account live traffic. Typical traffic is its estimate for one place and time of a typical week, based on past observations. |
| Formula | `typical = Σ (duration_typical ÷ 60) ÷ N` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | Mean of the readings that have a typical time |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | For one subpath Mapbox returned a typical time of 8.93 min at 18:30 and 10.31 min at 19:20 of the same evening. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime), [`tt.refTime`](#m-tt-reftime) |

Input variables:

  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - Every valid reading counts the same, and together they stand for the time you want to describe.

Limitations:

  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - The answer does not say how many past observations stand behind it.
  - With few readings one unusual value changes the result.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24
  - Mapbox (online, undated). *How Mapbox Directions services work*, help page. https://docs.mapbox.com/help/dive-deeper/directions/ — verified, accessed 2026-12-25

<a id="m-tt-delay"></a>
#### Average delay — `tt.delay`

How many minutes longer than usual a drive takes.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.delay` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttmath.derive (delayMin), ttanalysis.means (delay)` |
| Purpose | Shows the time lost compared with an ordinary day. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Travel time minus typical time of each reading, averaged. Negative values (faster than typical) are kept. |
| Formula | `delay = Σ (duration − duration_typical) ÷ 60 ÷ N` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | Mean over the readings with a typical time |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 10.72 min now against 9.40 min typical is a delay of +1.32 min. |
| Calculation method | Mean of differences |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct), [`tt.typical`](#m-tt-typical) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - Every valid reading counts the same, and together they stand for the time you want to describe.

Limitations:

  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - It is a delay against the usual situation, not against an empty road.
  - Mapbox combines live and typical traffic along a route and does not say which part has which. A jam on a part without live traffic does not show in the delay.
  - With few readings one unusual value changes the result.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24
  - Mapbox (online, undated). *How Mapbox Directions services work*, help page. https://docs.mapbox.com/help/dive-deeper/directions/ — verified, accessed 2026-12-25

<a id="m-tt-delaypct"></a>
#### Delay in percent — `tt.delayPct`

The delay compared with the usual travel time. It makes short and long subpaths comparable.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.delayPct` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (delayPct)` |
| Purpose | Compares subpaths, times of day and days with each other. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Sum of the delays divided by the sum of the typical times of the same readings. It follows from the two times shown beside it and is not the mean of the single percentages. |
| Formula | `delay % = 100 × Σ (duration − duration_typical) ÷ Σ duration_typical` |
| Measurement unit | % |
| Numerator | total delay of the readings |
| Denominator | total typical time of the same readings |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | +1.32 min on 9.40 min is +14.0%. |
| Calculation method | Ratio of totals |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delay`](#m-tt-delay), [`tt.ratio`](#m-tt-ratio) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - Mapbox combines live and typical traffic along a route and does not say which part has which. A jam on a part without live traffic does not show in the delay.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24
  - Mapbox (online, undated). *How Mapbox Directions services work*, help page. https://docs.mapbox.com/help/dive-deeper/directions/ — verified, accessed 2026-12-25

<a id="m-tt-distance"></a>
#### Length of the route — `tt.distance`

How long the route is for which Mapbox gave the travel time.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Subpaths |
| Internal variable / ID | `tt.distance` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (distM)` |
| Purpose | The distance behind the speed, and the value compared with the length in your table. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Plain mean of the field distance over the valid readings. It changes when Mapbox takes another road. |
| Formula | `length = Σ (distance ÷ 1000) ÷ N` |
| Measurement unit | km |
| Numerator | – |
| Denominator | – |
| Aggregation method | Mean of the readings that have a length |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Routes of 1.60, 1.60 and 1.75 km: 4.95 km ÷ 3 = 1.65 km. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.deviation`](#m-tt-deviation), [`tt.mainRoute`](#m-tt-mainroute), [`tt.speed`](#m-tt-speed) |

Input variables:

  - `distance` — length of the route, metres

Assumptions:

  - The route Mapbox returned is the road you want to study.

Limitations:

  - Measured along the roads of the Mapbox map. Other maps can give a slightly different length.
  - Mapbox can choose another road when that is faster; see the share of the main route.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-ratio"></a>
#### Ratio to the typical time — `tt.ratio`

Travel time divided by the usual travel time. 1.00 means as usual.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Details of a subpath; Travel-time CSV current_to_typical_ratio |
| Internal variable / ID | `tt.ratio` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (ratio)` |
| Purpose | The same comparison as the delay in percent, written as a factor (current_to_typical_ratio of the collector script). |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Sum of the travel times divided by the sum of the typical times, readings with a typical time only. |
| Formula | `ratio = Σ duration ÷ Σ duration_typical` |
| Measurement unit | × |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 10.72 ÷ 9.40 = 1.14. |
| Calculation method | Ratio of totals |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct), [`tt.tti`](#m-tt-tti) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - It is not the Travel Time Index, which compares with a free-flow time.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-speed"></a>
#### Average speed — `tt.speed`

How fast traffic moves along the route on average, stops included.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.speed` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttmath.derive (speedKmh), ttanalysis.means (speed)` |
| Purpose | Makes subpaths of different length comparable. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | For each reading: length of the route returned by Mapbox divided by its travel time. The figure is the plain mean of these speeds (average_speed_kmh of the collector script). |
| Formula | `speed = Σ [ (distance ÷ 1000) ÷ (duration ÷ 3600) ] ÷ N` |
| Measurement unit | km/h |
| Numerator | – |
| Denominator | – |
| Aggregation method | Mean of the speeds of the readings |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 5.67 km in 10.72 min is 31.7 km/h. |
| Calculation method | Mean |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.flowSpeed`](#m-tt-flowspeed) |

Input variables:

  - `distance` — length of the route, metres
  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The route Mapbox returned is the road you want to study.

Limitations:

  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.
  - It is the speed over the whole route with stops, not the speed of a moving vehicle.
  - A mean of speeds is a little higher than total distance ÷ total time, which stands beside it in the details of a subpath.
  - With few readings one unusual value changes the result.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-flowspeed"></a>
#### Speed over the whole distance — `tt.flowSpeed`

All kilometres of the readings divided by all their driving time.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Details of a subpath; Travel-time CSV |
| Internal variable / ID | `tt.flowSpeed` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.means (flowSpeed)` |
| Purpose | Long trips count more here than short ones, so it describes the traffic of all subpaths together. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Sum of the route lengths divided by the sum of the travel times. Slow and long readings weigh more than in the mean of speeds. |
| Formula | `speed = Σ distance ÷ Σ duration` |
| Measurement unit | km/h |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | Two readings over 1,600 m and 3,200 m taking 240 s and 360 s: 4.8 km ÷ (600 ÷ 3,600 h) = 28.8 km/h. |
| Calculation method | Ratio of totals |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.speed`](#m-tt-speed) |

Input variables:

  - `distance` — length of the route, metres
  - `duration` — travel time of the route, seconds

Assumptions:

  - The answer describes the traffic at the moment of the request.
  - The route Mapbox returned is the road you want to study.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.
  - Mapbox can choose another road when that is faster; see the share of the main route.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-congshare"></a>
#### Congested length — `tt.congShare`

The part of the route on which Mapbox reports moderate, heavy or severe congestion.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.congShare` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttmath.congestionSummary, ttanalysis.means (congShare)` |
| Purpose | Shows how much of a route is affected, not only how much time is lost. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Mapbox returns one congestion level for every piece of the route line (low, moderate, heavy, severe, unknown). Argus adds up the lengths per level over all readings and divides the congested length by the length with a known level. |
| Formula | `share = Σ m(moderate + heavy + severe) ÷ Σ m(level known)` |
| Measurement unit | % |
| Numerator | length with moderate, heavy or severe congestion |
| Denominator | length where Mapbox knows the congestion level |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | Length with the level “unknown” is left out of both sums and never counted as free. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 1.2 km congested of 5.0 km with a known level is 24.0%. |
| Calculation method | Length share |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct) |

Input variables:

  - `annotation.congestion` — level per piece of the route
  - `annotation.distance` — length of each piece, metres

Assumptions:

  - Moderate, heavy and severe together mean “congested”.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox does not know the level of every road. In a test in India on 25 December 2026 it gave none, although the travel times differed from the typical ones. The congested length then stays empty.
  - Mapbox does not publish the speed limits between its levels.
  - Readings imported from the collector script have no congestion levels.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-coverage"></a>
#### Coverage — `tt.coverage`

How many of the planned readings really exist.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.coverage` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (coverage, expected)` |
| Purpose | Tells how far the averages can be trusted. |
| Input dataset | Stored readings and the history of the captures |
| Actual calculation | Valid readings divided by expected readings. Expected are all stored readings, the failed ones included, and the readings of rounds the capture history lists as missed or skipped. For imported files a time counts as due when other subpaths of the same import have it. |
| Formula | `coverage = valid ÷ (valid + failed + missed)` |
| Measurement unit | % |
| Numerator | valid readings |
| Denominator | valid, failed and missed readings |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 1,357 of 1,400 expected readings is 96.9%. |
| Calculation method | Ratio |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`cap.missed`](#m-cap-missed) |

Input variables:

  - `status` — OK or the reason of the failure (Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl)
  - `missed and skipped rounds` — planned times without a collection (capture/history.jsonl)

Assumptions:

  - The history of the captures lists every planned round.

Limitations:

  - Times for which no capture was planned are not counted as missing.

<a id="m-tt-slowshare"></a>
#### Share of slow readings — `tt.slowShare`

How often the drive was clearly slower than usual.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.slowShare` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (slowShare)` |
| Purpose | Separates subpaths that are slow regularly from those with single bad readings. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Number of readings whose delay in percent is at least the limit “slow from” (setting), divided by the number of readings with a typical time. |
| Formula | `share = n(delay % ≥ limit) ÷ n(typical time known)` |
| Measurement unit | % |
| Numerator | readings at or above the limit |
| Denominator | readings with a typical time |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Slow from 25% over typical (setting) |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 62 slow readings of 339 are 18.3%. |
| Calculation method | Frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.consistent`](#m-tt-consistent), [`param.slowPct`](#m-param-slowpct) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - Every valid reading counts the same, and together they stand for the time you want to describe.

Limitations:

  - The limit is a choice of this project, not a standard.
  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - With few readings one unusual value changes the result.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-consistent"></a>
#### Consistently slow subpaths — `tt.consistent`

The subpaths that are slow again and again, not just once.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times; Dashboard |
| Internal variable / ID | `tt.consistent` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (consistent)` |
| Purpose | Points to the routes where a closer look pays off first. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | A subpath counts when its share of slow readings reaches the limit “consistently slow from”. Subpaths with fewer readings than the minimum are not judged and are listed apart. |
| Formula | `counts if share of slow readings ≥ limit and n(typical time known) ≥ minimum` |
| Measurement unit | subpaths |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Share 50%, at least 10 readings (settings) |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Slow in 60%, 50% and 20% of the readings, with at least 10 readings each and a limit of 50%: 2 subpaths. |
| Calculation method | Threshold on a frequency |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.slowShare`](#m-tt-slowshare), [`param.consistentPct`](#m-param-consistentpct), [`param.minReadings`](#m-param-minreadings) |

Input variables:

  - `share of slow readings` — per subpath (calculated)

Assumptions:

  - The minimum number of readings is enough for a judgement (setting).
  - The typical time of Mapbox is the usual situation on this route.

Limitations:

  - The limits are choices of this project, not a standard.
  - Lengths of overlapping subpaths are added in full.
  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-median"></a>
#### Median travel time — `tt.median`

The middle value: half of the readings were shorter, half longer.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.median` |
| Source file | `app/modules/traveltimes/lib/ttmath.js` |
| Function | `ttmath.percentile (0.5)` |
| Purpose | Less affected by single extreme readings than the average. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | 50th percentile of the travel times of one subpath, interpolated between the two closest readings. |
| Formula | `value at position (N − 1) × 0.5 of the sorted readings` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Five readings of 4.0, 4.2, 4.5, 5.1 and 9.0 min: the middle one is 4.50 min. The single slow drive does not move it. |
| Calculation method | Percentile, linear interpolation |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The missing readings would have been like the others.

Limitations:

  - With few readings one unusual value changes the result.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-range"></a>
#### Shortest and longest travel time — `tt.range`

The fastest and the slowest single reading of the selection.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Details of a subpath |
| Internal variable / ID | `tt.range` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.sums (min, max)` |
| Purpose | Shows how far a single trip can lie from the average. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Smallest and largest travel time among the valid readings of one subpath. |
| Formula | `shortest = min(duration ÷ 60); longest = max(duration ÷ 60)` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Readings of 4.0, 4.2, 4.5, 5.1 and 9.0 min: shortest 4.00 min, longest 9.00 min. |
| Calculation method | Minimum and maximum |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.median`](#m-tt-median), [`tt.p95`](#m-tt-p95) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - The answer describes the traffic at the moment of the request.
  - The missing readings would have been like the others.

Limitations:

  - Each of the two is one single reading and can come from one unusual event. The 95th percentile depends less on it.
  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-sd"></a>
#### Spread (standard deviation) — `tt.sd`

How much the readings differ from their average. A small value means that the drive takes about the same time every time.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.sd` |
| Source file | `app/modules/traveltimes/lib/ttmath.js` |
| Function | `ttmath.stdev` |
| Purpose | Shows how far you can rely on the average when you plan a trip. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Sample standard deviation (N − 1) of the travel times of one subpath in the selection. |
| Formula | `s = √( Σ (x − x̄)² ÷ (N − 1) )` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Readings of 4, 5 and 6 min, average 5: √((1 + 0 + 1) ÷ 2) = 1.00 min. |
| Calculation method | Sample standard deviation |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.p95`](#m-tt-p95) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The missing readings would have been like the others.

Limitations:

  - Over the whole day it contains the ordinary change between peak and off-peak hours. Choose a time window to see the variation from day to day.
  - With few readings one unusual value changes the result.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-p95"></a>
#### 95th percentile — `tt.p95`

The time within which 95 of 100 readings were finished.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.p95` |
| Source file | `app/modules/traveltimes/lib/ttmath.js` |
| Function | `ttmath.percentile (0.95)` |
| Purpose | The time to plan for when a delay would be costly. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Value at position (N − 1) × 0.95 of the sorted travel times, interpolated between the two closest readings. Shown only from the minimum number of readings (setting). |
| Formula | `P95 = value at position (N − 1) × 0.95 of the sorted readings` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | At least 20 readings (setting) |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 21 sorted readings: position 20 × 0.95 = 19 (counted from 0), so the 20th value. If that is 7.40 min, 95 of 100 drives take at most about 7.40 min. |
| Calculation method | Percentile, linear interpolation |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.buffer`](#m-tt-buffer), [`tt.pti`](#m-tt-pti), [`param.p95Min`](#m-param-p95min) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The missing readings would have been like the others.

Limitations:

  - With few readings it depends on one or two extreme values.
  - With few readings one unusual value changes the result.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-buffer"></a>
#### Buffer index — `tt.buffer`

The extra time to add to the average trip in order to arrive on time in 95 of 100 cases.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.buffer` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (buffer)` |
| Purpose | Compares how reliable different subpaths are. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | 95th percentile minus average, divided by the average travel time of the subpath. |
| Formula | `buffer index = (P95 − average) ÷ average` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | P95 9.93 min and average 6.88 min give 44.4%. |
| Calculation method | Ratio |
| Methodology label | External reference pending verification |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | pending |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.p95`](#m-tt-p95) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Every valid reading counts the same, and together they stand for the time you want to describe.
  - The missing readings would have been like the others.

Limitations:

  - Over a whole day it mixes peak and off-peak hours.
  - With few readings one unusual value changes the result.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Federal Highway Administration (US) (–). *Travel Time Reliability: Making It There On Time, All The Time*, web publication. https://ops.fhwa.dot.gov/publications/tt_reliability/ttr_report.htm — pending

<a id="m-tt-reftime"></a>
#### Low-traffic reference time — `tt.refTime`

The drive time in the quiet hours, used in place of a free-flow time.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.refTime` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttstore.lowTraffic, ttanalysis.analyse (refTime)` |
| Purpose | Mapbox returns no free-flow time; indices that need one use this estimate. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Median travel time of all stored readings of the same subpath definition between two hours of the night, independent of the filters. Shown only from a minimum number of readings. |
| Formula | `reference = median(travel time between 23:00 and 05:00)` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | Every stored day, hours 23:00 to 05:00 (settings) |
| Thresholds / classification | Hours 23:00–05:00, at least 5 readings (settings) |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Night readings of 3.0, 3.1, 3.1, 3.2 and 3.6 min: the middle one is 3.10 min. |
| Calculation method | Median of night readings |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.tti`](#m-tt-tti), [`param.refHours`](#m-param-refhours) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - Traffic in the chosen hours is light.

Limitations:

  - Signals, night work and heavy vehicles at night are part of it.
  - It needs captures that include these hours.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-tti"></a>
#### Travel Time Index (estimated) — `tt.tti`

How many times longer a trip takes than in the quiet hours. 1.30 means 30% longer.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.tti` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (tti)` |
| Purpose | A common measure of congestion that compares with an almost empty road. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Average travel time of the subpath in the selection divided by its low-traffic reference time. |
| Formula | `TTI = average travel time ÷ reference time` |
| Measurement unit | × |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 6.88 min ÷ 4.49 min = 1.53. |
| Calculation method | Ratio |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | pending |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.refTime`](#m-tt-reftime), [`tt.ratio`](#m-tt-ratio) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - The low-traffic reference stands in for the free-flow time.

Limitations:

  - Estimated, because the reference is estimated. Do not compare it with indices based on measured free-flow speeds.

Existing references:

  - Federal Highway Administration (US) (–). *Travel Time Reliability: Making It There On Time, All The Time*, web publication. https://ops.fhwa.dot.gov/publications/tt_reliability/ttr_report.htm — pending

<a id="m-tt-pti"></a>
#### Planning time index (estimated) — `tt.pti`

How many times the quiet-hour time to plan in order to arrive on time in 95 of 100 cases.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.pti` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (pti)` |
| Purpose | Combines congestion and reliability in one figure. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | 95th percentile of the travel times divided by the low-traffic reference time. |
| Formula | `PTI = P95 ÷ reference time` |
| Measurement unit | × |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | 9.93 min ÷ 4.49 min = 2.21. |
| Calculation method | Ratio |
| Methodology label | Estimated value |
| Data type | Estimated |
| Confidence | low |
| Reference status | pending |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.p95`](#m-tt-p95), [`tt.refTime`](#m-tt-reftime) |

Input variables:

  - `duration` — travel time of the route, seconds

Assumptions:

  - The low-traffic reference stands in for the free-flow time.

Limitations:

  - Estimated, because the reference is estimated.

Existing references:

  - Federal Highway Administration (US) (–). *Travel Time Reliability: Making It There On Time, All The Time*, web publication. https://ops.fhwa.dot.gov/publications/tt_reliability/ttr_report.htm — pending

<a id="m-tt-deviation"></a>
#### Length check — `tt.deviation`

Whether the route of Mapbox is about as long as the length in your table.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.deviation` |
| Source file | `app/modules/traveltimes/lib/ttmath.js` |
| Function | `ttmath.validateDistance` |
| Purpose | Finds subpaths for which Mapbox drives another way than intended. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Difference between the length returned by Mapbox and the reference length of the subpath in percent of the reference length. Within 5%: accepted; 5 to 10%: review; above 10%: mismatch, as in the collector script. |
| Formula | `deviation = 100 × (distance − reference) ÷ reference` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | 5% and 10% |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | Mapbox route 2,100 m, length in your table 2,000 m: 100 × 100 ÷ 2,000 = +5.0%. |
| Calculation method | Relative difference |
| Methodology label | Configurable empirical threshold |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.mainRoute`](#m-tt-mainroute) |

Input variables:

  - `distance` — length of the route, metres
  - `reference length` — length in your subpath table, metres (subpaths/subpaths.json)

Assumptions:

  - The reference length in your table is right and belongs to the same route.

Limitations:

  - A matching length does not prove that the route is the same. Check the line on the map.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-mainroute"></a>
#### Share of the main route — `tt.mainRoute`

How often Mapbox chose the same route for this subpath.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.mainRoute` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (mainRouteShare)` |
| Purpose | Readings on different routes do not describe the same road. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Readings with the most frequent route line divided by all readings with a stored line. |
| Formula | `share = n(most frequent line) ÷ n(line stored)` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 1 decimal |
| Interpretation | – |
| Worked example | 45 of 50 readings followed the same line: 45 ÷ 50 = 90%. |
| Calculation method | Frequency |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.deviation`](#m-tt-deviation) |

Input variables:

  - `geometry` — route line returned by Mapbox

Assumptions:

  - The most frequent route line is the way you want to study.

Limitations:

  - Via points in the subpath table keep Mapbox on the intended road.
  - Readings without a stored route line are not part of it.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-trip"></a>
#### Trip over several subpaths — `tt.trip`

The travel time of a longer trip made of subpaths that follow each other.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times → Routes |
| Internal variable / ID | `tt.trip` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.chains / overlapM` |
| Purpose | Gives a travel time for a whole corridor without double counting. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Subpaths of one route are joined when the end of one lies within 150 m of the start of exactly one other. Their travel times are added per round, and only for rounds in which all of them have a valid reading. Nothing is added when two of them share a stretch of road. |
| Formula | `trip = mean over rounds of Σ travel time of its subpaths` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | Joined within 150 m; overlap above 60 m or 5% of the shorter subpath |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | A route of two subpaths: 4.0 + 6.0 min in the first round and 5.0 + 7.0 min in the second: (10 + 12) ÷ 2 = 11.00 min. |
| Calculation method | Sum per round, then mean |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `start and end points` — of the subpaths of a route (subpaths/subpaths.json)

Assumptions:

  - Subpaths whose ends lie within 150 m of each other follow each other on the road.
  - The route Mapbox returned is the road you want to study.

Limitations:

  - The parts were driven at the same time, not one after the other, as on a real trip.
  - Mapbox can choose another road when that is faster; see the share of the main route.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-compare"></a>
#### Difference between two periods — `tt.compare`

How travel times changed compared with another period.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.compare` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.compare` |
| Purpose | A fair comparison even when the two periods were not collected at the same times. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Only combinations of subpath and time of day with readings in both periods are compared. Several readings of a combination are averaged first, so each combination counts once. |
| Formula | `difference = mean of the pairs in A − mean of the pairs in B` |
| Measurement unit | min, % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | 2 decimals |
| Interpretation | – |
| Worked example | Matched pairs average 6.20 min in period A and 5.70 min in period B: +0.50 min. |
| Calculation method | Difference of matched means |
| Methodology label | Argus-specific derived metric |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The pairs with readings in both periods stand for the two periods.

Limitations:

  - The averages can differ from the key figures, which use every reading.
  - A difference is no proof of a cause.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-bytime"></a>
#### Travel time by time of day — `tt.byTime`

Shows at which times of the day the drive takes longest.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.byTime` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (hours)` |
| Purpose | Finds the times of day at which the drive takes longest. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Readings are grouped by their scheduled time. With up to 36 different times each time is a point; with more, whole hours are used. Each point is the mean of its readings. |
| Formula | `point = Σ travel time of the readings at that time ÷ N` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | Time zone of the project |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Readings at 18:30 of 4.8, 5.2 and 5.6 min: 15.6 ÷ 3 = 5.20 min. |
| Calculation method | Mean per time of day |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.travelTime`](#m-tt-traveltime), [`tt.typical`](#m-tt-typical) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - Readings planned for the same time of day belong together, whatever the day.
  - The missing readings would have been like the others.

Limitations:

  - Points can be based on different numbers of readings; the number is in the tooltip and in the table.
  - Where only some subpaths have readings at a time of day, its average belongs to these subpaths only.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-byday"></a>
#### Delay by day — `tt.byDay`

Shows whether some days were slower than others.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.byDay` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (days)` |
| Purpose | Shows whether a delay is an everyday matter or belongs to certain days. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Total delay divided by total typical time of all readings of a calendar day in the time zone of the project. |
| Formula | `delay % of a day = 100 × Σ delay ÷ Σ typical time` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | A day with 40 min of delay in total against 500 min of typical time: 40 ÷ 500 = 8.0%. |
| Calculation method | Ratio per day |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct), [`tt.compare`](#m-tt-compare) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - The missing readings would have been like the others.

Limitations:

  - Days with readings at different times are not directly comparable. Use “Compare” for matched times.
  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-heat"></a>
#### Subpaths by time of day — `tt.heat`

One row per subpath, one column per time of day. Red fields are slower than typical, blue fields faster.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.heat` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (heat)` |
| Purpose | Shows where and when delays come together. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Each field is the total delay divided by the total typical time of the readings of this subpath at this time of day. Fields without a reading stay empty. |
| Formula | `field = 100 × Σ delay ÷ Σ typical time` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | One subpath at 18:00: 1.5 min of delay against 10 min of typical time: 15.0%. |
| Calculation method | Ratio per field |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The typical time of Mapbox is the usual situation on this route.
  - The missing readings would have been like the others.

Limitations:

  - Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-overtime"></a>
#### Travel time per round — `tt.overTime`

Every collection in the order of time, against the typical time.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.overTime` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (slots)` |
| Purpose | Shows single events and gaps in the data. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Mean travel time and mean typical time of the valid readings of each round. Days stand side by side; a gap means that nothing was collected. Rounds with fewer valid readings than other rounds of the same subpaths are not drawn; the table lists them. |
| Formula | `point = Σ travel time of the round ÷ valid readings of the round` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | A round with valid readings of 4, 6 and 8 min: 18 ÷ 3 = 6.00 min. |
| Calculation method | Mean per round |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.coverage`](#m-tt-coverage) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds

Assumptions:

  - The readings of one round belong to the same moment.

Limitations:

  - Rounds of different captures can cover different subpaths. Compare a line with the typical time of the same round, not with other rounds.
  - Failed and missed readings are left out; the coverage shows how many.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-ranking"></a>
#### Table of subpaths — `tt.ranking`

All subpaths with their figures. Click a heading to sort.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.ranking` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (items)` |
| Purpose | Finds the subpaths with the largest delays. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | One row per subpath with readings in the selection. Sorting changes only the order. |
| Formula | `see the figure named in the heading` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Sorted by delay in percent, subpaths with +32%, +18% and +5% stand in this order; +32% comes first. |
| Calculation method | Sorting |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.delayPct`](#m-tt-delaypct), [`tt.slowShare`](#m-tt-slowshare) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds
  - `distance` — length of the route, metres

Assumptions:

  - The missing readings would have been like the others.

Limitations:

  - Subpaths with too few readings are marked; their figures can change a lot with every new reading.
  - Failed and missed readings are left out; the coverage shows how many.
  - With few readings one unusual value changes the result.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-routes"></a>
#### Routes — `tt.routes`

The subpaths of one route together, and the time of a whole trip where they follow each other.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.routes` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (routes)` |
| Purpose | Shows the travel time of a whole corridor, not only of its parts. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Figures of a route are means over all readings of its subpaths. A trip time is given only for subpaths that follow each other without sharing road. |
| Formula | `route = Σ over the readings of its subpaths ÷ N` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | A route with readings of 4, 5, 6 and 7 min over its two subpaths: 22 ÷ 4 = 5.50 min per reading. |
| Calculation method | Grouping by route |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.trip`](#m-tt-trip) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds
  - `distance` — length of the route, metres

Assumptions:

  - The route names in your table say which subpaths belong together.

Limitations:

  - Every reading counts the same, so a subpath with more readings weighs more.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-map"></a>
#### Map of subpaths — `tt.map`

The routes on the map, coloured by the figure you choose.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.map` |
| Source file | `app/modules/traveltimes/ui/traveltimes.js` |
| Function | `traveltimes.js MEASURES` |
| Purpose | Shows at a glance on which routes the delays are. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Drawn is the route line Mapbox returned most often in the selection. A dashed straight line means that no route line is stored for this subpath. |
| Formula | `colour = class of the chosen figure` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | A delay of +18% falls into the class “10 to 25% slower” and gets its colour. |
| Calculation method | Colour classes |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | medium |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.mainRoute`](#m-tt-mainroute) |

Input variables:

  - `geometry` — route line returned by Mapbox

Assumptions:

  - The most frequent route line stands for the subpath.

Limitations:

  - Overlapping subpaths hide each other. Select one to bring it to the front.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-tt-records"></a>
#### Records — `tt.records`

The single readings behind all figures, as they are stored.

| Field | Value |
|---|---|
| Module (category) | Travel times (Mapbox) |
| UI location | Travel times |
| Internal variable / ID | `tt.records` |
| Source file | `app/modules/traveltimes/lib/ttworker.js` |
| Function | `ttworker.records` |
| Purpose | Lets you check any figure down to the single answer of Mapbox. |
| Input dataset | Mapbox Directions API, profile driving-traffic, stored unchanged in traveltimes/obs/<date>.jsonl |
| Actual calculation | Every stored reading of the selection with the values of Mapbox, what Argus calculated from them, and the file it is in. Failed readings are listed with their reason. |
| Formula | `values as stored` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | The answer duration = 642.9 s is stored as 642.9 s; 10.72 min on the screen is 642.9 ÷ 60. |
| Calculation method | Listing |
| Methodology label | Standard mathematical calculation |
| Data type | From Mapbox |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.reading`](#m-tt-reading) |

Input variables:

  - `duration` — travel time of the route, seconds
  - `duration_typical` — travel time under typical conditions, seconds
  - `distance` — length of the route, metres

Assumptions:

  - The answer describes the traffic at the moment of the request.

Limitations:

  - Readings imported from the collector script hold only what the script saved; they have no congestion levels.
  - Mapbox estimates the time from its traffic data. It is not a measured vehicle run.

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

### Captures

<a id="m-cap-observations"></a>
#### Collected readings or snapshots — `cap.observations`

What this capture has collected successfully so far.

| Field | Value |
|---|---|
| Module (category) | Captures |
| UI location | Capture |
| Internal variable / ID | `cap.observations` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner.run (counts.ok)` |
| Purpose | Shows at a glance whether the capture works. |
| Input dataset | History of the capture (capture/history.jsonl) |
| Actual calculation | Mapbox: valid readings, one per subpath and round. Traffic map: stored snapshots, one per round. |
| Formula | `Σ valid readings of all rounds` |
| Measurement unit | count |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Three rounds of 8 subpaths, one reading failed: 3 × 8 − 1 = 23 readings. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`cap.failed`](#m-cap-failed), [`cap.missed`](#m-cap-missed) |

Assumptions:

  - A reading is valid when Mapbox returned a route with a time and a length.

Limitations:

  - The number says nothing about gaps; see the failed readings and the missed rounds.

<a id="m-cap-failed"></a>
#### Failed readings — `cap.failed`

Requests for which no usable answer came back, after all retries.

| Field | Value |
|---|---|
| Module (category) | Captures |
| UI location | Capture |
| Internal variable / ID | `cap.failed` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner.run (counts.failed)` |
| Purpose | Points to problems with the token, the connection or single subpaths. |
| Input dataset | History of the capture (capture/history.jsonl) |
| Actual calculation | Each subpath is tried up to the number of attempts per request. What still fails is tried once more after 75 seconds when enough time is left before the next round. The reason is stored with the reading. |
| Formula | `Σ readings with another status than OK` |
| Measurement unit | count |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Two time-outs in the first round and one in the third: 3 failed readings. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`param.maxAttempts`](#m-param-maxattempts) |

Assumptions:

  - A later answer would describe other traffic, so a failed reading stays a gap.

Limitations:

  - It counts readings, not requests: one reading can need several requests.

<a id="m-cap-missed"></a>
#### Missed rounds — `cap.missed`

Rounds that could not be collected because Argus was closed, the computer was asleep, or an earlier round was still running.

| Field | Value |
|---|---|
| Module (category) | Captures |
| UI location | Capture |
| Internal variable / ID | `cap.missed` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner.pass (missed)` |
| Purpose | Explains gaps in the data, so that they are not mistaken for quiet times. |
| Input dataset | History of the capture (capture/history.jsonl) |
| Actual calculation | A round that cannot start within 60 seconds of its time is recorded as missed with the reason. It is not collected later, because the traffic of that time can no longer be read. |
| Formula | `Σ planned rounds without a collection` |
| Measurement unit | rounds |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | The computer slept from 09:05 to 09:35 while a round was due every 10 minutes (09:10, 09:20, 09:30): 3 missed rounds. |
| Calculation method | Count |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | [`tt.coverage`](#m-tt-coverage) |

Assumptions:

  - Traffic up to one minute late still belongs to the planned time.
  - The clock of the computer is right.

Limitations:

  - Rounds passed while a capture is paused are counted as skipped, not as missed.
  - Argus collects only while it is running and the computer is awake.

<a id="m-cap-duration"></a>
#### Capture duration — `cap.duration`

How long the capture has been running.

| Field | Value |
|---|---|
| Module (category) | Captures |
| UI location | Capture |
| Internal variable / ID | `cap.duration` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner.view (durationMs)` |
| Purpose | Shows over what time the data was collected. |
| Input dataset | History of the capture (capture/history.jsonl) |
| Actual calculation | Time from the first collected round to the last one, or to now while it is running. |
| Formula | `end of the capture, or now while it runs − actual start` |
| Measurement unit | time |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Missing data handling | A failed or missing reading is left out. It is never replaced by zero or by an estimate; it lowers the coverage. |
| Rounding | – |
| Interpretation | – |
| Worked example | Started at 08:00 and ended at 09:00: 60 min. |
| Calculation method | Difference |
| Methodology label | Standard mathematical calculation |
| Data type | Derived (calculated) |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| New or changed | New in Argus 2.7.0. |
| Related metrics | – |

Assumptions:

  - The clock of the computer is right.

Limitations:

  - It contains pauses and gaps. It is not the time in which Argus collected.

### Settings

<a id="m-param-mapboxtoken"></a>
#### Mapbox access token — `param.mapboxToken`

The key that lets Argus ask Mapbox for travel times. You find it in your Mapbox account; it starts with pk. or sk.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Start Capture; Settings |
| Internal variable / ID | `param.mapboxToken` |
| Source file | `app/modules/traveltimes/lib/mapbox.js` |
| Function | `mapbox.checkToken` |
| Purpose | Without a token no travel times can be collected. |
| Input dataset | Setting |
| Actual calculation | Checked with Mapbox before it is saved, then stored encrypted by the operating system. It is sent only to api.mapbox.com and never written to a project, an export or a log. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | none |
| Accepted range | a valid token of your Mapbox account |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | None on the results. Requests are counted and billed on the account of the token. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - Mapbox (online, undated). *Tokens API*, API documentation. https://docs.mapbox.com/api/accounts/tokens/ — verified, accessed 2026-12-24

<a id="m-param-captureinterval"></a>
#### Capture interval — `param.captureInterval`

The time between two rounds. In one round every selected subpath, or the whole traffic map, is collected once.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Start Capture → Times |
| Internal variable / ID | `param.captureInterval` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.normalize (intervalMin)` |
| Purpose | A short interval shows how congestion builds up; a long one needs fewer requests and less disk space. |
| Input dataset | Setting |
| Actual calculation | Not the same as the spacing of single requests inside a round, and not the same as the repetition of sessions on several days. |
| Formula | `value of the setting` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 10 minutes |
| Accepted range | 1 to 1440 minutes |
| Effect of a higher value | Fewer rounds and fewer requests; short peaks can be missed. |
| Effect of a lower value | More rounds, more requests and more disk space; short changes become visible. |
| Effect on the results | More rounds make the averages per time of day more reliable. The interval does not change how a single figure is calculated. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-duration"></a>
#### End of a capture — `param.duration`

When a capture ends by itself: after a time, after a number of rounds, or at a date and time. Without an end it runs until you stop it.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Start Capture → Times |
| Internal variable / ID | `param.duration` |
| Source file | `app/core/lib/capturejob.js` |
| Function | `capturejob.burstLast` |
| Purpose | Decides how much of the day is covered, and how many requests and how much disk space are needed. |
| Input dataset | Setting |
| Actual calculation | The first and the last round both count: 60 minutes every 10 minutes are 7 rounds. A recurring capture has no such setting; it ends with its last date. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 60 minutes |
| Accepted range | 0 minutes (one round) to 365 days, 1 to 5,00,000 rounds, a later date and time, or no end |
| Effect of a higher value | More rounds: more of the day is covered, with more requests and more disk space. |
| Effect of a lower value | Fewer rounds: changes over the day can stay unseen. |
| Effect on the results | More rounds make the averages more reliable. The end does not change how a single figure is calculated. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-ratepermin"></a>
#### Requests per minute — `param.ratePerMin`

How many requests Argus sends to Mapbox per minute at most.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Settings; Start Capture → Summary |
| Internal variable / ID | `param.ratePerMin` |
| Source file | `app/modules/traveltimes/lib/mapbox.js` |
| Function | `mapbox.RateLimiter` |
| Purpose | Mapbox refuses requests above its limit. Argus stays below it. |
| Input dataset | Setting |
| Actual calculation | Request spacing inside a round = 60 ÷ requests per minute, in seconds. All captures share this limit, because Mapbox counts per access token. |
| Formula | `value of the setting` |
| Measurement unit | requests/min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 280 |
| Accepted range | 1 to 300 (the limit Mapbox documents) |
| Effect of a higher value | A round finishes sooner; close to 300 Mapbox may refuse requests when the token is also used elsewhere. |
| Effect of a lower value | A round takes longer; many subpaths may no longer fit into a short interval. |
| Effect on the results | The readings of one round lie closer together or further apart in time. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-param-maxattempts"></a>
#### Attempts per request — `param.maxAttempts`

How often Argus asks again when a request fails.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Settings |
| Internal variable / ID | `param.maxAttempts` |
| Source file | `app/modules/traveltimes/lib/mapbox.js` |
| Function | `mapbox.fetchSubpath` |
| Purpose | A short disturbance of the network does not become a gap in the data. |
| Input dataset | Setting |
| Actual calculation | Repeated are timeouts, lost connections, HTTP 429 and server errors, with a growing pause. An answer such as “no route” is final and is not repeated. |
| Formula | `value of the setting` |
| Measurement unit | attempts |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 3 |
| Accepted range | 1 to 5 |
| Effect of a higher value | Fewer gaps after short disturbances; more requests. |
| Effect of a lower value | Fewer requests; more failed readings. |
| Effect on the results | Coverage. Valid readings are the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-requestlimit"></a>
#### Request limit per capture — `param.requestLimit`

A safety stop: the most requests one capture may send, retries included.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Settings |
| Internal variable / ID | `param.requestLimit` |
| Source file | `app/modules/captures/lib/capturerunner.js` |
| Function | `CaptureRunner (requestLimit)` |
| Purpose | Protects against unexpected costs. |
| Input dataset | Setting |
| Actual calculation | When the limit is reached the capture ends with the status Failed. What was collected stays. |
| Formula | `value of the setting` |
| Measurement unit | requests |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 90,000 |
| Accepted range | 1 to 1,00,00,000 |
| Effect of a higher value | Longer captures become possible, with higher possible costs. |
| Effect of a lower value | The capture stops earlier. |
| Effect on the results | None on the calculation. A capture that stops early has fewer readings. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - Mapbox (online, undated). *Pricing by product*, web page. https://docs.mapbox.com/accounts/guides/pricing/ — verified, accessed 2026-12-24

<a id="m-param-slowpct"></a>
#### Slow from — `param.slowPct`

From which delay a reading counts as slow.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.slowPct` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (slowPct)` |
| Purpose | Defines what “consistently slow” is based on. |
| Input dataset | Setting |
| Actual calculation | A reading is slow when 100 × (travel time − typical time) ÷ typical time is at least this value. |
| Formula | `value of the setting` |
| Measurement unit | % over typical |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 25% |
| Accepted range | 1 to 500% |
| Effect of a higher value | Fewer readings count as slow; only strong delays remain. |
| Effect of a lower value | More readings count as slow, also small delays. |
| Effect on the results | Changes the share of slow readings and the number of consistently slow subpaths. Averages stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-consistentpct"></a>
#### Consistently slow from — `param.consistentPct`

In what part of its readings a subpath must be slow to count as consistently slow.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.consistentPct` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (consistentPct)` |
| Purpose | Separates regular from occasional congestion. |
| Input dataset | Setting |
| Actual calculation | Compared with the share of slow readings of the subpath in the selection. |
| Formula | `value of the setting` |
| Measurement unit | % of the readings |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 50% |
| Accepted range | 1 to 100% |
| Effect of a higher value | Fewer subpaths count. |
| Effect of a lower value | More subpaths count. |
| Effect on the results | Changes only the list of consistently slow subpaths. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-minreadings"></a>
#### Readings needed for a judgement — `param.minReadings`

How many readings a subpath needs before Argus judges it.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.minReadings` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (minReadings)` |
| Purpose | Avoids conclusions from a few chance readings. |
| Input dataset | Setting |
| Actual calculation | Counted are valid readings with a typical time in the selection. Subpaths below the number are shown and marked, but not judged. |
| Formula | `value of the setting` |
| Measurement unit | readings |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 10 |
| Accepted range | 1 to 1,00,000 |
| Effect of a higher value | Safer judgements, fewer subpaths judged. |
| Effect of a lower value | More subpaths judged, on weaker evidence. |
| Effect on the results | Changes which subpaths are judged and which times of day can be named as the worst or best. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-refhours"></a>
#### Low-traffic hours — `param.refHours`

The hours in which you expect little traffic. Their median travel time stands in for a free-flow time.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.refHours` |
| Source file | `app/modules/traveltimes/lib/ttstore.js` |
| Function | `ttstore.lowTraffic` |
| Purpose | Basis of the Travel Time Index and the planning time index. |
| Input dataset | Setting |
| Actual calculation | Readings of every stored day between the two times are used; the range may cross midnight. |
| Formula | `value of the setting` |
| Measurement unit | time of day |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 23:00 to 05:00 |
| Accepted range | any two times of day |
| Effect of a higher value | A longer range has more readings, but may contain more traffic. The reference time rises and the indices fall. |
| Effect of a lower value | A shorter range is quieter, but has fewer readings. |
| Effect on the results | Changes the reference time, the Travel Time Index and the planning time index. Nothing else. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-refmin"></a>
#### Readings needed for the reference — `param.refMin`

How many low-traffic readings a subpath needs before a reference time is given.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.refMin` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (refMin)` |
| Purpose | Avoids indices based on one or two night readings. |
| Input dataset | Setting |
| Actual calculation | Valid readings of the same subpath definition in the low-traffic hours. |
| Formula | `value of the setting` |
| Measurement unit | readings |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 5 |
| Accepted range | 1 to 1,000 |
| Effect of a higher value | Safer reference, fewer subpaths with an index. |
| Effect of a lower value | More subpaths with an index, on weaker evidence. |
| Effect on the results | Decides for which subpaths the two indices are shown. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-p95min"></a>
#### Readings needed for the 95th percentile — `param.p95Min`

How many readings a subpath needs before its 95th percentile is given.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Travel times → Settings |
| Internal variable / ID | `param.p95Min` |
| Source file | `app/modules/traveltimes/lib/ttanalysis.js` |
| Function | `ttanalysis.analyse (p95Min)` |
| Purpose | With fewer readings the value would only describe the longest reading. |
| Input dataset | Setting |
| Actual calculation | With 20 readings the 95th percentile lies between the two longest ones. |
| Formula | `value of the setting` |
| Measurement unit | readings |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 20 |
| Accepted range | 5 to 1,00,000 |
| Effect of a higher value | Safer values for fewer subpaths. |
| Effect of a lower value | Values for more subpaths, on weaker evidence. |
| Effect on the results | Decides for which subpaths the 95th percentile, the buffer index and the planning time index are shown. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-sensitivity"></a>
#### Spot detection sensitivity — `param.sensitivity`

How large a group of slow, heavy or severe pixels must be to count as a congested spot.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Capture → Traffic map settings |
| Internal variable / ID | `param.sensitivity` |
| Source file | `app/core/lib/imaging.js` |
| Function | `imaging.findSpots` |
| Purpose | Adapts the spot list to the purpose of the study. |
| Input dataset | Setting |
| Actual calculation | Blocks of 8 × 8 pixels count when their congested pixels reach a weight (high 3, normal 4, low 6); neighbouring blocks form a spot when together they reach another weight (high 55, normal 90, low 160). Heavier colours weigh more. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | Normal |
| Accepted range | Low, Normal, High |
| Effect of a higher value | High: shorter slow patches become spots as well, and there are more of them. |
| Effect of a lower value | Low: only long queues remain. |
| Effect on the results | Changes the number and extent of spots and what follows from them (hotspots, junction figures). Congested road length, index, wards and links stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-zoom"></a>
#### Capture zoom — `param.zoom`

How detailed the captured traffic map is.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | New project; Capture → Traffic map settings |
| Internal variable / ID | `param.zoom` |
| Source file | `app/core/lib/geo.js` |
| Function | `geo.gridFor` |
| Purpose | Balances detail against download time and disk space. |
| Input dataset | Setting |
| Actual calculation | Zoom level of the web map. One level more doubles the resolution and needs four times the tiles. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 15 |
| Accepted range | 14 to 16 |
| Effect of a higher value | Finer picture and better separation of parallel roads; four times the download per step. |
| Effect of a lower value | Faster and smaller; narrow and parallel roads are harder to tell apart. |
| Effect on the results | Changes which roads can be read and how well colours are assigned. Do not mix zoom levels in one comparison. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-linkmincoverage"></a>
#### Valid link observation — `param.linkMinCoverage`

How much of a link must have traffic colour in a snapshot for the snapshot to count for this link.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.linkMinCoverage` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (linkMinCoverage)` |
| Purpose | Leaves out snapshots in which most of the link was not visible. |
| Input dataset | Setting |
| Actual calculation | Observed length ÷ link length inside the study area. |
| Formula | `value of the setting` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 50% |
| Accepted range | 0 to 100% |
| Effect of a higher value | Fewer, more complete observations. |
| Effect of a lower value | More observations, some based on a small part of the link. |
| Effect on the results | Changes the number of valid observations and with it frequency and ranking of links. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-linkcongshare"></a>
#### Congested link observation — `param.linkCongShare`

How much of the visible link must be slow or worse for the link to count as congested in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.linkCongShare` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (linkCongShare)` |
| Purpose | Defines the frequency of congestion of a link. |
| Input dataset | Setting |
| Actual calculation | Congested length ÷ observed length of the link. |
| Formula | `value of the setting` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 30% |
| Accepted range | 0 to 100% |
| Effect of a higher value | Fewer snapshots count as congested; frequencies fall. |
| Effect of a lower value | Short queues already count; frequencies rise. |
| Effect on the results | Changes congestion frequency, congestion hours and ranking of links. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-minvalidobs"></a>
#### Minimum observations to rank — `param.minValidObs`

How many valid observations a link needs to appear in the ranking.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.minValidObs` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (minValidObs)` |
| Purpose | Avoids top places based on one or two snapshots. |
| Input dataset | Setting |
| Actual calculation | Links below the number are listed without a rank. |
| Formula | `value of the setting` |
| Measurement unit | snapshots |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 3 |
| Accepted range | 1 to 1,000 |
| Effect of a higher value | A more reliable ranking with fewer links. |
| Effect of a lower value | More links ranked, on weaker evidence. |
| Effect on the results | Changes which links are ranked, not their figures. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-wardmincoverage"></a>
#### Valid ward snapshot — `param.wardMinCoverage`

How much of the analysed road length of a ward must have traffic colour in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.wardMinCoverage` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (wardMinCoverage)` |
| Purpose | Leaves out snapshots that show too little of a ward. |
| Input dataset | Setting |
| Actual calculation | Observed length ÷ observable length of the ward. Other ward snapshots are left out and never counted as free flow. |
| Formula | `value of the setting` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 50% |
| Accepted range | 0 to 100% |
| Effect of a higher value | Fewer, more complete ward snapshots. |
| Effect of a lower value | More ward snapshots, some based on a small part of the roads. |
| Effect on the results | Changes the ward index, the congestion frequency and the coverage of wards. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-wardcongshare"></a>
#### Congested ward snapshot — `param.wardCongShare`

From which congested share a ward counts as congested in a snapshot.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.wardCongShare` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (wardCongShare)` |
| Purpose | Defines the congestion frequency of a ward. |
| Input dataset | Setting |
| Actual calculation | Congested length ÷ observed length of the ward. |
| Formula | `value of the setting` |
| Measurement unit | % |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 10% |
| Accepted range | 0 to 100% |
| Effect of a higher value | The congestion frequency of wards falls. |
| Effect of a lower value | It rises. |
| Effect on the results | Changes only the congestion frequency of wards. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-wciweights"></a>
#### Weights of the ward congestion index — `param.wciWeights`

How strongly slow, heavy and severe road length counts in the ward congestion index. Free flow counts zero.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.wciWeights` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (weights)` |
| Purpose | Adapts the index to what matters in the study. |
| Input dataset | Setting |
| Actual calculation | WCI = 100 × Σ weight × length ÷ Σ length over the observed length of valid ward snapshots. |
| Formula | `value of the setting` |
| Measurement unit | 0 to 1 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | slow 0.4, heavy 0.75, severe 1 |
| Accepted range | 0 to 1 each |
| Effect of a higher value | The class counts more; the index rises where it is frequent. |
| Effect of a lower value | The class counts less. |
| Effect on the results | Changes the ward congestion index and the ranking of wards. Indices with different weights cannot be compared. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-roadweights"></a>
#### Weights by road class — `param.roadWeights`

Lets busier road classes count more in the ward congestion index.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Wards and Links → Analysis settings |
| Internal variable / ID | `param.roadWeights` |
| Source file | `app/modules/links/lib/linkanalytics.js` |
| Function | `linkanalytics.analyse (roadWeights)` |
| Purpose | Brings the index closer to what most road users experience. |
| Input dataset | Setting |
| Actual calculation | The length of every link is multiplied by the weight of its class. |
| Formula | `value of the setting` |
| Measurement unit | 0 to 5 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | off; when switched on: highway and arterial 1.5, sub-arterial 1.25, collector 1, local 0.75 |
| Accepted range | 0 to 5 per class |
| Effect of a higher value | The class counts more. |
| Effect of a lower value | The class counts less. |
| Effect on the results | Changes the ward congestion index and the ranking of wards. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-snapradius"></a>
#### Search distance to the road — `param.snapRadius`

How far the start or end of a subpath may lie from a road.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Links → Subpaths → Settings |
| Internal variable / ID | `param.snapRadius` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.settingsOf (snapRadius)` |
| Purpose | Coordinates often lie a few metres beside the road. Within this distance Argus still finds it. |
| Input dataset | Setting |
| Actual calculation | Used when Argus finds the route of a subpath on the OpenStreetMap roads for the traffic-map analysis. Mapbox finds its own route. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 50 m |
| Accepted range | 10 to 200 m |
| Effect of a higher value | Points further away are accepted; a wrong parallel road becomes more likely. |
| Effect of a lower value | Safer assignment; more subpaths without a route. |
| Effect on the results | Changes the route used for the congestion figures of a subpath. Travel times from Mapbox stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-routeprefer"></a>
#### Route choice — `param.routePrefer`

Whether the route of a subpath prefers main roads or takes the shortest way.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Links → Subpaths → Settings |
| Internal variable / ID | `param.routePrefer` |
| Source file | `app/modules/subpaths/lib/subpaths.js` |
| Function | `subpaths.settingsOf (prefer)` |
| Purpose | Keeps routes out of small lanes. |
| Input dataset | Setting |
| Actual calculation | “Prefer main roads” counts residential roads 1.25 times, unclassified roads 1.1 times and service roads twice their length. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | Prefer main roads |
| Accepted range | Prefer main roads, Shortest distance |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | Changes the route used for the congestion figures of a subpath. Travel times from Mapbox stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-provider"></a>
#### Traffic source — `param.provider`

The service whose traffic map is captured.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | New project; Capture → Traffic map settings |
| Internal variable / ID | `param.provider` |
| Source file | `app/core/lib/providers.js` |
| Function | `providers.PROVIDERS` |
| Purpose | Decides whose data the study rests on and which licence applies. |
| Input dataset | Setting |
| Actual calculation | Google draws the traffic into the map picture; TomTom delivers it as a transparent layer over its own map and needs an API key. Both are read with the same colour bands. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | Google Maps traffic layer |
| Accepted range | Google Maps traffic layer, TomTom Traffic Flow |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | Every figure of the traffic map. Each provider colours its roads by its own rules, so do not compare or mix sources in one study. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - Google LLC (online, undated). *Use layers to find places, traffic, terrain, biking & transit (Google Maps Help)*, web page. https://support.google.com/maps/answer/3092439 — verified, accessed 2026-12-18
  - TomTom (online). *Traffic API — Raster Flow Tiles*, Traffic API v4 documentation. https://developer.tomtom.com/traffic-api/documentation/traffic-flow/raster-flow-tiles — verified, accessed 2026-12-18

<a id="m-param-labels"></a>
#### Map labels — `param.labels`

The language of the names on the captured map.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | New project; Capture → Traffic map settings |
| Internal variable / ID | `param.labels` |
| Source file | `app/core/lib/providers.js` |
| Function | `providers.PROVIDERS (labels)` |
| Purpose | Makes the pictures readable for the people who use them. |
| Input dataset | Setting |
| Actual calculation | Sent to Google as the language of the map. The TomTom map has no such choice. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | English |
| Accepted range | English, Marathi, Hindi, Local default |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | No figure is calculated from names. A name can cover a few coloured pixels of a road. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-timezone"></a>
#### Time zone of the project — `param.timezone`

The time zone in which all times of the project are planned and shown.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | New project → Advanced; Project details; Start Capture |
| Internal variable / ID | `param.timezone` |
| Source file | `app/core/lib/schedule.js` |
| Function | `schedule.localParts` |
| Purpose | A study keeps the local time of its place, also on a computer elsewhere. |
| Input dataset | Setting |
| Actual calculation | Planned times are turned into moments with the rules of this zone, summer time included. Stored snapshots and readings are not converted when the zone is changed. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | the time zone of this computer |
| Accepted range | any time zone of the IANA list |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | Decides to which hour and day a snapshot or reading belongs, and with it the profiles by hour and day and the peak hours. Set it before collecting. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-mbcongestion"></a>
#### Congestion along the route — `param.mbCongestion`

Whether Argus also asks Mapbox how congested each piece of the route is.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Settings → Mapbox travel times |
| Internal variable / ID | `param.mbCongestion` |
| Source file | `app/modules/traveltimes/lib/mapbox.js` |
| Function | `mapbox.buildUrl (congestion)` |
| Purpose | Needed for the congested length and the coloured route line. |
| Input dataset | Setting |
| Actual calculation | Adds the annotations distance, congestion and congestion_numeric to the same request, so it costs no further request. Where Mapbox knows no level, it answers “unknown”. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | on |
| Accepted range | on or off |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | When it is off, new readings have no congested length. Travel times, delays and speeds stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | verified |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - Mapbox (online, undated). *Directions API*, API documentation. https://docs.mapbox.com/api/navigation/directions/ — verified, accessed 2026-12-24

<a id="m-param-contextage"></a>
#### Age of the OpenStreetMap data — `param.contextAge`

From which age Argus downloads the roads again when a capture starts.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Settings → Context data |
| Internal variable / ID | `param.contextAge` |
| Source file | `app/modules/roads/lib/contextjobs.js` |
| Function | `contextjobs.check (maxAgeDays)` |
| Purpose | Keeps the road network up to date without needless downloads. |
| Input dataset | Setting |
| Actual calculation | Compared with the date of the stored download. After a new download the snapshots are matched to the new road network in the background. |
| Formula | `value of the setting` |
| Measurement unit | days |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 365 days |
| Accepted range | 7 to 3650 days |
| Effect of a higher value | The road data stay longer; new and changed roads are missing longer. |
| Effect of a lower value | More downloads; the road network can change in the middle of a study. |
| Effect on the results | New road data can change road lengths, links and what is matched to them. Colours and travel times stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | pending |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

Existing references:

  - OpenStreetMap Wiki contributors (online). *Overpass API*, wiki page. https://wiki.openstreetmap.org/wiki/Overpass_API — pending

<a id="m-param-contextradius"></a>
#### Radius of the surroundings — `param.contextRadius`

How far around a place Argus looks for junctions, places, land use and land cover.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Network → spot window; Spatial |
| Internal variable / ID | `param.contextRadius` |
| Source file | `app/modules/roads/lib/context.js` |
| Function | `Context.profile (radius)` |
| Purpose | Fits the surroundings to the question: the stretch itself, or the whole neighbourhood. |
| Input dataset | Setting |
| Actual calculation | The circle is drawn on the map. Junctions are listed up to 100 m beyond it. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 300 m |
| Accepted range | 150, 300, 500, 800 or, on the Spatial screen, 1,000 m |
| Effect of a higher value | More places and junctions are counted, and the shares describe a wider area. |
| Effect of a lower value | Only the immediate neighbourhood counts. |
| Effect on the results | Changes the junctions, places, land use, land cover and context signals shown for the place. The traffic figures stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-exttolerance"></a>
#### Matching distance for external links — `param.extTolerance`

How far an imported line may lie from an Argus link and still count as the same road.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Links → External links → Import |
| Internal variable / ID | `param.extTolerance` |
| Source file | `app/modules/extlinks/lib/extlinks.js` |
| Function | `extlinks.autoMatch (tol)` |
| Purpose | Allows for lines that were drawn a little beside the road. |
| Input dataset | Setting |
| Actual calculation | Used once for a set, when it is imported and matched. To change it, import the file again. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 15 m |
| Accepted range | 5 to 40 m |
| Effect of a higher value | More of the lines match, but parallel roads can be mixed up. |
| Effect of a lower value | Fewer wrong matches, but lines drawn beside the road stay unmatched. |
| Effect on the results | Decides which Argus links belong to an imported line, and with them its congestion frequency and its congested share. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-severityfilter"></a>
#### Congestion severity of an export — `param.severityFilter`

From which colour on a road counts as congested in the exported files.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Export |
| Internal variable / ID | `param.severityFilter` |
| Source file | `app/modules/exports/lib/dataset.js` |
| Function | `dataset.normFilters (minSeverity)` |
| Purpose | Reports only on severe congestion, for example. |
| Input dataset | Setting |
| Actual calculation | Applies to congested lengths, corridors, junctions, spots and stretches. Pixel shares, the congestion index and the ward and link figures always count slow, heavy and severe. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | slow, heavy and severe |
| Accepted range | slow or worse, heavy or worse, severe only |
| Effect of a higher value | Stricter: shorter congested lengths, fewer spots and fewer roads. |
| Effect of a lower value | Every slowdown counts. |
| Effect on the results | Changes only the exported file. With another choice than the default its lengths differ from those on the screens. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valdt"></a>
#### Largest time difference — `param.valDt`

How far apart in time a reference observation and a snapshot may lie to be compared.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valDt` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.compareRef (maxDtMin)` |
| Purpose | Compares only what belongs to the same traffic. |
| Input dataset | Setting |
| Actual calculation | The nearest snapshot within this time is used. Without one the comparison is “Not Verifiable”. |
| Formula | `value of the setting` |
| Measurement unit | min |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 10 minutes |
| Accepted range | 1 to 120 minutes |
| Effect of a higher value | More observations find a snapshot, but the traffic can have changed in between. |
| Effect of a lower value | Fewer comparisons, closer in time. |
| Effect on the results | Changes which observations are compared, and with them the agreement, kappa and F1. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valpointtol"></a>
#### Distance tolerance for points — `param.valPointTol`

How far a reference point may lie from a road.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valPointTol` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.nearestLink (pointTolM)` |
| Purpose | Allows for inaccurate GPS positions. |
| Input dataset | Setting |
| Actual calculation | The nearest road link within this distance is used, in the driving direction when the point has one. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 25 m |
| Accepted range | 5 to 100 m |
| Effect of a higher value | More points find a road; a wrong neighbouring road becomes more likely. |
| Effect of a lower value | Safer assignment; more points without a road. |
| Effect on the results | Changes which observations are compared, and with them the agreement, kappa and F1. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-vallinetol"></a>
#### Corridor for lines — `param.valLineTol`

How far a reference line may lie from the road it describes.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valLineTol` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.compareRef (lineTolM)` |
| Purpose | Allows for lines that were drawn less exactly. |
| Input dataset | Setting |
| Actual calculation | The line is compared every 5 m with the road links; links outside this distance do not count. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 15 m |
| Accepted range | 5 to 60 m |
| Effect of a higher value | More lines find a road; a parallel road becomes more likely. |
| Effect of a lower value | Safer assignment; more lines without a road. |
| Effect on the results | Changes which observations are compared, and with them the agreement, kappa and F1. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valradius"></a>
#### Stretch read around a point — `param.valRadius`

How much road before and after a reference point is read from the snapshot.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valRadius` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.compareRef (radiusM)` |
| Purpose | One 20 m piece alone would be a chance result. |
| Input dataset | Setting |
| Actual calculation | The class with the longest observed length on this stretch is the class of Argus; the worse one when two are equally long. |
| Formula | `value of the setting` |
| Measurement unit | ± m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 30 m |
| Accepted range | 10 to 200 m |
| Effect of a higher value | The class describes a longer stretch; a short queue at the point loses weight. |
| Effect of a lower value | The class describes the place itself, based on fewer pieces of road. |
| Effect on the results | Changes the class Argus is compared with, and so the agreement. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valminobsshare"></a>
#### Minimum observed share — `param.valMinObsShare`

How much of that stretch must show a traffic colour.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valMinObsShare` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.compareRef (minObsShare)` |
| Purpose | Leaves out comparisons that rest on a few metres of colour. |
| Input dataset | Setting |
| Actual calculation | Observed length ÷ length of the stretch. Below the limit the comparison is “Not Verifiable”, never “free”. |
| Formula | `value of the setting` |
| Measurement unit | 0 to 1 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 0.25 |
| Accepted range | 0.05 to 1 |
| Effect of a higher value | Fewer, better observed comparisons. |
| Effect of a lower value | More comparisons, some based on very little colour. |
| Effect on the results | Changes which observations are compared, and with them the agreement, kappa and F1. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valminsample"></a>
#### Minimum comparisons — `param.valMinSample`

How many comparisons are needed before Argus gives a verdict.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valMinSample` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.verdict (minSample)` |
| Purpose | Avoids a verdict from a few chance results. |
| Input dataset | Setting |
| Actual calculation | With fewer the verdict is “insufficient sample”, never “pass”. |
| Formula | `value of the setting` |
| Measurement unit | comparisons |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 30 |
| Accepted range | 5 to 5,000 |
| Effect of a higher value | A verdict needs more evidence. |
| Effect of a lower value | A verdict comes sooner, on weaker evidence. |
| Effect on the results | Changes only the verdict. The agreement and the other figures stay the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valminagreement"></a>
#### Required class agreement — `param.valMinAgreement`

From which agreement the result counts as passed.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valMinAgreement` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.verdict (minAgreement)` |
| Purpose | States the criterion of the study in advance. |
| Input dataset | Setting |
| Actual calculation | Compared with the class agreement when there are enough comparisons. |
| Formula | `value of the setting` |
| Measurement unit | 0 to 1 |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 0.8 (80%) |
| Accepted range | 0.3 to 1 |
| Effect of a higher value | Harder to pass. |
| Effect of a lower value | Easier to pass. |
| Effect on the results | Changes only the verdict. The agreement itself stays the same. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valthin"></a>
#### Thin stratum below — `param.valThin`

Groups with fewer comparisons are marked as thin.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valThin` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.metrics (minPerStratum)` |
| Purpose | Warns before one or two comparisons are read as the result of a ward or road class. |
| Input dataset | Setting |
| Actual calculation | Applied to wards, road classes, directions, periods, classes and road spacing. |
| Formula | `value of the setting` |
| Measurement unit | comparisons |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 3 |
| Accepted range | 1 to 100 |
| Effect of a higher value | More groups are marked. |
| Effect of a lower value | Fewer groups are marked. |
| Effect on the results | Marks groups only. No figure changes. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valsample"></a>
#### Sample size — `param.valSample`

How many road stretches are drawn for the review by a person.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valSample` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.drawSample (size)` |
| Purpose | More stretches make the result more certain, but take more time to review. |
| Input dataset | Setting |
| Actual calculation | Drawn by chance in turn from groups of road class, peak or off-peak, and class of Argus, so that rare groups are present. |
| Formula | `value of the setting` |
| Measurement unit | road stretches |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 60 |
| Accepted range | 10 to 400 |
| Effect of a higher value | A more certain result and more work. |
| Effect of a lower value | Less work; the result is less certain. |
| Effect on the results | Counts for the next sample. A sample that exists stays as it is. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valwindow"></a>
#### Stretch length — `param.valWindow`

How long the road stretches of the sample are.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valWindow` |
| Source file | `app/core/lib/analytics-worker.js` |
| Function | `analytics-worker valSample (windowM)` |
| Purpose | Long enough to be recognised, short enough to have one class. |
| Input dataset | Setting |
| Actual calculation | Each stretch is cut from one road link and shown on the original picture. A shorter link is taken as a whole. |
| Formula | `value of the setting` |
| Measurement unit | m |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 200 m |
| Accepted range | 60 to 1000 m |
| Effect of a higher value | Easier to find on the picture, but more often with several classes. |
| Effect of a lower value | More often a single class, but harder to judge. |
| Effect on the results | Counts for the next sample. A sample that exists stays as it is. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valratio"></a>
#### Speed ratio class limits — `param.valRatio`

How a measured speed becomes one of the four congestion classes.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Import reference data |
| Internal variable / ID | `param.valRatio` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.classify (thresholds)` |
| Purpose | Makes measured speeds comparable with the colour classes of the map. |
| Input dataset | Setting |
| Actual calculation | Speed ratio = measured speed ÷ free-flow speed. At or above the first limit the class is free, then slow, then heavy; below the last limit it is severe. The limits are kept with the imported data set. |
| Formula | `value of the setting` |
| Measurement unit | – |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 0.75, 0.50 and 0.25 |
| Accepted range | 0.05 to 1.2, each lower than the one before |
| Effect of a higher value | More of the measured speeds count as congested. |
| Effect of a lower value | Fewer of the measured speeds count as congested. |
| Effect on the results | Changes the class of the reference values, and with it the agreement and the verdict of this data set. The providers do not publish the limits of their colours, so agreement near a limit is uncertain. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

<a id="m-param-valpeaks"></a>
#### Peak periods — `param.valPeaks`

Which times of day count as peak in the validation.

| Field | Value |
|---|---|
| Module (category) | Settings |
| UI location | Validation → Settings |
| Internal variable / ID | `param.valPeaks` |
| Source file | `app/modules/validation/lib/validation.js` |
| Function | `validation.parsePeaks / periodOf` |
| Purpose | Shows whether Argus reads the map equally well in both. |
| Input dataset | Setting |
| Actual calculation | A time belongs to a period from its start up to, but not including, its end. All other times are off-peak. |
| Formula | `value of the setting` |
| Measurement unit | local time |
| Numerator | – |
| Denominator | – |
| Aggregation method | – |
| Spatial calculation | – |
| Temporal calculation | – |
| Thresholds / classification | – |
| Default | 08:00 to 11:00 and 17:00 to 20:00 |
| Accepted range | one or more periods, each within one day |
| Effect of a higher value | – |
| Effect of a lower value | – |
| Effect on the results | Changes the groups “peak” and “off-peak” and the choice of the next sample. Peak hours on the other screens do not depend on it. |
| Missing data handling | – |
| Rounding | – |
| Interpretation | – |
| Worked example | – |
| Calculation method | Setting |
| Methodology label | Setting of the project or of Argus |
| Data type | Setting |
| Confidence | high |
| Reference status | none (Argus method or standard arithmetic) |
| Verified against the code | 2026-12-24 |
| Methodology version | AM-2026.13 |
| Related metrics | – |

