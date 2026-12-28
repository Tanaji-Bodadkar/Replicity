# Replicity Argus — development progress (v0.3 programme)

Resume point for interrupted sessions. Update after every phase.

## Safety notes
- This folder is **not under its own git repository** (the enclosing repo is the user's home directory and the
  project is untracked). Source backups taken before any change:
  - `../Replicity Argus_v2.backup-20261216-1848.tar.gz` (session 1; excludes node_modules and the Windows build)
  - session 2 baseline copy (same exclusions): a temporary folder that no longer exists
- Real user projects live in `~/Documents/Replicity Argus/Projects` (6 projects, schema v2). **Never test against
  them**: tests use temporary folders; manual checks use copies. Migrations back up `project.json` first and never
  delete snapshots.
- Node is installed through nvm: `export PATH=$HOME/.nvm/versions/node/v22.24.0/bin:$PATH`.
- Do not commit, push, reset or discard anything without the user's permission.

## Phase 1 — audit (done, session 1; re-verified session 2)

### Architecture (as found)
- Electron 33 app in `app/`. Main process `main.js` (IPC `handle(ch, fn)` → `{ok,data}`), preload exposes `window.argus`.
- Renderer: plain JS modules on a global `A` namespace (`core/ui/ui.js` helpers, `core/ui/app.js` shell/state/bus), Leaflet maps.
- Back end `app/src/`: `projects.js` (folder store), `capture.js` (scheduler, tiles, analysis), `context.js`
  (map-matching congested pixels to OSM roads in 20 m chainage bins), `analysis.js`, `export/dataset.js`
  (one filtered dataset for every export), `export/*` writers (CSV, XLSX, GeoJSON, ZIP), `osm.js` (Overpass),
  `landcover.js` (ESA WorldCover COG range reads), `boundary-import.js` (GeoJSON/KML/KMZ).
- Per-snapshot data: `frames/<date>/<HHMM>/frame.json` with `links[]` (per OSM way: congM/heavyM/severeM/coveredM
  and congested `stretches` by chainage). `traffic.png` is the original capture; `preview.jpg`, `marked.jpg` and
  `mask.png` (class per 2×2 px: 0 none, 1 free, 2 slow, 3 heavy, 4 severe) are derived.

### Baseline tests (session 2, before any session-2 change)
- Unit: 27/27 pass (2.4 s). Integration (Electron 33.4.11, Ubuntu 24.04): 10/10 pass. ffmpeg 6.1.1 (libx264).
- Offline TTS available: `espeak` 1.48 (English and Hindi voices, writes WAV); fonts: Noto Sans Devanagari.
- `--lang=en-GB` makes Chromium's native date/time inputs show DD/MM/YYYY and 24-hour time (verified by screenshot).

### Bugs / gaps found
1. Start-up auto-opens the last project (or the first one); changing the projects folder also auto-opens one.
2. Multi-polygon boundary import shows a picker with only the first polygon ticked; choosing several merges them
   into one MultiPolygon and **loses names and attributes** — wards are not kept as features (e.g. `dewas-2` has 45
   anonymous parts). KML `ExtendedData` is never read.
3. OSM / land cover must be fetched manually; no retry/back-off, no cancellation, no duplicate-request guard.
4. Export controls duplicated on six surfaces (top bar, Capture header, AOI toolbar, Spatial header, Hotspots
   header ×2, Network "Export video").
5. Place search sits on top of the map in Capture and Spatial (two copies).
6. Dates shown as "16 Dec 2026"; `<input type=date>` follows the OS locale (often MM/DD/YYYY).
7. `mapsearch.js` tooltip relies on `A.esc`, defined only after the Spatial view initialises.
8. Snapshot QA does not exist (no way to inspect, exclude or delete a bad capture).
9. Projects can only live in one root folder (protocol handler and `P.dir` assume it).
10. `package.json` scripts reference `scripts/make-icons.js` and `scripts/prepare-ffmpeg.js`, which do not exist.
11. `frame.links` keeps only ways with ≥ 40 m congested: observed-but-free-flowing coverage per road is lost, so
    ward/link coverage and "unobserved ≠ uncongested" cannot be computed from it.
12. `aoi.rasterSpans` fills multipolygons with the even-odd rule: overlapping parts are cut out of the analysis mask,
    while `aoi.contains` treats them as a union.
13. `network.json` drops OSM node IDs (fetched but deleted), so links cannot be split at true shared nodes.
14. ZIP writer has no ZIP64 (4 GiB / 65 535 entries): too small for complete project archives with imagery.
15. The default `google` provider downloads Google Maps traffic tiles directly ("research use"). Kept as existing
    behaviour, but nothing new extends it (no automated Google validation) and exports state the source terms.

### Session 1 work found uncommitted in the tree (verified by diff against the 18:48 backup)
- `projects.js`: schema v3, external project folders (`setExternal`), `summaries()` for a home screen, `rename()`,
  backup of `project.json` before the first v3 save, `qa.json` snapshot flags (`setQa`, `analysisFrames`),
  `deleteFrame()`, `project.timezone`.
- `analysis.js`, `export/dataset.js`: use `P.analysisFrames` (excluded snapshots left out of analytics).
- `boundary-import.js`: KML `ExtendedData`/`SimpleData` attributes, ward numbers, skipped-feature report, bbox.
- All 27 unit and 10 integration tests pass with these edits.

## Implementation plan (session 2)
| Phase | Scope | Status |
|---|---|---|
| 1 | Audit, baseline tests | done |
| 2 | Project hub at start-up (search/filter/sort, recent, thumbnails, rename, delete→trash, other folders, import), return-to-hub, redesigned New Project (search + draw or import boundary, all wards, preview map, timezone) | **done** (16/12/2026) |
| 3 | Context job manager (auto OSM + land cover on create/confirm/modify/capture start; queue, dedupe, retry/back-off, Retry-After, cancel, cache validity, progress); ward store (all features, attributes, dissolve) | **done** (16/12/2026) |
| 4 | Link network (split at shared OSM nodes, merge degree-2 chains, stable IDs + registry/crosswalk), per-frame observations (all bins, ambiguity), analytics engine in a worker (ward + link metrics, congestion index), Wards and Links screens | **done** (17/12/2026) |
| 5 | Dashboard + PDF / HTML / XLSX reports (filtered) | **done** (17/12/2026) |
| 6 | Snapshot gallery + capture QA; Validation module (reference import, matching, metrics, review, audit) | **done** (17/12/2026) |
| 7 | Unified Import/Export menu, header search, collapsible/resizable panels, DD/MM/YYYY + 24 h everywhere, UI audit fixes (ZIP64 archives and `--lang=en-GB` already done in phase 2) | pending |
| 8 | MP4 analytical video (scenes, narration EN/HI with espeak/SAPI/say, subtitles, preview, cancel) | pending |
| 9 | Performance measurements + optimisation, regression tests, docs (README, manual, CHANGELOG, methodology) | pending |

## Architectural decisions
1. **No new heavy dependencies.** Charts are small SVG/canvas helpers; PDF uses Electron `printToPDF`; MP4 uses the
   existing ffmpeg pipeline; TTS uses OS engines (espeak on Linux, SAPI via PowerShell on Windows, `say` on macOS).
2. **Analytics unit = 20 m chainage bin of an OSM way** (already used by matching). Every bin is apportioned exactly
   to links (by chainage) and to wards (by exact line/polygon clipping), so nothing is double counted.
3. **Observations stored separately** from `frame.json` (`obs.json.gz` per snapshot: every observed bin with class
   and an ambiguity flag, plus unmatched congested pixels). Unobserved bins are never treated as free flow.
4. **Links**: split ways at OSM nodes shared with other ways (true topology: no false junctions at grade-separated
   crossings); merge degree-2 chains with identical attributes. Two-way undivided roads are one link with
   `direction: both` and observation direction `unresolved`; one-way ways and dual carriageways are directional.
   Stable IDs (`LK000001`) kept in `context/link-registry.json` with network versions and an explicit crosswalk.
5. **Wards** are stored as features in `wards/wards.geojson` (+ `meta.json`); the study area is their dissolved
   union (shared-edge cancellation, falling back to the parts). Older ward sets are moved to `wards/history/`.
6. **Data authorisation** is explicit: each project records the permission basis for its traffic source; client
   exports (PDF/HTML/MP4) leave out raw provider imagery unless redistribution is declared permitted, and always
   state source, terms and data type (observed / derived / estimated).
7. **Dates**: stored and exchanged as ISO 8601 (`YYYY-MM-DD`, `HH:MM`, UTC instants); displayed as DD/MM/YYYY and
   24-hour time; Chromium runs with `--lang=en-GB` so native date/time inputs follow the same format.

## Phase 2 — project hub, project management, new-project workflow (done)

### What was built
- **Project screen at start-up** (`modules/home/ui/home.js`): branding, New project / Open project folder / Import project archive,
  Recently opened (from `settings.recentProjects`), search (name, city, id, folder; debounced), filters (All,
  Capturing, With snapshots, No snapshots, Other folders), sort (last modified, last opened, name, newest, most
  snapshots), cards with snapshot thumbnail (cached 420 px JPEG in `cache/hub-thumb.jpg`, loaded lazily with an
  IntersectionObserver) or the study-area outline, snapshot count and date range, area, wards, created / modified
  (DD/MM/YYYY, 24 h), Capturing / Scheduled / Other folder / Open badges, card menu (Open, Rename, Show in folder,
  Remove from list for other folders, Delete). Missing folders show "Folder not found" with Locate / Remove.
  No project opens until one is chosen (boot no longer auto-opens `lastProject`). Scheduled capture still resumes
  in the background at start-up as before.
- **Return to projects without restarting**: Home button in the top bar, "All projects…" in the project menu,
  Ctrl+Shift+H; "Back to <project>" button and Esc on the project screen.
- **Project management IPC** (`main.js`): `projects:summaries` (folder-name counting, no frame parsing),
  `projects:thumb`, `projects:opened`, `projects:rename` (id/folder unchanged), `projects:delete` (system trash via
  `shell.trashItem`; fallback `<root>/.deleted/<id>-<stamp>`; refused while that project is capturing),
  `projects:addFolder` (a project folder, or a folder of projects, registered in `settings.externalProjects`),
  `projects:forget`, `projects:importArchive` (`core/lib/projectio.js`).
- **Protocol fix**: `argus://app/data/<id>/…` now resolves through `P.dir(id)` (projects in other folders work) with
  a strict id check; path-traversal check kept.
- **New project dialog** (`modules/home/ui/newproject.js`, replaces the old dialog in `captureview.js`; the "Or pick a
  study-area preset…" list is removed): name; "Search and draw" (geocoder search on Enter, place extent / 6 km /
  12 km box, rectangle / polygon drawing with the existing AoiEditor on a preview map) or "Import boundary file"
  (KML, KMZ, GeoJSON or an Argus project.json → its wards or study area); every valid polygon is selected,
  invalid ones are listed and left out, non-polygon features are counted; optional "Choose features" list with
  filter; click a ward on the map to toggle it; time zone under Advanced. One click creates the project with a
  confirmed study area (no second confirmation); with ≥ 2 polygons the wards are saved and the study area is their
  dissolved union. The dialog does not close on a stray click outside it (`modal({ sticky })`).
- **Capture screen import** now imports all polygons as wards through the same review (`A.wardReview`) and saves
  them with `wards:save` (study area = union) in one step; a single polygon behaves as before.
- **Geometry** (`core/lib/geomops.js`): `dissolve()` (shared-edge cancellation, left-turn stitching at pinch vertices,
  hole assignment, validation + area check, fallback to separate parts) and `PolygonIndex` (exact clipping of
  polylines at polygon boundaries in the local projection used for chainage; first polygon wins on overlap).
  `aoi.rasterSpans` switched from even-odd to non-zero winding (overlapping parts are a union, as `contains()`).
- **Ward store** (`modules/wards/lib/wards.js`): `wards/wards.geojson` + `meta.json`, IDs `W<ward no>` when numbers are unique,
  else file order; attributes kept (`attrs`), replaced sets archived to `wards/history/<stamp>/`; `partsOf()` for
  v0.2 merged multi-part study areas; IPC `wards:get/summary/history/save/fromParts`.
- **ZIP64** (`core/lib/zip.js`): writer emits ZIP64 records only when needed (> 65 535 entries or ≥ 4 GiB);
  `ZipFile` reads archives from disk entry by entry (CRC checked, no partial files left); `safeName` blocks
  zip-slip paths. Complete project archives (`includeRaw`) can now be ZIP files (`project/` folder inside).
- **Archive import** (`core/lib/projectio.js`): complete archives (`project/…`), project packages (only project.json,
  capture.log, context/, wards/), or a zip of a project folder; staging folder + rename; free-space check; imported
  schedules are disabled; new id when the id exists (nothing overwritten).
- **Dates**: `fmt.dmy`, `fmt.hm24`, `fmt.dmyhm`, `fmt.when` (DD/MM/YYYY, 24 h); Chromium `--lang=en-GB` makes
  native date / time inputs DD/MM/YYYY and 24 h (values stay ISO 8601).
- UI helpers: icons home / grid / more / archive / sort; menu items can be `danger` / `disabled` and are keyboard
  navigable (arrows, Enter); Esc closing a menu no longer also closes the screen behind it; `el()` treats spaces in
  a class spec as separators (a class list with a space previously produced an unstyled element).

### Modified / new files (phase 2)
- New: `app/core/lib/geomops.js`, `app/modules/wards/lib/wards.js`, `app/core/lib/projectio.js`, `app/modules/home/ui/home.js`, `app/modules/home/ui/newproject.js`,
  `test/unit/geomops.test.js`, `test/unit/zip64-wards.test.js`, `test/fixtures/wards-sample.geojson`.
- Modified: `app/main.js`, `app/preload.js`, `app/index.html`, `app/core/ui/app.js`, `app/core/ui/ui.js`,
  `app/modules/captures/ui/captureview.js`, `app/modules/places/ui/mapsearch.js` (`presets: false` option), `app/modules/exports/ui/exportui.js`,
  `app/core/lib/aoi.js` (non-zero winding), `app/core/lib/zip.js`, `app/modules/exports/lib/index.js`, `app/core/css/app.css`,
  `test/e2e/run-e2e.js` (start-up screen, ward import, new dialog, Home button).

### Test results (phase 2, 16/12/2026)
- Unit: 41 / 41 pass (`npm run -s test:unit`; new: 8 geometry tests, 6 ZIP64 / wards / projects / archive tests).
- Integration: 10 / 10 pass (Electron 33.4.11, Ubuntu 24.04.5; polygon masking, captures over the real OSM
  fixture, exports, v0.1 compatibility, key storage, scheduler retry, MP4).
- E2E UI: 38 / 38 pass in 104 s (start-up project screen, open from card, drawing/editing, KML import as wards,
  captures, scheduled capture, exports, MP4, new project via the dialog, Home button, search, Esc back).
- Manual driver run on scratch copies of the real dewas-2, chh-sambhajinagar-2 and lucknow projects: project
  screen, new project from a 6-ward GeoJSON (IDs W001–W006 from `ward_no`, dissolved to 1 outline, area
  20.2895 km² = sum of wards), delete to `.deleted/` (test mode), reopen. Real project folders were not touched.
- Dissolve on the real Dewas study area (45 parts, 1 070 vertices, read-only): 1 outline, 0 holes, 429 shared
  edges cancelled, area 107.774 km² before and after, 20 ms.

### Known issues / limitations (phase 2)
- Wards are not yet drawn on the Capture / Spatial maps and have no analytics yet (phases 3–4).
- Project rename changes the display name only; the folder and id stay (by design, so links and exports keep
  working).
- The archive import runs in the main process with periodic yields; very large archives (tens of GB) are not yet
  cancellable (phase 7 adds cancellation to the unified import/export).
- Delete in test mode (`ARGUS_SAVE_DIR` / `--drive`) moves to `<root>/.deleted/`; the system trash is used otherwise.

## Phase 3 — automatic OSM + land cover, ward import everywhere (done)

### What was built
- **Context job manager** (`modules/roads/lib/contextjobs.js`): one job at a time; duplicate requests join the active job
  (layers asked for while a job runs are fetched right after it); transient failures (HTTP 429 / 5xx,
  time-outs, network errors) are retried after 30 s, 2 min and 10 min, or later when the server sends
  Retry-After; bad requests fail at once; at most 4 attempts; cancellable; progress throttled to 5 updates/s;
  `context/fetch-state.json` keeps fetch times, extents, counts and the last error. A failed land-cover read keeps
  the OSM data ("partial") and retries only the land cover.
- **Cache validity** (`check()`): OSM is needed when missing, when the study area extends beyond the fetched
  extent, or when older than `contextMaxAgeDays` (default 365); land cover when missing or not covering. A smaller
  study area reuses the cache. `network.json` headers are read from the first 4 KB (no full parse).
- **Triggers** (`main.js`): project created, study area confirmed / changed (`projects:update`), wards imported,
  capture started, project opened without context. Off in automated tests unless `ARGUS_AUTOFETCH=1`.
  Settings → "Context data": automatic fetching on/off and refresh age. Manual refresh stays on the Capture
  screen under Context data → Advanced (`context:fetch` = forced job, front of the queue).
- **osm.js**: external cancellation (AbortSignal), errors carry `transient` / `retryAfterMs`, readable
  connection errors, 2 s gap between Overpass queries, `ARGUS_OVERPASS_URL` override; **network v2** keeps each
  road's OSM node IDs (links split at shared nodes in phase 4), `oneway=-1` ways are stored in travel direction
  (`reversed: true`), `lanes:forward/backward` kept. Files are written only after all three queries succeed.
- **landcover.js**: AbortSignal through geotiff range reads, transient errors marked, layers written as `.tmp`
  then renamed; `ARGUS_WORLDCOVER_URL` override.
- **Re-matching** of stored snapshots after new context runs in the job (cancellable, yields between snapshots,
  snapshot keys from folder names via `P.frameKeys`).
- **UI**: Capture → Context data card shows counts, "Updated DD/MM/YYYY HH:MM (n days ago)", live progress with
  Cancel, queue position, "retried automatically at HH:MM" with Retry now / Cancel, partial / failed states with
  Retry, "Needed: …" with Fetch now when automatic fetching is off; toasts when a background fetch starts,
  finishes or fails; the Spatial view reloads its layers when new context arrives (`contextReady`).
- **Wards on the maps** (`modules/wards/ui/wards.js`): dashed ward outlines on the Capture map (non-interactive, so drawing is
  unaffected) and as a "Wards" layer on the Spatial map (tooltips, names from zoom 14, click → ward panel with ID,
  number, area and imported attributes). Capture → Study area lists the ward set (count, file, date, combined
  boundary, skipped features). Projects whose study area has several parts and no wards get an offer to use the
  parts as wards (`wards:fromParts`).

### Modified / new files (phase 3)
- New: `app/modules/roads/lib/contextjobs.js`, `app/modules/wards/ui/wards.js`, `test/unit/contextjobs.test.js`.
- Modified: `app/main.js`, `app/preload.js`, `app/modules/roads/lib/osm.js`, `app/modules/roads/lib/landcover.js`, `app/core/lib/projects.js`
  (`frameKeys`), `app/modules/captures/ui/captureview.js`, `app/modules/spatial/ui/mapview.js`, `app/core/ui/app.js` (settings), `app/index.html`,
  `app/core/css/app.css`, `test/support/mock-tiles.js` (mock Overpass endpoint built from the fixture, 429 injection),
  `test/integration/main.js` (new context-job test).

### Test results (phase 3, 16/12/2026)
- Unit: 46 / 46 (5 new: fetch once + reuse + duplicate join; Retry-After / back-off / permanent failure /
  attempt limit; land-cover-only retry; cancel running and queued jobs; cache validity by extent + header read).
- Integration: 11 / 11. New test runs the real `osm.js` against the mock Overpass server: first request refused
  with 429 + Retry-After 1 s → job waits ≥ 1 s and succeeds; network v2 with node IDs on all 6 399 roads,
  1 026 junctions; 2 stored snapshots re-matched; land cover failure → "partial", only land cover still needed;
  cancelling a forced refresh leaves `network.json` unchanged.
- E2E UI: 38 / 38 (64 s).
- Manual driver runs: (a) project created → OSM fetched automatically from the mock Overpass, Spatial view shows
  the roads; land cover pointed at a closed port → "retried automatically at HH:MM", Cancel works;
  (b) copy of the real dewas-2 project: offer shown, 45 parts → 45 wards (file order IDs), dissolved to one
  outline of 107.7739 km² (= sum of parts), wards drawn on Capture and Spatial maps.

### Known issues / limitations (phase 3)
- Land cover from ESA WorldCover 2021 does not age; a newer edition would need a manual refresh.
- Existing v1 networks (no node IDs) remain valid for current analysis; link derivation falls back to
  coordinate-based node keys for them until the next refresh (phase 4).
- Dates in the time bar, snapshot headers and chat chips are still in the old format (phase 7).

## Phase 4 — links, ward and link analytics, Wards and Links screens (done 17/12/2026)

### What was built
- **Per-snapshot observations** (`app/core/lib/obs.js`): `frames/<date>/<HHMM>/obs.bin`. It is gzip of 20 m chainage
  bins per OSM way (worst colour class per bin; 0 = not coloured), plus a header with the network version and the
  congestion spots. It is written by `context.matchStoredFrame`, so it covers capture, re-analysis, the scheduler
  and context re-matching.
  - Older snapshots without `obs.bin`, or matched to an older network, are reported as missing or stale.
  - The Wards and Links screens prepare them in the background, with progress and Cancel (`links:prepare`).
- **Link derivation** (`app/modules/links/lib/links.js`):
  - Links are split at real junctions (OSM node IDs; for v1 networks, coordinate keys with level checks, so no
    false junction at a flyover) and at attribute changes.
  - Merges respect one-way direction.
  - Each link keeps its OSM ways, ward lengths (clipped, no double counting through per-way elementary
    intervals), main ward, land use, from/to junction labels and an ambiguity share (parallel road within 10 m or
    another level).
  - Stable IDs (`LK000001`…) come from a registry with generations, retired IDs and a crosswalk (sampled overlap,
    8 m). `ensure()` caches `links/links.json.gz` until the network, study area or wards change.
  - `overlap()` is the shared sampling matcher used by the crosswalk and by external link sets.
- **Metrics** (`app/modules/links/lib/linkanalytics.js`, pure): link and ward metrics as defined in
  `docs/methodology-links-wards.md`:
  - valid and congested observations, frequency, index, coverage, peak hour, confidence and ranking;
  - ward WCI, frequency, coverage, hourly / weekday / daily profiles, classes, land use, recurring and top links,
    spots and junctions.
  - Missing data is never counted as free flow. Settings are per project, editable, logged with a diff and
    exported.
  - A peak hour or worst snapshot is reported only when something was congested.
- **Worker** (`app/core/lib/analytics-worker.js`, `app/core/lib/analytics.js`): derivation and analysis run in a
  worker_thread (1.5 GB heap cap, restarts after a crash).
  - Operations: summary, analyse, series, geometry, registry, extMatch, extOverlap, linkIds.
- **Wards screen** (`app/modules/links/ui/linkviews.js`):
  - Filter bar (dates, time windows, weekdays, road classes; saved per project), choropleth with metric choice and
    legend, ranking table (search, sort, map-coloured swatches), ward detail and compare.
  - Settings dialog and exports. Empty states for no network and no snapshots.
- **Links screen** (`app/modules/links/ui/linksview.js`):
  - Canvas map coloured by a metric (excluded links dashed), table (search by name, number, ID or OSM way; ward
    and confidence filters; ranked only), compare.
  - Inspector: metrics, per-snapshot chart, hourly frequency, OSM ways, matching explanation, ID history.
  - Corrections (exclude / include / verify / unverify / note; a reason is required to exclude), stored as an
    append-only audit in `links/corrections.json` with user, time, app version and network generation.
- **External link sets** (`app/modules/extlinks/lib/extlinks.js`, `app/modules/extlinks/ui/extlinks.js`):
  - Import a link network as GeoJSON, KML or KMZ lines. Web Mercator is converted; other coordinate systems are
    refused with instructions. Before import, Argus shows a preview (lines, km, share inside the project area,
    left-out features). The user chooses the ID field (unique values only) and name field. A source and
    permission note is required.
  - Automatic match: 5 m sampling, 15 m default distance, matched / partial / unmatched, direction flag against
    one-ways. The set is re-matched when the Argus network generation changes.
  - Manual edits (set links, no counterpart, back to automatic) need a reason except for back to automatic. They
    are appended with what they replaced, and edits naming retired IDs are flagged stale.
  - Derived metrics are length-weighted from the matched Argus links. Exports: crosswalk CSV, metrics CSV,
    GeoJSON. A removed set is moved to `links/external/.removed/`.
  - Map overlay coloured by status. The matched Argus links of the selected line are highlighted.
- **Exports:**
  - New tables `wards`, `wardHourly` and `links` are shared by CSV, Excel, GeoJSON and KML. KML uses a `Schema`
    with `SimpleData`, so the links KML is 9.4 MB instead of 16.4 MB.
  - The main report workbook gains Ward Congestion (WCI chart), Ward Hourly Profile and Links sheets.
  - A separate ward and link workbook adds Method and Settings, plus Link Corrections.
  - Export file names use the local date.
- **Navigation and help:**
  - Rail: Network 1, Spatial 2, Hotspots 3, Wards 4, Links 5, Capture 6.
  - The manual has a "Wards and links" section; the keyboard table and screen list are updated.
  - `docs/methodology-links-wards.md`.
- **Fixes found while testing:**
  - The chat greeting now refreshes its snapshot count when snapshots arrive.
  - Legends say "No value in this selection" instead of showing default classes.
  - Modal paddings; the WCI weights no longer show a "%" unit; a road with no name or number is labelled as such.
  - `scripts/run-electron.js` now fails in under 1 s when a script cannot load (it used to hang until killed).
  - E2E: the view keys were being typed into the focused map search, so the old "network" and "spatial"
    screenshots showed Capture. The test now blurs the search first and asserts the active view for each key.

### Modified / new files (phase 4)
- **New:**
  - app: `app/modules/links/lib/links.js`, `app/core/lib/obs.js`, `app/modules/links/lib/linkanalytics.js`, `app/core/lib/analytics.js`,
    `app/core/lib/analytics-worker.js`, `app/modules/links/lib/linkcorrections.js`, `app/modules/extlinks/lib/extlinks.js`,
    `app/modules/exports/lib/linkexport.js`, `app/modules/links/ui/linkviews.js`, `app/modules/links/ui/linksview.js`, `app/modules/extlinks/ui/extlinks.js`;
  - docs: `docs/methodology-links-wards.md`;
  - tests: `test/unit/links.test.js`, `test/unit/extlinks.test.js`.
- **Modified:**
  - app: `app/main.js`, `app/preload.js`, `app/index.html`, `app/core/css/app.css`, `app/core/ui/app.js`,
    `app/modules/manual/ui/manual.js`, `app/modules/askargus/ui/chat.js`, `app/modules/roads/lib/context.js`, `app/core/lib/boundary-import.js` (exports its KML
    helpers);
  - exports: `app/modules/exports/lib/tables.js`, `csv-report.js`, `geojson-report.js`, `xlsx-report.js`, `index.js`,
    `dataset.js`;
  - scripts and tests: `scripts/run-electron.js`, `test/integration/main.js`, `test/e2e/run-e2e.js`.

### Test results (phase 4, 17/12/2026)
- **Unit:** 57 / 57, including 11 new tests.
  - `links.test.js` (7): crossroads vs flyover (v1 and v2); merge, attribute split, one-way conflict; stable IDs
    and crosswalk; ward attribution; ambiguity; metrics (missing data is never uncongested, frequency, WCI,
    exclusion, stale observations, series); fixture coverage.
  - `extlinks.test.js` (4): GeoJSON and KML parsing; ID detection; matching with direction, parts and no match;
    stored sets, edits and audit, stale IDs, derived metrics, exports, removal.
- **Integration:** 12 / 12.
  - The links and wards test runs the worker on 30 matched snapshots: 15 636 links, 801 ranked, 6 wards.
  - It checks frequency = congested / valid, PM > 2× AM, that a missing `obs.bin` is reported and then restored,
    that exclusion is audited, and that IDs are stable after a ward change.
  - External set: 40 lines drawn 5 m off ranked links plus one far line. Result: 40 matched, 1 unmatched in
    74 ms; 38 of 40 matched first to their source link. A one-to-one derived frequency equals the link
    frequency, and a hand pick with no overlap is weighted by link length.
- **E2E UI:** 46 / 46 (119 s). New checks: keys 1, 2, 4, 5 and 6 open their screens; the Wards screen ranks the 2
  imported wards and opens a ward with metrics and chart; the Links screen draws the network; the main workbook
  has 15 sheets.
- **Manual driver runs** on a copy of dewas-2 (45 wards, 4 snapshots taken before Phase 4):
  - auto-prepare re-matched 4 of 4 snapshots;
  - 7 404 links, 560 with valid observations, 483 ranked, area WCI 4.4;
  - ward detail, compare and settings, link inspector, exclude and include (audit #1, #2), all 8 exports valid
    (45 and 7 404 rows, 5-sheet workbook, GeoJSON, KML);
  - external set of 264 lines imported and matched in 206 ms (260 matched, 1 partial, 3 unmatched);
  - edits #1 to #3 (set, no counterpart, back to automatic) logged; crosswalk, metrics CSV and GeoJSON exported.
- **Performance** (this PC, Node 22; 15 636 links):
  - derivation 1.5 s (cached afterwards);
  - analysis of 30 / 720 / 2 880 snapshots: 0.11 s / 0.58 s / 2.55 s (about 0.9 ms per snapshot);
  - resident memory about 215 MB in every case, because snapshots are read one at a time.

### Known issues / limitations (phase 4)
- Each screen request recomputes the analysis (no result cache). That is fine up to a few thousand snapshots
  (2.5 s for a month at 15 min); a cache may be added in phase 9.
- Native date inputs are en-GB (DD/MM/YYYY) app-wide. When all snapshots fall in one month, Chromium shows that
  month and year fixed ("dd/12/2026").
- External sets: the matching distance is per set; partial and unmatched lines need a human review. Their
  metrics are derived only.
- The links KML of a large city is several MB (9.4 MB for 7 404 links); GeoJSON is lighter.

## Phase 5 — dashboard and dashboard exports (done 17/12/2026)

### What was built
- **Dashboard screen (key 1).** The other screens moved up one key: Network 2, Spatial 3, Hotspots 4, Wards 5,
  Links 6, Capture 7. The manual, the keyboard table and the e2e test use the new keys.
  - **Header:** the selection in words, "Updated HH:MM", Compare, Export and Refresh.
  - **Filters:** the same filter row as Wards and Links (days, time window, weekdays, road classes).
  - **Key figures:** 8 tiles. Each has a type tag (Observed, Derived or Estimated) and shows its definition on
    hover.
  - **Charts:** SVG, from the new `app/core/lib/charts.js`.
    - Congested length per snapshot, drawn as day panels with breaks at gaps.
    - Hourly profile, by day, severity mix, the top 10 wards by WCI, and congested share by road class.
    - Every chart has a Chart / Table switch and a tooltip.
    - Keyboard: arrows, Home / End, Enter to open, Esc.
  - **Tables:** top links and corridors, data quality, and "about these figures".
  - **Drill-down:**
    - a snapshot point opens it on Network;
    - an hour opens the worst snapshot in that hour, and a day the worst snapshot of that day;
    - a ward opens on Wards (new `A.openWard`);
    - a link opens in the inspector.
  - **Empty states:** "No snapshots yet" (Open Capture) and "No snapshots in this selection" (Show every
    snapshot). A figure with no data shows "–" and the reason, never 0.
  - **Auto-refresh:** after new snapshots, a context fetch or a filter change. The previous render stays dimmed
    until the new one arrives. Results are cached per selection.
- **Comparison (period B).** Options: previous N days, the same days one week earlier, days of your choice, or
  stop comparing.
  - B keeps A's time window, weekdays and road classes.
  - Tiles show B's value and the change. Percentages change in points.
  - The hourly and daily charts draw A and B side by side.
  - An empty B is reported as such.
- **Payload in the analytics worker** (new `dashboard` op). It runs `dataset.build(…, { lite: true })`, then the
  Phase 4 ward and link analysis, then `dashboard.build`. The main process no longer blocks: `dataset.build`
  alone took 1.75 s on 720 snapshots. To load these modules in the worker:
  - `nativeImage` is loaded lazily in `analysis.js`, `context.js` and `landcover.js`, because worker threads
    cannot `require('electron')`;
  - the provider table moved from `capture.js` to `providers.js`.
- **Dataset filters:**
  - `dataset.normFilters` / `describeFilters` / `selectFrames` gained weekdays (`dows`) and road classes
    (`classes`).
  - Road classes apply to ward and link figures only, and the selection text says so.
  - The link exports pass both.
- **Exports** (dashboard Export menu, all for the current selection):
  - **Report (PDF):** A4 with page numbers. It is printed from the HTML report in a hidden, sandboxed window with
    JavaScript off.
  - **Report (HTML):** a single self-contained file. The chart code and data are inline, so the tooltips work
    offline, and nothing loads from the network.
  - **Analysis workbook (XLSX):** carries the dashboard's dates, time window, weekdays and classes.
  - **Time-lapse (MP4):** the existing video dialog, pre-set to the selected snapshots.
  - **Report contents:**
    - key figures with types and B changes;
    - charts with captions;
    - ward, link and corridor tables, and data quality;
    - methodology (definitions and data types);
    - limitations, sources and licences;
    - an appendix with every chart's data.
  - The simulated-data warning appears wherever it applies.
- **Docs:** `docs/methodology-dashboard.md`, plus the Dashboard section of the in-app manual.
- **Memory:** the per-project context cache (100 MB or more for a city) now keeps at most 2 projects. It was
  unbounded.

**Problems found and fixed during verification**
- **Road-class chart:** one class was drawn from 2 links (67 m) at 82% congested, against 4–13% for classes
  observed over 10–37 km. A class observed on less than 1 km or fewer than 5 links is now flagged as a small
  sample: it stays in the table and the tooltip, but gets no bar.
- **Recurring congested links:** the tile showed "0 of 0 ranked links" when no link had enough valid observations.
  It now shows "–" with "no link has 3 valid observations yet". Missing is never 0.
- **Tooltip:** a chart tooltip stayed on screen after leaving the dashboard. It is now hidden on view change,
  re-render and redraw.
- **Report:**
  - in print, the key figures were two per row (the narrow-screen rule matched A4) and ward peak hours read
    "16:00";
  - ISO dates appeared in the sources;
  - headings could be left orphaned at a page end;
  - an empty selection printed empty sections.
- **Time series:** it was mostly blank for time-window selections, and is now drawn as day panels.
- **Integration harness:** closing the hidden PDF window quit Electron mid-suite. 8 of 13 tests ran and the run
  exited 0. The harness now ignores window closes, and any other early quit fails with exit code 2 (verified with
  a scratch script).

### Modified / new files (phase 5)
- **New:**
  - app: `app/core/lib/charts.js`, `app/modules/dashboard/lib/dashcharts.js`, `app/modules/dashboard/lib/dashboard.js`, `app/modules/dashboard/lib/report.js`,
    `app/core/lib/providers.js`, `app/modules/dashboard/ui/dashboard.js`;
  - docs: `docs/methodology-dashboard.md`;
  - tests: `test/unit/dashboard.test.js`.
- **Modified:**
  - `app/main.js`: `dash:data`, `dash:report`, `htmlToPdf`, and weekday / class filters on link exports;
  - `app/preload.js`, `app/index.html`, `app/core/css/app.css`;
  - `app/core/ui/app.js`: views and keys 1–7;
  - `app/modules/links/ui/linkviews.js`: dashboard refresh, `A.openWard`, `startPrep` export;
  - `app/modules/manual/ui/manual.js`;
  - `app/core/lib/analytics-worker.js`, `app/modules/trafficmap/lib/capture.js`, `app/modules/exports/lib/dataset.js`, `app/modules/hotspots/lib/analysis.js`,
    `app/modules/roads/lib/context.js`, `app/modules/roads/lib/landcover.js`;
  - tests: `test/integration/main.js`, `test/e2e/run-e2e.js`.

### Test results (phase 5, 17/12/2026)
- **Unit:** 64 / 64, including 7 new tests in `dashboard.test.js`:
  - chart escaping, day panels and gap breaks;
  - bar widths, tooltips and stacked segments;
  - number formats and change direction;
  - payload rules: missing stays missing, peak-hour sampling, recurring links with none ranked, road-class
    weighting, exclusion and small samples, top-link order;
  - drill-down keys;
  - report escaping, sections, dates, script-free print version and empty selection;
  - weekday and class filters.
- **Integration:** 13 / 13, including 1 new test.
  - The worker's dashboard payload, on 30 matched snapshots over a city network, equals:
    - the export dataset (mean congested km, share, hourly means, days);
    - the ward and link analysis (WCI, recurring links, wards, top-10 links).
  - Monday-only selection: 15 snapshots, all on 14/12.
  - An empty selection gives "–", not zeros.
  - The report has no external resources. The print version has no scripts.
  - A hidden window with scripts off prints a 7-page PDF.
  - Payload 387 ms (17.6 KB).
- **E2E UI:** 52 / 52 (161 s). The 6 new checks:
  - key 1 opens the Dashboard;
  - labelled key figures and at least 4 charts, with the snapshot count matching the payload;
  - a chart point opens its snapshot on Network;
  - the PDF report is saved and starts with `%PDF-`;
  - the Dashboard header fits at 1366 px.
  - The view-key checks use the new numbers.
- **Manual driver runs:**
  - **dewas-2 copy** (45 wards, 4 real snapshots):
    - payload 453 ms; WCI 4.4 and 104 of 483 ranked links, matching Phase 4; peak hour 14:00–14:59
      (Estimated);
    - tooltips, table view, ward drill-down, empty selection and an empty period B all work;
    - at 1100 × 700: two key figures per row, stacked cards, the header fits and nothing overflows.
  - **Synthetic 720-snapshot copy** (30 days × 24):
    - payload 2.1 s;
    - Compare offered "Previous 15 days" and "Same days one week earlier"; B had 360 snapshots;
    - PDF in 6.4 s (7 A4 pages, reviewed visually), HTML in 6.2 s with A/B labels, XLSX in 1.8 s (15 sheets,
      filters recorded);
    - the video dialog was pre-set to the 360 filtered snapshots;
    - keyboard navigation, auto-refresh on new snapshots, and drill-down to 16/11/2026 12:30 all work.
- **Performance** (this PC, Node 22, 720-snapshot copy):

  | Selection | Snapshots | `dataset.build` |
  |---|---|---|
  | All | 720 | 1.75 s |
  | Weekdays | 504 | 1.18 s |
  | 08:00–11:00 | 210 | 0.94 s |

  - `dashboard.build` takes about 2 ms; the payload is about 160 KB.
  - Peak memory was about 195 MB over four builds in a row.

### Known issues / limitations (phase 5)
- The synthetic test data repeats every day, so comparisons on it show "no change". Real comparisons were checked
  only with an empty period B, because the dewas-2 snapshots are all on one day.
- A PDF report with a comparison takes about 6 s, which includes two payloads. The Export button reads "Writing
  the PDF…" and is disabled until it finishes.
- Each new selection recomputes the payload. Only identical selections are cached, so a month at 15 min is about
  2–3 s per change. A result cache is planned for phase 9.
- Peak hours and day comparisons are limited to the hours in which snapshots were taken. The report states this.
- The driver's `resize` step is ignored in the first seconds after launch, while the window manager applies its
  own geometry. Wait 2–3 s and resize again; a second resize took effect in every run.

## Phase 6 — snapshots, capture quality, validation (done 17/12/2026)

### What was built
- **Snapshots screen** (key 8).
  - A grid by day with lazily loaded, cached thumbnails (at most 3 load at once).
  - Filters for days, time and quality, sorting, and multi-select with Ctrl and Shift.
  - A detail panel: capture, image, georeferencing, study area, processing, analysis results and history.
  - A full-size viewer: zoom and pan, Original or Processed, 1:1, play in order, and compare two snapshots with linked
    zoom.
  - Actions: mark invalid (reason required), mark valid, restore, "Mark problems invalid…", reprocess, delete (to the
    trash, after confirming) and open the folder.
  - Every action is recorded in `qa/audit.json` with time, OS user, reason and the previous state.
- **Capture quality checks** (`snapqa.js`, `png.js`): ten checks on every snapshot.
  - Original intact, with full PNG structure and CRC validation.
  - Tiles, traffic colours, georeferencing, extent, zoom, capture time, repeat, processing, and simulated.
  - Problems keep a snapshot out of the review sample and the time matching until a reviewer accepts it.
- **Reprocess** rebuilds only the derived files.
  - It refuses a damaged original, since decoders pad missing rows and the result would look valid.
  - It checks the original's SHA-1 before and after, logs the figures before and after, and regenerates the
    thumbnail.
- **Validation screen** (key 9) keeps three questions apart: capture quality, source consistency and independent
  accuracy.
  - **Reference import** (CSV and GeoJSON) records source, licence, analysis permission, time zone, value kind and
    redistribution.
  - Google and Waze data is refused unless a Google licence is named. A source that names the capture provider is
    classed as a Source Consistency Check.
  - **Matching** uses the nearest usable snapshot within ±10 min (never another time), the road link by ID, the
    nearest link within 25 m (heading-aware) or line overlap, and the dominant observed class within ±30 m.
  - Statuses: Matched, Mismatch, Invalid, Not Verifiable (with the reason) and Pending.
  - **Road alongside** (new this session, found by the ground-truth test): a comparison is flagged when another
    road runs alongside closer than 6 px at the snapshot's zoom, so their traffic lines share pixels. The mismatch
    reason names that road, and the metrics are split by road spacing.
  - **Review sample**: stretches stratified by road class × period × Argus class, including no colour, spread over
    wards and directions, with a seed. The reviewer's class, or Can't tell or Original unusable, and issue flags.
  - **Google Maps**: manual only, opened in the browser through the Maps URLs API. Road verdicts can always be
    recorded. A traffic reading is accepted only when the snapshot is within the time limit, and the server checks
    this. Google readings are never exported.
  - **Metrics**: confusion matrix, P / R / F1, macro F1, kappa, congested vs free, reasons, spatial and Δt
    statistics, strata with thin flags, and an acceptance verdict (none / insufficient / pass / fail). MAE and
    RMSE are always null, with the reason.
  - **Reviews** are append-only (`validation/reviews.json`) and record the previous values. A reviewer's decision
    overrides the automatic result, which is kept.
  - **Exports**: XLSX, HTML, PDF and GeoJSON. Values without redistribution rights are withheld; there are no
    Google fields; the ODbL note is included.
- **Dashboard and report**: a Validation card and a report section showing the three results side by side from
  `validation/summary.json`. Without one: "Validation has not been run… nothing is claimed".
- **Entry points into Validation**:
  - the Snapshots detail ("Validate…") and the "Full snapshot" link back;
  - the Links inspector and the Wards panel (new **Validation** buttons, filtered to the link or ward);
  - the Dashboard card.
- **Manual**: Snapshots and Validation sections, plus keys 8–9 and the Snapshots, viewer and Validation keys.
- **Methodology**: `docs/methodology-validation.md`.

### Decisions
- **Originals and derived files are separated logically, not by moving files.**
  - Originals stay at their v0.1 paths (`traffic.png`, or `overlay.png` for overlay providers), so older projects
    and versions still open.
  - The code never writes them after capture, and reprocess verifies the SHA-1.
- **Review state is kept beside the frames**: `qa.json`, `qa/audit.json` and `qa/checks.json`. `frame.json` is not
  rewritten for a review.
- **Item IDs**: references are `RFnnn:i`; sample items are `SMnn-Snnn` and belong to one sample. Reference dataset
  IDs are never reused; removed sets go to `references/.removed/`.
- **No-colour stretches are never counted as free flow.** Less than 25% observed gives Not Verifiable.
- **"Congested vs free" uses slow or worse**, the same split as the congested length everywhere else.

### Modified / new files (phase 6)
- **New:**
  - app: `app/core/lib/png.js`, `app/modules/snapshots/lib/snapqa.js`, `app/modules/snapshots/main.js`, `app/modules/validation/lib/validation.js`,
    `app/modules/validation/main.js`, `app/modules/snapshots/ui/gallery.js`, `app/modules/validation/ui/validation.js`;
  - docs: `docs/methodology-validation.md`;
  - tests: `test/unit/snapshots.test.js`, `test/unit/validation.test.js`.
- **Modified:**
  - `app/main.js`: IPC registration, and `dashData` includes the validation summary;
  - `app/preload.js`: the `snapshots` and `validation` APIs;
  - `app/index.html`, `app/core/css/app.css`: the two views, gallery and validation styles, and a compact rail below
    820 px;
  - `app/core/ui/app.js`: views and keys 8–9; the gallery and validation views own arrows, Home, End and Space;
  - `app/core/ui/ui.js`: icons;
  - `app/modules/dashboard/ui/dashboard.js`, `app/modules/dashboard/lib/report.js`: the Validation card and section;
  - `app/modules/links/ui/linksview.js`, `app/modules/links/ui/linkviews.js`: Validation buttons;
  - `app/modules/manual/ui/manual.js`;
  - `app/core/lib/projects.js`: frame rows carry review, provider, zoom, grid, size and times; `setQa`, `qaAudit` and
    `qaLog`;
  - `app/core/lib/analytics-worker.js`: `snapInspect`, `valRun` and `valSample`;
  - `app/modules/exports/lib/xlsx-report.js`: exports `styles`;
  - tests: `test/integration/main.js`, `test/e2e/run-e2e.js`.

### Test results (phase 6, 17/12/2026)
- **Unit:** 79 / 79, including 15 new.
  - `snapshots.test.js` (6): PNG integrity (intact, cut off, damaged, wrong size, not a PNG); a good snapshot
    passes every check; incomplete, blank, damaged and repeated captures; extent, zoom, georeferencing, time and
    processing; the original told apart from derived files; invalid snapshots leave the analysis, with every change
    audited and nothing deleted.
  - `validation.test.js` (9):
    - time zones and DST; CSV, GeoJSON and class mapping; permissions and the Google refusal;
    - every status and reason on a synthetic network;
    - roads alongside: parallel carriageway, crossing, continuation, zoom 15 vs 17, no zoom;
    - way intervals; hand-computed metrics (kappa 0.478, congested F1 0.909);
    - the stratified sample; storage and append-only reviews.
- **Integration:** 15 / 15, including 2 new.
  - **Snapshots:** on mock-captured frames, checks pass; a copied image is flagged as a repeat of 08:30, and a
    half-written PNG as damaged.
  - Mark invalid needs a reason, removes the snapshot from `analysisFrames` and is restored.
  - Reprocess reproduces the stored figures exactly with the original's SHA-1 unchanged, and refuses the damaged
    original.
  - Delete goes to `.deleted` in test runs. The audit is invalid → clear → reprocess → delete.
  - **Validation against the mock tile server's ground truth.** The renderer's class for every road segment and
    time is computed independently. 60 references at 6 times, with every tenth deliberately wrong:
    - **100%** agreement on the 39 points that are unambiguous in the image;
    - **100%** on the 29 points where Argus found no road alongside;
    - **6 / 6** wrong references caught.
    - The other 6 disagreements (88.9% overall) are on roads under a flyover or beside the other carriageway at
      zoom 15. Each reads the true class of that other road, and Argus flagged all 6.
  - The same test also covers:
    - rows 15 min from any snapshot → Not Verifiable "(nearest 15 min)";
    - points outside the masked area → Not Verifiable; an unreadable time → Invalid;
    - an invalid snapshot → Invalid; reviewer overrides; the Google rule (traffic reading refused at 2000 min);
    - the sample (both periods, ≥ 3 classes), crops, and exports with withheld values and no Google fields;
    - removal into `.removed`.
- **E2E UI:** 63 / 63 (135 s), including 11 new checks:
  - key 8: a thumbnail for every snapshot; mark invalid (I and the dialog) excludes; Restore;
  - key 9: "No independent reference data: accuracy not assessed";
  - a synthetic survey imported through the dialog is compared, with its 6 rows from two days earlier Not
    Verifiable and MAE null; the Overview confusion matrix;
  - the Dashboard card and the HTML report keep the three questions apart;
  - the Wards and Links buttons open Validation filtered to that ward or link.
  - The old Links step no longer waits 30 s on an empty ranking: no wait times out any more.
- **Manual driver runs on a dewas-2 copy** (4 real snapshots):
  - QA flagged 14:10 as a byte-identical repeat of 14:09. Mark invalid, its suggested reason, restore and the
    history all work.
  - Reprocess of 14:13 gave identical figures (70,870 traffic px, 6.22 congested km), and the original was unchanged.
  - A 60-stretch sample came from 3 snapshots (the repeat was left out). Reviews, the Google box (19 h old →
    traffic reading refused) and all four exports work.
  - At 1100 × 700, all 10 rail buttons fit.

### Known issues / limitations (phase 6)
- **dewas-2 (real project, not modified):** the 14:10 snapshot is byte-identical to 14:09, so the provider served a
  cached map. It is flagged as a problem; mark it invalid if you agree.
- **At zoom 15, roads closer than about 27 m share pixels.** Comparisons there are flagged, not corrected.
  - The flag counts every OSM link alongside, including minor roads that may carry no colour, so it errs on the
    side of warning.
  - Capturing at zoom 16 halves the distance.
- The synthetic survey used in the dewas-2 driver run was derived from Argus's own readings. It tested the workflow
  only; its agreement is not evidence of accuracy. No independent reference data exists for any real project yet,
  and the app says so.
- **Pre-existing:** Argus can capture from a Google traffic tile provider. Whether that is permitted depends on
  the user's agreement with Google; this phase does not change capture. Validation treats such projects' Google
  checks as source consistency only.
- Snapshot deletes go to the system trash. Test runs use the project's `.deleted` folder.
- When all snapshots fall in one month, Chromium pre-fills the month and year in the gallery's date fields
  ("dd/12/2026").

## V3 programme and Subpaths (18/12/2026)
- The V3 work (brief: project manager, wizard, scheduling, metric registry, explainability, manuals) is tracked in
  `IMPLEMENTATION_STATUS.md` (resume point) and `IMPLEMENTATION_PLAN.md`; changes for merging with the separate Mapbox
  copy in `MERGE_NOTES.md`; results in `TEST_RESULTS.md`.
- Done on 18/12/2026 at the user's request: **Links → Subpaths** (import start–end subpaths from XLSX/CSV or type them,
  route them over the OSM network, analyse the colours along them in every snapshot; exports). Method and Lucknow
  check: `docs/SUBPATH_ANALYSIS.md`. New: `app/core/lib/tableread.js`, `app/modules/subpaths/lib/subpaths.js`, `app/modules/subpaths/ui/subpaths.js`,
  `app/modules/explain/lib/metrics/registry.js`.

## Version 2.7.0 (24 and 25/12/2026)
Mapbox travel times, Start Capture, explanations, manual, bug audit. State and files: `IMPLEMENTATION_STATUS.md`; what changed:
`CHANGELOG.md`; method: `docs/TRAVEL_TIMES.md`; tests: `TEST_RESULTS.md`. The analysis result cache planned below for phase 9 is now
`app/core/lib/frameindex.js`.

## Version 2.8.0 (26/12/2026)
The map of a snapshot looks as its service draws it, at every zoom; the source code is divided into a core and 20 modules. What changed:
`CHANGELOG.md`; structure and rules: `docs/ARCHITECTURE.md`; state and files: `IMPLEMENTATION_STATUS.md`; tests: `TEST_RESULTS.md`.
The paths in the sections above name the files where they are now.

## Next steps (as planned on 17/12/2026)
- Phase 7: unified Import/Export menu, header search, collapsible and resizable panels, DD/MM/YYYY everywhere,
  UI audit.
- Phase 8: narrated MP4 (11 parts, English and Hindi, subtitles), reusing the dashboard figures and charts.
- Phase 9: performance report and analysis result cache, docs, CHANGELOG, build config (asarUnpack for the
  worker; the missing `scripts/make-icons.js` and `scripts/prepare-ffmpeg.js` referenced in package.json).
