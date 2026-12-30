# Replicity Argus — 04 UI/UX Audit (V3 programme)

Audit date: 18/12/2026, by reading every renderer module (`app/js/*.js`, `app/core/css/app.css`) and the e2e
screenshots of the previous sessions' runs. Reference persona: a new intern with no GIS or transport background,
on a 1366 × 768 laptop.

## 1. First launch and project screen (`modules/home/ui/home.js`)

| # | Finding | Impact | V3 change |
|---|---|---|---|
| U1 | Project screen opens first (good). Header says only "Projects"; nothing explains what Argus does. | A beginner does not know where to start | Getting Started band with the one-paragraph introduction and four quick actions |
| U2 | Filters are technical (Capturing / With snapshots / No snapshots / Other folders) | The question "which studies are still collecting?" needs two clicks | Status filters: All, Recent, Scheduled, Running, Completed, Draft, Archived |
| U3 | Cards show snapshots, area, wards, dates; no expected captures, next collection, storage location or size | Progress of a study cannot be read from the card | Status badge, captures *n of m expected*, next collection, folder, size (computed on demand) |
| U4 | No Duplicate, Archive or Export on the card | Repeating a study means redrawing it | Card menu: Open, Rename, Duplicate, Archive/Unarchive, Export, Remove from recent, Delete (confirmation kept) |

## 2. New project (`modules/home/ui/newproject.js`)

| # | Finding | Impact | V3 change |
|---|---|---|---|
| U5 | One modal mixes name, search, drawing, import and time zone; scheduling happens later on another screen | The user creates a project without knowing what happens next; schedule is easy to forget | Six-step full-screen wizard with a stepper, two panels and persistent Back / Next / Save as draft / Cancel |
| U6 | Map drawing tools live in the left form; dragging the map while a rectangle tool is armed draws instead of panning, without a visible mode | Accidental boxes | Separate Navigate / Rectangle / Polygon / Edit modes on a map toolbar, with an instruction bar that names the active mode |
| U7 | Import only through a file dialog; KML/KMZ/GeoJSON only | Users with a Shapefile or WKT get no help | Drag-and-drop onto map or panel; adds Shapefile ZIP, WKT and coordinate CSV; clear errors for unsupported CRS |
| U8 | No redo; undo only | Mistakes are costly | Undo / Redo in panel and toolbar (Ctrl+Z / Ctrl+Y) |
| U9 | Live info is area only | No sense of workload | Area, perimeter, bounds, wards, capture tiles, storage per capture (labelled estimates) |

## 3. Scheduling (`modules/captures/ui/captureview.js`, Schedule card)

| # | Finding | Impact | V3 change |
|---|---|---|---|
| U10 | One daily window, every day between two dates; no weekdays, exclusions or several windows | Weekday-only and AM+PM studies impossible without manual stops | Date ranges with weekdays and excluded dates on an interactive calendar; several named time windows on a 24-hour / weekly timeline |
| U11 | The capture count is shown only in the start confirmation | Users do not see the effect of their choices | Live schedule summary next to every change; "How is this calculated?" |
| U12 | Start/Stop only; no pause, skip or upcoming list; history is a text log | No control over a running study | Schedule screen: status, Pause / Resume / Stop / Skip next, upcoming captures, history with scheduled vs actual time, missed and failed captures with recovery options |

## 4. Analysis screens

| # | Finding | Impact | V3 change |
|---|---|---|---|
| U13 | Key figures have a one-line hover definition; tables and charts have none | "What is a WCI of 34?" has no answer in the app | Information icon on every key figure, chart heading and main table column; explanation panel (simple and technical) from the metric registry |
| U14 | No way to see how a figure was computed | Results cannot be verified | "Show calculation" with the backend's actual inputs, formula, substitution and result for the current selection |
| U15 | No narrative | Beginners do not know what the numbers mean | "Understanding your results" and "What should I investigate next?" on the Dashboard, rule-based and traceable |
| U16 | Data quality is one table at the end of the Dashboard | Gaps go unnoticed | Data Quality screen with completeness, missing timestamps, matching coverage, unobserved length and warnings |
| U17 | Methodology lives in Markdown files outside the app | Not reachable by users | Methodology & References screen and Help Centre inside the app |
| U18 | Rail has 9 numbered screens plus Manual; no grouping | New screens would overflow at 768 px | Grouped, scrollable rail; existing keys 1–9 unchanged; new screens appended |

## 5. General

| # | Finding | V3 change |
|---|---|---|
| U19 | No beginner/expert distinction | Guided mode (default) with page guidance banners; Expert mode hides them and opens technical explanations first |
| U20 | No onboarding | Optional 8-step product tour (skip, restart, disable) |
| U21 | Error messages are mostly specific already (good); schedule errors are terse ("The daily end time must be after the start time.") | Schedule validation explains problem and fix, and offers overnight collection |
| U22 | DD/MM/YYYY and 24 h already used app-wide (`fmt.dmy`, `--lang=en-GB`) | Kept; the time editor adds an optional 12-hour display |
| U23 | Colours: severity colours consistent (`--slow/--heavy/--severe`); navy + orange brand | Kept; new screens use the same tokens; no TomTom branding |
