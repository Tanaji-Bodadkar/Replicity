# Link and ward congestion analysis: methodology

Replicity Argus, version 0.2 (Phase 4). This document defines every figure on the **Wards** and **Links** screens and in
their exports (CSV, Excel, GeoJSON, KML). The code that implements it is `app/modules/links/lib/links.js` (links and IDs),
`app/core/lib/obs.js` and `app/modules/roads/lib/context.js` (observations), `app/modules/links/lib/linkanalytics.js` (metrics) and
`app/modules/extlinks/lib/extlinks.js` (external link sets). The unit tests in `test/unit/links/links.test.js` and
`test/unit/extlinks/extlinks.test.js` pin the definitions on small synthetic networks.

## 1. What the data is, and what it is not

Each snapshot is an image of a traffic map layer. Every coloured road pixel carries one of four classes:
**free flow (1), slow (2), heavy (3), severe or stopped (4)**. Pixels without traffic colour carry no information.

Argus therefore measures **where and how often road length is coloured slow or worse**. It does **not** measure
speeds, travel times, vehicle counts, volumes or origin–destination flows, and no figure in this analysis is one of
those. The provider's colour thresholds are not published and may differ between road types and over time, so
values describe the traffic layer, not the traffic itself.

Every export carries this statement, the filters used, the analysis settings and a data dictionary.

## 2. Observations

1. **Matching.** Each snapshot is matched to the OpenStreetMap (OSM) road network of the project. A coloured pixel
   belongs to the nearest OSM road within 22 m. The mask is already limited to the study area.
2. **Bins.** Along every OSM way, Argus keeps one value per 20 m of chainage (a *bin*): the worst class seen in it,
   or 0 when no pixel of the bin was coloured.
3. **Storage.** The bins of a snapshot are stored in `frames/<date>/<HHMM>/obs.bin`. That is a gzip file holding a
   header (network version, bin size, bounding box, time, congestion spots) and one byte per bin per way. It is
   written whenever a snapshot is analysed, re-analysed or re-matched.
4. **Missing data.** A bin with value 0 is **missing data, never free flow**. A snapshot without `obs.bin` is
   reported as *missing*. A snapshot matched to an older network version is *stale*. Both are left out of every
   figure and counted in the totals (`missingObs`, `staleObs`). The Wards and Links screens offer to prepare them
   (re-match), which runs in the background and can be cancelled.

## 3. Links

### 3.1 Derivation

A **link** is a stretch of road between two junctions with uniform attributes.

- **Junctions** are OSM nodes where three or more road arms meet. A way end counts as one arm and an interior
  node as two.
- **Grade separation.** With OSM node IDs (network format v2), roads meet only where they share a node, so a
  flyover crossing a road creates no junction. With older networks that have only coordinates (v1), interior
  points join only when both roads are on the same level (bridge, tunnel and layer).
- **Splitting.** A link is split wherever any of these attributes changes: highway class, name, number (ref),
  one-way, level (bridge, tunnel, layer), roundabout, lanes or speed limit.
- **Merging.** Consecutive ways are merged across a two-arm node when their attributes match. One-way ways merge
  only in compatible directions.
- **One-way direction.** One-way links run in the drawing direction (`direction = forward`). Two-way links have
  `direction = both`.
- **Junction labels.** Each link records its *from* and *to* junction labels (for example "T-junction",
  "signalised crossroads").

### 3.2 Stable link IDs and network generations

- **IDs.** Links are numbered `LK000001`, `LK000002`, … An ID is bound to the link's *signature*: the sorted list
  of OSM way pieces it consists of. Rebuilding the same network gives the same IDs. A ward change or a new study
  boundary does not change them.
- **Generations.** When the OSM network is fetched again and a link's signature changes, the link gets a new ID
  and a new *generation* starts. The old ID is *retired*. It is never reused.
- **Crosswalk.** The registry (`links/registry.json`) keeps a crosswalk from each retired link to the new links
  that follow its course. Each old link is sampled every 10 m, and a sample matches a new link within 8 m whose
  direction is within about 45° (|cos| ≥ 0.7). The crosswalk gives the share of the old link each new link
  covers. The Links inspector shows a link's ID history.

### 3.3 Matching confidence

A link's colour can belong to a neighbouring road. For every 20 m bin, Argus checks for:

- another road within 10 m that runs parallel (|cos| ≥ 0.85) and does not join the link there, or
- a road on another level (a flyover above or a road below).

The **ambiguous share** is the length fraction of such bins. The **match** is *high* below 10%, *medium* below
40% and *low* otherwise.

The **confidence** shown for a link is the lower of two levels:

- the match level, and
- the **observation sufficiency**: *high* at 10 or more valid observations, *medium* at the minimum for ranking
  (3 by default) or more, *low* below it.

A link marked **verified** by a user shows *verified* unless it has too few observations. An **excluded** link
shows *excluded*.

### 3.4 Wards and the study area

Each OSM way is cut into **elementary intervals** where a link, a ward boundary or the study boundary changes.
Every metre of road belongs to exactly one interval, one link and at most one ward, so **no length is counted
twice**. A link crossing a ward boundary records its length in each ward, and its *main ward* is the one with the
most length.

Links outside the study area stay in the network but are not analysed when the project has a study mask.

## 4. Link metrics

For each selected snapshot (after the date, time-window, weekday and road-class filters), Argus computes:

| Quantity | Definition |
|---|---|
| Observable length | Link length inside the study area (whole length without a mask) |
| Observed length | Length of the link's coloured bins in the snapshot |
| **Valid observation** | Observed length ≥ *valid link observation* (default **50%**) of the observable length |
| **Congested observation** | A valid observation whose slow-or-worse length is ≥ *congested link observation* (default **30%**) of the observed length |
| **Congestion frequency** | Congested observations ÷ valid observations |
| Heavy-or-severe frequency | Valid observations with heavy-or-worse length ≥ the same share ÷ valid observations |
| Mean congested share | Mean over valid observations of (slow-or-worse length ÷ observed length) |
| **Link congestion index** (0–100) | 100 × mean over valid observations of (Σ weight(class) × length ÷ observed length) |
| Mean coverage | Mean over valid observations of observed ÷ observable length |
| Analysed length | Length coloured in at least one selected snapshot |
| Congested time | Congested observations × snapshot interval |
| Peak hour | Hour of day with the highest congestion frequency, among hours with at least 2 valid observations; none when nothing was congested |
| Worst snapshot | Snapshot with the highest congested share; none when nothing was congested |

- **Ranking.** A link is **ranked** (it enters rankings, map classes, recurrence and land-use summaries) when it
  has at least *minimum observations to rank* valid observations (default **3**) and is not excluded. Links with
  fewer valid observations are listed but not ranked.
- **Recurring.** A ranked link with frequency ≥ 50%.
- **Weights.** By default: free flow 0, slow 0.4, heavy 0.75, severe 1.

## 5. Ward metrics

| Quantity | Definition |
|---|---|
| Road length | OSM road length inside the ward (clipped) |
| Analysed length | Ward road length coloured in at least one selected snapshot |
| Coverage | Analysed length ÷ road length |
| **Valid ward snapshot** | A snapshot in which the observed ward length is ≥ *valid ward snapshot* (default **50%**) of the analysed length. Other snapshots are **left out**, never counted as uncongested. |
| Congested share | Σ slow-or-worse length ÷ Σ observed length, over valid ward snapshots |
| Heavy, severe shares | The same for heavy-or-worse and for severe |
| Mean congested length | Σ slow-or-worse length ÷ number of valid ward snapshots |
| **Ward congestion index (WCI, 0–100)** | 100 × Σ weight(class) × length × road weight ÷ Σ length × road weight, over the observed bins of valid ward snapshots |
| **Congestion frequency** | Share of valid ward snapshots in which the congested share is ≥ *congestion frequency threshold* (default **10%**) |
| Hourly, weekday and daily profiles | Mean congested share of valid ward snapshots per hour, weekday and date (with the number of snapshots) |
| Peak hour | Hour with the highest mean congested share, among hours with at least 2 valid snapshots (any hour with data when fewer than 6 valid snapshots); none when nothing was congested |
| Worst snapshot | Valid ward snapshot with the most congested length; none when nothing was congested |
| By road class | Road length, observed length and congested share per functional class |
| By land use | Over ranked links: length and length-weighted mean congested share per OSM land use along the link |
| Recurring links | Ranked links in the ward with frequency ≥ 50% (top 10) |
| Top links | Ranked links by congested time × length (top 10) |
| Congestion spots | Spots (clusters of congested pixels) located in the ward, all snapshots. Junctions near spots are listed with the share of snapshots they recur in. |

- **Road weights.** Optional. Without them every metre weighs 1. With them, arterial roads can count more than
  local roads. Ticking the option in the settings dialog proposes 1.5 for highways and arterials, 1.25 for
  sub-arterials, 1 for collectors and 0.75 for local roads, all editable.
- **Ranking.** Wards are ranked by WCI. A ward with no valid snapshot has no WCI and is drawn hatched on the map.
- **Area totals.** The study-area figures on the Wards screen pool all wards in the same way.

## 6. Settings, corrections and audit

- **Settings.** All thresholds and weights are per-project settings (*Analysis settings* on the Wards and Links
  screens). Changing them never alters stored data; it changes the computation. Every change is written to the
  project log with the old and new values, and every export lists the settings in force.
- **Manual link corrections** are appended to `links/corrections.json`; nothing is removed:
  - *exclude* (with a reason) and *include again*,
  - *verify* and *unverify*,
  - *note*.

  Each entry records the time, the user, the app version, the network generation and the state it replaced.
- **Effect of exclusion.** An excluded link is left out of **both** link and ward metrics. Its colour is judged
  unreliable, for example a service road picking up the colour of the flyover above it.

## 7. External link sets

A user can import another link network, such as a city GIS road-segment layer or a traffic-model network. The
file can be GeoJSON, KML or KMZ, with LineString or MultiLineString features.

- **Coordinates.** They must be WGS84. Web Mercator GeoJSON is converted. Any other declared coordinate system is
  refused with instructions to re-project it.
- **Before import.** Argus shows:
  - the number of lines and their length,
  - the share of the length inside the project area,
  - the features it will leave out (points, polygons, invalid coordinates).
- **ID and name.** The user chooses the ID attribute (only attributes unique on every line are offered) and the
  name attribute. Duplicate IDs get a `~2`, `~3` suffix and a warning.
- **Source and permission.** A note on where the data comes from and the permission to use it is **required**. It
  is stored with the set and written into every export. Only data the user may use should be imported.
- **Stored originals.** The original attributes are kept. The set is stored in `links/external/<set ID>/`. Removing
  a set moves it to `links/external/.removed/`; nothing is deleted.
- **Automatic match.**
  - Every 5 m along an external line, the nearest Argus link within the *matching distance* (default 15 m, 5–40 m)
    whose direction is within about 45° takes the sample.
  - Each matched Argus link gets a *share of the external length* and an *overlap in metres*. Contacts under 5%
    and under 20 m are ignored as junction grazes.
  - The status follows the matched share: **matched** ≥ 80%, **partial** 20–80%, **unmatched** < 20%.
  - A line drawn against the direction of a one-way Argus link is flagged.
  - When the Argus network changes generation, the set is re-matched automatically and the history records it.
- **Manual match.** An external link can be:
  - set to chosen Argus links,
  - marked as having **no counterpart** (for example a proposed road), or
  - returned to the automatic match.

  A reason is required for the first two. Each edit is appended with the user, time, network generation and the
  match it replaced. An edit naming an Argus link that no longer exists is flagged **stale**.
- **Derived metrics.** An external link's metrics are **derived**: length-weighted (by overlap) means of the
  frequency, mean congested share, index and heavy frequency of its matched Argus links that have valid
  observations.
  - Excluded Argus links are left out and their length reported.
  - A hand-picked link that does not run along the line is weighted by its own length.
  - The smallest number of valid observations among the matched links is shown.

  Nothing is measured on the external geometry itself.
- **Exports.**
  - The **crosswalk** (CSV): one row per external link and Argus link, with the match source and the edit reason.
  - The **external links with derived metrics** (CSV or GeoJSON, original attributes prefixed `src_`).

## 8. Exports

**Export → Wards** and **Export → Links** in the title bar save what these screens show, with the same filters:

- ward ranking and links table (CSV),
- a workbook (Excel: method and settings, ward ranking with a WCI chart, ward hourly profile, links, corrections),
- wards and links with all metrics (GeoJSON, RFC 7946),
- KML coloured by the selected metric in five equal classes of the metric's full scale (0–100% or 0–100). The
  screens' maps use five equal classes of the range in the current selection.

KML attributes are declared once in a `Schema`, and each placemark carries `SimpleData` values. The main report
workbook (*Export → Whole project*) also contains the ward and link sheets. Column definitions are shared by every format
(`app/modules/exports/lib/tables.js`), so a column means the same thing everywhere. Dates in files are ISO 8601; the screens
show DD/MM/YYYY and 24-hour time.

## 9. Limitations

- **Categorical input.** Only four colour classes exist. Shares and indices are length shares of classes, not
  physical quantities.
- **Snapshot timing.** Figures describe the selected snapshots. A capture that misses an hour or a day cannot
  speak for it. Frequencies from few observations are uncertain, which is why links below the ranking minimum are
  not ranked and confidence reflects the number of observations.
- **Map matching.** Matching can attribute a colour to the wrong one of two close parallel roads (service roads,
  flyovers, divided carriageways). The ambiguous share and the confidence flag such links. Corrections let a user
  exclude them.
- **OSM completeness.** OSM completeness and attribute quality (names, one-way tags, levels) limit link
  derivation. Roads missing from OSM cannot be analysed.
- **Ward boundaries.** Ward results are only as accurate as the imported boundaries.
- **External links.** Their metrics depend on the matching distance and on the positional accuracy of the external
  layer. Partial and unmatched links should be reviewed before their derived values are used.
