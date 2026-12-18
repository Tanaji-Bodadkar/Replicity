'use strict';
/* In-app manual (F1). Explanations live here so the working screens stay uncluttered. */
(function () {
  const { el, modal } = A;
  const K = k => el('kbd.k', k);
  const T = (head, rows) => el('table', el('tr', head.map(h => el('th', h))), rows.map(r => el('tr', r.map(c => el('td', c)))));
  const P = (...c) => el('p', ...c);
  const H = t => el('h3', t);
  const UL = items => el('ul', items.map(i => el('li', i)));

  const SECTIONS = [
    ['Overview', () => [
      el('h2', 'Replicity | Argus'),
      P('Argus records live traffic for a whole city at a fixed interval, finds where and when roads congest, and tells you what surrounds each congested road: road class, junction type and control, land use, land cover and nearby places such as schools, markets, hospitals and places of worship.'),
      P('Every snapshot becomes a frame in a time-lapse. Each frame is analysed for congested spots, matched to the OpenStreetMap road network and ranked, so you can move from "the city at 6 pm" to "this stretch of this road, next to this signalised junction and this market, at 6 pm on three days out of three".'),
      H('The seven screens'),
      T(['Screen', 'Use it to'], [
        ['Dashboard (1)', 'Key figures, charts and tables for the selection in the filter bar (shared with Wards and Links); compare with another period; click a chart to open the snapshot, ward or link behind it; export a PDF or HTML report, the Excel workbook or a time-lapse of the selection.'],
        ['Network (2)', 'Play the time-lapse of the whole study area; switch Traffic view, Normal map and Congested roads marked; open any congested spot.'],
        ['Spatial (3)', 'See congested stretches, recurrence, junctions, land use, land cover, places and wards on an interactive map; click anywhere for a buffer profile.'],
        ['Hotspots (4)', 'Rank corridors by congestion-hours and recurrence for a day, all days or a peak window; find junction hotspots; export CSV.'],
        ['Wards (5)', 'Compare wards on a map and in a ranking by the ward congestion index, congested share, frequency and coverage; open a ward for its hourly, weekday and daily profile, road classes, land use, recurring links and junctions; compare wards; export CSV, Excel, GeoJSON or KML.'],
        ['Links (6)', 'Every road link between junctions with a stable ID: congestion frequency, index, peak hour and confidence on a map and in a table; inspect one link snapshot by snapshot; exclude a wrongly matched link or mark it verified (recorded with a reason); export.'],
        ['Capture (7)', 'Set the study area, traffic source and schedule; import ward boundaries; watch OSM and land cover being fetched and capture progress.'],
      ]),
      P('Ask Argus, on the right, answers questions about any time, road, junction or kind of place.'),
    ]],
    ['Getting started', () => [
      el('h2', 'Getting started'),
      el('ol',
        el('li', 'Create a project (top-left menu → New project) and pick a city.'),
        el('li', 'On Capture, drag the orange corner handles to set the study area. Keep zoom 15 unless you need street detail; the estimate shows tiles, image size and disk use.'),
        el('li', 'Set the frequency, the daily window and the first and last day, then press Start capture. Snapshot now records one frame immediately.'),
        el('li', 'Press Fetch OSM and land cover once per study area. Every stored snapshot is then matched to roads; new snapshots are matched as they arrive.'),
        el('li', 'Leave Argus running. With "Keep capturing in the tray" on, closing the window keeps the schedule going; the PC must stay on and online.'),
        el('li', 'Review on Network, Spatial and Hotspots, ask questions, and export a time-lapse video or the hotspot table.')),
      H('Good practice'),
      UL([
        'Capture at least three weekdays and one weekend day before drawing conclusions about recurrence.',
        '10 or 15 minute intervals resolve peaks well; 5 minutes is useful for short studies of one corridor.',
        'Keep the study area to the part of the city you will analyse: very large areas mean slow captures and many requests.',
      ]),
    ]],
    ['Network and spots', () => [
      el('h2', 'Network snapshot and spot window'),
      P('The network view shows one snapshot of the study area. Scroll to zoom and drag to pan; zoomed in, Argus loads full-resolution detail for the area on screen. Red rings mark congested spots; numbers identify them in the list on the right.'),
      T(['Mode', 'What you see'], [
        ['Traffic view', 'The live-traffic map as captured: green free flow, amber slow, red heavy, dark red severe.'],
        ['Normal map', 'The base map without traffic, for reading streets and labels.'],
        ['Congested roads marked', 'Only slow, heavy and severe roads in colour over a faded grey map, so congestion stands out.'],
      ]),
      H('Spot window'),
      P('Click a ring or a spot in the list. The window shows the spot in all three modes, its surroundings within a chosen buffer, and "This area through the day": a strip with one cell per snapshot, darker where the same area is more congested. Click a cell, or use ← and →, to follow the same place through time; ↑ and ↓ step through spots.'),
      H('Time bar'),
      P('Day chips choose the day. The chart shows congested road length (or the congestion index before OSM is fetched) for every snapshot; click or drag on it to jump. Play runs the time-lapse at the chosen frames per second.'),
      H('Export video'),
      P('Export video writes an MP4 time-lapse (1920 × 1080) of the selected day or all days, with time, date, key figures, legend and optional rings.'),
    ]],
    ['Spatial and hotspots', () => [
      el('h2', 'Spatial map and hotspots'),
      H('Spatial layers'),
      T(['Layer', 'Meaning'], [
        ['Congestion', 'Matched congested stretches at the selected time, coloured slow, heavy, severe.'],
        ['Spots', 'Numbered congested spots; click to open the spot window.'],
        ['Recurrence', 'Share of snapshots in which each 20 m stretch was congested; darker and thicker means more often.'],
        ['Snapshot', 'The captured traffic image laid over the map.'],
        ['Roads, Junctions', 'OSM network (major classes) and detected junctions: signalised, roundabout or other.'],
        ['Land use, Land cover', 'OSM land-use polygons and ESA WorldCover 10 m classes.'],
        ['Places', 'OSM places in 15 categories; use the chips to filter.'],
      ]),
      P('Click anywhere on the map for a buffer profile of that point: road, junctions, land-use and land-cover mix, places and context signals.'),
      H('Hotspots'),
      P('Corridors are roads grouped by name (or reference). Congestion (km·h) adds up congested kilometres × hours over the selection; recurrence is the share of snapshots with at least 100 m congested. Filter by day and by time window. Junction hotspots are junctions within 150 m of a congested spot. Select a corridor to see its profile through the selection and the context at its worst stretch.'),
    ]],
    ['Dashboard', () => [
      el('h2', 'Dashboard'),
      P('The dashboard summarises the selection in the filter bar: days, a time window, weekdays and road classes. The Wards and Links screens use the same filter, so the three screens always describe the same snapshots. The dashboard refreshes by itself after each new snapshot; Updated shows when it last did.'),
      H('Key figures'),
      T(['Figure', 'Type', 'Meaning'], [
        ['Congested road length', 'Derived', 'Road length coloured slow or worse, matched to OpenStreetMap roads within 22 m; mean per snapshot, with the largest single snapshot.'],
        ['Congested share of traffic pixels', 'Observed', 'Share of the coloured road pixels that are slow, heavy or severe; mean per snapshot.'],
        ['Congestion index', 'Derived', '(slow + 2 × heavy + 3 × severe pixels) ÷ all traffic pixels, 0–3; mean per snapshot.'],
        ['Peak hour', 'Estimated', 'Hour of day with the highest mean congested length (hours with at least 2 snapshots). It can only be as precise as the capture schedule.'],
        ['Area congestion index (WCI)', 'Derived', '100 × severity-weighted share of the observed road length over valid ward snapshots (free 0, slow 0.4, heavy 0.75, severe 1 by default; see Wards and links).'],
        ['Recurring congested links', 'Derived', 'Ranked links congested in at least half of their valid observations.'],
        ['Congestion spots', 'Derived', 'Clusters of congested pixels found in a snapshot; mean per snapshot.'],
        ['Snapshots analysed', 'Observed', 'Snapshots in the selection.'],
      ]),
      P('Observed: recorded directly from the map colours. Derived: computed from observed data by a documented rule. Estimated: an approximation with known uncertainty. Hover a label for its definition. A figure the snapshots cannot support shows a dash and the reason, for example "needs the road network"; it is never filled in.'),
      H('Charts and drill-down'),
      UL([
        'Congestion over time: one point per snapshot, with days side by side; a break in the line means there were no snapshots. Click a point to open that snapshot on the Network screen.',
        'By hour of day and by day: mean congested length. Click an hour or a day to open its worst snapshot.',
        'Severity mix: the share of slow, heavy and severe pixels among congested pixels, by day (by weekday when the selection spans more than 14 days).',
        'Wards by congestion index and congested share by road class; click a ward to open it on the Wards screen.',
        'Most frequently congested links and corridors by congestion-hours: click a row to open the link or the corridor\'s worst snapshot.',
        'Every chart has a Table view with the same values. Charts can be read with the keyboard: Tab to a chart, then the arrow keys; Enter opens the item.',
      ]),
      H('Compare'),
      P('Compare sets a period B: the previous period of the same length, the same days one week earlier, or any days you choose. Period B uses the same time window, weekdays and road classes as the filter, so the comparison is like for like. Key figures then show period B and the change (▼ lower, ▲ higher), the hourly chart shows both periods, and the ward table adds the WCI of period B. Changes are differences between two samples of snapshots, not trends.'),
      H('Export'),
      UL([
        'Report (PDF): key figures, charts, ward, link and corridor tables, data quality, methodology, limitations, sources and licences, and the data behind every chart, for the selection and the comparison.',
        'Report (HTML): the same report as one self-contained web page with chart tooltips.',
        'Analysis workbook (Excel): every table for the selection (snapshots, corridors, hotspots, wards, links).',
        'Time-lapse video (MP4): the snapshots of the selection.',
      ]),
    ]],
    ['Wards and links', () => [
      el('h2', 'Wards and links'),
      P('Both screens use the same analysis, filters and settings: dates, a time window (morning peak, midday, evening peak or custom), weekdays and road classes at the top; thresholds and weights under the sliders button. A road stretch counts only where the traffic layer coloured it: uncoloured road is missing data, never free flow. The full definitions are in docs/methodology-links-wards.md.'),
      H('Wards'),
      P('Import ward boundaries on the Capture screen (KML, KMZ or GeoJSON). The map colours the wards by the ward congestion index (WCI, 0–100) or another metric; the table ranks them. A ward snapshot counts only when at least half of the ward\'s analysed road was coloured; others are left out. Hatched wards have no valid snapshot in the selection.'),
      UL([
        'Click a ward (map or table) for its figures, hourly, weekday and daily profile, road classes, land use, recurring and top links, and the junctions near congestion spots.',
        'Tick two or more wards and press Compare for a side-by-side table and hourly chart.',
        'Export: ward ranking (CSV), the ward and link workbook (Excel), wards with metrics (GeoJSON, KML).',
      ]),
      H('Links'),
      P('A link is a stretch of road between junctions with the same attributes, with a stable ID (LK000123) kept when the analysis is rebuilt. Frequency is the share of valid observations in which the link was congested; a link needs 3 valid observations (by default) to be ranked. Confidence combines the matching (is there a parallel road or a flyover within 10 m that could own the colour?) and the number of observations.'),
      UL([
        'Search by name, road number, link ID or OSM way; filter by ward and confidence; sort any column.',
        'Click a link for its metrics, the congested share in every snapshot, its hourly profile, its OSM ways, how it was matched, and its ID history.',
        'Exclude a link whose colour belongs to another road (a reason is required), include it again, mark it verified or add a note. Every correction is kept in the project with time, user and reason, and an excluded link leaves both link and ward figures.',
      ]),
      H('Link sets (external links)'),
      P('Link sets brings in another link network, such as the city\'s road-segment layer or a traffic-model network (GeoJSON, KML or KMZ lines in WGS84). Choose the ID and name attributes and the matching distance, and say where the data comes from and that you may use it. Argus matches every line to the Argus links along it: matched, partial or unmatched. Correct a match by hand (set links, no counterpart, back to automatic); every edit is kept. The metrics of an external link are derived from its Argus links, weighted by length. Export the crosswalk or the lines with metrics. Removing a set moves it aside in the project folder; nothing is deleted.'),
    ]],
    ['Snapshots', () => [
      el('h2', 'Snapshots'),
      P('Every capture is kept as a snapshot: the image the provider delivered (the original) and the files Argus derived from it (processed preview, congestion mask, marked image, road observations). Argus never changes an original. Reprocessing rebuilds only the derived files, and checks that the original is byte-for-byte unchanged afterwards.'),
      UL([
        'Thumbnails are grouped by day and load as you scroll; they are cached in the project, so the screen stays light on large projects.',
        'Filter by days, time of day and quality; sort oldest or newest first. Click a snapshot for its details: capture time, size, provider, quality checks, map extent and georeferencing, study area, processing and the analysis results.',
        'Double-click or press Enter for the full-size viewer: zoom and pan, Original or Processed, 1:1, play the day in order, or Compare two snapshots side by side with linked zoom.',
        'Ctrl-click or Shift-click selects several snapshots for one action.',
      ]),
      H('Capture quality checks'),
      P('Each snapshot is checked automatically: original image intact (PNG structure and checksums), tiles complete, traffic colours present, georeferencing, extent and zoom as the project, a plausible capture time, a repeat of an earlier image, processing finished, and whether the image is simulated. Problems mark the snapshot; warnings only inform. The checks say whether a snapshot is usable, not whether its traffic is right (see Validation).'),
      H('Review'),
      UL([
        'Mark invalid (I) takes a snapshot out of every analysis, chart and export; a reason is required. Restore puts it back. Mark valid (V) accepts a snapshot whose automatic check you have overruled.',
        '"Mark problems invalid…" does it for every snapshot with a problem at once, after confirming.',
        'Delete moves the snapshot folder to the system trash after confirmation. Every review, reprocess and delete is recorded in the snapshot history (More → Snapshot history) with time, user and reason.',
      ]),
    ]],
    ['Validation', () => [
      el('h2', 'Validation'),
      P('Validation answers three separate questions, and the screen, the dashboard and the reports never mix them:'),
      T(['Question', 'Evidence'], [
        ['Capture quality: is each snapshot complete and correctly placed?', 'The automatic snapshot checks (see Snapshots).'],
        ['Source consistency: does Argus read its own source correctly?', 'A review sample (you compare stretches of the original snapshot with what Argus found), reference data from the same provider as the capture, and manual Google Maps checks on Google-captured projects.'],
        ['Independent accuracy: does Argus agree with independent, authorised data?', 'Only reference data from another source: field surveys, licensed feeds, measured speeds or travel times. Without it the answer is "not assessed"; nothing is filled in.'],
      ]),
      H('Review sample'),
      P('New review sample draws road stretches across road classes, peak and off-peak, and the class Argus found (including stretches where it found no colour). For each, look at the original snapshot and record the class you see, or Can\'t tell, or Original unusable, plus any issue: false detection, missing segment, wrong road or carriageway. Your reading is compared with Argus.'),
      H('Reference data'),
      P('Import a CSV or GeoJSON of observations with a time and a location (point, line or link ID) and a congestion class, speed, travel time or delay. The source, the licence, the time zone and a confirmation that the licence allows this analysis are required; say whether the values may be redistributed, otherwise they are withheld from exports. Speeds and times become classes by their ratio to free flow, with the thresholds shown.'),
      UL([
        'Each observation is compared with the nearest usable snapshot within the time limit (default ±10 min), never with a snapshot from another time. Without one it is Not Verifiable, with the nearest time difference.',
        'It is matched to the nearest road link (25 m), or along a reference line, or by link ID; Argus\'s class is the dominant class observed within 30 m.',
        'Statuses: Matched, Mismatch, Invalid (an invalid snapshot or record), Not Verifiable (no snapshot, no road, too little observed, or no reference class), Pending (sample not reviewed yet). You can override a status, correct the link or the reference class, and add a note; the automatic result is kept with your decision.',
        '"Road alongside" marks comparisons where another road is drawn close enough to share pixels at the snapshot\'s zoom (dual carriageways, flyovers, slip roads): the colour read there may belong to the other road. The metrics are split by this.',
      ]),
      H('Google Maps'),
      P('Argus never downloads, stores or analyses Google Maps traffic. Open in Google Maps shows the place in your browser so you can look; you can record whether Argus used the right road and, only for a snapshot taken within the time limit, the class you saw. Your verdicts are kept for your review but excluded from every export. Google or Waze data can be imported only when you name a Google licence or written agreement that expressly permits it.'),
      H('Metrics and acceptance'),
      P('Class agreement, Cohen\'s kappa, a confusion matrix with precision, recall and F1 per class, congested-versus-free scores, time differences, distances, the reasons for Not Verifiable, and results by ward, road class, direction, period, class and road spacing (thin groups are flagged). Mean absolute error and RMSE are not computed: map colours are categories, not measurements. A result passes when agreement reaches the acceptance level (default 80%) on at least the minimum sample (default 30); fewer comparisons are reported as insufficient, never as a pass.'),
      P('Exports (Excel, PDF, HTML, GeoJSON) include the method, sources and licences, time differences, counts, limitations and reviewer notes.'),
    ]],
    ['Ask Argus', () => [
      el('h2', 'Ask Argus'),
      P('Ask Argus understands these questions on this PC, without sending anything anywhere:'),
      T(['Ask', 'You get'], [
        ['show 1:30 pm on 12 dec', 'The whole network at that time with rings, key figures and a grid of every congested spot; click one to open it.'],
        ['congested roads 9 to 10 am', 'Corridors congested in that window with road class, junction, land use or land cover and nearby places at their worst stretch.'],
        ['most / least congested time', 'The worst or calmest snapshot of the day (add "all days" or a date).'],
        ['compare 9 and 10 dec', 'Both days by time of day, peaks, means and corridor differences.'],
        ['top congested roads · worst junctions', 'Rankings for the day, a date or all days.'],
        ['why is Jalgaon Road congested', 'The corridor\'s figures and the full context of its worst stretch.'],
        ['spots near schools', 'Congested spots with schools within 300 m (also hospitals, markets, temples, offices, industry, stations…).'],
        ['list snapshots', 'Days, counts and peaks.'],
      ]),
      H('Claude mode'),
      P('With an Anthropic API key in Settings, other questions go to Claude (default Claude Opus 5.5). Argus sends a text digest of this project: snapshot figures, corridor and junction rankings, and the context of the top corridors, plus your question. Images are not sent. Claude is told to answer from that digest only and to present causes as leads to verify. Each question is billed to your Anthropic account.'),
      P('If Claude declines a request for safety reasons, Argus asks the API to retry it on Anthropic\'s recommended fallback model automatically (Opus and Sonnet).'),
    ]],
    ['Keyboard', () => [
      el('h2', 'Keyboard shortcuts'),
      T(['Keys', 'Action'], [
        [[K('1'), ' ', K('2'), ' ', K('3'), ' ', K('4'), ' ', K('5'), ' ', K('6'), ' ', K('7'), ' ', K('8'), ' ', K('9')], 'Dashboard, Network, Spatial, Hotspots, Wards, Links, Capture, Snapshots, Validation'],
        [K('Space'), 'Play or pause the time-lapse'],
        [[K('←'), ' ', K('→')], 'Previous or next snapshot'],
        [[K('Home'), ' ', K('End')], 'First or latest snapshot of the day'],
        [[K('T'), ' ', K('N'), ' ', K('C')], 'Traffic view, Normal map, Congested roads marked'],
        [K('R'), 'Rings on or off'],
        [K('F1'), 'This manual'],
        [K('Esc'), 'Close a window'],
      ]),
      H('On Snapshots'),
      T(['Keys', 'Action'], [
        [[K('←'), ' ', K('→'), ' ', K('↑'), ' ', K('↓')], 'Move the selection'],
        [K('Enter'), 'Full-size viewer'],
        [[K('V'), ' ', K('I')], 'Mark valid, mark invalid'],
        [K('Delete'), 'Delete (after confirming)'],
        [K('Esc'), 'Clear the selection'],
      ]),
      H('In the snapshot viewer'),
      T(['Keys', 'Action'], [
        [[K('←'), ' ', K('→')], 'Previous or next snapshot'],
        [K('Space'), 'Play or pause'],
        [[K('+'), ' ', K('-'), ' ', K('0'), ' ', K('1')], 'Zoom in, zoom out, fit, actual pixels'],
      ]),
      H('On Validation'),
      T(['Keys', 'Action'], [[[K('↑'), ' ', K('↓')], 'Previous or next item in the review queue']]),
      H('In the spot window'),
      T(['Keys', 'Action'], [
        [[K('1'), ' ', K('2'), ' ', K('3')], 'Traffic view, Normal map, Congested roads marked'],
        [[K('←'), ' ', K('→')], 'Same place, earlier or later snapshot'],
        [[K('↑'), ' ', K('↓')], 'Previous or next spot'],
        [[K('+'), ' ', K('-')], 'Closer or wider view'],
      ]),
    ]],
    ['Methods', () => [
      el('h2', 'How the figures are made'),
      H('Traffic classes'),
      P('Each map pixel is compared with the base map without traffic; pixels that changed and match the traffic colours are classed free, slow, heavy or severe by hue, saturation and brightness. Map icons, labels and specks smaller than 14 px are removed.'),
      H('Snapshot figures'),
      T(['Figure', 'Definition'], [
        ['Congested road length', 'Slow, heavy and severe pixels matched to the nearest OSM road within 22 m and counted in 20 m stretches along it, in km.'],
        ['Congestion index', '(slow + 2 × heavy + 3 × severe) ÷ all traffic pixels; 0 = all free flowing, 3 = all severe.'],
        ['Slow-moving share', 'Slow, heavy and severe pixels ÷ all traffic pixels.'],
        ['Congested spots', 'Clusters of congested pixels found on an 8 px grid; level from the share of heavy and severe.'],
      ]),
      H('Junctions'),
      P('Junctions are OSM nodes where three or more road arms meet on a significant road, merged within 30 m. Arms are merged by bearing to count approaches; the shape (T, Y, 4-arm, multi-arm) and control (signal, roundabout, stop or give-way, uncontrolled) come from the geometry and OSM tags; flyovers above are detected from bridges.'),
      H('Context'),
      P('Profiles are read in a circular buffer (300 m by default): the matched road, junctions within the buffer, land-use mix by lattice sampling of OSM polygons, land-cover mix from ESA WorldCover, places by category and the nearest named places.'),
      P('Context signals are rules that combine the surroundings with the time of day, for example a school within the buffer at school hours, a signalised junction within 80 m, or commercial frontage in the evening. They are leads to check on site, not established causes.'),
    ]],
    ['Data and licences', () => [
      el('h2', 'Data sources and licences'),
      T(['Source', 'Terms'], [
        ['Google live traffic tiles', 'Not open data. Google\'s terms do not allow automated capture or storage of map tiles. Use this source only for internal research and evaluation; switch to a licensed source before commercial use.'],
        ['TomTom Traffic Flow', 'Licensed with your own TomTom API key; usage and storage are governed by your TomTom agreement.'],
        ['OpenStreetMap', '© OpenStreetMap contributors, Open Database Licence (ODbL). Credit OSM on maps and reports.'],
        ['ESA WorldCover 2021 v200', '© ESA WorldCover project 2021, CC BY 4.0.'],
        ['Base map (Spatial, Capture)', 'OpenStreetMap standard tiles, shown in grey. © OpenStreetMap contributors. Light interactive use only, under the OSM tile usage policy; for heavy or commercial use switch to a commercial tile provider.'],
        ['Claude (optional)', 'Anthropic API under your own account and terms.'],
      ]),
      H('Software'),
      P('Electron, Leaflet (BSD-2), geotiff.js (MIT), Inter typeface (OFL), Anthropic TypeScript SDK (MIT), ffmpeg for video export (GPL build with libx264; replace with a licensed encoder before redistributing commercially).'),
    ]],
    ['Limitations', () => [
      el('h2', 'Limitations'),
      UL([
        'Colours are categories from the traffic provider, not measured speeds or volumes. Treat congested length and spots as indicators.',
        'OSM coverage varies. In many Indian cities land-use polygons cover a small share of the area: read land use together with land cover and places. Unmapped schools, markets or temples are missed.',
        'Map matching assigns congested pixels to the nearest road within 22 m; on parallel service roads and flyovers a stretch can land on the wrong carriageway.',
        'Spot length is an estimate from pixel counts.',
        'Capture needs this PC on and online; a failed snapshot is logged and skipped, leaving a gap in the time-lapse.',
        'Context signals are rule-based leads. Causes need site observation, counts and signal timing data.',
      ]),
      H('Project files'),
      P('Each project folder holds project.json, base/ (base map), frames/<date>/<time>/ (traffic image, previews, mask, frame.json with figures and matched roads), context/ (OSM network, land cover) and capture.log. Back up or move the folder to share a study.'),
    ]],
  ];

  A.openManual = function (section) {
    const nav = el('nav');
    const art = el('article');
    const show = i => {
      [...nav.children].forEach((a, k) => a.classList.toggle('on', k === i));
      art.replaceChildren(...SECTIONS[i][1]());
      art.scrollTop = 0;
    };
    SECTIONS.forEach(([t], i) => nav.append(el('a', { onclick: () => show(i) }, t)));
    modal({ title: 'Manual', sub: 'Replicity | Argus · Congestion intelligence', cls: 'manual', body: [nav, art] });
    const i = Math.max(0, SECTIONS.findIndex(s => s[0] === section));
    show(i);
  };
})();
