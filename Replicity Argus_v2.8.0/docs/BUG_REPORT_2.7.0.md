# Bug report for version 2.7.0

The audit covered the screens, the background process, scripts, storage, calculations, charts, import and export, and the
documents. The causes were checked in the source of 2.6.0.

* The first four tables list errors of **version 2.6.0**. The table after them lists errors that were made while the new parts were
  built and corrected before this version was finished.
* **Tested**: the named automatic test covers the corrected behaviour and passes. **Measured** and **Looked at**: checked by hand,
  without a test of its own.
* Tests are in `test/unit`, `test/integration` and `test/e2e` (the last ones operate the real window). All results are in
  `TEST_RESULTS.md`.

## Critical: data lost or mixed up, or wrong results without a warning

| Issue | Root Cause | Fix Implemented | Verification Status |
|---|---|---|---|
| *Snapshot now* stored the picture in another project while a schedule was running there. | The command took the project of the running schedule, not the one it was asked for. | The request names its project, and every project has its own captures. | Tested: integration, *Snapshot now takes the project that was asked for* |
| A snapshot planned more than 24.8 days ahead was taken too early and stored under the planned time. | A timer cannot wait longer than 24.8 days. When it ended, the clock was not compared with the plan. | The new runner compares the clock with the plan before every round. | Tested: `capturejob.test.js` (*a start months ahead*), `capturerunner.test.js` |
| After sleep, a snapshot was taken late and stored under the old time. | Timers stand still during sleep, and the planned time was stored without a check. | A round that is more than 60 seconds late is recorded as missed. | Tested: `capturerunner.test.js` (*standby*) |
| Snapshots and schedules followed the clock of the computer. | Times were made with the time zone of the system. | Labels, schedules and "today" use the time zone of the project. | Tested: integration, `schedule.test.js`, and three window suites with the computer set to New York and the project in India |
| A snapshot without any traffic colour counted as zero congestion. | Missing data was stored as 0 km and 0 spots and went into averages, hours, days, shares, peaks and comparisons. | It is shown as missing data and is part of no figure. **Results can differ from 2.6.0.** | Tested: `v27-fixes.test.js`, `figures.test.js`, integration, `run-e2e-days.js` |
| Subpaths, link corrections, reviews and settings could be lost. | A file that could not be read was taken for an empty one, and the next save overwrote it. | The file is put aside as `<name>.unreadable-<time>`, and Argus says so. | Tested: `jsonfile.test.js`, `run-e2e-traveltimes.js` (part *damaged*) |
| A drive that was unplugged ended the schedule without a word, and a snapshot that was being taken at that moment was stored in a new folder in its place. | A project that could not be read was taken for one that does not exist, and every part of the program made missing folders again. | Only creating or importing a project makes its folder. Rounds are missed with the reason, the user is told, and the capture goes on by itself when the folder is back. | Reproduced with the source of 2.6.0. Tested: `capturerunner.test.js`, `captures.test.js`, `run-e2e-folders.js` (part *unplugged*) |
| An old picture could be stored as a new snapshot, and keys stayed readable on the disk. | Map tiles went through the web cache, and their addresses contain the key. | Requests for live traffic or with a key go past the cache. The old cache is emptied once. | Tested: `v27-fixes.test.js` (*bypass the web cache*) |

## Major: wrong or missing results in certain cases, or a function that did not work

| Issue | Root Cause | Fix Implemented | Verification Status |
|---|---|---|---|
| Collection completeness was wrong after the schedule had been changed. | All days were compared with the present daily schedule. | Each day is compared with the plan that was valid on it. Without a known plan there is no figure. | Tested: `v27-fixes.test.js` (two tests on completeness) |
| Snapshots marked invalid were still used by Ask Argus, the summary for Claude, the line under the map, the comparison on Network, and videos. | Only the analyses left them out. | All of them follow the same rule. | Tested: `run-e2e-days.js` (part *screens*), `ask-argus.test.js` |
| Charts over several days (Hotspots, Links, Subpaths) had wrong hours on their axis. | The running number of the snapshot was read as a time of day. | The days stand one after another, with a mark at the start of each. | Tested: `run-e2e-days.js` (part *links*) |
| Junctions of two downloads of the road network could be mixed. | A junction was known by its number, which can change with a new download. | Junctions are known by their place. | Tested: `v27-fixes.test.js` (*a junction is known by its place*); same results on two real projects |
| The worst snapshot of a day or of the workbook could be the wrong one. | A snapshot without a road length was compared by its index with the kilometres of the others. | Only one measure is used in a comparison. | Tested: `v27-fixes.test.js` (*the worst snapshot is chosen by one measure*) |
| A schedule that had ended stayed switched on and kept the computer awake. | Nothing switched it off after the last time. | It is switched off. The computer is kept awake only while a capture needs it. | Tested: integration, *one that is over is switched off* |
| A project with a damaged `project.json` disappeared from the list. | It was skipped without a message. | It is listed with the reason; nothing in its folder is changed. | Tested: `jsonfile.test.js`, `run-e2e-traveltimes.js` (part *damaged*) |
| The import on Validation could take the wrong column for the time and misread numbers. | Every column with *time* in its name was accepted, and decimal commas were understood only in the value column. | *Travel time* is not taken for a time, and decimal commas are read in every column. | Tested: `validation.test.js` |
| *Most congested roads* named the same road several times. | Each section of a road in OpenStreetMap was ranked on its own. | The sections of a named road are added up, by one rule for all screens. | Tested: `figures.test.js`, `run-e2e-days.js` |
| One incomplete road stopped the download of the whole road network. | A point missing in the answer of OpenStreetMap ended the processing. | The road is left out and counted. | Tested: `v27-fixes.test.js` |
| Two road links could get the same number after a new download. | Links with the same properties had the same signature. | Repeated signatures are numbered. The projects on this computer had no such case. | Tested: `links.test.js` |
| The Dashboard chart over time was damaged when a day had snapshots after 23:00. | The end of the axis, 24:00, was placed on the next day, which the chart does not have. | The axis ends with 24:00, inside the chart. | Tested: `dashboard.test.js` |
| Ask Argus read "10 pm to midnight" as "10 pm". | Midnight counted as 00:00, so the end was before the start, and the window was dropped. | A window to midnight ends with its day. A window over midnight is explained. | Tested: `run-e2e-days.js` (part *screens*) |
| `npm run package` would have put the folder of the collector script, with its recordings, and the reference pictures into the package for users. | The packaging script left out only two folders. The file with the access token was already left out by its name. | The folders are left out, and packaging stops when any file contains a key. | Tested: `v27-fixes.test.js`; the finished ZIP was searched |
| Keyboard shortcuts stopped working after a checkbox was ticked. | Every input field counted as a text field. | Only fields for text count. | Tested: `run-e2e-days.js` (part *links*) |
| *Snapshots without road data* on the Data screen was too low. | Snapshots matched to an older road network were not counted. | Both are counted. | Tested: `run-e2e-days.js` (part *links*) |
| Argus ran without a window and without a message when the projects folder could not be reached, or when the settings could not be read. | An error during the start was only written to the log. | The window opens, names the missing folder and looks for it every 10 seconds. If Argus cannot start at all, a message says why, and the program ends. | Reproduced with the source of 2.6.0. Tested: `captures.test.js`, `run-e2e-folders.js` (parts *away*, *settings*) |
| A project that was deleted during the download of its road network came back as a folder without a project. | The download made the folder again to store its result. | The download ends before the project is moved away, and it makes no folder. | Reproduced with the source of 2.6.0. Tested: `v27-fixes.test.js`, `run-e2e-folders.js` (part *deleted*) |
| The projects folder could be changed during a schedule. The schedule ended without a word, or a snapshot of the old project was stored in the new folder. | The change was not compared with the schedules in progress. | It is refused while captures are active, with their names. Then the open project of the old folder is closed. | Reproduced with the source of 2.6.0. Tested: `run-e2e-folders.js` (part *change*) |
| The lower part of an opened calculation, with its result, was outside the window and could not be reached. On the Dashboard this happened for 12 of 19 figures, by up to 275 pixels. | The explanation was placed once, before the calculation made it longer. | It moves up as it grows, so that its end stays inside the window. | Reproduced with the source of 2.6.0. Tested: `run-e2e-explain.js` (every ⓘ of every screen) |
| Reference data with speed ratios could be judged by class limits in the wrong order, for example 0.25 / 0.50 / 0.75: a ratio of 0.6 became *Free* instead of *Slow*. | The import accepted any three numbers. | Limits that are empty, impossible or not falling are refused, with the reason. | Reproduced with the source of 2.6.0. Tested: `validation.test.js`, `run-e2e-explain.js` (part *data*) |
| An answer of Claude that was cut off appeared as program code. | The unfinished data was shown as text. | A message says what happened. | Tested: `ask-argus.test.js` |

## Minor

| Issue | Root Cause | Fix Implemented | Verification Status |
|---|---|---|---|
| The window of a spot called times without data "Free flowing" or "no congested spot". | No difference between zero and missing. | "No traffic data here". | Tested: `run-e2e-days.js` |
| The import of an archive showed no progress. | The messages were sent, but no screen received them. | The number of files is shown. | Tested: `run-e2e-days.js` (part *archive*) |
| The lists had outdated names of time zones. | They came from the system as they are. | One present-day name for each zone. | Tested: `v27-fixes.test.js` |
| Lists on Validation and in its report were cut without a word. | Fixed limits in the code. | The lists say how many entries they leave out. | Tested for the report: integration; screen looked at |
| The import form of reference data showed *not a class* for labels it does read as a class. | The form did not know the result of the recognition. | It shows the class that will be used. | Tested: `run-e2e.js` |
| The workbook's list of sheets left out the ward and link sheets. | A fixed list in the code. | The list is made from the sheets. | Tested: `v27-fixes.test.js` |
| A link set with the column *road* was imported without names. | The column was not among the known names. | Added. | Tested: `run-e2e-days.js` (part *links*) |
| Short explanations at the pointer stayed after a window was closed with a key. | Only a movement of the mouse removed them. | A key, a click and the wheel remove them, too. | Tested: `run-e2e-days.js` |
| A project exported as a folder contained its small preview pictures. | The folder was copied without the rule that the ZIP follows. | One rule for both. | Tested: `v27-fixes.test.js` |
| Ask Argus answered "NaN undefined NaN" in a project without snapshots. | No case for an empty project. | It says that there are no snapshots. | Tested: `run-e2e-traveltimes.js` (part *chat*) |
| "How was this calculated?" was empty for a ward without valid snapshots. | No case for missing inputs. | It says why there is no figure. | Tested: `figures.test.js` |
| The text for Claude listed every snapshot of a very long project. | No limit. | The newest 1,000 one by one, all days in a table. | Tested: `ask-argus.test.js` |
| Wrong or outdated sentences: "local time of the capturing computer" in exports, a module that does not exist in the list of formulas, notes on Validation, names of buttons in the manual. | Texts were not kept in step with the program. | Corrected. A test compares the names in the manual with the program. | Tested: `manual.test.js`, `metrics-registry.test.js` |
| "Project not found" when a drive was not connected or `project.json` was damaged. | One message for every cause. | The message names the cause and the file. | Tested: `jsonfile.test.js` |
| The word "null" stood in the technical explanations, in the hint while a boundary is drawn, in the export window and in the window of a spot. | A part that is absent was handed to the browser, which prints it as a word. | Absent parts are left out. | Reproduced with the source of 2.6.0. Tested: `explanations.test.js` (all screens in the code), `run-e2e-explain.js` |
| The explanations on the Data screen never showed the present value. | The figures were not handed over to them. | They are handed over. | Reproduced with the source of 2.6.0. Tested: `run-e2e-explain.js` (part *data*) |
| The second ⓘ of the same figure on a screen only closed the first explanation. | They were told apart by the figure, not by the icon. | Each ⓘ opens its own. | Reproduced with the source of 2.6.0. Tested: `run-e2e-explain.js` (part *dashboard*) |
| The details of a snapshot disappeared for a moment, and the panel moved, whenever a check finished or a new snapshot arrived. | The panel was built anew each time. | The details stay, and stand still on the screen. | Reproduced with the source of 2.6.0. Tested: `run-e2e-days.js` (part *screens*) |
| Explanations described a figure that Argus never calculated (completeness of road attributes), and named screens and functions that do not exist. | The texts were not compared with the program. | The figure is removed, places and names are corrected, and tests compare them. | Tested: `explanations.test.js`, `run-e2e-explain.js` |
| The answer to "Why it is useful" was a word or two for many figures ("Timing.", "Headline share."). Some texts called rounds and snapshots "captures" and wrote large numbers in another way than the screens. | Notes were shown as they were, and nothing checked them. | Every answer is a sentence, each thing has one name, and numbers look the same everywhere. | Tested: `explanations.test.js` |
| "1 snapshots", "1 spots". | The plural was fixed in the text. | One function writes the number with its noun. | Looked at |

## Performance improvements

Measured on a computer with 4 cores and 8 GB of memory, with 500 snapshots of a large city (12,175 road links). The results before
and after were compared and are identical.

| Issue | Root Cause | Fix Implemented | Verification Status |
|---|---|---|---|
| A question to Claude took 11 s to prepare, a list 1.3 s. A running capture had to wait meanwhile. | All snapshot files were read again each time. | What lists and rankings need is read once and kept (`frameindex.js`). | Measured: 0.6 s and 7 ms. Tested: `frameindex.test.js` |
| A filter on the Dashboard took 3.9 s. | The same. | The same. | Measured: 0.7 s |
| Links took 6.3 s to open, and the window stood still for 2.9 s. | Thousands of small objects were handed over one by one. | They are handed over as one text. | Measured: 3.9 s and 1.2 s |
| Hotspots, Snapshots and Data took 1.1 to 1.4 s to open. | All snapshot files were read again. | As above. | Measured: 0.3 to 0.6 s |
| Subpaths needed over 20 s to say that there are none. | The graph for routes was built even when there was nothing to route. | It is built only for subpaths. | Tested: `run-e2e-subpaths.js` (20.5 s before) |
| Opening a project with 500 snapshots takes 2.0 instead of 1.5 s. | The files are now read once at the start, so that everything after it is fast. | The program stays usable meanwhile: it is held up for 0.4 instead of 0.9 s. | Measured |

## Errors in the new parts, corrected before this version was finished

| Issue | Root Cause | Fix Implemented | Verification Status |
|---|---|---|---|
| A second import of the same collector files stored failed readings again. | Only valid readings were compared. | All are compared. | Tested: `ttstore.test.js` (*second import adds nothing*) |
| The time in rows by time of day was replaced by the shortest travel time. | Two values had the same name. | Two names. | Tested: `ttexplain.test.js`, `run-e2e-traveltimes.js` |
| A capture that had started could not be changed ("start already past"). | The start was checked as if the capture were new. | The start of a running capture is fixed and not checked again. | Tested: `capturerunner.test.js` |
| No comparison was offered for a period without an end. | The length of the period was unknown. | The last day with readings counts as the end. | Tested: `ttexplain.test.js` |
| The Dashboard failed for a road without values over time. | A list was expected where none exists. | The case is handled. | Tested: `dashboard.test.js` |
| The map of Start Capture cut off the study area. | The map was fitted before its box had its final size. | It is fitted again until the user moves it. | Tested: `run-e2e-capture.js` (part *manage*) |
| Chosen filters could not be read (white on light orange). | A rule for buttons also applied to filters. | The rule is limited to buttons. | Looked at, contrast measured on all screens |
| The access token was in the web cache of the program. | The same cause as for map tiles. | Requests go past the cache. | Tested: `v27-fixes.test.js` |
| 288,000 readings held up the screen for 3 s and needed 1.7 GB of memory. | The time zone was worked out for each reading, whole tables were kept in memory, and each figure made its own number format. | Each is done once and kept, and exports are written in parts. | Measured: 0.9 s and 0.5 GB; 748 answers identical |
| One moment in which `project.json` could not be read ended a capture, and a full disk stopped it for good. | Every error of the disk counted as final. | It is tried again for a few seconds. After that the rounds are missed with the reason, nothing is requested, and the capture goes on by itself. | Tested: `capturerunner.test.js` |
| A capture of which every round was missed was shown as *Completed*. | Only the end of the plan was checked. | It is *Failed*, with the reason. | Tested: `capturerunner.test.js` (*all rounds missed*) |
| A round that was waiting for its turn when Argus was closed was missing in the history. | Only rounds that had begun were written down. | It is recorded as missed at the next start. | Tested: `capturerunner.test.js` |
| After a line of the history that a power cut had shortened, the next one could not be read either. | The new line was written behind the unfinished one. | An unfinished line is closed first. | Tested: `capturerunner.test.js`, `ttstore.test.js` |
| When a missing folder was back, or the capture had ended meanwhile, its card still said that rounds are being missed. | Only the next successful round replaced the message. | The card says from when to when it lasted and how many rounds were missed. | Tested: `capturerunner.test.js` |
| A disk that was full only when a file was written through to it went unnoticed. | Errors of this step were ignored. | They count like every other error of the disk; the old file stays. | Tested: `jsonfile.test.js` |
| Readings without a length, which an imported file can contain, counted as 0 km and 0 km/h, so the average speed came out too low. | The sum was divided by all readings. | Length and speed are worked out from the readings that have a length, and the calculation says how many are left out. | Tested: `ttanalysis.test.js` (*a reading without a length*), `ttexplain.test.js` |
| Explanations of the schedule named `project.json` as the place of the plan, although captures are now stored in `capture/jobs.json`. | The text was taken over from 2.6.0. | Corrected. A test compares every file named in an explanation with the program. | Tested: `explanations.test.js` |
| The summary of Start Capture did not name the time zone. | It was only in the project details. | It is named, with the time on this computer when that is different. | Tested: `run-e2e-capture.js`, on both clocks |
| When requests without an answer had used up the request limit of a capture, its message named only the limit. Found with the real Mapbox service. | The limit replaced the reason of the try before. | The reading keeps its reason, and the message names it. | Tested: `mapbox.test.js`, `capturerunner.test.js` (*uses up its request limit*) |
| Readings from India were called "possibly without live traffic", although their travel times differed from the typical ones. Found with the real Mapbox service. | Missing congestion levels counted as a sign of it. Mapbox gave none there. | The sign is a travel time equal to the typical one, or no typical time. Missing levels have a line and an explanation of their own. | Tested: `ttanalysis.test.js`, `ttexplain.test.js`, `run-e2e-traveltimes.js`. None of the 256 readings recorded by the user is marked |
| The Travel times screen gave the reason of a failed reading as a code such as `ConnectionError`. Found with the real Mapbox service. | The words existed only for the message of the capture. | List, details, data quality and notes say it in words. Exports keep the code. | Tested: `mapbox.test.js`, `run-e2e-traveltimes.js` (*select*) |
| The text sent to Claude with a question gave the congested length as "–" when no congestion level is known. That could be read as none. | The dash was not explained there. | It says that the levels are unknown. | Tested: `ask-argus.test.js` |
| Manual, explanations and documents said that Mapbox does not explain its typical time. They did not say that it can combine live and typical traffic along one route, so that a jam may not show in the delay. | Only the page of the Directions API had been read, not the help page. | Corrected, with the help page as a reference. | Tested: `manual.test.js` |

## Remaining known limitations

`KNOWN_LIMITATIONS.md` has the full list. The most important points:

| Limitation | Why it is not solved |
|---|---|
| Little was checked with the real Mapbox service: of 8 requests, 3 were answered and stored exactly, then the network failed. A second round, via points and long captures were checked only against a test server. | Every request is billed to the user's account and needs their consent. |
| In India Mapbox gave no congestion level (three roads, 25 December 2026), so the congested length of the travel times stays empty there. | The service does not offer it. Travel times and delays are not affected; the traffic map shows which roads are congested. |
| Mapbox gives no free-flow time, no volumes and no past traffic. | The service does not offer them. Argus shows the typical time, marks a low-traffic reference as estimated, and leaves the rest out. |
| The last 20 m step of every road counts in full, so road lengths of the whole study area are 1.3 to 5.0% too high in the two projects that were measured. | All earlier versions calculate like this. A correction would change every earlier result, so the decision is left to the user. |
| Captures need the computer to be on, awake and online, with Argus running. | Argus has no server. Missed rounds are listed and never made up. |
| `setup.bat` and the shortcuts were never run on a real Windows computer. | None was available. They were tested in Wine and with PowerShell on Linux. |
| The page of the FHWA with the definitions of the reliability indices could not be opened. | Its server answered with an error. The reference is marked *pending*. |
| Three hints in light grey have a contrast slightly below 3 : 1. | They are part of the existing design. |
