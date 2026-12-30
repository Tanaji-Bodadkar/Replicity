# Merge notes (this copy: Replicity Argus_v2.4 → V3 work)

Another copy of the project (`Replicity Argus_v2.5`) is developed separately for Mapbox validation and benchmarking.
This file lists everything this copy changed relative to the v2.4 source, so the two can be merged by hand.
Baseline: `.baseline/argus-v2.4-source-before-v3-20261218.tar.gz` (compare with `diff -r`, excluding `node_modules`).

Since version 2.8.0 all files lie in `app/core/` and `app/modules/<module>/` (`docs/ARCHITECTURE.md`), and the paths below name their present
place. `app/main.js`, `app/preload.js` and `app/index.html` no longer contain commands or scripts of single parts: these are in the
`module.json` and `main.js` of each module.

## New files (no conflicts expected)

| File | Purpose |
|---|---|
| `app/core/lib/tableread.js` | XLSX / CSV / TSV reader (uses `app/core/lib/zip.js`) |
| `app/modules/subpaths/lib/subpaths.js` | Subpath store, import, routing, measurement, exports |
| `app/modules/explain/lib/metrics/registry.js` | Metric and reference registry (UMD: `require` in Node, `window.ArgusMetrics` in the page) — not loaded by the UI yet |
| `app/modules/subpaths/ui/subpaths.js` | Links → Subpaths screen |
| `test/unit/subpaths/subpaths.test.js`, `test/unit/explain/metrics-registry.test.js` | Unit tests |
| `test/e2e/run-e2e-subpaths.js` | End-to-end test of the Subpaths screen |
| `docs/SUBPATH_ANALYSIS.md`, `docs/01_SYSTEM_AUDIT.md`, `docs/03_IMPLEMENTATION_PLAN.md`, `docs/04_UI_UX_AUDIT.md` | Documentation |
| `IMPLEMENTATION_PLAN.md`, `IMPLEMENTATION_STATUS.md`, `CHANGELOG.md`, `TEST_RESULTS.md`, `KNOWN_LIMITATIONS.md`, `MERGE_NOTES.md` | Tracking |

## Changed files (all additions except one line)

| File | Change | Lines |
|---|---|---|
| `app/main.js` | `const SPS = require('./src/subpaths')` after the other requires; a block of `subpaths:*` IPC handlers (list, pick, preview, import, save, remove, settings, route, analyse, export) inserted before `handle('analysis:reanalyse', …)` | +131 |
| `app/preload.js` | `subpaths: { … }` added to the `argus` bridge after `extlinks` | +6 |
| `app/core/lib/analytics-worker.js` | `require('./subpaths')`; ops `spRoute`, `spAnalyse`; a routing-graph cache `spCache` / `spGraph()`; `reset()` also clears `spCache` (the only changed line) | +34 / 1 changed |
| `app/modules/links/ui/linksview.js` | a *Subpaths* button in the header; one line at the end of `render()` hands the panel to `A.subpaths` when it is active | +2 |
| `app/modules/extlinks/ui/extlinks.js` | `show()` closes Subpaths first (the two modes share the panel) | +1 |
| `app/index.html` | `<script src="modules/subpaths/ui/subpaths.js">` after `modules/extlinks/ui/extlinks.js` | +1 |
| `app/core/css/app.css` | a *Subpaths* block of `.sp-*` rules at the end | +42 |
| `app/modules/manual/ui/manual.js` | *Subpaths* subsection in *Wards and links*, one Overview phrase, one Limitations bullet | +15 |
| `test/e2e/run-e2e.js` | the two Validation waits also wait for `#vaBody` to finish loading (race fix, see TEST_RESULTS.md) | 2 changed |

## Project data

* New optional folder `<project>/subpaths/` (`subpaths.json`). Nothing else in a project is written or migrated by the
  subpath feature; projects without the folder behave exactly as before, and older app versions ignore it.
* No change to `project.json`, `frames/`, `links/`, `context/` or the analysis settings.

## Overlap with the Mapbox copy

* Subpaths read only stored Argus observations; no Mapbox (or other) requests are made.
* The length-check bands (5 % / 10 %) are the bands of `validate_distance` in `data_fetch/mapbox_collector_phase1_v3.py`.
* The by-snapshot CSV starts with `subpath_id`, start/end coordinates and the reference length, the same identifiers
  as the Mapbox `subpath_lane_analysis.csv`, so the two can be joined on `subpath_id` and time. A side-by-side
  comparison screen was **not** built here; if the Mapbox copy adds travel-time import, `app/modules/subpaths/lib/subpaths.js`
  `analyse()` results are the Argus side of that comparison.
