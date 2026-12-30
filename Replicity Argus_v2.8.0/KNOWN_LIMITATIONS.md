# Known limitations

Limitations of the existing analysis are listed in the in-app manual (*Limitations*) and in `docs/01_SYSTEM_AUDIT.md`.
This file adds those of the V3 work and of the versions since 2.7.0.

## Look of the snapshots

* **A snapshot shows its own time, Google Maps shows now.** The two agree only right after a snapshot was taken. Google Maps has no page with the
  traffic of an earlier moment, so an older snapshot cannot be compared with it.
* **Snapshots taken before 2.8.0 keep their look.** They have only the analysed picture of one zoom level, which becomes blurred when it is made
  larger or smaller. The missing levels cannot be added later: the service gives only the traffic of now. Network marks these snapshots with
  *Only one zoom level stored*.
* **Names and symbols can lie elsewhere.** The page of Google Maps places some names, shields and symbols itself, and shows more places the closer
  one looks. Argus shows the tiles of the same service. Roads, traffic colours and position are the same: compared on 26 December 2026 at zoom 14 and 15, all
  places where both show a traffic colour had the same one.
* **Closer than the project's zoom** the map is made larger, unless *Settings → Look of the snapshots* stores one or two levels more. Each of them
  needs about four times the tiles of the one before.
* **Very large areas.** No tiles for display are stored for a zoom level with more than 500 of them. At the zoom of the project the analysed
  picture is shown there instead. It has the same tiles in single resolution, so on a screen with more than 100 % scaling this level is less
  sharp. A time-lapse shows the next level, enlarged.
* **More requests.** With the tiles for display a snapshot asks the service 2.6 to 6 times as often as in 2.7.0, for example 516 instead of 198 times for
  54 km² at zoom 16, and 72 instead of 12 times for 8 km² at zoom 15. The Capture screen shows the numbers for your area.
  *Settings → Look of the snapshots* switches the tiles for display off.
* **TomTom** delivers its traffic lines separately from the map. Its snapshots have no tiles for display and look as before.
* The terms of Google do not allow automated capture or storage of its map tiles, neither those that are analysed nor those for display.
  The README says what follows from this.

## Modules

* **All modules share one main process.** A module that stops with an error is switched off or fails alone. One that runs in an endless loop there, or
  uses up all memory, stops the whole program. Long calculations belong in `worker.js` of the module (`docs/ARCHITECTURE.md`).
* The calculations of all modules share one analysis worker. When one of them crashes it, requests of others that are running at that moment fail
  too, with a message; the worker starts again with the next request.
* In the window, all scripts share one page. An endless loop there makes the window stop responding; captures go on.
* A fault in `app/core/` concerns all modules.

## Travel times from Mapbox

* **Estimates of Mapbox, not measurements.** Mapbox calculates the travel time from its own traffic data. Argus cannot check it;
  for that, compare with trips of your own (Validation screen, or an import of measured times).
* **No free-flow time.** The *typical time* is not one: Mapbox estimates it from past observations for the same place and time of a
  typical week, so it contains everyday congestion. Travel Time Index and planning time index use a low-traffic reference (median
  between 23:00 and 05:00), are marked as estimated, and need readings at night.
* **No past traffic.** Mapbox gives no earlier observations. What was not collected stays missing.
* **Free-flow, volume and queue length** are not available from this service and are not calculated.
* **Silent fallback.** Where Mapbox has no live traffic, it uses the typical traffic and does not say so. Argus marks readings whose
  travel time equals the typical time, or that have no typical time. Mapbox can also combine both along one route. This cannot be
  recognised, and a jam on the part without live traffic does not show in the delay.
* **Congestion levels can be missing.** On three roads tested in India on 25 December 2026, Mapbox answered "unknown" for every piece
  of the route. The *congested length* of the travel times then stays empty. Travel times and delays are not affected. Which roads are
  congested can still be read from snapshots of the traffic map.
* **Little checked with the real service.** Of 8 requests, 3 were answered before the network failed. A second round, via points and
  long captures were checked only against a test server.
* **Route changes.** Mapbox chooses the fastest route in each round, so the line of a subpath can change. The share of the main
  route and the length check show it; via points fix the route.
* **Requests cost money** and are limited to 300 per minute and token. Argus shows the number beforehand and stops at the limit you
  set, but does not see your bill or other programs that use the same token.
* **Terms.** No rule on storing results of the Directions API was found in the public documentation. Read the terms of Mapbox, or
  ask Mapbox, before publishing or selling collected data.
* **Reference pending.** The page of the FHWA with the definitions of the reliability indices could not be opened when this
  version was made; the register says so.

## Captures

* They need the computer: on, awake, online, and Argus running (its window may be closed). Missed rounds are listed.
* All times come from the clock of the computer. Argus does not check it: if it is wrong, the times of readings and snapshots are
  wrong by the same amount. Switch on the automatic time in the settings of the system.
* A round more than 60 seconds late is recorded as missed. The script allowed 5 seconds; Argus allows more because several
  captures can share one queue.
* Rounds of all projects share one queue per source. Many large captures at the same minute can make rounds late or missed;
  the Start Capture window warns when one round alone takes longer than its interval.
* Traffic map snapshots cover the whole study area; a part of it cannot be chosen for a capture.
* While a project folder is out of reach (drive unplugged, disk full), its rounds are missed. Nothing is collected in another place
  meanwhile.
* A network drive that answers very slowly can hold up the list of projects on the start screen.

## Subpaths (Links → Subpaths)

* **Colour classes, not travel time.** Subpath results are derived from the traffic map colours stored in each
  snapshot. They are not travel time, speed, delay or level of service, and they cannot be converted into them.
  Travel-time columns in an imported file are not imported.
* **Routing.** One-way streets are respected; turn restrictions, U-turn bans and access restrictions are not. A route
  can therefore differ from the path of a routing service. The length check (5 % / 10 %) shows where; via points fix it.
* **Direction on two-way roads.** A two-way road drawn as a single line has one colour for both directions, so both
  directions of a subpath read the same colour there. The share of the route on one-way roads is shown.
* **Network coverage.** Roads missing from the project's OSM network cannot be used. Points farther than the joining
  distance (default 50 m) from every road are not routed.
* **Snapshots matched to an older network** (after the OSM network was refreshed and before re-matching) are listed
  but not used.
* **Old Excel files** (`.xls`) are not read; save them as `.xlsx` or `.csv`. Formulas are read as their last saved
  value; a workbook saved by a program that does not store values shows empty cells for formulas.
* **Google Maps place links** give the map centre of the link (the `@lat,lon` part), which can differ by a few metres
  from the place pin; directions links and typed coordinates are exact.

## Road lengths of the whole study area

* **The last 20 m step of every road counts in full**, although it is usually shorter. Congested, heavy and coloured road length on
  Network, Dashboard, Hotspots and in the exports are therefore slightly too high. Measured on 24/12/2026 against the exact
  lengths: Lucknow (24 snapshots) congested 35.65 km instead of 33.96 km (+5.0%), coloured 155.5 km instead of 150.9 km
  (+3.0%); Dewas (7 snapshots) congested 8.39 km instead of 8.20 km (+2.3%), coloured 94.6 km instead of 93.4 km (+1.3%).
* This is the calculation of all earlier versions. It was not changed, so that results stay comparable with earlier reports.
  Ward and link figures use exact lengths.

## Large projects

* Measured on a computer with 4 cores and 8 GB of memory. 500 snapshots of a large city with 12,000 road links: the Dashboard opens
  in 4 seconds and follows a filter in 0.7. 288,000 travel times (100 subpaths, every 5 minutes, 10 days): the first analysis takes
  6 seconds. 864,000 travel times (30 days): 19 seconds and up to 1.4 GB of memory.
* A selection that does not fit into the memory is refused with a message. Choose fewer days or fewer subpaths.

## Ask Argus

* A time window has to end on the day it starts. For a night, ask for the time up to midnight and for the time after it.
* With Claude, a project with more than 1,000 snapshots is sent with its newest 1,000 one by one; the table of days and the rankings cover all.

## Damaged files

* A file with your entries (captures, subpaths, corrections, reviews, settings) that cannot be read is kept as
  `<name>.unreadable-<time>`, and Argus says so. Its content is not repaired: the entries have to be made again, or taken from
  that file or a backup.

## Snapshots without any traffic colour

* Since 2.7.0 they are missing data and are left out of every average, share and peak, so results can differ from reports made
  with 2.6.0. Dashboard, Data and the exports say how many were left out.
* Argus cannot tell why the map had no colour: no live traffic there, a server error, or a real absence of traffic data.

## Study-area check

* It knows 13 cities (those with a ready-made box in `app/core/lib/areacheck.js`). A project named after any other city is not
  compared with its location; only an untouched ready-made box under another name is pointed out.

## Installer

* **Not signed.** Windows SmartScreen warns on the first start of the installer (*More info* → *Run anyway*). Removing
  the warning needs a code-signing certificate.
* Windows 10 or 11, 64-bit. No automatic updates: a new version is installed over the old one.
* Built on Electron 33, an older release line that no longer gets security fixes. Moving to a current one needs its own
  round of tests.
* ffmpeg is bundled under the GNU GPL v3 (`build/licenses/`); passing the installer on to others includes its terms.

## Portable package (ZIP with setup scripts)

* Setup needs the internet once (nodejs.org, registry.npmjs.org, github.com). There is no offline package.
* The scripts are not signed: Windows asks for confirmation when `setup.bat` is started the first time.
* Behind a proxy, setup and the traffic pictures work, but the road network, place search and *Ask Argus* connect directly.
* On Ubuntu 23.10 and newer ARGUS runs without the browser sandbox unless it is switched on (README, *Troubleshooting*).
* 64-bit ARM is prepared but not tested.

## Collection completeness

* It needs the plan of the day. For days before 2.7.0 the old daily schedule is used if it was in use on that day; otherwise the
  figure is empty.

## Explanations

* The check in *How was this calculated?* works the figure out again from the values it was made of. It finds errors in the last steps, not errors in the
  traffic data or in the matching of colours to roads.
