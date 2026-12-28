# Replicity Argus — 03 Implementation Plan and Design (V3 programme)

Principles: additive changes, no rewrite, no new runtime dependency, every new module small and testable,
existing calculations untouched (the new layers *read* the existing results; where a figure is re-derived for an
explanation it is computed by the same function or checked against the stored value).

## 1. New and changed modules

| Module | Kind | Purpose |
|---|---|---|
| `app/core/lib/schedule.js` | new, pure (UMD: main, worker, renderer, tests) | Collection plan model: date ranges, weekdays, excluded dates, time windows (incl. overnight), validation with actionable messages, expansion to unique capture instants in the project time zone, counts, templates |
| `app/src/planrunner.js` | new, main process | Runs active plans for any number of projects: arms the next slot, serialises captures through one queue, refuses late captures, records every slot (scheduled time, actual time, duration, status) in `schedule/history.jsonl`, pause / resume / stop / skip, recovery after restart |
| `app/modules/explain/lib/metrics/registry.js` | new, pure (UMD) | Central metric registry (all fields of brief §18), reference list with verification status, methodology version history, `register()` for future modules (Mapbox validation) |
| `app/modules/explain/lib/explain.js` | new, main process | Calculation explorer back end: inputs, formula, substitution, result and contributing records for a metric in a context (project, snapshot, ward, link, corridor, filters), from stored results and the same functions that produced them |
| `app/modules/explain/lib/interpret.js` | new, pure | Rule-based "Understanding your results" and "What should I investigate next?" statements, each with its evidence |
| `app/src/dataquality.js` | new, main process | Completeness, missing timestamps, matching coverage, unobserved road length, attributes, ambiguity |
| `app/src/geoimport.js` | new, pure | WKT, coordinate CSV and Shapefile ZIP (SHP + DBF + PRJ) readers feeding the existing boundary review |
| `app/js/wizard.js` | new | Six-step New Project wizard (full screen) |
| `app/js/calendar.js` | new | Interactive multi-month calendar component |
| `app/js/timeline.js` | new | 24-hour and weekly timeline component |
| `app/js/schedview.js` | new | Schedule screen: status, controls, upcoming captures, history, recovery |
| `app/modules/explain/ui/explain.js` | new | Information icons, explanation panel (simple/technical), calculation explorer |
| `app/js/v3views.js` | new | Data Quality, Methodology & References and Help Centre screens; page guidance; guided/expert mode; tour |
| `app/modules/home/ui/home.js` | changed | Getting Started, status filters, card facts and actions |
| `app/modules/places/ui/aoieditor.js` | changed | Redo, external undo/redo state, `onKey` guard for full-screen pages |
| `app/core/ui/app.js` | changed | Grouped rail, new views, mode switch |
| `app/main.js`, `app/preload.js` | changed | IPC for plans, templates, explain, quality, registry, help, project duplicate/archive/size |
| `app/core/lib/projects.js` | changed | `status`, `archived`, `plan` fields carried through summaries; duplicate |
| `app/modules/trafficmap/lib/capture.js` | changed | Optional explicit slot label; late-fire guard in the legacy scheduler |
| `app/modules/links/lib/linkanalytics.js` | changed (additive) | Ward rows also return the length sums behind WCI and shares (no change to computed values) |

## 2. Collection plan (schema)

Stored in `project.json` as `plan` (schema v4; older versions ignore the field):

```json
{
  "version": 1,
  "timezone": "Asia/Kolkata",
  "dateRanges": [{ "id": "dr1", "name": "Weekday study", "from": "2026-12-21", "to": "2026-12-27",
                   "days": [1,2,3,4,5], "excluded": [{ "date": "2026-12-25", "reason": "Public holiday", "note": "" }],
                   "enabled": true }],
  "windows": [{ "id": "tw1", "name": "Morning peak", "start": "08:00", "end": "11:00", "intervalMin": 5,
                "ranges": null, "days": null, "enabled": true }],
  "startImmediately": false,
  "activatedAt": "2026-12-18T12:00:00.000Z", "state": "active" | "paused" | "stopped" | null
}
```

Rules:
- A **collection day** is a calendar date inside an enabled range, on one of its weekdays (0 = Sunday … 6 =
  Saturday), and not excluded.
- A window applies to a collection day when it is enabled, its `ranges` list is empty or contains the range, and
  its `days` list is empty or contains the weekday.
- Slots of a window: `start, start + I, …` while ≤ `end` (inclusive). Count = `floor((end − start) / I) + 1`.
  An **overnight** window (end ≤ start) runs from `start` on the collection day to `end` on the next day.
- Instants are computed in the plan's IANA time zone; unique by instant. A slot produced by several windows or
  ranges is captured once and keeps all its window and range IDs.
- Daylight-saving gaps: a local time that does not exist is skipped and reported; a repeated local time is
  captured once (first occurrence).
- The legacy `schedule` object is kept and filled with a summary (earliest start, latest end, shortest interval,
  first and last date) with `enabled: false`, so v0.2/v0.3 builds open the project without capturing a different
  schedule.

## 3. Plan runner and capture history

- `schedule/history.jsonl`: one JSON object per line, append-only: `{ slot, label, scheduledAt, startedAt,
  finishedAt, durationMs, status, error, windows, ranges, kind }`, status ∈ `captured`, `failed`, `missed`,
  `skipped`, `late-refused`, `retried`.
- Late guard: a slot is captured only if the capture starts within `tolerance = max(60 s, min(I/2, 10 min))` of its
  scheduled time; otherwise it is recorded as `missed` (reason) and the runner moves on. Missed slots are never
  filled with later observations.
- Recovery at start-up: slots between the last record (or activation) and now without a record are written as
  `missed` with the reason "Argus was not running or the computer was asleep".
- Concurrency: one capture at a time across projects (global queue). A slot waiting in the queue longer than the
  tolerance is recorded as `missed` ("another capture was still running").
- Status (derived): draft, scheduled, waiting, running, paused, completed, partial, failed, cancelled.

## 4. Metric registry and explanations

- One entry per displayed metric (brief §18 fields), plus `level` (data type: observed, derived, estimated,
  proxy, assumed, simulated) and `method` label (verified external methodology, standard mathematical calculation,
  Argus-specific derived metric, configurable empirical threshold, estimated value, experimental, external
  reference pending verification).
- References carry `status: verified | pending` with access date; nothing is cited as supporting a method unless
  checked.
- `docs/02_CALCULATION_INVENTORY.md` and the Methodology Reference Register are **generated** from the registry
  (`scripts/gen-metric-docs.js`), so the documents cannot drift from the app.
- The explorer never re-implements a formula in the renderer: `explain.js` returns inputs and results computed in
  the main process by the existing functions (`imaging.stats` rules, `obs.bin` bins, `linkanalytics.analyse`,
  `dashboard.build`), and flags any difference between a recomputed value and the stored one.

## 5. Order of work (priorities from the brief)

1. Registry + generated calculation inventory (ARG-002, ARG-017) — fixes the vocabulary for everything else.
2. Schedule engine + tests (ARG-009, ARG-011 core) — acceptance tests 08–11.
3. Plan runner + IPC + Schedule screen (ARG-011, ARG-010 UI).
4. Wizard with study area, dates, times, settings, summary (ARG-004…ARG-008, ARG-012).
5. Project Manager (ARG-003).
6. Explanations and calculation explorer (ARG-015, ARG-016), interpretation (ARG-019), data quality (ARG-020),
   methodology screen (ARG-018), guided mode and tour (ARG-013, ARG-014).
7. Documentation and DOCX/PDF build (ARG-021, ARG-022), tests and merge notes (ARG-025, ARG-026).
