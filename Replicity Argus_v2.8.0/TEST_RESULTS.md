# Test results

Recorded as run; nothing is copied from expectations. Environment unless noted: Ubuntu 24.04 (Linux 7.0.0-44), Node 22.24.0,
Electron 33.4.11 (`--no-sandbox` because of AppArmor), ffmpeg 6.1.1. Tests use temporary folders; real projects in
`~/Documents/Replicity Argus/Projects` were only read (the Lucknow checks use a copy).

## 2026-12-29 — After 2.8.0: menus close with a click outside

Same computer, with no other Argus open. Only the suites that touch the change were run; it is not in `ARGUS-2.8.0.zip`.
The two new checks of Start Capture (part *manage*) failed before the fix.

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **324 pass, 0 fail, 4 skipped** |
| Start Capture | `node test/e2e/run-e2e-capture.js` | **44 / 44 pass** |
| Travel times | `node test/e2e/run-e2e-traveltimes.js`, each part by itself | **134 / 134 pass** |
| Explanations | `node test/e2e/run-e2e-explain.js` | **93 / 93 pass** |

## 2026-12-26 — Version 2.8.0

Computer: 4 cores, 8 GB of memory, with Argus 2.7.0 collecting travel times at the same time. All projects are made by the tests or are copies.
Every suite was run with the program files that are in `ARGUS-2.8.0.zip` (compared file by file). Unit, integration, main window, look of the
snapshots and broken modules were run once more from the unpacked ZIP. The windows were drawn on a virtual screen (Xvfb, 1920 × 1200). After these
runs only this report was changed, and one unit test, which now removes its temporary folders; all unit tests were then run again.

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **319 pass, 0 fail, 4 skipped** (one needs the v0.1 source folder, three recordings of the user) |
| Integration | `npm run test:integration` | **19 pass, 0 fail, 1 skipped** (the v0.1 folder) |
| Main window test | `node test/e2e/run-e2e.js` | **75 / 75 pass** |
| Subpaths | `node test/e2e/run-e2e-subpaths.js` | **21 / 21 pass** |
| First steps | `node test/e2e/run-e2e-first-steps.js` | **23 / 23 pass** |
| Start Capture | `node test/e2e/run-e2e-capture.js` | **42 / 42 pass** |
| Travel times | `node test/e2e/run-e2e-traveltimes.js` | **122 / 122 pass** |
| Several days | `node test/e2e/run-e2e-days.js` | **37 / 37 pass** |
| Project folders | `node test/e2e/run-e2e-folders.js` | **24 / 24 pass** |
| Explanations | `node test/e2e/run-e2e-explain.js` | **93 / 93 pass** |
| Look of the snapshots (new) | `npm run test:maps` | **71 / 71 pass** |
| Broken modules (new) | `npm run test:modules` | **517 / 517 pass** |
| Rules between the modules (new) | `npm run check:modules` | **0 faults** in 20 modules |

### Snapshots and Google Maps side by side
On 26 December 2026 at 20:52, a public place in Mumbai. Argus took a snapshot, and the Google Maps page with its traffic layer was photographed in a
browser at the same place, zoom and minute. Both pictures were compared pixel by pixel, without the parts that the controls of either program cover.

| | Zoom 14 | Zoom 15 |
|---|---|---|
| Position | the same to the pixel | the same to the pixel |
| Traffic colour, where both show one | the same class in 100 % | the same class in 100 % |
| Colour of land, water and other plain areas (at most 10 of 255 steps apart) | the same in 100 % | the same in 100 % |
| Traffic colours of the page that Argus shows as well (green, amber, red, dark red) | 97, 96, 95, 97 % | 97, 93, 98, 97 % |
| All pixels with the same colour (at most 10 of 255 steps apart) | 78 % | 77 % |

* What differs lies at the edges of lines, at names and at symbols (99.9 % of the different pixels). The page writes some names in other places,
  shows other shops, and draws its lines a little thinner.
* The same comparison without the internet is part of `npm run test:maps`: in a window with double resolution, every tile on the screen equals the
  tile of the test server pixel by pixel, on Network at every zoom level, and in Snapshots, Spatial, the spot window and the MP4 film.
* Version 2.7.0 opened the new snapshots without an error.

### A module that is broken
`npm run test:modules` starts copies of the program in which two modules at a time are really broken: a script that stops, a typing error, a missing file,
a missing folder, a `module.json` that is cut off. All 20 modules are broken once in the main process and once in the window. Every time the
program starts, the broken part says so, and every other screen, the settings, the manual, the exports, Ask Argus, a new project and a new capture
work without an error. One more run adds the example module of `docs/ARCHITECTURE.md`; it works as soon as its folder is there.

### The figures are the same as in 2.7.0
Two real projects (copies, without a network) were opened in both versions. Everything the screens ask the program for was asked for, with five
different filters: Dashboard, every snapshot, links, hotspots, subpaths, travel times, wards, places, validation, and all exports.
* 4.4 million values are identical. Different are only times, folders, the name of the version, and two new fields that belong to the tiles for display.
* 567 exported files, counted with those inside of workbooks and archives, have the same content. The text of the PDF reports of the larger project is the same, too.
* Both versions need the same time for it (32 and 33 s for the larger project).

### Would the tests notice a fault?
* 22 protections were taken out of the program one after the other, among them those that keep a broken module from the others and those that keep the
  tiles for display from delaying a capture. The tests noticed all 22.
* Each of the 28 rules of `npm run check:modules` was switched off once. The tests noticed all 28.
* An area with more than 500 tiles at its zoom: with the state before the correction 5 of the 10 checks fail, now none.

### The ZIP
* It was unpacked into a folder whose name contains spaces, an umlaut, brackets, `&`, `$` and `%`, with an empty home folder and no Node.js.
* During the setup the network of the computer failed. The setup tried again seven times, kept the 52 MB it had, and said what to do. The second run
  finished it in 7 s, with a copy of Electron that was on the computer: 566 MB on the disk, shortcut made, Electron runs. `./start-argus.sh` opens
  the window.
* The 346 files were searched: no access token, no `.env`, no private mail address, no path of this computer, no collected data of a project.

### A collection that runs while the version is changed
A copy of a project in which 2.7.0 was collecting travel times every 10 minutes was opened in 2.8.0, with a test server in place of Mapbox. The
collection went on by itself: its next round came at the planned time (round 37 after 36, 296 readings after 288, no error).

### Not tested
* A real Windows computer, and macOS. The scripts for the setup are those of 2.7.0.
* Google Maps side by side at other places and zoom levels, and on a screen with more than 100 % scaling. The tests at double resolution use a test
  server.
* How Google reacts to the larger number of requests over days. Refused requests were simulated.
* Snapshots from TomTom look as before: no tiles for display are stored for them.
* The real Mapbox service was not used again. The file that asks it (`mapbox.js`) is the one of 2.7.0, without a change.

## 2026-12-25 — Version 2.7.0

Computer: 4 cores, 8 GB of memory, with another copy of Argus capturing at the same time. All projects are made by the tests or are
copies. Every suite was run from the files of `ARGUS-2.7.0.zip`, unpacked into an empty folder (its name contains spaces, an umlaut, brackets,
`&`, `$` and `%`) and set up there with `./setup.sh`. The windows were drawn on a virtual screen (Xvfb, 1920 × 1200). After these runs only
two documents were changed: this report and `KNOWN_LIMITATIONS.md`.

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **287 pass, 0 fail, 4 skipped** (one needs the v0.1 source folder, three the recordings below) |
| Integration | `npm run test:integration` | **18 pass, 0 fail, 1 skipped** (the v0.1 folder) |
| Main window test | `node test/e2e/run-e2e.js` | **75 / 75 pass** |
| Subpaths | `node test/e2e/run-e2e-subpaths.js` | **21 / 21 pass** |
| First steps | `node test/e2e/run-e2e-first-steps.js` | **20 / 20 pass** |
| Start Capture (new) | `node test/e2e/run-e2e-capture.js` | **42 / 42 pass** |
| Travel times (new) | `node test/e2e/run-e2e-traveltimes.js` | **122 / 122 pass** |
| Several days (new) | `node test/e2e/run-e2e-days.js` | **37 / 37 pass** |
| Project folders (new) | `node test/e2e/run-e2e-folders.js` | **24 / 24 pass** |
| Explanations (new) | `node test/e2e/run-e2e-explain.js` | **93 / 93 pass** |

What was asked to be tested, and where:

| Subject | Tests |
|---|---|
| Creating projects, with and without a capture | first steps, Start Capture (*create*), main window test |
| Capture at once, later, recurring | Start Capture (*create*, *schedule*), `capturejob.test.js`, `capturerunner.test.js` |
| Pause, resume, stop, change, history, restart of the program | Start Capture (*manage*), `capturerunner.test.js` |
| Crash, standby, lost network, refused token, two programs, overlapping captures | `capturerunner.test.js` with a simulated clock and network |
| A project folder that is out of reach, full, renamed or deleted, also during a capture | Project folders, `captures.test.js`, `capturerunner.test.js`, `jsonfile.test.js` |
| Retrieval from Mapbox | the module against the original Python script with the same answers (`mapbox-script.test.js`), the way from an answer to the sentence on the screen (`mapbox.test.js`), a test server in the window tests, three answers of the real service (below) |
| Analysis of subpaths and road links | `ttanalysis.test.js`, `subpaths.test.js`, `links.test.js`, travel times, subpaths |
| Filters and dates | `dashboard.test.js`, integration (*filters*), travel times (*select*) |
| Explanations and "How was this calculated?" | Explanations: every ⓘ that can be seen on the screens is opened in the real window; it stays inside it, names its data source and meaning, and agrees with the figure of the analysis. All 210 entries that belong to a screen were opened there. Integration: every figure is worked out again from its values. `explanations.test.js`: the texts against the source code |
| Findings and notes below charts | `v3-explain.test.js`, `ttexplain.test.js` |
| Import and export | travel times (*import*, *export*), several days (*archive*), integration |
| Manual | `manual.test.js`, `v3-manual.test.js`, first steps |

### The ZIP
* Setup on Linux with an empty home folder and no Node.js: finished after 20 to 147 s, depending on the network; 565 MB on the disk,
  shortcut made, Electron starts.
* The 229 files were searched: no access token, no `.env`, no private mail address, no path of this computer, no collected data of a
  project.
* `setup.bat` and `setup.ps1` were not run on a real Windows computer.

### Errors of 2.6.0, reproduced with its source
The program of 2.6.0 was started from a copy, with copies of test projects:
* A drive was unplugged while a schedule was running. 2.6.0 made a new project folder without `project.json`, stored the snapshot there, and
  ended the schedule without a message. 2.7.0 records the round as missed, says so, and goes on when the drive is back.
* A project with a snapshot without any traffic colour: 2.6.0 counts it as zero. Of 30,987 values 819 differ in 2.7.0 for this
  reason: means are higher, shares and peaks leave the snapshot out, times without data are empty instead of 0. Apart from these only the
  completeness (empty for days without a plan) and corrected texts are different.
* Dashboard: 12 of 19 opened calculations reached below the window, by up to 275 pixels, and 18 contained the word "null". A second ⓘ of the
  same figure only closed the first one. Data screen: no explanation showed the present value.
* Speed ratios with class limits in the wrong order were accepted. A ratio of 0.6 became "Free" instead of "Slow".
* The details of a snapshot disappeared for a moment and moved when a check finished.

### Checked against independent data
* **The user's own recordings and report** (read only): 24 of 24 tests in three files. The built-in collector and the Python script write the
  same rows for the same answers. The analysis reproduces the daily means and differences of the user's report: 200 readings, 8 subpaths.
  None of the 256 recorded readings is marked as possibly without live traffic.
* **Explanations:** 1,311 calculations were written out on real and synthetic projects. 1,139 have a stored figure to compare with, and
  none disagrees.
* **Before and after the work on speed:** the answers are identical for 748 requests on travel times, for the lists, days, rankings and
  Ask Argus texts of 500 snapshots, and for the exports and analyses of two real projects (copies).

### The real Mapbox service
Once, on 25 December 2026, with the consent of the user: the finished program in its own window, a new project with three of the
user's subpaths, 8 route requests and 1 check of the token.
* The token was accepted. It is in none of the 106 files of the run, and no window shows it.
* First round: 3 of 3 answered, in 1.9 to 2.3 seconds. Travel time, typical time, length, route line, congestion levels and the
  distance to the road are stored exactly as answered. The lengths are those recorded with the script (5,663, 5,732 and 1,437 m).
  Every key figure on the screen equals its own calculation.
* Second round (3 requests) and two subpaths with via points (2 requests): **no answer** within 30 seconds, because the network of the
  computer failed. Argus recorded the readings as failed and kept the first round. Both cases are therefore **not** confirmed with
  the real service.
* Weaknesses found with it and corrected (`docs/BUG_REPORT_2.7.0.md`): the message did not name the reason of the failure, the list
  showed it as a code, and missing congestion levels were taken for missing live traffic. The stored answers were then opened again
  in the corrected program.
* Mapbox gave no congestion level for any of the three roads.

### Computer in another time zone
Project in India, computer set to New York: Start Capture *schedule* and *manage* 25 / 25, travel times *figures*, *select* and
*chat* 86 / 86, several days always.

### Speed
500 snapshots of a large city (12,175 road links), time until the screen is ready:

| Step | 2.6.0 | 2.7.0 |
|---|---|---|
| Open the project | 1.5 s | 2.0 s |
| Dashboard, first time | 5.8 s | 4.1 s |
| Dashboard, change a filter | 3.9 s | 0.7 s |
| Hotspots | 1.3 s | 0.4 s |
| Links | 6.3 s | 3.9 s |
| Snapshots | 1.4 s | 0.6 s |
| Data | 1.1 s | 0.3 s |
| Prepare a question to Claude | 11 s | 0.6 s |

Travel times (new in 2.7.0): 288,000 readings are analysed in 6.1 s at first and in about 2.5 s again, one day of them in 0.4 s; exports take 11 to 12 s
and up to 0.5 GB of memory. 864,000 readings: 19 s at first, 8.7 s again, up to 1.4 GB.

### Not tested
* **The real Mapbox service beyond three answers:** a second round, via points, and captures over a longer time.
* **Claude.** Ask Argus was tested against a test server, not with the real service.
* Captures over several days in real time. The tests use a simulated clock for that; the longest real capture took two minutes.
* Standby of a real computer (simulated), macOS, and a real Windows computer.

## 2026-12-24 — Portable package

All runs use the files extracted from `ARGUS-2.6.0.zip`. Environment: Ubuntu 24.04 (Linux 7.0.0-44, x64), empty home folder,
no Node.js on the path, folder name with spaces, umlaut, brackets, `&`, `$` and `%`.

| Application | Result |
|---|---|
| Unit | **132 pass, 0 fail, 1 skipped** (needs the v0.1 source folder) |
| Integration | **14 pass, 0 fail, 1 skipped** (the same folder) |
| Main end-to-end | **63 / 63 pass** |
| Subpaths end-to-end | **21 / 21 pass** |
| First steps end-to-end | **17 / 17 pass** |

| Setup, start and packaging | Result |
|---|---|
| ZIP: integrity, permissions of the shell scripts, no installed components inside | pass |
| Linux: setup with all downloads | pass; 74 s, 562 MB |
| Linux: start from terminal and applications menu, second start, setup again, uninstall | pass; projects and settings stay |
| Linux: start after an update without setup | asks for setup, works afterwards |
| Linux: no internet, damaged download, missing files, read-only folder, start before setup | clear message |
| Electron download from an unreliable server: silent, cut off, stalled, no resuming, damaged once | recovers, continues where it stopped |
| The same: always damaged, error 404, connection refused, never answering | stops with a clear message, no damaged file left |
| Electron download over a real connection that often dropped out | pass at the fourth attempt |
| Windows parts in Wine 9 (Windows 10 mode): `setup.js`, start with `start-argus.bat`, bundled ffmpeg, folders, uninstall | pass, without shortcuts: Wine has no PowerShell to create them, and setup says so |
| `setup.ps1`: rules for Windows PowerShell 5.1; run with PowerShell 7.7 on Linux and simulated Windows settings | no findings; pass |
| Windows shortcuts: the PowerShell commands, with stand-ins for the Windows objects | pass |

Earlier the same day, with the v2.4.2 application because the 2.6.0 source was not complete yet, and not repeated: new version
extracted over an old one, refusal of `sudo`, missing system libraries (simulated), error window without a terminal, all
branches of the two batch files in Wine, and `electron-builder --dir --linux` with the changed `package.json`. All passed.

### Not tested
* A real Windows computer: `setup.ps1` in Windows PowerShell, the shortcuts, SmartScreen.
* Other Linux distributions. Only the package names were checked (Debian, Ubuntu 22.04, Fedora, Arch, openSUSE).
* 64-bit ARM; installing ffmpeg with winget; a network with a proxy.

## 2026-12-19 — Version 2.6.0 on Windows

Environment: Windows 11 (10.0.26300) x64, Electron 33.4.11, bundled ffmpeg 9.0.2. All runs on copies of the projects or on
synthetic ones. All suites were run on the same source the installer was built from.

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **132 pass, 0 fail, 1 skipped** (needs the v0.1 source folder) |
| Integration | `npm run test:integration` | **14 pass, 0 fail, 1 skipped** (the same folder) |
| Main end-to-end | `node test/e2e/run-e2e.js` | **63 / 63 pass** |
| Subpaths end-to-end | `node test/e2e/run-e2e-subpaths.js` | **21 / 21 pass** |
| First steps end-to-end (new) | `node test/e2e/run-e2e-first-steps.js` | **17 / 17 pass** |

### Installer and installed program
* Silent install, install over an existing copy, and uninstall: exit 0; program folder, shortcuts and the entry in
  Installed apps removed; older shortcuts and all 163 files of the real projects folder unchanged.
* 95 application files in the package identical to the source (only `package-lock.json` is left out).
* Installed program on a copy of Chh. Sambhajinagar (23 snapshots): every screen opened, MP4 export with the bundled
  ffmpeg, no error in the log.
* Real data, new project "Ujjain" (36 km²): place search, road and land-cover download (2 min, first attempt), one live
  snapshot, road matching (21.5 of 92.8 km congested), links. A 262 km² area (Lucknow) took 3 min with one automatic retry.

### Figures against v2.4.2
The same project copies opened in both versions: 665 Dashboard values compared (key figures, per snapshot, hour, day,
road class, corridors, link totals), **0 different**. Made on the build before the last wording changes, which touch no
calculation. Delhi has no road network, so only its pixel figures are part of this.

### Not tested
* The installer by hand with its windows (only the silent mode), on another computer, or on Windows 10.
* Linux and macOS for this version.
* Ask Argus with a real Anthropic key; TomTom (no key); a scheduled capture over a whole real day.
* The exported manual in Word and the look of its PDF pages (file structure and text were checked).

## 2026-12-18 — Subpaths feature

| Suite | Command | Result |
|---|---|---|
| Unit (all) | `npm run -s test:unit` | **90 / 90 pass** (6.5 s): the 79 earlier tests + `subpaths.test.js` (8) + `metrics-registry.test.js` (3) |
| Integration | `npm run -s test:integration` | **15 / 15 pass** |
| Full end-to-end (existing) | `node test/e2e/run-e2e.js` | **63 / 63 pass** after the race fix below (119 s) |
| Subpaths end-to-end, synthetic project | `node test/e2e/run-e2e-subpaths.js` | **21 / 21 pass** |
| Subpaths end-to-end, copy of the Lucknow project + `lucknow/Phase1_Subpaths_Start_End_LatLong.xlsx` | `node test/e2e/run-e2e-subpaths.js --project <copy> --table <xlsx>` | **21 / 21 pass** |

### Full end-to-end: one check failed twice before the fix

`a link opens Validation filtered to it` failed in two runs with the new code (62 / 63 each) and passed in one run of
the untouched v2.4 baseline (63 / 63). Cause, from the code: `A.openValidation()` sets the link filter and switches the
view at once, while the list reloads after an asynchronous call (`argus.validation.run`); `#vaBody` carries
`lv-loading` until then and still shows the previous (ward-filtered) items. The test checked the list as soon as the
view had switched (after 1–4 ms in the failing runs, 81 ms in the baseline run). The two Validation waits in
`test/e2e/run-e2e.js` now also wait for `lv-loading` to clear; the check itself is unchanged and still compares the
rendered items with the link-filtered data. With the fix: 63 / 63, the link check passing after 61 ms. The subpath
changes do not touch this path (Links → Validation button, `modules/validation/ui/validation.js`).

### What the subpath tests cover

* Unit: XLSX with shared strings, merged route cells and title rows above the header (Phase-1 layout); two header rows
  ("Start" over "Latitude | Longitude", v4.5 layout); a results CSV with one row per collection time (merged into one
  subpath; `subpath_id` preferred; `distance`, not `api_distance`); CSV quoting and `;` delimiters; swapped
  latitude/longitude corrected with the project area; Google Maps directions links; rows without coordinates skipped
  with a reason; store update by ID on re-import, reverse, removal kept aside; routing on a synthetic grid (one-way
  street: 800 m eastbound, detour over 1700 m westbound flagged as a mismatch; two-way street both ways; via point;
  snap distance; no road within the joining distance; main-road preference); measurement (100 m not observed,
  600 m free, 100 m each slow/heavy/severe → coverage 0.9, congested share 1/3, index (0.4·100 + 0.75·100 + 100)
  ÷ 900 × 100, longest stretch 200 m); missing and stale snapshots kept out; validity and congestion thresholds;
  profile along the route; CSV and GeoJSON exports; local time with UTC offset.
* End-to-end (real app, real mouse and keyboard events): empty state; import dialog through the file picker
  (`ARGUS_OPEN_FILE`); list (every subpath routed; only subpaths drawn); detail (route check, series); colouring by one
  snapshot; a Google Maps directions link pasted into the form fills start and end; a point typed as
  "longitude, latitude" is recognised, flagged and routed; adding by hand with the opposite direction; the title of a
  subpath without a name is not repeated; exports (by-snapshot CSV columns and row count, summary CSV, GeoJSON valid
  per RFC 7946) checked outside the app; definitions stored in the project folder; *All links* returns to the links; the manual has the Subpaths section
  and the limitation.

### Lucknow check (copy of the project, 17 snapshots)

All 8 subpaths of `Phase1_Subpaths_Start_End_LatLong.xlsx` were imported and routed within 5 % of the reference length
(−1.59 % to +2.12 %; joining distances 0.1–6 m). Routing the 8 subpaths took 16 ms after the graph was built (284 ms
for 8,862 roads); analysing 17 snapshots took 44 ms. Per-subpath results: `docs/SUBPATH_ANALYSIS.md`.

### Not tested

* Windows (not available here). The feature uses `path.join`, Electron dialogs and no shell commands.
* `node test/e2e/run-e2e.js --online` (live place search on Nominatim): not needed for this feature, not run.
* Live traffic collection: not run (the feature reads stored snapshots).
* Large projects (thousands of snapshots): not measured. Reading `obs.bin` per snapshot is the main cost.

## Earlier (V3 audit, 2026-12-18, before any change)

Baseline of the v2.4 source: unit 79 / 79, integration 15 / 15 (see `docs/01_SYSTEM_AUDIT.md`).
