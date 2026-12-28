# Travel times and captures

How ARGUS 2.7 collects travel times from Mapbox, how captures are scheduled, and how the figures on the *Travel times*
screen are calculated. This note is for engineers and developers; the manual in the program (F1) explains the same for
users. If this text and the code differ, the code is right: the formulas live in `app/modules/traveltimes/lib/ttmath.js`,
`app/modules/traveltimes/lib/ttanalysis.js` and the metric registry (`app/modules/explain/lib/metrics/traveltime.js`), and unit tests compare them.

## Where it comes from

The request part is a port of the collector script `docs/reference/mapbox_collector.py`, which was used for the project
before. ARGUS needs no Python: the script is kept as the reference, and `test/unit/traveltimes/mapbox-script.test.js` runs both against
the same test server and compares addresses, retries, checks and results.

| Taken over unchanged | Added by ARGUS | Not taken over |
|---|---|---|
| Address, profile, parameters, order of start and end | Congestion along the route (`annotations`), can be switched off | The scheduler loop of the script; the capture runner replaces it |
| 280 requests per minute, 3 attempts, `Retry-After` | Via points of a subpath as further coordinates | Reading the subpaths from a fixed Excel file; ARGUS imports `.xlsx`, `.csv` and `.tsv` tables |
| Distance check against the reference length | Route line of every reading, joining distances | Columns that are always empty in the script (`demand`, `travel_time_without_traffic`) |

Result files of the script can be imported (*Travel times → Import*). They keep their time stamps and are marked as
imported from the script.

## Three kinds of values

| Kind | Shown as | Examples |
|---|---|---|
| Returned by Mapbox | From Mapbox | duration, typical duration, distance, route line, congestion level |
| Calculated by ARGUS with a stated formula | Derived (calculated) | speed, delay, averages, percentiles, shares |
| Estimated, with stated assumptions | Estimated | low-traffic reference time, Travel Time Index, planning time index |

`duration` is itself an estimate made by Mapbox from its traffic data. It is not a measurement of single vehicles, and
ARGUS never calls it one.

## The request

One request per subpath and round:

```
GET https://api.mapbox.com/directions/v5/mapbox/driving-traffic/{lon},{lat};{lon},{lat}
    ?overview=full&geometries=geojson&alternatives=false
    &annotations=distance,congestion,congestion_numeric&access_token=…
```

| Field of the answer | Meaning in the documentation of Mapbox | Stored as |
|---|---|---|
| `routes[0].duration` | Estimated travel time in seconds, with current traffic | `dur` |
| `routes[0].duration_typical` | Duration "under typical conditions (not taking into account live traffic)" | `typ` |
| `routes[0].distance` | Length of the route in metres | `dist` |
| `routes[0].geometry` | Route line | `geom` (once per distinct line) |
| `legs[].annotation.congestion` | unknown, low, moderate, heavy or severe, per piece of the route | `cong` |
| `waypoints[].location` | Point on the road the route was joined to | `snapS`, `snapE`: metres from the point sent, calculated by ARGUS |

### What Mapbox does not give

* **No free-flow time.** `duration_typical` is not one. [Mapbox describes](https://docs.mapbox.com/help/dive-deeper/directions/)
  typical traffic as "an estimate for traffic speeds at a specific location, at a specific time, based on historical
  observations" that "reflects normal traffic conditions during a typical week". It contains everyday congestion and changes
  during the day. ARGUS therefore compares with the *typical time*, and offers an estimated low-traffic reference (median of
  the readings between 23:00 and 05:00) only when there are readings at night.
* **No past observations.** `depart_at` returns a prediction. Traffic that was not collected cannot be collected later,
  so ARGUS never fills gaps.
* **Live traffic is not guaranteed.** Where Mapbox has no live traffic it uses the typical traffic, or an ordinary driving time
  without a typical one, and does not say so. ARGUS marks a reading as possibly without live traffic when its travel time equals
  the typical time, or when there is no typical time.
* **Live and typical traffic can be mixed.** For many countries, India among them, the travel time "is calculated using both
  real-time and typical traffic data along the requested route" (the same page). The answer does not say which part has which. A
  jam on a part without live traffic therefore does not show in the delay, and ARGUS cannot recognise it.
* **Congestion levels can be missing.** Mapbox answers `unknown` where it does not know the level. In a test in India on
  25 December 2026 every piece of three routes was `unknown`, although the travel times differed from the typical ones by
  −9.8, +18.5 and +34.2%. The congested length then stays empty; travel times and delays are not affected.
* **Limits.** 300 requests per minute and token. ARGUS sends 280 by default, shared by all captures. Each request is
  billed by Mapbox; prices are on <https://docs.mapbox.com/accounts/guides/pricing/>. A capture stops at its own
  request limit (90,000 by default).
* **Terms.** Read the terms of Mapbox before publishing or passing on collected data:
  <https://www.mapbox.com/legal/tos>. No rule on storing results of the Directions API was found in the public
  documentation; this is not a legal confirmation that it is allowed.

### Errors

| Answer | What ARGUS does |
|---|---|
| Timeout, lost connection, HTTP 429, HTTP 5xx, unreadable answer | Repeats, 3 attempts in all; `Retry-After` is respected |
| The same, when the request limit of the capture is used up before the next try | Stops the capture as *Failed*. The reading keeps the reason of its last try, and the message names it; the script writes "Request cap exhausted" instead |
| `NoRoute`, `NoSegment`, HTTP 422 | Stores a failed reading with the reason, no repeat |
| HTTP 401, 403 | Stops the capture as *Failed*: the token is refused |

A failed reading has a status and no travel time. It lowers the coverage and is part of no average.

## The access token

The token is entered in the Start Capture window or in Settings. It is stored encrypted for the user account
(`safeStorage`: Windows data protection, or the keyring on Linux). It is never shown again, written to a project, a log or
an export, or stored in the web cache. *Check* asks `https://api.mapbox.com/tokens/v2` whether it is valid.

## Captures, sessions, rounds

| Word | Meaning |
|---|---|
| Capture | What the user sets up: source, subpaths, times. Has an ID (C0001). |
| Session | One collection period, for example one time window on one day. |
| Round | One collection of everything: one request per subpath, or one snapshot of the traffic map. |
| Reading | The travel time of one subpath in one round. |

Three spacings are kept apart:

| Spacing | Set by | Example |
|---|---|---|
| Between two rounds | Capture interval | every 10 minutes |
| Between two requests in a round | Requests per minute | 280 per minute: one every 0.21 s |
| Between two sessions | Dates, weekdays and time windows | Monday to Friday, 08:00–11:00 and 17:00–20:00 |

The end of a period is included: 60 minutes every 10 minutes are 7 rounds, as in the script.

Modes: *Start immediately*, *Schedule for later*, *Recurring capture*. States: Not started, Scheduled, Initializing,
Running, Paused, Completed, Failed, Stopped.

### Rules of the runner (`app/modules/captures/lib/capturerunner.js`)

* It runs in the main process. Closing the window, opening another project or reloading the page does not stop it. It
  does stop when ARGUS is closed, the computer sleeps or is switched off.
* A round more than one minute late is recorded as **missed**. It is not collected under the old time.
* Rounds of one source run one after another, across all projects. A round that waits for another one is still collected
  until half of its interval has passed; otherwise it is recorded as missed.
* A round that failed for a passing reason is tried once more after 75 seconds if the next round is over 4 minutes away.
* A refused token or a used-up request limit stops the capture as *Failed*. All readings are kept. *Go on* continues with
  the remaining rounds; *Start again* makes a new capture with the same settings.
* A project folder that cannot be reached or written (drive unplugged, disk full) ends nothing. Every round first saves the
  state of its capture. When that is not possible, nothing is requested, the round is recorded as **missed** with the reason, and
  the user is told once. The lines of the history wait in memory until the folder is back; the capture then goes on by itself.
* With less than 50 MB free on the disk, nothing is requested from Mapbox. When answers could not be stored in two rounds in a
  row, the capture stops as *Failed*, because every request counts for the user's Mapbox account.
* A project folder that was deleted, moved or renamed ends its captures. Only creating or importing a project makes its folder;
  nothing else brings one back.
* A capture that is over without a single reading is *Failed*, not *Completed*.
* After a restart, captures go on with the next planned round. What was due in between is recorded as missed.
* Captures of a project that is added from another folder are held as paused until the user resumes them, so that a copied
  project never starts to send requests by itself.
* A capture that would collect a subpath (or the traffic map) of the project at a time at which another capture already
  does is refused, with the name and the time of the other one.

## Files

```
<project>/capture/jobs.json          captures with state and counts
<project>/capture/history.jsonl      one line per round: ok, partial, failed, missed, skipped, interrupted
<project>/traveltimes/obs/<day>.jsonl  one line per reading, only ever appended
<project>/traveltimes/defs.json      every subpath definition used, by ID and hash of its coordinates
<project>/traveltimes/geoms.jsonl    each distinct route line once
<project>/traveltimes/imports.json   imported files
<project>/traveltimes/index.json     counts per day (a cache, can be deleted)
```

A reading carries the project (its folder), capture ID, subpath ID, definition, scheduled time, start of the round, time of
the request and of the answer (UTC, milliseconds), status and attempts. The route name comes from the definition. The road
links along the route are found by laying the route line over the OpenStreetMap links of the project.

Integrity:

* Changing the coordinates of a subpath creates a new definition. Old readings keep the old one.
* A subpath has one valid reading per scheduled time: the first successful one. Repeated imports add nothing.
* A line that was cut off by a crash is ignored, and the next reading starts on a new line.
* Overlapping subpaths are never added up as a road length. Lengths of a route are the sum of its own subpaths only.
* All times are stored in UTC and shown in the time zone of the project.

## Formulas

Every valid reading counts once. The registry holds the full text with assumptions, limits and a worked example for each;
`docs/02_CALCULATION_INVENTORY.md` is generated from it.

| Figure | Formula | Kind |
|---|---|---|
| Average travel time | Σ duration ÷ 60 ÷ N | derived |
| Average delay | Σ (duration − typical) ÷ 60 ÷ N | derived |
| Delay in percent | 100 × Σ (duration − typical) ÷ Σ typical | derived |
| Average speed | mean of distance ÷ duration of each reading | derived |
| Speed over the whole distance | Σ distance ÷ Σ duration | derived |
| Congested length | metres moderate or worse ÷ metres with a known level | derived |
| Coverage | valid ÷ (valid + failed + missed) | derived |
| Consistently slow | share of readings with a delay of at least the limit (default 25%) reaches the limit (default 50%) | derived |
| 95th percentile, median | value at position (N − 1) × p of the sorted readings, interpolated | derived |
| Buffer index | (P95 − average) ÷ average | derived |
| Travel Time Index | average ÷ low-traffic reference time | estimated |
| Planning time index | P95 ÷ low-traffic reference time | estimated |

The Travel Time Index, planning time index and buffer index follow the definitions of the US Federal Highway
Administration (<https://ops.fhwa.dot.gov/publications/tt_reliability/ttr_report.htm>). That page could not be opened when
this version was made, so the register marks the source as *pending*.

## Reports and exports

* **Travel times screen → Export**, or **Export → Travel times** in the title bar: every reading, results per subpath, route lines,
  everything as one ZIP, or the format of the collector script.
* **Dashboard → Export**: the report has a section on travel times with key figures, charts, findings, a table of the subpaths
  (60 at most) and, when two periods are compared, the difference over matched pairs.
* **Excel report**: the sheet *Travel Times* with one row per subpath.
* **Complete project data**: the folder `traveltimes/` with `readings.csv`, `subpaths.csv`, `times_of_day.csv`, `routes.geojson`,
  `columns.csv` and `metadata.json`.

All of them use the results of the same analysis (`ttanalysis.js`). When a package is imported on another computer, the
readings come along only if it was made with *Include the whole project folder*.

## How it was checked

* `mapbox-script.test.js`: the script and ARGUS give the same requests and results against the same test server.
* `mapbox.test.js`: an answer in the form of the real service, a limit that is used up between two tries, and the way from the answer
  to the sentence on the screen when levels, live traffic or the typical time are missing.
* `ttanalysis.test.js`, `ttexplain.test.js`: figures worked out by hand, and every explanation compared with its figure.
* `ttreport.test.js`: report, workbook and package show the figures of the analysis.
* `capturejob.test.js`, `capturerunner.test.js`: calendar, time zones, daylight saving, sleep, restart, overlap, limits.
* `run-e2e-capture.js`, `run-e2e-traveltimes.js`, `run-e2e-folders.js`: the real window with a test server.
* With the recordings of the user (3 days, 8 subpaths, 200 readings) every daily mean and difference agrees with the HTML
  report made from them. These files are not part of ARGUS. To repeat the check, name them in `ARGUS_LINKTT_DIR` and
  `ARGUS_TT_REPORT`.
* With the real service, once, on 25 December 2026: 8 route requests from the finished program. Three were answered and stored
  exactly as answered; the network failed during the other five. A second round and via points were therefore checked only
  against the test server (`TEST_RESULTS.md`).

Readings from the test server are marked *simulated*, on every screen and in every export.

## Modules

| File | Content |
|---|---|
| `app/modules/traveltimes/lib/mapbox.js` | Requests, retries, rate limit, token check |
| `app/core/lib/capturejob.js` | Model of a capture: rounds, sessions, states, conflicts |
| `app/core/lib/schedule.js` | Dates, weekdays, excluded days, time windows, time zones |
| `app/modules/captures/lib/capturerunner.js`, `captures.js` | Carrying out the captures, IPC |
| `app/modules/traveltimes/lib/ttcollect.js`, `ttstore.js` | One round, and the files |
| `app/modules/traveltimes/lib/ttmath.js`, `ttanalysis.js`, `ttworker.js` | Calculations, in a worker thread |
| `app/modules/traveltimes/lib/ttexplain.js`, `metrics/traveltime.js` | Explanations and registry entries |
| `app/modules/traveltimes/lib/ttexport.js` | CSV files and the package with column descriptions |
| `app/modules/traveltimes/lib/ttreport.js` | Travel times in the Dashboard report and the workbook |
| `app/modules/captures/ui/capturewizard.js`, `captureview.js`, `captures.js`, `newproject.js` | Start Capture and monitoring |
| `app/modules/traveltimes/ui/traveltimes.js` | The Travel times screen |
