# Replicity Argus — 01 System Audit (V3 programme, ARG-001)

Audit date: 18/12/2026. Audited copy: `Replicity Argus_v2.4` (application version `0.2.0` in `app/package.json`,
project schema v3). This audit was made by reading the source, running the existing test suites and inspecting
one real project read-only (`~/Documents/Replicity Argus/Projects/lucknow`). Nothing in a real project was
modified.

## 1. Baseline before any V3 change

| Check | Result |
|---|---|
| Unit tests (`npm run test:unit`, Node 22.24) | **79 / 79 pass** (6.8 s) |
| Integration tests (`npm run test:integration`, Electron 33.4.11, Ubuntu 24.04.5) | **15 / 15 pass** |
| Source baseline | `.baseline/argus-v2.4-source-before-v3-20261218.tar.gz` (source only, no `node_modules`, no Windows build) |
| Git | The enclosing repository is the user's home directory; this project is untracked there. No commit or push is made. |
| Sibling copy | `../Replicity Argus_v2.5` is the independently developed (Codex) copy. It was not read or modified. |
| TomTom reference screenshots | The folder `tomtom Screenshots/` is **empty**. The wizard was designed from the written description in the brief (stepper, two panels, calendar), not from the images. *Since then the folder has three pictures of the step "Dates"; Start Capture in 2.7.0 follows them.* |

## 2. Architecture

| Layer | Technology | Where |
|---|---|---|
| Desktop shell | Electron 33 (Chromium + Node 20 runtime), single instance, tray | `app/main.js` |
| IPC | `ipcMain.handle(channel)` wrapped as `{ ok, data }` / `{ ok:false, error }`; renderer API `window.argus` | `app/main.js` (`handle()`), `app/preload.js` |
| Renderer | Plain ES2020 modules on a global namespace `A` (no framework, no bundler); DOM built with `A.el()` (text nodes only, never `innerHTML` for data) | `app/js/*.js`, `app/index.html` |
| Maps | Leaflet 1.9 with OpenStreetMap raster tiles (CSP allows only `tile.openstreetmap.org`) | `app/modules/spatial/ui/mapview.js`, `aoieditor.js`, `newproject.js` |
| Shared geometry | UMD modules loaded in both processes: `ArgusAoi` (geodesic area, validation, rasterisation), `ArgusCoords` (coordinate parsing) | `app/core/lib/aoi.js`, `app/core/lib/coords.js` |
| Back end | Node modules in the main process | `app/src/*.js` |
| Heavy analytics | `worker_threads` worker with a 1.5 GB heap cap | `app/core/lib/analytics-worker.js`, `app/core/lib/analytics.js` |
| Storage | One folder per project, JSON + PNG/JPEG + gzip binary; no database | `app/core/lib/projects.js` |
| Charts | Own SVG chart helpers (no chart library) | `app/core/lib/charts.js`, `app/modules/dashboard/lib/dashcharts.js` |
| Reports | HTML → PDF with `webContents.printToPDF`; XLSX writer of its own; ZIP64 writer/reader of its own | `app/src/export/*`, `app/core/lib/xlsx.js`, `app/core/lib/zip.js` |
| Video | System or bundled ffmpeg | `app/main.js` (`video:*`) |
| Tests | `node:test` unit tests; Electron integration harness; e2e UI driver with real input events | `test/unit`, `test/integration/main.js`, `test/e2e/run-e2e.js`, `app/core/main/driver.js` |

There is **no database**. "Database schema" in this project means the project folder layout and the JSON
schemas below; "migrations" are the versioned, additive changes to `project.json` (`schemaVersion`) with a
backup of the original file (`projects.backupBeforeMigration`).

## 3. Project storage (schema v3, as found)

```
<projects root>/<id>/
  project.json            id, name, city, created, updated, provider, zoom, labels, timezone, schemaVersion,
                          schedule {intervalMin, start, end, fromDate, toDate, enabled}, detection {sensitivity},
                          studyArea {kind, geometry (GeoJSON), source, name, mask, updated}, bbox (derived)
  capture.log             human-readable log, one line per event
  base/                   normal (no-traffic) mosaic for the capture grid + meta.json
  frames/<YYYY-MM-DD>/<HHMM>/
      traffic.png         ORIGINAL capture (never rewritten; overlay.png for overlay providers)
      frame.json          stats, spots, linkSummary, links[] (ways with ≥ 40 m congested), grid, timings
      mask.png            class per 2×2 px (0 none, 1 free, 2 slow, 3 heavy, 4 severe)
      obs.bin             gzip: 20 m chainage bins of every observed OSM way + spot list
      preview.jpg, marked.jpg  derived images
  context/                network.json (OSM roads, junctions, land use, POIs), landcover.bin/json, fetch-state.json
  wards/                  wards.geojson + meta.json (+ history/)
  links/                  links.json.gz cache, link-registry.json, corrections.json, external/
  qa.json, qa/            snapshot review flags, audit trail, check results
  validation/             reference sets, reviews, summary.json
  backups/                project.json copies taken before a schema migration
  cache/                  thumbnails, hub thumbnail
```

Frame keys are the **local date and HH:MM of the scheduled slot on the capturing computer** (`capture.slotLabel`).
`takenAt` (UTC ISO) records the actual time. Dates are ISO in storage and shown as DD/MM/YYYY.

## 4. Processing pipeline (traced in code)

| # | Stage | Function | Notes |
|---|---|---|---|
| 1 | Capture grid | `geo.gridFor(bbox, zoom)` | Web Mercator tiles covering the study-area bounding box |
| 2 | Base map | `capture.ensureBase` | Normal (no traffic) tiles once per grid; cached in `base/` |
| 3 | Traffic tiles | `capture.fetchGrid` → `fetchBuf` | 8 parallel downloads, 3 tries each, 20 s time-out; > 25 % missing tiles fails the capture |
| 4 | Stitching | `imaging.stitch` | Missing tile = neutral grey (never read as traffic) |
| 5 | Colour classification | `imaging.classify` → `classOf` (HSV bands) | Only pixels that differ from the base map (sum of RGB differences ≥ 30) are classified; overlay providers use alpha ≥ 110 |
| 6 | Clean-up | `removeIcons` (filled blobs), `removeSmallComponents` (< 14 px extent) | Removes incident icons and label fragments |
| 7 | Study-area mask | `aoi.maskOutside` with `aoi.rasterSpans` (non-zero winding) | Pixels outside the boundary are excluded from all statistics |
| 8 | Pixel statistics | `imaging.stats` | trafficPx, freePx, slowPx, heavyPx, severePx, **ci**, **slowShare** |
| 9 | Congested spots | `imaging.findSpots` with `capture.SENS[sensitivity]` | 8 px blocks, weights slow 1 / heavy 2 / severe 3, dilation 3, components ≥ min weight |
| 10 | Atomic write | `projects.commitDir` | `<HHMM>.partial` → rename |
| 11 | Road matching | `context.Context.matchFrame` | Each coloured mask pixel snaps to the nearest OSM way within 22 m (rank bonus 1.2 m per class step); worst class per 20 m chainage bin |
| 12 | Road-length figures | same | congKm (bins ≥ slow), heavyKm (≥ heavy), coveredKm (any colour); `links[]` with ≥ 40 m congested; congested stretches |
| 13 | Observations | `context.writeObs` → `obs.bin` | Every observed bin of every way; feeds wards and links |
| 14 | Link network | `links.ensure` | Ways split at shared OSM nodes, degree-2 chains merged, stable IDs |
| 15 | Ward / link metrics | `linkanalytics.analyse` (worker) | Coverage rules, frequency, WCI, ranking |
| 16 | Corridors, junctions, hotspots, temporal tables | `export/dataset.build`, `analysis.hotspots` | One dataset for every export |
| 17 | Dashboard | `dashboard.build` (worker) | Key figures with data type tags |
| 18 | Reports | `export/report.js`, `xlsx-report.js`, … | HTML/PDF/XLSX/CSV/GeoJSON/KML |

## 5. Feature inventory against the V3 brief

| Area | As found | Gap for V3 |
|---|---|---|
| Start-up | Project screen (`modules/home/ui/home.js`); nothing opens automatically (fixed in session 2) | No status categories (scheduled/running/completed/draft/archived), no Getting Started, no expected captures / next collection / size, no duplicate, archive or export from the card |
| New project | One modal (`modules/home/ui/newproject.js`): name, search + draw, or import KML/KMZ/GeoJSON; time zone | No guided steps, no dates/times/settings/summary, no drag-and-drop, no WKT / CSV / Shapefile import, no redo, no separate navigation and drawing modes, no live perimeter / tiles / storage |
| Scheduling | `project.schedule` = one daily window, every day between two dates; one project captures at a time; clock-aligned slots (`capture.nextSlot`) | No weekdays, excluded dates, named date ranges, multiple windows, per-window interval, overnight windows, templates, project states, pause/resume/skip, capture history with scheduled vs actual time |
| Scheduler reliability | Atomic frames, partial recovery, one retry for transient failures, missed slots logged on resume, single-instance lock, tray capture, `powerSaveBlocker('prevent-app-suspension')` | **Late-firing timers capture under the scheduled label** (see bug B1); missed slots are only logged, not recorded per slot; no per-slot status |
| Analysis screens | Dashboard, Network, Spatial, Hotspots, Wards, Links, Capture, Snapshots, Validation | No page guidance, no per-metric explanation or calculation explorer, no automatic interpretation, no Data Quality screen, no Methodology & References screen, no Help Centre |
| Explainability | One-line `def` per dashboard key figure (tooltip); methodology Markdown in `docs/` | No registry: definitions are spread across `dashboard.js`, `linkviews.js`, `report.js`, `docs/*.md` |
| Documentation | `docs/methodology-*.md` (dashboard, links and wards, validation); in-app manual (`modules/manual/ui/manual.js`) | No beginner manual, quick start, calculation manual, developer manual, reference register; no DOCX/PDF |

## 6. Bugs and risks found

| ID | Severity | Finding | Evidence | V3 action |
|---|---|---|---|---|
| B1 | High | A timer that fires late (computer asleep, process suspended) still captures **under the scheduled slot's label**. A capture taken at 15:40 after sleep would be stored as the 14:05 slot. `takenAt` keeps the real time, but analyses use the label. | `capture.Scheduler.arm` → `setTimeout(fire(this.next))`; `fire` passes the old `slot` to `captureFrame`; Node timers use the monotonic clock, which stops during system suspend on Linux | New plan engine refuses captures more than a tolerance after their slot and records the slot as missed; the legacy scheduler gets the same guard (logged) |
| B2 | Medium | `expectedPerDay` in `dataset.build` and `capture:estimate` align the first slot to a multiple of the interval from midnight (`ceil(start/I)×I`), the brief's formula aligns to the window start. Equal when the start is a multiple of the interval (all presets), different otherwise (e.g. 08:02 every 5 min). | `dataset.js` line ~316, `main.js` `capture:estimate` | Legacy schedules keep their behaviour (no silent change). The new plan engine aligns to the window start, as specified, and documents it |
| B3 | Medium | "Detection sensitivity" is presented as general detection strictness, but it changes **only** congested-spot thresholds (`minBlockWeight`, `minSpotWeight`). Pixel classes, CI, slow share and all road-length figures do not depend on it. | `capture.SENS`, `imaging.findSpots` | Explanations corrected in the wizard, registry and manuals |
| B4 | Medium | Only one project can be captured at a time; starting another stops the first | `main.js` `startCapture` / `stopCapture` | Plan runner schedules several projects; captures are serialised through one queue and each keeps its scheduled and actual times |
| B5 | Low | Interval calculation for km·h uses the **median** gap between consecutive same-day snapshots (`analysis.intervalMin`); with mixed intervals (two windows at 5 and 15 min) every snapshot is weighted by the median | `analysis.intervalMin`, `dataset.build`, `linkanalytics` (`congHours`) | Documented as a limitation in the registry and manuals; not changed (would change existing results) |
| B6 | Low | `analysis.days()` falls back to CI when congested km are missing and mixes the two in `peak.v` | `analysis.days` | Documented; not changed |
| B7 | Info | The `google` provider downloads Google Maps traffic tiles directly. Whether this is allowed depends on the user's agreement with Google. | `providers.js` | Kept (existing behaviour, user's projects depend on it). The wizard shows the source's permission note and asks the user to confirm the permission basis before scheduling |
| B8 | Info | `package.json` scripts reference `scripts/make-icons.js` and `scripts/prepare-ffmpeg.js`, which do not exist | `package.json` | Recorded in KNOWN_LIMITATIONS |

## 7. Performance notes (from the code and the earlier measurements in DEVELOPMENT_PROGRESS.md)

- Per capture: 209 tiles (Lucknow, zoom 16) took 9.7–22.9 s in the real log; 8 parallel requests.
- Classification is single-pass over the mosaic (12–14 Mpx for Lucknow) in the main process; memory is
  bounded (class array 1 byte/px).
- Matching uses a 60 m grid index of road segments; analytics for 720 snapshots ≈ 0.6 s in the worker.
- Dashboard payload ≈ 0.3–2 s; recomputed per selection (no result cache). The V3 explainers reuse the same
  functions rather than recomputing in the renderer.
- On-disk size per snapshot: Lucknow 13:00 frame folder = 9.0 MB (traffic.png 7.98 MB) for 209 tiles, i.e.
  0.043 MB/tile; the existing estimate `capture.mbPerFrame = tiles × 0.045 MB` is consistent with it.

## 8. Platform dependencies

| Dependency | Windows | Linux | Notes |
|---|---|---|---|
| Electron 33 | yes | yes (AppImage/deb) | `--no-sandbox` fallback on Ubuntu 23.10+ AppArmor policy (dev runs) |
| Key storage | DPAPI via `safeStorage` | Secret Service / KWallet; obfuscation fallback with warning | `core/lib/secrets.js` |
| ffmpeg | bundled `resources/bin/ffmpeg.exe` or PATH | PATH | video only |
| Trash | `shell.trashItem` | same | fallback `.deleted/` |
| Paths | `path.join` everywhere; projects root from `platform.defaultProjectsRoot()` | same | no hard-coded separators found in `src/` |
| Power | `powerSaveBlocker('prevent-app-suspension')` | same | does not prevent lid-close or manual sleep |

## 9. Real project inspected (read-only)

`lucknow` (schema v3, provider `google`, zoom 16, rectangle 54.144 km² drawn on 18/12/2026, 16 snapshots on
17–18/12/2026, OSM context fetched 18/12/2026). The 13:00 snapshot of 18/12/2026 holds exactly the values quoted
in the brief (traffic px 270 558, free 235 615, slow 26 455, heavy 3 794, severe 4 694, CI 0.178, slow share
0.1292, congested 30.96 km, heavy/severe 10.18 km, coloured road length 157 km). They are reproduced from the
code in `docs/02_CALCULATION_INVENTORY.md` §2 and by `test/unit/explain/v3-explain.test.js`.
