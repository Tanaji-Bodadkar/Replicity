# Snapshots and validation: capture quality, source consistency, independent accuracy

This note documents the Snapshots screen (key **8**) and the Validation screen (key **9**): how snapshots are
stored and checked, how Argus's readings are compared with reference data, which metrics are reported and what
they cannot tell you. If this note and the code ever differ, the code is the reference:
`app/modules/snapshots/lib/snapqa.js` (capture checks), `app/modules/snapshots/main.js` (review, reprocess, delete) and
`app/modules/validation/lib/validation.js` (matching and metrics; the IPC layer is `app/modules/validation/main.js`).

## Three separate questions

| Question | Evidence | Where it is reported |
|---|---|---|
| **Capture quality**: is each snapshot complete and correctly placed? | Automatic checks of every snapshot | Snapshots screen; first Validation card |
| **Source consistency**: does Argus read its own source correctly? | Review sample against the original images; reference data from the same provider as the capture; manual Google Maps checks on Google-captured projects | Second Validation card |
| **Independent accuracy**: does Argus agree with independent, authorised data? | Reference data from another source only (field surveys, licensed feeds, measured speeds or travel times) | Third Validation card |

The three results are never combined into one score. Agreement with the capture provider's own data shows that
Argus reads that source faithfully. It does not show that the source is right. Without independent reference data
the third result is **"No independent reference data: accuracy not assessed."** Nothing is filled in. The Dashboard
card and the Dashboard report (`<h2>Validation</h2>`) show the same three results side by side, from the last run of
the Validation screen (`validation/summary.json`).

## Snapshot storage

Each snapshot is a folder `frames/<YYYY-MM-DD>/<HHMM>/`, named after the scheduled slot in local time:

| File | Kind | Content |
|---|---|---|
| `traffic.png` (`overlay.png` for overlay providers) | **Original** | The map image exactly as the provider delivered it |
| `view.bin` | Display only | The provider's tiles of all zoom levels from up to two closer than that of the project up to the whole study area, in double resolution, as differences to `base/view/`. Nothing is calculated from them. |
| `preview.jpg`, `mask.png`, `marked.jpg` | Derived | Preview, congestion mask, congested roads marked |
| `obs.bin` | Derived | Colour class per 20 m along every OpenStreetMap way |
| `frame.json` | Derived | Capture time (UTC), tile grid, provider, statistics, link summary, processing times |

Argus never writes an original after the capture. **Reprocess** rebuilds only the derived files from the original
with the current settings. It refuses a damaged original, because image decoders fill in missing rows and the
result would look valid. It checks the original's SHA-1 before and after, and it records the figures before and
after in the snapshot history. Reprocessing an intact original with unchanged settings reproduces the stored result
exactly (integration test).

Review state and history live beside the frames: `qa.json` (excluded and accepted snapshots), `qa/audit.json`
(append-only history: mark invalid, accept, restore, reprocess, delete, each with time, OS user and reason),
`qa/checks.json` (cached check results) and `cache/thumbs/` (360 px thumbnails, rebuilt when missing). The
gallery loads thumbnails lazily as they scroll into view, at most three at a time.

## Capture quality checks

| Check | Problem (fail) | Warning |
|---|---|---|
| Original image | Missing, damaged PNG (signature, chunk checksums, IHDR / IEND, inflated size) or a size that differs from the record | – |
| Tiles | More than 5% of tiles missing | Any tile missing |
| Traffic colours | Never analysed; no traffic colour at all (blank render) | Below 25% of the project's median traffic pixels (partial render) |
| Georeferencing | No tile grid; image size does not match the grid; grid zoom differs from the record | – |
| Extent | Covers less than 99.5% of the current study area | – |
| Zoom | – | Captured at a zoom other than the project's current zoom |
| Capture time | Unreadable, or in the future | Missing; more than 5 min from the slot; the capture took unusually long |
| Repeat | Byte-identical to an earlier snapshot (the provider served a cached map) | – |
| Processing | Not analysed | Derived files missing; not matched to the current road network |
| Simulated | – | Information only: images from the test tile server |

A snapshot with a problem is left out of the review sample and cannot be used as the time match of a reference
observation unless a reviewer accepts it (**Mark valid**). **Mark invalid** needs a reason and excludes the snapshot
from every analysis, chart, export and comparison. **Restore** puts it back. **Delete** moves the folder to the
system trash after confirmation.

## Reference data

A reference dataset is a CSV or GeoJSON file of observations, each with a time, a location (point, line or link ID)
and a value: a congestion class, a speed, a speed ratio, or a travel time.

**Required on import.** These are refused if missing:

- a label, the source and the licence;
- a confirmation that the licence allows this analysis;
- a valid IANA time zone for times without an offset;
- the kind of value.

Whether the values may be **redistributed** is recorded. When it is not confirmed, exports keep the comparison
result but withhold the reference values.

**Google and Waze.** Data from Google Maps, Google Roads Management Insights or Waze is refused unless a Google licence
or written agreement that expressly permits storing and analysing it is named. Argus never downloads, scrapes or
stores Google Maps content (see *Google Maps* below).

**Same source.** A dataset whose source names the capture provider (Google / Waze, TomTom, the test tile server) is
treated as the same source: its comparison is a **Source Consistency Check**, never independent accuracy. The user
can also declare it.

**Times.** Times with an offset or `Z` are absolute. Times without one are read as wall-clock time in the dataset's
time zone, with daylight-saving transitions handled. Impossible dates are rejected.

**Values to classes.** Speeds (km/h, mph, m/s) and travel times (s or min, with a segment length) become a ratio to
free-flow speed, from a column or a constant in km/h. A speed with no free-flow speed has no class: "a speed alone
does not give a congestion class". The default thresholds are:

| Speed ratio to free flow | Class |
|---|---|
| ≥ 0.75 | free |
| ≥ 0.50 | slow |
| ≥ 0.25 | heavy |
| < 0.25 | severe |

The import dialog lists every class label of the file with the class it is read as. Common words (*free*, *slow*, *heavy*,
*severe* and similar ones) are recognised. Any other label is *not a class* until you choose one, and its rows are not used.
The mapping is stored with the dataset.

Datasets are stored in `validation/references/RFnnn/` with the source file, its SHA-1, the parsed records and the
metadata. Removing one moves it to `references/.removed/`; IDs are never reused.

## Matching an observation

1. **Time.** Argus uses the nearest *usable* snapshot within ±10 min (setting; 1–120 min). An observation is never
   compared with a snapshot from another time.
   - With no snapshot within the limit, the result is **Not Verifiable**, with the nearest time difference.
   - If the only snapshots within the limit are excluded, or have unaccepted problems, the result is **Invalid**.
   - Every comparison reports its time difference.
2. **Place.** By link ID if the dataset has one; otherwise the nearest road link within 25 m; for lines, the link with
   the greatest overlap within 15 m.
   - A heading against a one-way link skips that link, because the point is on the other carriageway.
   - A two-way link carries one colour for both directions, so the direction is flagged as unresolved.
3. **Argus's reading.**
   - Argus takes the dominant observed class within ±30 m along the link from the snapshot's road observations;
     ties go to the more severe class.
   - A stretch where Argus saw no traffic colour is **not** read as free flow.
   - If less than 25% of the stretch was observed, the result is **Not Verifiable**.
   - Observations matched to an older road network are Not Verifiable until the snapshot is reprocessed.
4. **Road alongside.** Another road drawn close beside the matched one can share its pixels. This covers dual
   carriageways, flyovers over the road below, and slip roads.
   - The test: another link runs within 30° of parallel, and its centre line is closer than 6 px at the
     snapshot's zoom (about 27 m at zoom 15, 13 m at zoom 16).
   - Links that only touch the road, such as continuations and crossings, do not count.
   - Such a comparison is marked **Beside another road**, the mismatch reason names that road, and the metrics are
     split by road spacing.
5. **Status.**
   - **Matched** or **Mismatch**, when there are classes on both sides.
   - **Invalid**, for an invalid snapshot or record.
   - **Not Verifiable**, with the reason.
   - **Pending**, for sample items not reviewed yet.

A reviewer can override a status, correct the link or the reference class, and add a note. The automatic result is
kept beside the decision. Every review is appended to `validation/reviews.json` with time, user and the previous
values.

## Review sample (source consistency)

**New review sample** takes up to 24 usable snapshots spread over peak and off-peak, and draws road stretches of
up to 200 m from them. It stratifies them by road class × period × the class Argus found, including stretches with no
colour. It then spreads them across wards and directions, with a recorded seed: the same seed gives the same sample.

The reviewer looks at the original image of each stretch and records one of:

- the class seen;
- **Can't tell**;
- **Original unusable**.

The reviewer can also flag a false detection, a missing segment, or the wrong road or carriageway. Item IDs are
`SMnn-Snnn` and belong to one sample. Starting a new sample keeps the old reviews in the history.

## Google Maps

The only Google Maps use is manual. **Open in Google Maps** opens the location in the user's browser through the
public Maps URLs API (`https://www.google.com/maps/@?api=1&map_action=map&center=…&layer=traffic`). Nothing is
downloaded or captured. The reviewer may record:

- whether Argus used the right road (always);
- the class seen, only if the snapshot is within the time limit (±10 min), because otherwise current Google traffic
  would be compared with an old snapshot. The server refuses the reading otherwise.

These verdicts are reported as Google Maps (manual) checks. They count as source consistency on Google-captured
projects and as another provider's estimate otherwise. They are excluded from every export.

## Metrics

For each block (the review sample, each reference dataset, all independent datasets together):

- **Comparisons** n of the total items; the status counts; and the reasons for Invalid and Not Verifiable.
- **Class agreement** and **Cohen's kappa**.
- **Confusion matrix** (reference × Argus), with precision, recall and F1 per class and macro F1.
- **Congested vs free**: slow or worse against free, the same split as Argus's congested length. Reported as
  precision, recall, F1 and agreement.
- **Links compared**, **unmatched** observations (no road) and **direction unresolved**.
- **Distance to the road** (median, 95th percentile, maximum) and the **time difference** to the snapshot.
- **Strata**: ward, road class, direction, period, class and road spacing. Groups with fewer than 3 comparisons are
  flagged as thin.
- **MAE and RMSE are not computed**. Argus records colour classes, not speeds or travel times, so speed or
  travel-time errors cannot be derived from it.

**Acceptance.**

| Outcome | Condition | Text shown |
|---|---|---|
| Not assessed | No comparable observations | – |
| Insufficient | Fewer than 30 comparisons | Insufficient sample |
| Pass | Agreement of at least 80% | Meets the criterion |
| Fail | Agreement below 80% | Below the criterion |

The levels are settings. A missing reference never becomes a pass.

## Exports

**Export → Validation** (title bar) writes:

- an Excel workbook (Summary, Comparisons, Metrics, References, Audit);
- an HTML or PDF report (the three questions, metrics and confusion matrices, up to 400 discrepancies, sources and
  licences, method, limitations, reviewer notes);
- a GeoJSON file of the compared stretches.

Reference values without redistribution rights are withheld (`reference_withheld`). Google readings and Google
check fields are never exported. Road geometry is © OpenStreetMap contributors (ODbL).

## Tests

- **Unit**: `test/unit/validation/validation.test.js` and `test/unit/snapshots/snapshots.test.js`.
  - Time zones and DST; CSV and GeoJSON parsing and class mapping.
  - Permissions and the Google refusal.
  - Every status and reason on a synthetic two-link network.
  - Way intervals and the dominant class.
  - Hand-computed metrics (kappa, congested F1, strata).
  - Roads alongside: parallel carriageways, crossings, continuations, zoom dependence.
  - The stratified sample.
  - Storage, ID uniqueness and append-only reviews.
  - PNG integrity and the snapshot checks.
- **Integration**: `test/integration/main.js`.
  - On mock-captured snapshots: checks, thumbnails, exclusion, reprocessing with the original unchanged, and
    deletion with audit.
  - Validation against the **mock tile server's ground truth**: the test tile renderer's class for every road
    segment and time is known exactly.

  In the last run:
  - Argus agreed with the ground truth on **100% of 39 points that are unambiguous in the image**.
  - It agreed on **100% of 29 points where it found no road alongside**.
  - All **6 deliberately perturbed** reference values were caught.
  - The remaining 6 disagreements (88.9% overall) were all on roads where a flyover or the other carriageway is
    drawn on top at zoom 15. Argus flagged each of them **Beside another road**.

  The same test covers the time limit, unmatched points, an invalid snapshot, reviewer overrides, the Google
  time rule, the review sample and the exports (no withheld values and no Google fields leaked).
- **End-to-end**: `test/e2e/run-e2e.js`. Keys 8 and 9 on a live app:
  - thumbnails; mark invalid and restore;
  - "No independent reference data";
  - a synthetic survey imported through the dialog, with rows from two days earlier correctly Not Verifiable;
  - the Dashboard card and report keeping the three questions apart.

## Limitations

- At zoom 15 traffic lines are about 18–27 m wide. Roads closer than that share pixels, and the colour read for one
  may be the other's. Check comparisons marked **Beside another road**, or capture at zoom 16 or higher.
- Map colours are the provider's categories, not measurements. A Matched result means the same category, not the
  same speed.
- Agreement is measured only where both sides have a class within the time limit. Not Verifiable items are
  counted and explained, never scored.
- The review sample depends on the reviewer's reading of the original image. Use **Can't tell** rather than guess.
- Reference data is only as good as its collection. Times, positions and the class mapping should be checked on the
  import preview.
- Simulated snapshots (test tile server) are labelled everywhere and must not be used for planning.
