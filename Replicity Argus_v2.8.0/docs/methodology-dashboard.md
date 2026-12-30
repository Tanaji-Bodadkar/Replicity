# Dashboard: figures, charts, comparison and exports

This note documents what the Dashboard screen (key **1**) and its exports show, where each figure comes from and
what it cannot tell you. The definitions below are the ones the app displays (tile tooltips, the report's
methodology table). If the two ever differ, the code (`app/modules/dashboard/lib/dashboard.js`) is the reference.

## Where the figures come from

The dashboard adds no analysis of its own. It reads two results the rest of the app already produces, both for
the same selection of snapshots:

| Source | Used for | Also used by |
|---|---|---|
| Export dataset (`app/modules/exports/lib/dataset.js`) | Pixel and length figures per snapshot, hour, day and corridor | Hotspots screen, XLSX / CSV / GeoJSON exports |
| Ward and link analysis (`app/modules/links/lib/linkanalytics.js`) | WCI, wards, links and road classes | Wards and Links screens, link exports |

Both run in the analytics worker, so the window stays responsive. An integration test checks that the
dashboard's figures equal those two results for the same snapshots. These include the mean congested length, the
congested share, the hourly means, the WCI, the recurring links, the ward count and the top-10 links.

## Data types

Every figure carries one of three labels:

- **Observed**: recorded directly, such as snapshot times and the provider's colour class per pixel.
- **Derived**: computed from observed data by a documented rule, such as congested km from map matching, or the
  congestion index.
- **Estimated**: an approximation with known uncertainty. The peak hour is one: it can only be one of the hours
  in which snapshots were taken.

A project made from the test tile server is marked **simulated**, on screen and in every export.

## Key figures

All key figures are means per snapshot with traffic data over the selection, except the snapshot count, the WCI and the
recurring links.

| Figure | Type | Definition |
|---|---|---|
| Snapshots analysed | Observed | Traffic snapshots in the selection. |
| Congested road length | Derived | Road length coloured slow or worse, map-matched to OpenStreetMap (within 22 m). Needs the road network. |
| Congested share of traffic pixels | Observed | Share of the coloured road pixels that are slow, heavy or severe. |
| Congestion index | Derived | (slow + 2 × heavy + 3 × severe pixels) ÷ all traffic pixels, from 0 to 3. |
| Peak hour | Estimated | Hour of day with the highest mean congested length. With 12 or more snapshots, only hours that have at least 2 snapshots count. |
| Congestion spots | Derived | Clusters of congested pixels detected in a snapshot. |
| Area congestion index (WCI) | Derived | 100 × the severity-weighted share of the observed road length, over valid snapshots. The weights are free 0, slow 0.4, heavy 0.75 and severe 1. |
| Recurring congested links | Derived | Ranked links (those with at least the minimum number of valid observations) that are congested in at least half of their valid observations. |

### Missing data stays missing

- When nothing is selected, or a figure needs the road network and the project has none, the tile shows "–"
  with the reason. It never shows 0.
- **A snapshot without any traffic colour** is missing data (since 2.7.0). It stays in the lists, but is part of no mean,
  share, peak, hour or day, and the charts leave a gap. The Dashboard says how many were left out. Up to 2.6.0 it counted as 0.
- Shares along roads and at junctions use only snapshots that have traffic colours and are matched to roads.
- **Completeness** is the mean over the days of *planned snapshots that were taken ÷ planned snapshots*. The plan is the one that
  was valid on the day (`app/core/lib/planned.js`). A day without a known plan has no figure.
- The peak hour is "–" when the selection has no congestion.
- In the ward and link figures, a road with no traffic colour in a snapshot counts as **not observed**, never as
  free-flowing. This is the Phase 4 rule (`docs/methodology-links-wards.md`).

## Charts

Each chart has a Chart / Table switch. The table holds the same values as the chart.

- **Congested road length per snapshot**
  - Each day in the selection is drawn as a panel covering the same span of the day. The night is not drawn to
    scale.
  - The line breaks where there is a gap of more than three capture intervals.
  - If the project has no road network, the chart shows the congestion index instead.
  - Clicking a point opens that snapshot on the Network screen.
- **Hourly profile**: mean congested length for each hour of the day. Clicking an hour opens the worst snapshot
  in that hour.
- **Daily**: mean congested length for each day. Clicking a day opens the worst snapshot of that day.
- **Severity mix**: the slow, heavy and severe shares of the congested pixels. It is shown per day for up to 14
  days, and per weekday (Mon–Sun) beyond that.
- **Wards**: the 10 wards with the highest WCI. Wards without a WCI (no valid observations) are listed in the
  table but not drawn. Clicking a ward opens it on the Wards screen.
- **Road classes**: the mean congested share for each functional class, weighted by link length.
  - Only links with valid observations count.
  - Links that were excluded by a manual correction are left out.
  - A class observed on less than 1 km of road, or on fewer than 5 links, is a **small sample**. Its value is in
    the table and the tooltip, but it gets no bar, so it isn't read against classes observed over many kilometres.
    For example, in one test city the sub-arterial class had 2 observed links (67 m) at 82% congested, against
    4–13% for classes observed over 10–37 km.

The colours follow the app's chart palette:

- Series A is blue (`#257DE0`) and series B is orange (`#F47230`).
- Severity uses a heat scale with a legend. The slow colour has low contrast, so every severity chart also has
  % labels and a table view.

## Filters

The filter row is shared with the Wards and Links screens. It sets:

- the days;
- a time window (all day, the morning, midday or evening peak, or a custom window);
- the weekdays;
- the road classes.

**Road classes filter only the ward and link figures.** The pixel figures cover every road, and the dashboard
says so in its selection text.

## Comparison (period B)

**Compare** sets a second period, B. B always keeps A's time window, weekdays and road classes. The options are:

- the previous N days;
- the same days one week earlier;
- days of your choice.

Each key figure then shows B's value and the change from B to A:

- Percentages change in **points**; other figures show the absolute and the relative change.
- A change is marked **better** or **worse** only for figures where lower is better.
- The peak hour shows B's value with no change.
- If B has no snapshots, the dashboard says so and shows no changes.

## Exports

**Export → Dashboard** in the title bar. All these exports use the dashboard's current selection.

| Export | What it contains |
|---|---|
| Report (PDF) | A4 report with the key figures and their type, the charts with captions, the ward, link and corridor tables, the travel times of the selection, data quality, methodology, limitations, sources and licences, and an appendix of the chart data. It is printed from the HTML report in a hidden window with scripts off, so the PDF and the HTML match. |
| Report (HTML) | The same report as one self-contained file that loads nothing from the network. The chart tooltips work offline. |
| Analysis workbook (XLSX) | The main workbook (15 sheets, 16 with travel times) with the dashboard's dates, time window, weekdays and road classes. |
| Time-lapse (MP4) | The selected snapshots, through the existing video export. |

The narrated analytical video is planned for Phase 8.

## Limitations

- Snapshots are samples: traffic between them is not observed. The peak hour is estimated from the sampled times.
- Congested lengths depend on matching map colours to OpenStreetMap roads. Roads missing from OpenStreetMap, or
  drawn far from the map colour, are not counted.
- Map colours are not speeds, volumes or travel times, and none of these is inferred from them. The travel times on the
  dashboard come from Mapbox (`docs/TRAVEL_TIMES.md`), not from the map.
- The last 20 m step of a road counts in full: in two real projects the congested length was 2 to 5% above the exact one
  (`KNOWN_LIMITATIONS.md`).
- Comparisons between periods are only as good as the sampling of each period. Check the snapshot count and the
  interval on both sides.
- Use the traffic data only as the provider's terms allow. The report lists the sources and their licences.

## Performance

These figures are for this PC, with a copy of a city network.

| Payload | Time |
|---|---|
| 4 snapshots (dewas-2 copy) | 0.45 s |
| 30 snapshots (integration test) | 0.40 s |
| 360 snapshots (15 days) | 1.4–1.7 s |
| 720 snapshots (30 days) | about 2.1 s |
| Report PDF with a comparison | about 6 s |

Peak memory in plain Node was about 195 MB, over four builds from the 720-snapshot copy (360, 360, 21 and 0
snapshots). Snapshots are read one at a time.
