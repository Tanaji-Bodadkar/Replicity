# Changelog

## After 2.8.0 — 2026-12-28

### Added
* **Ask Argus works with Gemini, too.** Settings takes a Gemini API key beside the one of Anthropic, and the button beside the title of
  Ask Argus chooses the model: six Gemini and three Claude models. Both get the same summary of the project and the same rules for answers.
  With only one key, its models are used without any further setting.
* **A click on the Network map opens that place on Google Maps** in the browser, with a pin and the traffic of this moment. Dragging and
  double-clicking work as before. The window of a spot opens from the list, or with Shift and a click on its ring.

### Changed
* **Sharper snapshots that can be zoomed in further.** New snapshots of Google Maps also keep the map one or two levels closer than the capture
  zoom: with zoom 15 up to zoom 17, four times as fine in each direction, with buildings, more names and short stretches of traffic. Argus
  chooses two levels up to 2,600 tiles per snapshot, otherwise one or none. A snapshot takes longer and needs more space; when rounds follow each
  other closely, the closest level is left incomplete rather than a round missed. The analysed picture and all figures stay the same,
  so small streets that Google Maps colours only close up are seen but not marked or counted.
  Settings → Look of the snapshots has the former amount as "Up to the capture zoom". Snapshots already stored keep their look.
* **New look of the rings around congested spots.** They are round, have a white edge, and show the level of the spot by colour and line width:
  amber moderate, red heavy, dark red severe (before: the same red rectangle for all). Worse spots lie on top, the numbers sit on the ring as
  badges, and the spot under the mouse glows. The same in Network, the spot window, Ask Argus and the MP4 film. Only the drawing changed, no figure.
* **One Export button for all of Argus.** *Export* in the title bar lists the sections (whole project, Dashboard, Network, Wards …), with the one
  of the open screen first; choosing a section shows what can be saved from it. The Export buttons of the single screens are gone. Every
  export still uses the days, times and filters of its own screen, and no longer needs that screen to be open. The workbook with
  wards and links, which Wards and Links both offered, stands under Wards. The files themselves are unchanged.

### Fixed
* **The list of projects in the title bar closes with a click outside.** It stayed open until an entry was chosen, and did not open under its
  button. All menus now also close with a click on the zoom buttons or the search box of a map.

## 2.8.0 — 2026-12-26

Snapshots look the way Google Maps shows them, and the program consists of 20 modules that work and fail independently of each other.
The figures are calculated as before. `docs/ARCHITECTURE.md` describes the modules and how a team works with them.

### Added
* **Snapshots with the look of Google Maps.** Google Maps draws its map anew for every zoom level: far away with few, thin lines, close up
  with more roads and names. Argus stored one level only and made it larger or smaller. Now each snapshot also keeps the map tiles of
  all levels from the zoom of the project up to the whole study area, in double resolution. Network, Snapshots, Spatial, the spot
  window and the MP4 film show them. Checked on 26 December 2026 against the Google Maps page at the same place and minute: same position to the
  pixel, and the same traffic colour wherever both show one.
* **Settings → Look of the snapshots**: one or two levels closer as well, or no further tiles at all.
* **Compare on Google Maps** on Network opens the same place at the same zoom in the browser. Google Maps shows the traffic of now, a snapshot
  that of its own time, so the two agree only right after a snapshot was taken.
* **Snapshots: Map, Original and Processed.** *Map* is the map as its service shows it, *Original* the picture that is analysed, *Processed* the congestion
  Argus found, drawn on the base map. When two snapshots are compared, both move and zoom together.
* **A module that does not work is switched off alone.** Its screen gives the reason, and everything else goes on. *Settings → Parts of
  the program* lists all 20 modules with their state, their errors, and the file and line of the last one.
* For developers: `npm run check:modules` checks the rules between the modules, `npm run test:module -- <module>` tests one of them,
  `npm run test:modules` really breaks each one and checks the rest, `npm run test:maps` tests the look of the map. A `.gitignore` prepares the
  folder for a repository of its own.

### Changed
* **Network shows the plain map first.** The red rings and their numbers are off in the *Traffic* and *Normal* view and on in the marked one.
  A different choice is kept for each view until Argus is closed. The surroundings of the study area are no longer dimmed.
* The map zooms in the steps of its service, so that its lines and names stay sharp. Snapshots taken with earlier versions have only
  the analysed picture; they look and zoom as before, and Network says so below the time (*Only one zoom level stored*).
* **A snapshot needs more requests, space and time**, because of the tiles for display. An area of 54 km² at zoom 16: 318 more tiles beside the
  198 that are analysed, 15 instead of 9 MB. The Capture screen and Start Capture show these numbers for your area and count them in their estimates.
* The tiles for display never hold up a capture: the analysed tiles come first, and what has not arrived when another round needs the
  time is left out. When the service refuses them, Argus asks again after an hour. The snapshot is stored in any case.
* The source code is divided into `app/core/` and `app/modules/<module>/`. The files of a project have not changed, apart from `view.bin` in each
  snapshot and `base/view/`. Version 2.7.0 opens such projects and ignores both.

### Fixed
* *Full size* in Snapshots always opened the first snapshot instead of the chosen one.
* Starting Argus while another version was still running, for example in the system tray, only brought that version to the front. Now
  Argus says which version is running and how to end it.

## 2.7.0 — 2026-12-25

Travel times from Mapbox, Start Capture with schedules, explanations for every figure, and a new manual.
`docs/TRAVEL_TIMES.md` describes the collection and the formulas.

### Added
* **Travel times of subpaths from Mapbox.** The collector script of the project is built in: same requests, limits, retries
  and checks, no Python and no terminal. Each reading keeps the project, capture, subpath, definition, scheduled time and the
  times of request and answer. Result files of the script can be imported.
* **Travel times screen**: travel time, typical time, delay, speed, reliability, congested length and coverage;
  charts by time of day, day, route and subpath; map, ranking, comparison of subpaths and of two periods, data quality and
  every single reading. Exports as CSV and as a package with a description of every column. The Dashboard report, the Excel
  report and the project package contain the travel times, too.
* **Start Capture**, also as a step of *New project*: Mapbox travel times or traffic map snapshots; start immediately, schedule
  for later, or a recurring capture with several date ranges, weekdays, excluded days and several time windows. The summary
  shows rounds, requests, the time zone and the next sessions before anything starts. The access token is stored like the other keys and
  masked in the log.
* **Captures run in the background** of the program, for every project: status, last and next collection, counts, errors,
  history of sessions and rounds, pause, resume, stop, change and start again. Missed rounds are recorded, not made up.
  Two captures that would collect the same thing at the same time are refused.
* **ⓘ beside every figure, chart, table column and setting** on all screens, in plain and in technical words, with *How was this
  calculated?*: the present inputs, their source, the formula, the steps, the result, what it means, and a check against the
  figure on the screen. Every figure states its assumptions and limits. Figures that are new, or can differ from 2.6.0, say so
  with the reason. Explained for the first time are, among others, the surroundings of a place, link sets, table columns, the
  size of the study area, sessions and requests of a capture, and all settings of Validation.
* **Manual in 13 chapters** with search over every section and figure, diagrams, pictures, worked examples and a glossary.
  *In the manual* in every explanation leads to its entry. Exports as HTML, PDF and Word.
* **Ask Argus knows the travel times**: averages, delays, one subpath at one time, rankings, two days compared. These answers are
  made on this computer. With Claude, the summary sent with a question contains the travel times, too.
* The project remembers a description and its place; *Project details* changes them.

### Faster with many snapshots and readings
Measured on a computer with 4 cores and 8 GB of memory; the results are the same as before.
* 500 snapshots of a large city: a filter on the Dashboard takes 0.7 instead of 3.9 seconds, Hotspots opens in 0.4 instead of 1.3,
  Links in 3.9 instead of 6.3, Snapshots in 0.6 instead of 1.4, Data in 0.3 instead of 1.1. A question to Claude is prepared in 0.6
  instead of 11 seconds. Each snapshot is read once, and a running capture is no longer held up meanwhile.
* 288,000 travel times are analysed in 6 seconds at first and in 0.4 to 2.5 seconds after that. Exports are written piece by
  piece and need a third of the memory.

### Changed calculations
These figures can differ from those of 2.6.0 for the same snapshots:
* **A snapshot without any traffic colour is missing data.** It is listed, but is part of no average, share, peak, hour, day
  or recurrence. Before, it counted as zero congestion and lowered them. Selections without such snapshots do not change.
* **Shares along roads and at junctions** (recurrence of a road, of a junction, of a stretch) use only snapshots that have
  traffic colours and are matched to roads, for the same reason.
* **Collection completeness** compares each day with the plan that was valid on that day. Before, it used the present daily
  schedule for all days. Without a known plan there is no figure.
* **The worst snapshot of a day** is chosen by the congested road length, or by the index when no length exists; before, the two
  could be mixed.
* **Snapshots marked invalid** are left out of the answers of Ask Argus, the line under the map, the comparison on Network and
  the videos, too. Before, only the analyses left them out.
* **The most congested roads** in Ask Argus and in the details of a snapshot name each road once, with its whole congested length.
  Before, a road could appear several times, once for each of its sections in OpenStreetMap.

### Fixed
* *Snapshot now* could take the snapshot in the project of the running schedule instead of the open one.
* Scheduled captures: a snapshot planned more than 24 days ahead was taken too early, after 24 days, and stored under the planned
  time. After sleep, a snapshot was taken late and stored under the old time. A schedule that had ended kept the computer awake.
* Times of snapshots and schedules followed the clock of the computer, not the time zone of the project.
* **A project folder that went away during a schedule** (drive unplugged, projects folder changed in Settings) ended the schedule
  without a word. A snapshot that was being taken at that moment was stored in a new folder in its place. Now the rounds are
  missed with the reason, Argus says so, and captures go on by themselves when the folder is back. Only creating or importing a
  project makes its folder. The projects folder cannot be changed while captures are active.
* When the projects folder could not be reached at the start, Argus ran without a window and without a message. Now the start
  screen names the folder, and the projects appear by themselves when it is back.
* A project that was deleted during the download of its road network came back as a folder without a project.
* *Project not found* did not say why. The message now names the cause: drive not connected, file missing, locked or damaged.
* Charts over several days (Hotspots, Links, Subpaths) had wrong hours on their axis.
* Keys in the addresses of map tiles were kept in the web cache; it could also return an old picture as a new snapshot. Traffic
  tiles are no longer cached, and the old cache is emptied once.
* `npm run package` would have put the folder of the collector script, with its recordings, and the pictures used as a model for
  Start Capture into the package for users. They are left out, and packaging stops when a file contains a key.
* The Subpaths screen took over 20 seconds to say that there are no subpaths.
* After ticking a checkbox, the keyboard shortcuts stopped working.
* The spot window called times without data "Free flowing"; the Network panel compared with a snapshot without data as if it
  were zero.
* The end of an opened calculation could lie below the edge of the window. Explanations now stay inside it. On the Data screen
  they show the present values, and the word "null" no longer appears in explanations, hints, the export window and the spot window.
* "Why it is useful" was answered with a word or two for many figures. Every answer is a sentence now, and rounds, snapshots and
  large numbers are written as on the screens.
* Reference data with speed ratios: class limits in the wrong order were accepted and gave wrong classes. They are refused.
* The details of a snapshot stay in place while checks run and new snapshots arrive.
* *Snapshots without road data* on the Data screen left out those matched to an older road network.
* Outdated names of time zones in the lists.
* **A damaged settings or project file was taken for an empty one** and overwritten at the next save: subpaths, link
  corrections, reviews and settings could be lost without a word. Such a file is now put aside and reported. A project whose
  `project.json` is damaged stays in the list, with the reason.
* Junctions were told apart by their number, which can change when the road network is downloaded again. Results of two
  networks could be mixed; now the position counts.
* A project exported as a folder contained its cache of small preview pictures.
* The import on the Validation screen could take a *travel time* column for the time of the observation, and read decimal commas
  only in the column of the values. It showed *not a class* for labels that it does read as a class.
* Lists on the Validation screen and in its report were cut without saying so.
* Charts of a day with snapshots in its last hour could not be drawn, and Ask Argus misread time windows up to midnight.
* One incomplete road in the answer of OpenStreetMap stopped the whole download of the road network. It is now left out and counted.
* Two road links with the same properties could get the same number after a new download of the road network.
* A link set with the column *road* was imported without its names.
* An answer of Claude that was cut off appeared as program code.
* Short explanations next to the pointer stayed on the screen after a window was closed with the keyboard.

`docs/BUG_REPORT_2.7.0.md` gives the cause, the correction and the check for each error, `TEST_RESULTS.md` what was tested, and
`KNOWN_LIMITATIONS.md` what is not possible.

## 2.6.0, portable package — 2026-12-24

Nothing in the application (`app/`) was changed.

### Added
* **One ZIP for Windows and Linux** (`npm run package`): extract, run `setup.bat` or `./setup.sh` once, and start ARGUS from
  the shortcut. Setup brings its own Node.js, installs the components, checks system libraries and ffmpeg, and can be
  run again to repair or update. A broken download of Electron is retried and continued where it stopped. Projects and
  settings stay outside the program folder, as before.
* `start-argus.bat` and `start-argus.sh`: report why ARGUS did not start instead of closing silently.
* `argus.env` in the settings folder: optional start-up settings, kept during updates.
* `npm run check`: finds files that are missing or differ in upper and lower case. Setup and packaging use it too.
* `README.md` with installation, use, troubleshooting and developer notes.

### Changed
* Electron is a normal dependency of the workspace instead of a development one, so that setup installs 70 packages
  instead of 320. All versions are the same.
* ARGUS also starts when run as root on Linux (without the browser sandbox, which does not work there).

### Fixed
* After extracting a new version over an old one, `scripts/install-app-deps.js` could keep the old libraries, because it
  compared file dates. It now compares the content of the lock file.

## 2.6.0 — 2026-12-19

The version number in the app, the source and the installer is now the same (2.6.0; the app said 0.2.0 before).

### Added
* **Windows installer** (`npm run dist:win`, `electron-builder.yml`): per user, choice of folder, desktop and Start-menu
  shortcuts, uninstaller that keeps projects and settings. Not signed.
* **Study-area check** (`app/src/areacheck.js`). A project named after one of the 13 cities Argus knows, but covering a
  place 100 km or more from it, is reported above every screen, on the project card and before a capture starts. Argus
  offers the right area (nothing is saved until it is confirmed) or a new project, and does not download the roads of
  the wrong city. *The area is right* silences it until the name or the area changes.
* **Status strip** (`app/js/status.js`): step, time, Cancel and Retry of the map data download on every screen, with the
  reason of a failure in plain words.
* **"Getting this project ready"** instead of empty screens in a project without snapshots: what is in place, what is
  missing, and the next step.
* **Data screen:** snapshots by day and hour, road matching coverage and unobserved road length.

### Changed
* The road download asks the OpenStreetMap server that answered last first; before, each query could wait again for a
  server that did not answer.
* Dashboard findings show the first three; the rest and the notes on the data open on request.
* Wards and Links show the study area while figures are read or missing, not the whole country or the previous project.
* Play controls are off when there is nothing to play.
* The manual search finds words in any order and shows the text around them.

### Fixed
* **Network:** the first snapshot of a project was shown as one flat colour when it was taken on another screen (the
  picture kept the scale of the empty screen). The picture also fits again when the window or a side panel changes size.
* **Snapshots without any traffic colour** (a blank map, or no live traffic there) were shown as 0 spots, index 0.00 and
  0 % slow, which reads as free flow, and could be answered as the least congested time. Network, Ask Argus, Snapshots,
  exported images and the time chart now say there is no data. The averages are calculated as before: such a snapshot
  still counts as zero in them until it is marked invalid, and Dashboard and Data now say how many there are. A selection,
  an hour or a day made only of such snapshots has no average instead of zero.
* **One snapshot or one hour** no longer reads as a pattern: the findings and the Peak hour card say that nothing can be
  compared yet. The figure itself is unchanged.
* **Manual:** the 2026-12-19 rebuild had dropped sections (Subpaths, keyboard and others) and contained two wrong
  statements. All are restored and corrected; 24 chapters.
* **Calculation explorer:** the area WCI compared the stored figure with itself. It is now worked out again from the road
  lengths. The peak hour explanation uses the same rule as the figure (at least 2 snapshots in the hour when the
  selection has 12 or more).
* **Reasons for missing figures:** peak hour, WCI and lengths said "needs the road network" also when it was there.
* Hotspots kept the details of the previous selection when the new one was empty.
* The Data screen could stay on an earlier selection when the filter changed while it was loading, and coloured
  completeness by limits that had no source (removed).
* Date filters showed "dd-12-2026" and refused other months.
* Metric registry: entries that are calculated are no longer marked as planned, and only existing screens are named.
* Tests: the MP4 checks no longer need `ffprobe`; the check that no Google readings are exported looked for the letters
  "gm" anywhere and failed on a road named "Rangmandir Road".

No calculation formula was changed.

## Before 2.6.0 (V3 work in this copy)

### Added — 2026-12-19 (usability & transparency)
* **Explain every figure.** An information icon (ⓘ) beside every key figure, chart and card opens a plain-language
  explanation with a Simple and a Technical level: what it is, why it matters, what the current value means, the
  formula, the data used, where the method comes from (with references), and its limitations. All from the metric
  registry.
* **"How was this calculated?"** Each figure can show its real inputs, formula and arithmetic for the current
  selection, and confirms the result matches the figure Argus stored.
* **Understanding your results.** A rule-based, plain-language summary at the top of the Dashboard (worst place and
  time, recurring links, what to look at next, data limitations), and a "What this chart tells you" line under each
  chart — generated from the actual data, with no good/bad judgement and no invented causes.
* **Data quality screen** — how complete and how well-observed the data behind the current selection is.
* **Methods & References screen** — "How Argus calculates results" for every metric (definition, purpose, inputs,
  formula, worked example, interpretation, assumptions, limitations, reference, implementation), a reference
  register and a glossary, all searchable.
* **Rebuilt in-app manual** (chapters + search) with a one-click download as a web page, a PDF, or an editable Word
  document. Manual, methodology, references and glossary all come from one source, so they match the app.

### Fixed — 2026-12-19
* Corrupted characters (mojibake) in the in-app manual text.

### Added — 2026-12-18
* **Links → Subpaths.** Import subpaths (start and end coordinates) from an Excel workbook (`.xlsx`, `.xlsm`) or a
  CSV/TSV file, or add them by hand (typed coordinates, map picking, Google Maps links, via points, opposite direction).
  Argus routes each subpath over the project's OpenStreetMap network, checks the route length against the reference
  length, and reads the traffic colours along the route in every snapshot of the selection: coverage, congested share,
  congestion index, congestion frequency, congestion hours, peak hour, and where along the route congestion recurs.
  Exports: by snapshot (CSV), summary (CSV), routes (GeoJSON), template (CSV). Method: `docs/SUBPATH_ANALYSIS.md`.
* Spreadsheet reader for XLSX (shared and inline strings, merged cells) and delimited text (`app/src/tableread.js`).
* Metric registry (`app/src/metrics/registry.js`): definitions, formulas, data sources, thresholds, references and
  limitations of the Argus metrics, including the new subpath metrics. (Now surfaced across the UI — see 2026-12-19.)
* In-app manual: *Subpaths* section and limitation.

### Fixed
* End-to-end test: two Validation steps could check the list before it had reloaded (timing race in the test only).
