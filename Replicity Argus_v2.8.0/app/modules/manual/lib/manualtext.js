'use strict';
/* The text of the manual (modules/manual/lib/manualdoc.js builds the chapters, the search and the exports from it). Everything here
   describes what this version of Argus does: change the text together with the feature. Figures are not described here
   but in the metric registry; the sections point to them with see(). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusManualText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Order of the manual: chapter ID, title, sections. '*metrics', '*glossary' and '*references' are generated.
  const CHAPTERS = [
    ['intro', 'Introduction', ['about', 'purpose', 'start', 'screens', 'limits']],
    ['architecture', 'Software architecture', ['parts', 'how', 'storage', 'internet']],
    ['collecting', 'Traffic data collection', ['two-sources', 'collection-map', 'mapbox', 'kinds']],
    ['capturing', 'Project creation and capture scheduling', ['newproject', 'startcapture', 'intervals', 'managing', 'background']],
    ['maps', 'Understanding traffic maps', ['colours', 'network', 'spatial']],
    ['segments', 'Road links, routes and subpaths', ['terms', 'wardslinks', 'traveltimes']],
    ['processing', 'Data processing', ['processing-map', 'mapping', 'processing-tt', 'missing', 'snapshots', 'validation']],
    ['metrics', 'Analytical metrics and formulas', ['metrics-intro', '*metrics']],
    ['interpretation', 'Dashboard and chart interpretation', ['reading', 'dashboard', 'charts', 'filters', 'ask']],
    ['exporting', 'Exporting results', ['export']],
    ['troubleshooting', 'Troubleshooting', ['trouble', 'trouble-capture', 'log']],
    ['questions', 'Frequently asked questions', ['faq', 'faq-tt']],
    ['glossary', 'Technical glossary', ['*glossary', 'keyboard', 'sources', '*references']],
  ];
  // b: the block constructors of manualdoc.js. Returns { section ID: { id, title, blocks } }.
  function sections(b) {
    const { h3, p, ul, ol, note, table, more, img, diagram, see } = b, out = {};
    const sec = (id, title, blocks) => { if (out[id]) throw new Error('Section twice: ' + id); out[id] = { id, title, blocks }; };
    sec('about', 'What Argus does', [
      p('Replicity | Argus collects traffic information for a study area at fixed times, finds where and when roads are congested, and explains every figure it shows. It has two sources that can be used alone or together: pictures of a live-traffic map, which cover every road of the area by colour, and travel times from Mapbox for the subpaths you define. For each congested road it also describes the surroundings: its road class, junction type and control, land use, land cover and nearby places such as schools, markets, hospitals and places of worship.'),
      p('Each picture of the map is a snapshot. Put in order, the snapshots form a time-lapse of the city\'s traffic. Argus analyses every snapshot, matches it to the OpenStreetMap road network and ranks the results, so you can move from "the whole city at 6 pm" down to "this stretch of this road, next to this signalised junction and this market, at 6 pm on three days out of three".'),
      note('From the traffic map Argus reads colours (green, amber, red, dark red), not speeds. Travel times and speeds exist only for subpaths collected from Mapbox. Argus never counts vehicles, and it never treats a road with no colour as free-flowing: that road is simply missing data.'),
    ]);
    sec('purpose', 'What Argus is for', [
      p('Argus helps you answer practical questions about congestion without special equipment or field surveys:'),
      ul([
        'Where does traffic build up, and how badly?',
        'When is it worst: which hours of the day, which days of the week?',
        'Which roads, junctions, corridors and wards are affected most often?',
        'Is a congested spot a one-off, or does it come back day after day?',
        'How long does a drive along a given subpath take, and how much longer than usual is that?',
      ]),
      p('It is a monitoring and screening tool. It shows patterns in map colours and in the travel times of a routing service; it is a starting point for a closer study, not a replacement for one.'),
    ]);
    sec('start', 'Getting started', [
      p('A project is one study area. For results from the traffic map it needs three things, and Argus shows which of them are still missing on the Network and Dashboard screens of a new project.'),
      table(['A project needs', 'Where', 'Without it'], [
        ['A study area in the right place', 'Capture → Study area', 'Argus records traffic for the wrong city.'],
        ['The road network (OpenStreetMap)', 'Downloaded by itself; progress is shown in a strip above the screen (on Capture, in the Context data card)', 'Only the pixel figures work: congestion index, congested share and spots. No road lengths, peak hour, wards or links.'],
        ['Traffic snapshots', 'Start Capture → Traffic map snapshots, or Snapshot now on Capture', 'There is nothing to analyse. Live traffic cannot be downloaded for a past date: the record starts when you start capturing.'],
        ['For travel times: subpaths and a Mapbox access token', 'Links → Subpaths, or during New project from a subpath table; the token in Start Capture or Settings', 'Travel times stay empty. The traffic map works without them.'],
      ]),
      h3('Step by step'),
      ol([
        'Create a project: on the Projects screen press New project, give it a name, and set the study area: search and draw, import a boundary file, or start from a subpath table.',
        'In the same window go on to Capture, or leave capturing out for now. Choose what to collect (Mapbox travel times or traffic map snapshots) and when (start immediately, schedule for later, recurring capture).',
        'Check the map: the study area must lie over your city. You can still change it on Capture by dragging the orange corner handles.',
        'Wait for the road network. A large city can take several minutes, because the public OpenStreetMap servers are shared and sometimes busy. Keep Argus open until the strip above the screen disappears and "Map data ready" is shown; closing Argus stops the download, and it starts again the next time you open the project.',
        'Leave Argus running. With "Keep capturing in the background (tray) when the window is closed" on (Settings), closing the window does not stop a capture; the PC must stay on, awake and online.',
        'Review on Dashboard, Network, Spatial, Hotspots, Wards, Links and Travel times, ask questions, and export the results.',
      ]),
      h3('Good practice for a study'),
      ul([
        'Capture at least three weekdays and one weekend day before drawing conclusions about recurrence.',
        'A capture interval of 10 or 15 minutes resolves peaks well; 5 minutes is useful for short studies of one corridor.',
        'Start the daily window before the peak begins and end it after the peak is over. A peak hour can only be found inside the hours you captured.',
        'Avoid, or note down, unusual days: public holidays, festivals, school holidays, heavy rain, road works and diversions. Argus does not know about them.',
        'Keep the dates, time windows and intervals the same for every period you want to compare.',
        'Keep the study area to the part of the city you will analyse: very large areas mean slow captures and many tiles.',
      ]),
    ]);
    sec('how', 'From a traffic map to a figure, step by step', [
      p('A snapshot of the traffic map goes through the stages below. Each stage only uses what the stages before it produced.'),
      table(['Stage', 'What happens'], [
        ['1. Choose the area', 'You draw, search for or import a study-area boundary. Argus works out the grid of map tiles that covers it.'],
        ['2. Base map', 'Once per area, Argus fetches the normal (no-traffic) map, so it can later tell the traffic colours apart from the map itself.'],
        ['3. Capture', 'At each scheduled time, Argus downloads the live-traffic map tiles for the area and stitches them into one image (a snapshot). A tile that fails to download is left grey and is never read as traffic. Argus also stores the map as the service draws it at the other zoom levels; it is only shown.'],
        ['4. Read the colours', 'Each pixel that differs from the base map is sorted into free, slow, heavy or severe by its colour. Incident icons and label fragments are removed.'],
        ['5. Keep inside the boundary', 'Pixels outside your boundary are dropped from every figure.'],
        ['6. Pixel figures', 'Argus counts the pixels of each colour, computes the congestion index and congested share, and finds the congested spots.'],
        ['7. Match to roads', 'Each coloured pixel is snapped to an OpenStreetMap road within 22 m. Every road is measured in 20 m steps, and each step keeps the worst colour matched to it.'],
        ['8. Road figures', 'From the matched roads Argus works out congested and observed road length, and ward, link, corridor and junction results.'],
        ['9. Show and export', 'The screens, reports and files all read these stored figures, so a value is computed once and reads the same everywhere.'],
      ]),
    ]);
    sec('collection-map', 'Source 1: the traffic map', [
      p('Argus captures the traffic layer of an online map provider (for example Google or TomTom) as picture tiles, the same tiles your browser would show. It downloads only the area you chose, at the zoom you chose, at each scheduled time.'),
      ul([
        'A snapshot is a set of 256 × 256-pixel tiles covering your area, stitched into one image.',
        'The original image of every snapshot is kept unchanged, so a result can always be traced back to what was captured.',
        'A map service draws every zoom level anew, with its own names, road widths and traffic lines. So that a snapshot looks like the map of its service at every size, Argus stores the tiles of these levels with it, in double resolution. It also stores up to two levels closer than the capture zoom, so that buildings, names and short stretches of traffic stay sharp when you zoom in; for a large study area it is one level or none. Close up, Google Maps also colours small streets that have no traffic colour at the capture zoom: they are seen in the traffic view, but not marked and not counted. No figure is taken from them, and a snapshot without some of them is still complete. Settings → Look of the snapshots says how much is stored.',
        'If more than a quarter of the tiles fail to download, the round fails rather than being analysed half-complete.',
      ]),
      note('Whether you may capture a particular provider\'s tiles depends on your agreement with that provider. Argus does not grant any right to the map data. See "Data sources and licences".'),
    ]);
    sec('colours', 'How the traffic colours are read', [
      p('Traffic maps show relative speed as colour: green means traffic is moving normally, amber (orange) means slower than normal, red means delays, and darker red means slower still. These are categories drawn by the provider, not speeds in km/h.'),
      p('Argus converts each pixel\'s colour into the HSV colour model (hue, saturation, value) and places it in one of four classes using colour bands:'),
      table(['Class', 'Meaning'], [
        ['Free', 'Normal flow (green).'],
        ['Slow', 'Moving but slower than normal (amber).'],
        ['Heavy', 'Delays (red).'],
        ['Severe', 'Very slow or stopped (dark red).'],
      ]),
      p('Only pixels that differ from the base (no-traffic) map are classified, so the colour of the map itself (parks, water, labels) is not mistaken for traffic. Coloured specks smaller than 14 pixels across and filled blobs such as incident icons are removed.'),
      note('The colour bands were calibrated on Google traffic tiles over Chhatrapati Sambhajinagar on 12/12/2026. Other providers are sorted into the same four classes, but the bands have not been re-calibrated for them.'),
    ]);
    sec('mapping', 'How colours are placed on roads', [
      p('A colour on the map is only useful once Argus knows which road it belongs to. Argus downloads the road network from OpenStreetMap and, for every coloured pixel inside the boundary, finds the nearest road within 22 metres.'),
      ul([
        'Each road is divided into 20 m steps (chainage bins). Every step keeps the worst colour matched to it in that snapshot.',
        'Where two roads run close together, the more important road is preferred slightly: each step up in road class counts as 1.2 m closer. The colour itself plays no part in this choice.',
        'A step counts as free-flowing only when green pixels were matched to it. A step with no colour matched is "not observed": it is missing data, never free flow.',
        'The last step of a road is usually shorter than 20 m but counts as 20 m in the lengths of the whole study area. In two real projects this made the congested length 2 to 5% and the coloured length 1 to 3% too long. Ward and link figures use exact lengths.',
      ]),
      p('From the coloured steps Argus adds up congested road length (slow or worse), heavy and severe length, and observed road length, which is the length of road that showed any traffic colour at all.'),
      diagram('matching', 'From coloured pixels to kilometres of road'),
      h3('Junctions'),
      p('Junctions are OpenStreetMap nodes where three or more road arms meet on a significant road, merged within 30 m. Arms are merged by bearing to count approaches. The shape (T, Y, 4-arm, multi-arm) and control (signal, roundabout, stop or give-way, uncontrolled) come from the geometry and the OpenStreetMap tags; flyovers above are detected from bridges.'),
      h3('Surroundings (context)'),
      p('Surroundings are read in a circle around a place (300 m by default): the matched road, the junctions within it, the land-use mix from OpenStreetMap, the land-cover mix from ESA WorldCover, places by category and the nearest named places.'),
      p('Context signals are rules that combine the surroundings with the time of day, for example a school within the circle at school hours, a signalised junction within 80 m, or commercial frontage in the evening. They are leads to check on site, not established causes.'),
    ]);
    sec('processing-map', 'How a snapshot is processed', [
      p('Every traffic figure Argus stores for a snapshot comes from the stitched image and the road network. Travel times from Mapbox are never mixed into these figures. The order is fixed so results are repeatable:'),
      ol([
        'Classify every pixel that differs from the base map as free, slow, heavy or severe.',
        'Clean up: remove icons and tiny fragments.',
        'Mask to the study-area boundary.',
        'Count pixels and compute the congestion index and congested share.',
        'Find congested spots (clusters of congested pixels).',
        'Match colours to roads and measure road lengths in 20 m steps.',
        'Roll up to links, wards, corridors and hotspots.',
      ]),
      note('The colours are observed; every length, share and index made from them is calculated. See "Kinds of values".'),
    ]);
    sec('screens', 'The screens at a glance', [
      table(['Screen (key)', 'Use it to'], [
        ['Dashboard (1)', 'Read the key figures, charts and tables for the time and place in the filter bar; compare with another period; click a chart to open the snapshot, ward or link behind it; export a PDF or HTML report, the Excel workbook or a time-lapse.'],
        ['Network (2)', 'Play the time-lapse of the whole area; switch between the traffic view, the normal map and "congested roads marked"; open any congested spot.'],
        ['Spatial (3)', 'See congested stretches, recurrence, junctions, land use, land cover, places and wards on a map; click anywhere for a profile of that place.'],
        ['Hotspots (4)', 'Rank corridors by congestion-hours and recurrence for a day, all days or a peak window; find junction hotspots; export CSV.'],
        ['Wards (5)', 'Compare wards on a map and in a ranking; open a ward for its hourly, weekday and daily profile; export CSV, Excel, GeoJSON or KML.'],
        ['Links (6)', 'Study every road link between junctions, with a stable ID; inspect one link snapshot by snapshot; correct a wrong match; analyse subpaths between two points.'],
        ['Capture (7)', 'Start, watch, pause and stop captures; see their history; set the study area and traffic source; import ward boundaries; see the road network and land cover being fetched.'],
        ['Snapshots (8)', 'Browse and review each captured snapshot and its quality flags.'],
        ['Validation (9)', 'Check capture quality and compare Argus with reference data.'],
        ['Travel times', 'See travel time, delay, speed and congestion of each subpath and route, collected from Mapbox; compare periods; look at every single reading; import and export.'],
        ['Data', 'See how complete and how well observed the data behind your results is.'],
        ['Methods', 'Read how every figure is calculated, where the method comes from, and a glossary of terms.'],
      ]),
      p('Ask Argus, on the right, answers questions about any time, road, junction or kind of place.'),
    ]);
    sec('network', 'Network and spots', [
      p('The Network screen shows one snapshot of the study area. Scroll or double-click to zoom and drag to pan. Click any place on the map to open it on Google Maps in your browser, with a pin and the traffic of this moment. Every step of the zoom is a zoom level of the map service, so at each size the map looks as on the service\'s own page. Beyond the closest level it is only magnified.'),
      table(['Mode', 'What you see'], [
        ['Traffic view', 'The map with its traffic, as the service showed it at the time of the snapshot: green free flow, amber slow, red heavy, dark red severe. Rings and numbers are off, so that nothing covers the map.'],
        ['Normal map', 'The same map without traffic, for reading streets and labels.'],
        ['Congested roads marked', 'What Argus counted as slow, heavy and severe, in colour over a faded grey map. Rings mark the congested spots, in the colour of their level: amber moderate, red heavy, dark red severe. The numbers identify them in the list on the right.'],
      ]),
      p('Rings and Numbers can be switched on and off in every view; Argus keeps the choice for each one until it is closed. "Compare on Google Maps", below a map from Google, opens the same place at the same zoom in your browser. Google Maps shows the traffic of this moment, a snapshot that of its own time. Besides, the page writes some names and symbols in other places than the tiles.'),
      note('"Only one zoom level stored" below the time: this snapshot has only the picture that is analysed, and is shown from it at every size; with the whole area in view its names are small. That applies to snapshots from versions before 2.8, and to those taken while the tiles for display were switched off or did not arrive. They cannot be completed afterwards, because past traffic cannot be loaded again. The figures do not depend on it.'),
      img('network', 'Network: one snapshot, with its figures and its most congested roads on the right'),
      h3('Spot window'),
      p('Click a spot in the list, or hold Shift and click its ring. The window shows the spot in all three modes, its surroundings within a chosen distance, and "This area through the day": a strip with one cell per snapshot, darker where the same area is more congested. Click a cell, or use ← and →, to follow the same place through time; ↑ and ↓ step through spots.'),
      h3('Time bar'),
      p('Day chips choose the day. The chart shows congested road length (or the congestion index before the road network is fetched) for every snapshot; a snapshot without any traffic colour is a gap, not a zero; click or drag on it to jump. Play runs the time-lapse at the chosen frames per second.'),
      h3('Time-lapse video'),
      p('Export → Network writes an MP4 time-lapse (1920 × 1080) of the selected day or all days, with time, date, key figures, legend and optional rings. The map is the one of the Network screen, at the zoom level that shows the whole study area.'),
    ]);
    sec('spatial', 'Spatial and hotspots', [
      h3('Spatial layers'),
      table(['Layer', 'Meaning'], [
        ['Congestion', 'Matched congested stretches at the selected time, coloured slow, heavy, severe.'],
        ['Spots', 'Numbered congested spots; click to open the spot window.'],
        ['Recurrence', 'Share of snapshots in which each 20 m stretch was congested; darker and thicker means more often.'],
        ['Snapshot', 'The captured traffic image laid over the map.'],
        ['Roads, Junctions', 'OpenStreetMap network (major classes) and detected junctions: signalised, roundabout or other.'],
        ['Land use, Land cover', 'OpenStreetMap land-use areas and ESA WorldCover 10 m classes.'],
        ['Places', 'OpenStreetMap places in 15 categories; use the chips to filter.'],
      ]),
      p('Click anywhere on the map for a profile of that point: road, junctions, land-use and land-cover mix, places and context signals.'),
      h3('Hotspots'),
      p('Corridors are roads grouped by name (or road number). Congestion (km·h) adds up congested kilometres × hours over the selection; recurrence is the share of snapshots with at least 100 m congested. Snapshots without traffic colour, or not matched to the present road network, are left out and counted beside the title. Filter by day and by time window. Junction hotspots are junctions within 150 m of a congested spot. Select a corridor to see its profile through the selection and the surroundings at its worst stretch.'),
    ]);
    sec('dashboard', 'Dashboard', [
      p('The Dashboard summarises the selection in the filter bar: days, a time window, weekdays and road classes. The Wards and Links screens use the same filter, so the three screens always describe the same snapshots. The Dashboard refreshes by itself after each new snapshot; Updated shows when it last did.'),
      img('dashboard', 'Dashboard: the findings in words, the key figures and the first charts'),
      h3('Key figures'),
      table(['Figure', 'Type', 'Meaning'], [
        ['Congested road length', 'Derived', 'Road length coloured slow or worse, matched to OpenStreetMap roads within 22 m; mean per snapshot, with the largest single snapshot.'],
        ['Congested share of traffic pixels', 'Observed', 'Share of the coloured road pixels that are slow, heavy or severe; mean per snapshot.'],
        ['Congestion index', 'Derived', '(slow + 2 × heavy + 3 × severe pixels) ÷ all traffic pixels, 0–3; mean per snapshot.'],
        ['Peak hour', 'Estimated', 'Hour of day with the highest mean congested length. Only hours with at least 2 snapshots count, unless the selection has fewer than 12 snapshots. It can only be as precise as the capture schedule.'],
        ['Area congestion index (WCI)', 'Derived', '100 × severity-weighted share of the observed road length over valid ward snapshots (free 0, slow 0.4, heavy 0.75, severe 1 by default). It needs ward boundaries.'],
        ['Recurring congested links', 'Derived', 'Ranked links congested in at least half of their valid observations.'],
        ['Congestion spots', 'Derived', 'Clusters of congested pixels found in a snapshot; mean per snapshot.'],
        ['Snapshots analysed', 'Observed', 'Snapshots in the selection that hold traffic colours; those without are named beside it and take part in no average.'],
      ]),
      p('A figure the snapshots cannot support shows a dash and the reason, for example "needs the road network"; it is never filled in.'),
      h3('Charts and drill-down'),
      ul([
        'Congestion over time: one point per snapshot, with days side by side; a break in the line means there were no snapshots. Click a point to open that snapshot on the Network screen.',
        'By hour of day and by day: mean congested length. Click an hour or a day to open its worst snapshot.',
        'Severity mix: the share of slow, heavy and severe pixels among congested pixels, by day (by weekday when the selection spans more than 14 days).',
        'Wards by congestion index and congested share by road class; click a ward to open it on the Wards screen.',
        'Most frequently congested links and corridors by congestion-hours: click a row to open the link or the corridor\'s worst snapshot.',
        'Every chart has a Table view with the same values. Charts can be read with the keyboard: Tab to a chart, then the arrow keys; Enter opens the item.',
      ]),
      h3('Compare'),
      p('Compare sets a period B: the previous period of the same length, the same days one week earlier, or any days you choose. Period B uses the same time window, weekdays and road classes as the filter, so the comparison is like for like. Key figures then show period B and the change (▼ lower, ▲ higher), the hourly chart shows both periods, and the ward table adds the WCI of period B. Changes are differences between two samples of snapshots, not trends.'),
      h3('Travel times on the Dashboard'),
      p('When the project has travel-time readings, a card shows their key figures for the days, times and weekdays of the filter bar, with a link to the Travel times screen. Road classes do not apply to them.'),
    ]);
    sec('wardslinks', 'Wards and links', [
      p('Both screens use the same analysis, filters and settings: dates, a time window (morning peak, midday, evening peak or custom), weekdays and road classes at the top; thresholds and weights under the sliders button. A road stretch counts only where the traffic layer coloured it: uncoloured road is missing data, never free flow. The Methods screen gives the full definitions.'),
      img('wards', 'Wards: the map, the key figures and the ranking'),
      h3('Wards'),
      p('Import ward boundaries on the Capture screen (KML, KMZ or GeoJSON). The map colours the wards by the ward congestion index (WCI, 0–100) or another metric; the table ranks them. A ward snapshot counts only when at least half of the ward\'s analysed road was coloured; others are left out. Hatched wards have no valid snapshot in the selection.'),
      ul([
        'Click a ward (map or table) for its figures, hourly, weekday and daily profile, road classes, land use, recurring and top links, and the junctions near congestion spots.',
        'Tick two or more wards and press Compare for a side-by-side table and hourly chart.',
        'Export → Wards: ward ranking (CSV), the ward and link workbook (Excel), wards with metrics (GeoJSON, KML).',
      ]),
      h3('Links'),
      p('A link is a stretch of road between junctions with the same attributes, with a stable ID (LK000123) kept when the analysis is rebuilt. Frequency is the share of valid observations in which the link was congested; a link needs 3 valid observations (by default) to be ranked. Confidence combines the matching (is there a parallel road or a flyover within 10 m that could own the colour?) and the number of observations.'),
      ul([
        'Search by name, road number, link ID or OSM way; filter by ward and confidence; sort any column.',
        'Click a link for its metrics, the congested share in every snapshot, its hourly profile, its OSM ways, how it was matched, and its ID history.',
        'Exclude a link whose colour belongs to another road (a reason is required), include it again, mark it verified or add a note. Every correction is kept in the project with time, user and reason, and an excluded link leaves both link and ward figures.',
      ]),
      h3('Link sets (external links)'),
      p('Link sets brings in another link network, such as the city\'s road-segment layer or a traffic-model network (GeoJSON, KML or KMZ lines in WGS84). Choose the ID and name attributes and the matching distance, and say where the data comes from and that you may use it. Argus matches every line to the Argus links along it: matched, partial or unmatched. Correct a match by hand (set links, no counterpart, back to automatic); every edit is kept. The metrics of an external link are derived from its Argus links, weighted by length. Export → Link sets saves the crosswalk or the lines with metrics. Removing a set moves it aside in the project folder; nothing is deleted.'),
      h3('Subpaths'),
      p('A subpath is a path between a start and an end coordinate, for example a travel-time subpath of a traffic model or a survey route. Open Links → Subpaths, then import a workbook (XLSX) or CSV with start and end latitude and longitude, or add a subpath by hand. Argus finds the path on the mapped roads (one-way streets respected) and reads the traffic colours along it in every snapshot of the selection.'),
      ul([
        'Import: Argus finds the header row and the columns (start lat / start long / end lat / end long; also "Start" over "Latitude | Longitude" in two header rows, a "lat, lon" cell or a Google Maps directions link), the subpath ID, route, direction, from / to and the reference length in km or m. Check the columns in the preview and change them if needed. Merged cells are filled; repeated rows of a results file (one row per collection time) become one subpath; swapped latitude and longitude are put right. Travel times in the file are not imported here; result files of the Mapbox collector script are read under Travel times → Import.',
        'Add by hand: type "latitude, longitude" (a Google Maps link or degrees-minutes-seconds also work) or pick the points on the map. Pasting a Google Maps directions link fills the start, the end and any stops at once. Numbers that only fall in the study area the other way round are read as "longitude, latitude" and flagged. Via points force the route through another road. Tick "also add the opposite direction" to add both directions at once.',
        'Route check: the Argus route length is compared with the reference length: within 5 %, review (5–10 %) or mismatch (over 10 %). A mismatch usually means the route took another road: edit the subpath and add a via point. Dashed routes on the map need review.',
        'Results per subpath: congestion frequency (share of valid snapshots in which at least 30 % of the observed route was slow or worse), mean congested share, congestion index (same weights as links and wards), coverage, congestion hours and peak hour, and the Argus links along the route. A snapshot is valid when at least half of the route showed a colour; road without colour is no data, never free flow. The same thresholds as for links apply (Analysis settings).',
        'The map colours the selected subpath along its length by how often each 20 m stretch was congested; click a snapshot in the chart or the table to colour it by that snapshot instead.',
        'Export → Subpaths: one row per subpath and snapshot (CSV, with the definition columns first, so it can be joined to other subpath tables by subpath_id and snapshot time), one row per subpath (CSV), routes with results (GeoJSON), or a blank template.',
        'Subpath definitions are kept in the project folder (subpaths/subpaths.json); a removed subpath is moved aside, not erased.',
      ]),
      p('The results on this screen are traffic colour classes along the route. They are not travel time, speed or delay: those come from Mapbox and are shown on the Travel times screen, for the same subpaths.'),
    ]);
    sec('snapshots', 'Snapshots', [
      p('Every capture is kept as a snapshot: the image the provider delivered (the original), the map tiles for display, and the files Argus derived from the original (preview, congestion mask, marked image, road observations). Argus never changes an original. Reprocessing rebuilds only the derived files, and checks that the original is byte-for-byte unchanged afterwards.'),
      ul([
        'Thumbnails are grouped by day and load as you scroll; they are cached in the project, so the screen stays light on large projects.',
        'Filter by days, time of day and quality; sort oldest or newest first. Click a snapshot for its details: capture time, size, provider, quality checks, map extent and georeferencing, study area, processing and the analysis results.',
        'Double-click or press Enter for the full-size viewer: Map (as its service shows it), Original (the analysed image as it was delivered) or Processed (what Argus found, on the map); zoom and pan, play the day in order, or Compare two snapshots side by side with linked zoom.',
        'Ctrl-click or Shift-click selects several snapshots for one action.',
      ]),
      h3('Capture quality checks'),
      p('Each snapshot is checked automatically: original image intact (PNG structure and checksums), tiles complete, traffic colours present, georeferencing, extent and zoom as the project, a plausible capture time, a repeat of an earlier image, processing finished, and whether the image is simulated. Problems mark the snapshot; warnings only inform. The checks say whether a snapshot is usable, not whether its traffic is right (see Validation).'),
      h3('Review'),
      ul([
        'Mark invalid (I) takes a snapshot out of every analysis, chart and export; a reason is required. Restore puts it back. Mark valid (V) accepts a snapshot whose automatic check you have overruled.',
        '"Mark problems invalid…" does it for every snapshot with a problem at once, after confirming.',
        'Delete moves the snapshot folder to the system trash after confirmation. Every review, reprocess and delete is recorded in the snapshot history (More → Snapshot history) with time, user and reason.',
      ]),
    ]);
    sec('validation', 'Validation', [
      p('Validation answers three separate questions, and the screen, the dashboard and the reports never mix them:'),
      table(['Question', 'Evidence'], [
        ['Capture quality: is each snapshot complete and correctly placed?', 'The automatic snapshot checks (see Snapshots).'],
        ['Source consistency: does Argus read its own source correctly?', 'A review sample (you compare stretches of the original snapshot with what Argus found), reference data from the same provider as the capture, and manual Google Maps checks on Google-captured projects.'],
        ['Independent accuracy: does Argus agree with independent, authorised data?', 'Only reference data from another source: field surveys, licensed feeds, measured speeds or travel times. Without it the answer is "not assessed"; nothing is filled in.'],
      ]),
      h3('Review sample'),
      p('New review sample draws road stretches across road classes, peak and off-peak, and the class Argus found (including stretches where it found no colour). For each, look at the original snapshot and record the class you see, or Can\'t tell, or Original unusable, plus any issue: false detection, missing segment, wrong road or carriageway. Your reading is compared with Argus.'),
      h3('Reference data'),
      p('Import a CSV or GeoJSON of observations with a time and a location (point, line or link ID) and a congestion class, speed, travel time or delay. The source, the licence, the time zone and a confirmation that the licence allows this analysis are required; say whether the values may be redistributed, otherwise they are withheld from exports. Speeds and times become classes by their ratio to free flow, with the thresholds shown.'),
      ul([
        'Each observation is compared with the nearest usable snapshot within the time limit (default ±10 min), never with a snapshot from another time. Without one it is Not Verifiable, with the nearest time difference.',
        'It is matched to the nearest road link (25 m), or along a reference line, or by link ID; Argus\'s class is the dominant class observed within 30 m.',
        'Statuses: Matched, Mismatch, Invalid (an invalid snapshot or record), Not Verifiable (no snapshot, no road, too little observed, or no reference class), Pending (sample not reviewed yet). You can override a status, correct the link or the reference class, and add a note; the automatic result is kept with your decision.',
        '"Road alongside" marks comparisons where another road is drawn close enough to share pixels at the snapshot\'s zoom (dual carriageways, flyovers, slip roads): the colour read there may belong to the other road. The metrics are split by this.',
      ]),
      h3('Google Maps'),
      p('In Validation, Argus never downloads, stores or analyses Google Maps traffic. Open in Google Maps shows the place in your browser so you can look; you can record whether Argus used the right road and, only for a snapshot taken within the time limit, the class you saw. Your verdicts are kept for your review but excluded from every export. Google or Waze data can be imported only when you name a Google licence or written agreement that expressly permits it.'),
      h3('Metrics and acceptance'),
      p('Class agreement, Cohen\'s kappa, a confusion matrix with precision, recall and F1 per class, congested-versus-free scores, time differences, distances, the reasons for Not Verifiable, and results by ward, road class, direction, period, class and road spacing (thin groups are flagged). Mean absolute error and RMSE are not computed: map colours are categories, not measurements. A result passes when agreement reaches the acceptance level (default 80%) on at least the minimum sample (default 30); fewer comparisons are reported as insufficient, never as a pass.'),
      p('Exports (Excel, PDF, HTML, GeoJSON) include the method, sources and licences, time differences, counts, limitations and reviewer notes.'),
    ]);
    sec('ask', 'Ask Argus', [
      p('Ask Argus understands these questions on this PC, without sending anything anywhere:'),
      table(['Ask', 'You get'], [
        ['show 1:30 pm on 12 dec', 'The whole network at that time with rings, key figures and a grid of every congested spot; click one to open it.'],
        ['congested roads 9 to 10 am', 'Corridors congested in that window with road class, junction, land use or land cover and nearby places at their worst stretch.'],
        ['most / least congested time', 'The worst or calmest snapshot of the day (add "all days" or a date).'],
        ['compare 9 and 10 dec', 'Both days by time of day, peaks, means and corridor differences.'],
        ['top congested roads · worst junctions', 'Rankings for the day, a date or all days.'],
        ['why is Jalgaon Road congested', 'The corridor\'s figures and the full surroundings of its worst stretch.'],
        ['spots near schools', 'Congested spots with schools within 300 m (also hospitals, markets, temples, offices, industry, stations…).'],
        ['list snapshots', 'Days, counts and peaks.'],
        ['travel times · travel times 5 to 8 pm on 12 dec', 'What the readings from Mapbox show for that selection: average, typical time, delay, the time of day and the subpath with the largest delay.'],
        ['travel time of N1 at 9 am', 'The readings of one subpath (by its ID, its name or "from … to …") at the time of day nearest to the one you ask for.'],
        ['largest delay by subpath · when is the delay largest', 'Rankings of the subpaths and of the times of day.'],
        ['compare travel times 9 and 10 dec', 'Both days, counted only where both have a reading of the same subpath at the same time of day.'],
      ]),
      p('The figures of these answers are the ones of the screens Hotspots, Dashboard and Travel times: Ask Argus uses the same calculations.'),
      h3('Questions in your own words: Gemini or Claude'),
      p('With a Gemini or an Anthropic API key in Settings, other questions go to a language model. Choose it with the button beside the title of Ask Argus, or in Settings: Gemini (default Gemini Helium) or Claude (default Claude Opus 5.5). If the chosen model has no key, the default model of the key you have is used. Argus sends a text digest of this project: snapshot figures, corridor and junction rankings, the surroundings of the top corridors and the travel times of the subpaths, plus your question. Images are not sent. The model is told to answer from that digest only and to present causes as leads to verify. Each question is billed to your own account with Google or Anthropic.'),
      p('Some Gemini models also work with a free key, within small limits. With a free key, Google may use what is sent to improve its products, and people may read it. Use a key with billing for confidential studies.'),
      p('If Claude declines a request for safety reasons, Argus asks the API to retry it on Anthropic\'s recommended fallback model automatically (Opus and Sonnet).'),
    ]);
    sec('filters', 'Using the filter bar', [
      p('The filter bar above the Dashboard, Wards and Links chooses which snapshots the figures are based on. You can set:'),
      ul([
        'Days: a start and end date, or all days.',
        'Time window: a preset (for example the morning peak) or your own start and end time.',
        'Weekdays: for example weekdays only, or weekends only.',
        'Road classes: limit link and class figures to certain kinds of road.',
      ]),
      p('Every figure, chart, summary and calculation updates when you change a filter, so the "How was this calculated?" numbers always match what is on screen.'),
    ]);
    sec('reading', 'Understanding every result', [
      p('Figures, column headings, charts and settings carry an information icon (ⓘ). Click it to see, in simple and in technical language: what the figure is, why it is useful, what its current value means, how it was calculated with the actual numbers, what data it used, the formula, where the method comes from, and its limitations.'),
      p('On the Dashboard and on Travel times, the "Understanding your results" panel summarises the main findings for your current selection in plain language, and each chart has a short "What this chart tells you" line written from the data on screen.'),
      note('Argus never labels a value good, bad, high or low, because it has no agreed threshold or baseline to compare against. It reports what was observed and leaves the judgement to you.'),
      img('explain', 'The information icon: meaning, present value and the calculation with your numbers'),
      h3('How Argus figures relate to traffic-engineering measures'),
      p('Argus figures describe the colour classes of a traffic map and the travel times of a routing service. They help decide where and when to survey. They do not replace the measures used for design, signal timing or capacity studies:'),
      table(['If you need', 'Argus gives', 'Still to be measured or modelled'], [
        ['Level of service, capacity, volume-to-capacity ratio', 'Not available. The congestion index and WCI are not levels of service and must not be reported as such.', 'Classified traffic volumes by direction or turning movement, road and junction geometry, signal timings.'],
        ['Speed, travel time, delay', 'For subpaths collected from Mapbox: travel time, typical time, delay and speed (Travel times). Not available from the traffic map, whose colours show speed relative to normal, without values.', 'A survey (moving car, number plates, probe vehicles) to check the routing service on your roads.'],
        ['Travel Time Index', 'An estimate against the readings of low-traffic hours, because Mapbox gives no free-flow time. It needs readings at night.', 'Free-flow speeds measured or set for your roads.'],
        ['Queue length at a junction', 'The congested length along each approach, in 20 m steps, as an indication of where traffic was slow.', 'A queue survey. Slow traffic on an approach is not the same as a standing queue.'],
        ['Peak hour for a traffic count', 'The hour with the highest mean congested length in the hours captured.', 'The peak hour by volume. The busiest hour by volume and the slowest hour can differ.'],
        ['Cause of congestion', 'The surroundings: junction type, land use and nearby places, as leads to check.', 'A site visit, traffic counts and signal timing data.'],
        ['Before-and-after comparison', 'Compare, with the same days, hours and schedule in both periods.', 'Enough days in both periods to see the usual day-to-day variation, and a check that nothing else changed.'],
      ]),
    ]);
    sec('export', 'Exporting results', [
      p('All exports start from one button: Export in the title bar. It lists the sections of Argus, with the one of the open screen first; choose a section, then what to save from it. Whole project holds the files that cover everything. The other sections use the days, times and filters set on their own screen, also when another screen is open.'),
      table(['Export', 'What it contains'], [
        ['Report (PDF)', 'Key figures, charts, ward, link and corridor tables, travel times, data quality, methodology, limitations, sources and licences, and the data behind every chart, for the selection and the comparison.'],
        ['Report (HTML)', 'The same report as one self-contained web page with chart tooltips.'],
        ['Analysis workbook (Excel)', 'Every table for the selection: snapshots, corridors, hotspots, wards, links, travel times by subpath.'],
        ['CSV tables', 'Plain tables for spreadsheets, Python or R, one file per table.'],
        ['GIS layers', 'GeoJSON and KML for use in QGIS, ArcGIS or Google Earth.'],
        ['Study boundary', 'The study area as GeoJSON, KML, corner list (CSV) or WKT.'],
        ['Time-lapse video (MP4)', 'The snapshots of the selection.'],
        ['Travel times', 'Every reading, the results per subpath, the routes for GIS, all of it in one ZIP with a description of every column, or the format of the collector script.'],
        ['Complete project data', 'The workbook, GIS layers, CSV tables, travel times, boundary, settings and log as one ZIP or folder. Tick "Include the whole project folder" to back up the project or to open it on another PC (Projects screen → Import project archive). Without it, an imported package has no snapshots, readings or captures.'],
      ]),
      p('Dates and time of day apply to every export. Severity and area apply to the traffic map only, because travel times come from Mapbox for each subpath. To export single routes or subpaths, choose them on the Travel times screen, then use Export → Travel times.'),
      p('This manual can be downloaded from the Manual window or the Methods screen as a web page, a PDF or an editable Word document.'),
    ]);
    sec('keyboard', 'Keyboard shortcuts', [
      table(['Keys', 'Action'], [
        ['1 2 3 4 5 6 7 8 9', 'Dashboard, Network, Spatial, Hotspots, Wards, Links, Capture, Snapshots, Validation'],
        ['Space', 'Play or pause the time-lapse'],
        ['← →', 'Previous or next snapshot'],
        ['Home, End', 'First or latest snapshot of the day'],
        ['T, N, C', 'Traffic view, Normal map, Congested roads marked'],
        ['R', 'Rings on or off'],
        ['Ctrl+Shift+H', 'Projects screen'],
        ['F1', 'This manual'],
        ['Esc', 'Close a window'],
      ]),
      h3('On Snapshots'),
      table(['Keys', 'Action'], [
        ['← → ↑ ↓', 'Move the selection'],
        ['Enter', 'Full-size viewer'],
        ['V, I', 'Mark valid, mark invalid'],
        ['Delete', 'Delete (after confirming)'],
        ['Esc', 'Clear the selection'],
      ]),
      h3('In the snapshot viewer'),
      table(['Keys', 'Action'], [
        ['← →', 'Previous or next snapshot'],
        ['Space', 'Play or pause'],
        ['+ − 0 1', 'Zoom in, zoom out, fit, actual pixels'],
      ]),
      h3('On Validation'),
      table(['Keys', 'Action'], [['↑ ↓', 'Previous or next item in the review queue']]),
      h3('In the spot window'),
      table(['Keys', 'Action'], [
        ['1, 2, 3', 'Traffic view, Normal map, Congested roads marked'],
        ['← →', 'Same place, earlier or later snapshot'],
        ['↑ ↓', 'Previous or next spot'],
        ['+ −', 'Closer or wider view'],
      ]),
    ]);
    sec('sources', 'Data sources and licences', [
      p('Argus combines a live-traffic map, travel times from Mapbox, the OpenStreetMap road network, and satellite-based land cover. Each has its own licence, which governs how you may use and store it.'),
      table(['Source', 'Terms'], [
        ['Google live traffic tiles', 'Not open data. Google\'s terms do not allow automated capture or storage of map tiles. Use this source only for internal research and evaluation; switch to a licensed source before commercial use.'],
        ['TomTom Traffic Flow', 'Licensed with your own TomTom API key; usage and storage are governed by your TomTom agreement.'],
        ['Mapbox Directions API (travel times)', 'Used with your own access token, under your agreement with Mapbox, which bills by request. An app that offers driving directions to end users must show the disclaimer Mapbox asks for; Argus shows travel times for analysis, not directions. Read the terms before you publish or pass on the readings.'],
        ['OpenStreetMap', '© OpenStreetMap contributors, Open Database Licence (ODbL). Credit OSM on maps and reports.'],
        ['ESA WorldCover 2021 v200', '© ESA WorldCover project 2021, CC BY 4.0.'],
        ['Base map (Spatial, Capture)', 'OpenStreetMap standard tiles, shown in grey. © OpenStreetMap contributors. Light interactive use only, under the OSM tile usage policy; for heavy or commercial use switch to a commercial tile provider.'],
        ['Gemini (optional, Ask Argus)', 'Gemini API of Google under your own account and terms.'],
        ['Claude (optional, Ask Argus)', 'Anthropic API under your own account and terms.'],
      ]),
      h3('Software'),
      p('Electron, Leaflet (BSD-2), geotiff.js (MIT), Inter typeface (OFL), Anthropic TypeScript SDK (MIT), ffmpeg for video export (GPL build with libx264; replace with a licensed encoder before redistributing commercially).'),
    ]);
    sec('limits', 'Limitations: what Argus can and cannot tell you', [
      p('Argus is a screening tool. Keep these limits in mind when reading any result:'),
      ul([
        'Colours are categories from the traffic provider, not measured speeds or volumes. Treat congested length, the index and spots as indicators, not exact quantities.',
        'A road with no colour is missing data for that snapshot, never counted as free flow.',
        'Map matching assigns coloured pixels to the nearest road within 22 m; on parallel service roads and flyovers a stretch can land on the wrong carriageway.',
        'Subpath routes follow the mapped roads and one-way streets, not turn restrictions; on two-way roads drawn as one line the colour cannot be told apart by direction, so both directions of a subpath read the same colour there.',
        'OpenStreetMap coverage varies. In many Indian cities land-use areas cover a small share of the city: read land use together with land cover and places. Unmapped schools, markets, temples or junctions are missed.',
        'Spot length is an estimate from pixel counts.',
        'Capturing needs this PC on, awake and online. A round that could not be taken is listed as missed or failed and leaves a gap; it is never filled in, and past traffic cannot be collected afterwards.',
        'Travel times come from the model of a routing service. They are not measured by Argus, and Mapbox does not say how many vehicles stand behind a value.',
        'The typical time of Mapbox contains everyday congestion and changes during the day. It is not a free-flow time.',
        'Where Mapbox has no live traffic it uses the typical traffic without saying so. Argus marks readings where this is likely.',
        'Mapbox does not know the congestion level of every road. Where it knows none, the congested length stays empty; travel times and delays are not affected.',
        'Argus observes; it does not explain. Context signals are rule-based leads. Causes need site observation, counts and signal timing data.',
      ]),
    ]);
    sec('trouble', 'Common problems and solutions', [
      table(['Problem', 'What to do'], [
        ['"The projects folder cannot be reached"', 'Your projects are on a drive that is not connected, or their folder was moved. Connect the drive: Argus looks for the folder every 10 seconds, shows the projects again and goes on with their captures. If the folder was moved, choose its new place in Settings. Argus has not deleted anything.'],
        ['Nothing is shown after opening a project', 'The project has no snapshots yet. Open Capture, check the study area and press Start Capture or Snapshot now. The Network screen lists what is still missing.'],
        ['"The study area is not near the city in the project name"', 'The project covers a different city from the one it is named after, so every snapshot would show that other city. Move the study area on Capture before you capture, or rename the project if the area is right.'],
        ['The road network takes long or fails', 'The public OpenStreetMap servers are shared and can be busy. Argus retries by itself with growing pauses and tries other servers. Keep Argus open; the strip above the screen shows the step and the time. A smaller study area is faster.'],
        ['Ward, link and road-length figures are empty', 'The road network has not been fetched yet. Until then only pixel figures are available (congestion index, congested share, spots). Ward figures also need ward boundaries, imported on Capture.'],
        ['"No snapshots in this selection"', 'Widen the days, time window or weekdays in the filter bar, or capture more snapshots.'],
        ['Peak hour shows a dash', 'Peak hour needs the road network and hours with at least 2 snapshots. The reason is written under the figure.'],
        ['A link looks wrongly coloured', 'On Links, exclude a wrongly matched link or mark one as verified; the reason is recorded.'],
        ['Rounds are listed as missed', 'The PC was off or asleep, Argus was closed, or the project folder was out of reach; History gives the reason. Switch off the sleep mode for the time of the capture and keep Argus in the tray. Missed rounds cannot be collected later. Without an internet connection, rounds are listed as failed.'],
        ['"Replicity Argus … is still running"', 'Another version of Argus runs, perhaps only in the system tray. All versions share the settings and projects, so only one can run at a time. Right-click its icon in the system tray and choose Quit, then start the new version. Its captures go on by themselves; rounds that were due in between are missed.'],
        ['A screen says that a part of Argus is not working', 'Only this part has a fault. All other screens and the captures go on. Settings → Parts of the program names the cause, the file and the line. Start Argus again; if the message stays, send this information and the log file to the person who looks after Argus.'],
        ['Snapshots look different from Google Maps', 'Google Maps shows the traffic of now, a snapshot that of its own time. Snapshots taken before version 2.8.0, or with the tiles for display switched off in Settings, have only the analysed picture, which becomes blurred when it is made larger or smaller.'],
        ['Video export is unavailable', 'The installed app includes the ffmpeg encoder. If it is missing, choose an ffmpeg program in Settings → Video export.'],
        ['Windows shows "Windows protected your PC" when installing', 'The installer is not digitally signed. If you got it from a source you trust, choose More info → Run anyway.'],
      ]),
    ]);
    sec('faq', 'Frequently asked questions', [
      h3('Does Argus measure vehicle speed?'),
      p('Argus itself measures nothing on the road. From the traffic map it reads colour classes, which stand for speed relative to normal conditions. For subpaths collected from Mapbox it shows the travel time Mapbox returned, and the average speed calculated from distance and time. It never counts vehicles.'),
      h3('Is a road with no colour free-flowing?'),
      p('No. A road with no colour is missing data for that snapshot. Argus never counts it as free flow.'),
      h3('What does a congestion index of, say, 0.18 mean?'),
      p('It is the average severity of the coloured road pixels on a 0–3 scale (free 0, slow 1, heavy 2, severe 3). A value of 0.18 could be, for example, 18 slow pixels and 82 free ones in every 100. It is not a percentage and not a speed.'),
      h3('Can I reproduce a figure by hand?'),
      p('Yes. Open the figure\'s "How was this calculated?" panel: it shows the inputs, where they come from, the formula, the arithmetic with the actual current values, and what the result means. The Methods screen also documents the formula behind every figure.'),
      h3('Why can the peak hour only be certain hours?'),
      p('The peak hour is chosen among the hours in which snapshots were captured. If you only captured 8–11 am, the peak hour can only fall in that window.'),
      h3('Can I get traffic for last week?'),
      p('No. Neither the traffic map nor Mapbox gives past observations. Argus can analyse a period only if it was capturing at the time, or if you import data collected then: a project archive, or result files of the Mapbox collector script.'),
      h3('Why does a snapshot not show what Google Maps shows now?'),
      p('A snapshot shows the traffic at its own time, Google Maps that of this moment. Compare with a snapshot taken just now (Snapshot now on Capture): the streets, colours and line widths are the same. If the names are small and the lines thin, the snapshot is from a version before 2.8, or Settings → Look of the snapshots is set to "Only the picture that is analysed".'),
      h3('Why do some figures differ from those of earlier versions?'),
      p('Two rules for the traffic map changed in version 2.7.0. A snapshot without any traffic colour is missing data and is left out of averages, shares, peaks and recurrence; before, it counted as zero and lowered them. And completeness compares each day with the plan that was valid on it, not with the present daily schedule. The other calculations are the same as before; corrected errors are listed in the file CHANGELOG.md. Since version 2.8.0 the estimates of disk space and time of a capture contain the map tiles for display. The figures below are marked as changed in their explanations, with the reason.'),
      see('Changed figures', ['col.snapshots', 'col.expected', 'spot.strip', 'kpi.meanCongKm', 'kpi.meanCi', 'kpi.slowShare', 'kpi.meanSpots', 'kpi.peakHour', 'hourly.meanCongKm', 'daily.meanCongKm', 'congKmh', 'peaks.standard', 'peaks.observed', 'corridor.recurrence', 'corridor.series', 'junction.recurrence', 'hotspot.frequency', 'recurring.share', 'dq.completeness', 'dq.obsMissing', 'sa.storagePerCapture', 'sa.secondsPerCapture', 'sch.storage']),
    ]);

    // ---------------- 2. Software architecture ----------------
    sec('parts', 'The parts of Argus', [
      p('Argus is one program on your computer. It has no server of its own and no database: every project is a folder with ordinary files.'),
      diagram('dataflow', 'From the two sources to the results'),
      table(['Part', 'What it does'], [
        ['Capture runner', 'Collects at the set times, for every project, also while the window is closed. It writes each round to the history of the capture.'],
        ['Traffic map', 'Downloads the map pictures, reads the colours and matches them to the roads.'],
        ['Mapbox client', 'Asks Mapbox for the travel time of each subpath, within the request limits, and stores every answer.'],
        ['Analysis', 'Works out wards, links, subpaths and travel times from the stored files, beside the window, so that it stays usable.'],
        ['Screens and exports', 'Show and write the same results. A figure has the same value everywhere.'],
      ]),
      more('Technical details', [
        ul([
          'Argus is an Electron application. The capture runner, the storage and the exports run in the main process (Node.js); the screens run in a separate, sandboxed process that can reach files and the internet only through the functions the main process offers.',
          'Two worker threads do the heavy calculations: one for snapshots, links, wards and subpaths, one for travel times.',
          'The formulas are plain functions without access to files or the screen. The analysis, the explanations and the automatic tests use the same registry of metrics, from which chapter 8 of this manual is generated.',
          'The Mapbox part is a port of the collector script mapbox_collector.py. A copy of the script is kept with Argus as the reference (docs/reference), and an automatic test compares both.',
        ]),
      ]),
    ]);
    sec('storage', 'Where your data is stored', [
      p('All data of a study is in its project folder. The folder can be backed up or moved; "Complete project data" under Export, with the whole project folder included, packs it into one file.'),
      table(['In the project folder', 'Contents'], [
        ['project.json', 'Name, place, description, time zone, study area, traffic source and analysis settings.'],
        ['frames/<date>/<time>/', 'One snapshot: the original image, the map tiles for display, previews, the colour classes, the figures and the matched roads.'],
        ['base/', 'The map without traffic, also at the zoom levels for display. The snapshots need it to be shown.'],
        ['context/', 'Road network, junctions, places, land use and land cover.'],
        ['subpaths/subpaths.json', 'The subpaths: IDs, names, coordinates, via points, reference lengths.'],
        ['traveltimes/obs/<date>.jsonl', 'Every travel-time reading, one line each, added as the answers arrive and never rewritten.'],
        ['traveltimes/defs.json, geoms.jsonl', 'The subpath definitions the readings were collected with, and each different route line once.'],
        ['capture/jobs.json, history.jsonl', 'The captures with their state, and one line for every round.'],
        ['capture.log', 'What happened, in words.'],
      ]),
      p('Settings and access keys are kept outside the projects, in the settings folder of Argus. Keys are encrypted by the operating system where it offers that; they are never written to a project, a log or an export.'),
    ]);
    sec('internet', 'What Argus sends over the internet', [
      table(['Service', 'What is sent', 'When'], [
        ['Traffic map provider', 'The numbers of the map tiles of your study area and its surroundings.', 'In every round of a traffic map capture, and for Snapshot now.'],
        ['Mapbox', 'The coordinates of each selected subpath and your access token.', 'In every round of a Mapbox capture, and when a token is checked.'],
        ['OpenStreetMap map tiles', 'The section of the map you look at.', 'While a street map is shown (New project, Capture, Spatial, Links, Travel times and others).'],
        ['Public OpenStreetMap data servers (Overpass)', 'The extent of the study area.', 'When the road network is fetched. Several servers, run by different organisations, are tried in turn.'],
        ['Place search (Nominatim, Photon, or your own server)', 'The text you search for.', 'When you search for a place.'],
        ['ESA WorldCover (files on Amazon S3)', 'Which pieces of the land-cover files are needed.', 'When land cover is fetched.'],
        ['Google Maps', 'The coordinates of one place, opened in your browser.', 'Only when you click a place on the Network map, or press "Open in Google Maps" or "Compare on Google Maps".'],
        ['Google Gemini (optional)', 'Your question and a text summary of the project, no images.', 'Only when a question goes to a Gemini model with your key.'],
        ['Anthropic (optional)', 'Your question and a text summary of the project, no images.', 'Only when an API key is set and a question goes to Claude.'],
      ]),
      p('Imported boundary files, subpath tables and collector files are read on this computer only. Argus sends no usage statistics.'),
    ]);

    // ---------------- 3. Traffic data collection ----------------
    sec('two-sources', 'Two sources, two kinds of answers', [
      table(['', 'Traffic map snapshots', 'Mapbox travel times'], [
        ['Covers', 'Every road of the study area that the map colours', 'Only the subpaths you define'],
        ['Gives', 'Colour classes: free, slow, heavy, severe', 'Travel time, typical time, distance, congestion level along the route'],
        ['Answers', 'Where and when is the area congested?', 'How long does this drive take, and how much longer than usual?'],
        ['Does not give', 'Speeds, travel times, volumes', 'Roads outside the subpaths, volumes, a free-flow time'],
        ['Needs', 'A study area', 'Subpaths and a Mapbox access token'],
        ['Cost', 'Depends on the map provider', 'One request per subpath and round, billed by Mapbox'],
      ]),
      p('Both can run in the same project at the same time. Their figures are kept apart and are never mixed into one value.'),
    ]);
    sec('mapbox', 'Source 2: travel times from Mapbox', [
      p('For each subpath Argus asks the Mapbox Directions API (profile driving-traffic) for a route from the start to the end point. Mapbox answers with the travel time in the traffic of that moment. Argus stores the answer unchanged; one stored answer is a reading.'),
      table(['Value', 'Name at Mapbox', 'Meaning'], [
        ['Travel time', 'duration', 'Estimated travel time in the present traffic, in seconds.'],
        ['Typical time', 'duration_typical', 'Travel time under typical conditions, without the live traffic, in seconds.'],
        ['Distance', 'distance', 'Length of the route Mapbox chose, in metres.'],
        ['Congestion level', 'congestion', 'Low, moderate, heavy, severe or unknown, for each piece of the route. Can be switched off in Settings.'],
      ]),
      note('Mapbox does not return a free-flow time, and past observations cannot be requested. Argus therefore shows no free-flow time as if it came from Mapbox: the low-traffic reference is an estimate made from your own readings at night, and it is marked as such.'),
      h3('Subpaths and the route Mapbox chooses'),
      p('Mapbox chooses the route itself. If it takes another road than you mean, add a via point to the subpath. Argus compares the length of every answer with the length in your table and shows how many readings followed another line.'),
      more('Limits of the service and what Argus does about them', [
        ul([
          'Mapbox accepts at most 300 requests per minute and token. Argus sends 280 by default and spaces them evenly; a lower rate can be set.',
          'Time-outs, lost connections, "too many requests" (HTTP 429) and server errors are tried again, three times in all by default. A waiting time given by Mapbox is respected.',
          'A refused token (HTTP 401 or 403) stops the capture, because every further request would fail too. The readings collected so far are kept.',
          'Where Mapbox has no live traffic it uses the typical traffic, or an ordinary driving time without a typical one, and does not say so. Argus marks a reading as possibly without live traffic when its travel time equals the typical time, or when there is no typical time.',
          'In many countries, India among them, Mapbox combines live and typical traffic along one route, and the answer does not say which part has which. A jam on a part without live traffic does not show in the delay.',
          'Mapbox does not know the congestion level of every road. In a test in India on 25 December 2026 every level was "unknown", although the travel times differed from the typical ones. The congested length then stays empty.',
          'Each capture has a request limit (90,000 by default, retries included), so that a mistake in the schedule cannot run up costs without end.',
          'Mapbox describes "typical" traffic as the normal conditions of a typical week, estimated from past observations for each place and time. It changes during the day, so it contains everyday congestion.',
        ]),
        see('Settings of the collection', ['param.mapboxToken', 'param.ratePerMin', 'param.maxAttempts', 'param.requestLimit', 'param.captureInterval']),
      ]),
    ]);
    sec('kinds', 'Kinds of values', [
      p('Every figure carries a badge that says where it comes from. An estimate is never shown as an observation.'),
      table(['Badge', 'Meaning', 'Example'], [
        ['Observed', 'Read directly from the map picture, the files or the clock', 'Number of red pixels'],
        ['From Mapbox', 'Returned by Mapbox and stored unchanged', 'Travel time of one reading'],
        ['Derived (calculated)', 'Calculated by Argus from observed values with the formula shown', 'Delay, average speed, congested road length'],
        ['Estimated', 'An approximation with assumptions', 'Travel Time Index, spot length'],
        ['Setting', 'A value you can change', 'From which delay a reading counts as slow'],
      ]),
      p('Missing values stay missing: they are shown as a dash with the reason, and never as zero.'),
    ]);

    // ---------------- 4. Project creation and capture scheduling ----------------
    sec('newproject', 'Creating a project', [
      p('Press New project on the Projects screen. One window leads through the project and, if you like, its first capture. The steps are listed at the top; a step with a problem says what is missing.'),
      ol([
        'Give the project a name and, if you like, a description. The place is taken from your search; you can change it later under Project details.',
        '"Where is the study?": search for a place and draw a rectangle or polygon; or choose a boundary file (KML, KMZ, GeoJSON), where each polygon becomes a ward; or choose a subpath table (Excel, CSV), where the study area becomes a box around all points and the subpaths are imported.',
        'Under "Advanced": the time zone of the project. All its dates and times use it, also on a computer that is set to another time zone. The Summary step then shows both times of the first round.',
        'Press "Create project" to create the project without a capture, or "Next: Start Capture" to go on with the steps below. A capture can be started at any time later.',
        'After the last step press "Create project and start capture" or "Create project and schedule capture". The button says which of the two will happen.',
      ]),
      img('new-project', 'New project: the study area is drawn on the map, and the capture follows in the same window'),
    ]);
    sec('startcapture', 'Start Capture, step by step', [
      p('Start Capture is in the New project window and on the Capture screen. The steps are the same in both.'),
      table(['Step', 'You choose'], [
        ['Capture', 'The source (Mapbox travel times or traffic map snapshots), when to collect, the access token for Mapbox, and a name if you like.'],
        ['Dates', 'Schedule for later: the start day. Recurring: one or more date ranges on the calendar, the weekdays, and days to leave out, such as holidays. An open end is possible.'],
        ['Times', 'The capture interval, and the end or the time windows of a day.'],
        ['Subpaths or Map area', 'Mapbox: which subpaths are collected. Traffic map: the traffic source, the zoom and the language of the map labels in a new project; the settings of the project otherwise ("Traffic map settings" on Capture). The whole study area is captured in every round.'],
        ['Summary', 'Everything in one sentence, with the number of rounds and requests. Beside each calculated number, ⓘ shows how it comes about. Problems are listed with a button to the step where they are solved.'],
      ]),
      img('capture-dates', 'The Dates step of a recurring capture: date ranges on the left, the calendar on the right'),
      h3('When should Argus collect?'),
      table(['Choice', 'What happens', 'Ends'], [
        ['Start immediately', 'The first round is collected at once.', 'After a duration, at a date and time, after a number of rounds, or when you stop it'],
        ['Schedule for later', 'One session that starts at the date and time you choose.', 'The same four ways'],
        ['Recurring capture', 'Sessions repeat on the chosen dates and weekdays, in one or more time windows.', 'After the last date, or when you stop it'],
      ]),
      img('capture-summary', 'The Summary step: one sentence, the numbers and the next sessions'),
      h3('The access token'),
      p('Create a token in your Mapbox account, paste it in the first step (or in Settings) and press "Save and check". Argus asks Mapbox whether the token is valid before it is stored. A stored token is never shown again; paste a new one to replace it.'),
    ]);
    sec('intervals', 'Three spacings that are easy to mix up', [
      diagram('schedule', 'A capture consists of sessions, a session of rounds, a round of requests'),
      table(['Word', 'Meaning', 'Example'], [
        ['Capture', 'What you set up. It has an ID such as C0001.', 'Weekdays in January, morning and evening'],
        ['Session', 'One collection period of the capture.', 'Monday, 08:00 to 11:00'],
        ['Round', 'One collection of everything: every selected subpath, or the whole map.', 'Monday, 08:10'],
        ['Reading', 'One answer of Mapbox for one subpath in one round.', 'Subpath N1 on Monday at 08:10: 4.20 min'],
      ]),
      ul([
        'Capture interval: the minutes between two rounds of a session. You set it under Times.',
        'Spacing of requests: the pause between two requests inside a round. It follows from the requests per minute in Settings: 280 per minute is one every 0.21 seconds.',
        'Recurrence: the days and time windows on which sessions repeat. You set it under Dates and Times.',
      ]),
      note('The first and the last round both count: 60 minutes every 10 minutes are 7 rounds (at 0, 10, 20, 30, 40, 50 and 60 minutes).'),
      see('The numbers of the Summary step', ['sch.days', 'sch.perWindow', 'sch.total', 'sch.sessions', 'sch.requests', 'sch.roundTime', 'sch.storage']),
    ]);
    sec('managing', 'Watching and managing captures', [
      img('captures', 'The Captures card: status, progress, counts and actions of each capture'),
      p('The Capture screen lists every capture of the project with its scheduled and actual start, the last successful and the next collection, the number of readings or snapshots, the duration, failed readings and missed rounds. The button at the top right shows on every screen whether something is being collected.'),
      table(['Status', 'Meaning'], [
        ['Not started', 'Nothing is being collected and nothing is scheduled.'],
        ['Scheduled', 'Waiting for the next session.'],
        ['Initializing', 'Preparing the first round.'],
        ['Running', 'A session is in progress.'],
        ['Paused', 'Paused by you. Rounds are skipped until you resume.'],
        ['Completed', 'Every scheduled round is over.'],
        ['Stopped', 'Stopped by you. The data collected before is kept.'],
        ['Failed', 'Stopped by a problem that needs you, such as a refused token, or ended without a single reading. The card gives the reason. The data collected before is kept.'],
      ]),
      table(['Action', 'Effect'], [
        ['Pause, Resume', 'Rounds that fall into the pause are recorded as skipped.'],
        ['Stop', 'Ends the capture. Its data stays.'],
        ['Change', 'Alters future dates, times, interval and subpaths. What was collected stays as it is.'],
        ['Go on', 'Continues a failed capture with the remaining rounds, once the problem is solved.'],
        ['Start again', 'Makes a new capture with the same settings. The old one stays in the list.'],
        ['History', 'Sessions, single rounds and the log.'],
      ]),
      p('Argus does not accept a capture that would collect the same subpaths, or the same map, at the same time as another one. The Summary step names the other capture.'),
      see('The counts', ['cap.observations', 'cap.failed', 'cap.missed', 'cap.duration']),
    ]);
    sec('background', 'Capturing in the background and after interruptions', [
      p('Captures do not depend on the open screen or project. With "Keep capturing in the background (tray) when the window is closed" on, Argus goes on in the tray after the window is closed.'),
      table(['What happens', 'What Argus does'], [
        ['The window is closed', 'Goes on in the tray, if the setting is on.'],
        ['Argus is ended and started again', 'Captures go on by themselves with the next round. Rounds in between are recorded as missed.'],
        ['Argus ends during a round', 'The readings already received are kept and the round is marked as interrupted.'],
        ['The computer sleeps', 'Rounds more than a minute late are recorded as missed. They are not collected under the old time.'],
        ['The connection fails', 'Each request is tried again. If a round still fails and the next one is more than four minutes away, the failed part is tried once more after 75 seconds.'],
        ['The map tiles for display take too long', 'The analysed tiles come first. Tiles for display that have not arrived when another round needs the time are left out, and the snapshot is shown there from the analysed picture. If the service refuses them, Argus asks for them again after an hour.'],
        ['Mapbox refuses the token, or the request limit is used up', 'The capture stops as Failed and says why. Nothing collected is lost. Press Go on when the cause is removed.'],
        ['The project folder cannot be reached or written: a drive was unplugged, or the disk is full', 'Nothing is requested. The rounds are recorded as missed with the reason, a message tells you once, and the capture goes on by itself as soon as the folder can be written again.'],
        ['The project folder is deleted, moved or renamed', 'Its captures end with a message. Argus does not create the folder again.'],
        ['The project is opened on another computer', 'Its captures are shown as paused until you press Resume, so that two computers do not collect the same thing.'],
      ]),
    ]);

    // ---------------- 6. Road links, routes and subpaths ----------------
    sec('terms', 'Road, link, route and subpath', [
      diagram('network', 'A road is divided into links; a subpath follows links from its start to its end point; a route groups subpaths'),
      table(['Word', 'Meaning', 'Identified by'], [
        ['Road (OSM way)', 'A piece of road in OpenStreetMap.', 'OSM way number'],
        ['Link', 'A stretch of road between two junctions, made by Argus from the OSM ways.', 'LK000123'],
        ['Subpath', 'A drive from a start to an end point that you define. It can cover several links.', 'SP0001 and your own reference'],
        ['Route', 'A name shared by subpaths that belong together.', 'The route name in your table'],
        ['Corridor', 'All roads with the same name or number, used for the ranking on Hotspots.', 'The road name'],
      ]),
      p('Every reading and every result keeps the ID of its subpath, its route and its time. If you change the coordinates of a subpath later, old readings keep the definition they were collected with, and Argus says so.'),
    ]);
    sec('traveltimes', 'Travel times', [
      p('The Travel times screen shows the readings of the subpaths. Choose days, a time window, weekdays, routes and subpaths at the top: every figure, chart, sentence and calculation below follows.'),
      img('travel-times', 'Travel times: the findings in words and the key figures of the selection'),
      ul([
        'Map: the subpaths coloured by delay, travel time, speed or another figure. Click a line for its details; hold Ctrl to compare up to four.',
        'Table of subpaths: click a heading to sort, a row for its details. The levels of the congestion are shown along the route.',
        'Records: every single reading, with the values of Mapbox beside the calculated ones.',
        'Compare: the previous period, the same days one week earlier, or any other days. Only pairs of the same subpath and time of day are compared.',
        'Import: result files of the Mapbox collector script (LinkTT). Readings that are already in the project are left out, and imported readings stay marked as imported.',
        'Export → Travel times: everything in one ZIP, every reading, results per subpath, route lines for GIS, or the format of the collector script.',
      ]),
      more('How subpaths are combined into routes', [
        ul([
          'The averages of a route are made from all readings of its subpaths.',
          'A trip time over the whole route is given only where the subpaths follow each other (joined within 150 m) and do not share road. It is the mean, over the rounds in which every subpath has a valid reading, of the sum of their travel times.',
          'Where subpaths of a route overlap, no trip time is shown, because the shared road would count twice.',
        ]),
        see('Figures', ['tt.routes', 'tt.trip', 'tt.mainRoute', 'tt.deviation']),
      ]),
      see('Figures of this screen', ['tt.travelTime', 'tt.typical', 'tt.delay', 'tt.delayPct', 'tt.speed', 'tt.congShare', 'tt.slowShare', 'tt.consistent', 'tt.tti', 'tt.coverage']),
    ]);

    // ---------------- 7. Data processing ----------------
    sec('processing-tt', 'How a travel-time reading is processed', [
      ol([
        'Mapbox answers. The answer is stored unchanged, with the scheduled time, the time of the request and the time of the answer.',
        'It is checked: is there a route, a travel time above zero and a distance? If not, the reading is failed, and the reason is stored.',
        'For the analysis, readings outside the filters are left out. Of repeated readings of one subpath at one scheduled time, one is used: the first valid one.',
        'Delay, percent and speed are calculated for each reading.',
        'The readings are averaged by subpath, route, time of day, day and round. Every reading has the same weight.',
      ]),
      table(['Kind of data', 'Where you see it'], [
        ['Raw', 'Records → click a reading → "Returned by Mapbox"'],
        ['Calculated', 'The same window → "Calculated by Argus"'],
        ['Aggregated', 'Key figures, charts and the table of subpaths'],
        ['Estimated', 'Low-traffic reference time, Travel Time Index, planning time index'],
        ['Missing', 'Data quality: failed readings with their reasons, missed and skipped rounds'],
      ]),
    ]);
    sec('missing', 'What happens with missing data', [
      ul([
        'A failed or missed reading takes part in no average. It lowers the coverage.',
        'A snapshot without any traffic colour (for example because the traffic layer was not delivered) stays in the list as "no data". It takes part in no average, share, peak or recurrence.',
        'A road without colour is "not observed" in that snapshot. It is never counted as free-flowing.',
        'Hours and days without data are gaps in the charts and hatched fields in the heatmaps.',
        'A figure that cannot be calculated shows a dash and the reason.',
      ]),
      see('Figures of data quality', ['tt.coverage', 'dq.completeness', 'dq.noData', 'dq.matchCoverage', 'dq.obsMissing', 'cap.missed']),
    ]);

    // ---------------- 8. Metrics (the introduction; the entries are generated from the registry) ----------------
    sec('metrics-intro', 'How to read this chapter', [
      p('This chapter lists every figure, chart and setting of Argus, by subject. Open an entry for its definition, formula, units, worked example, assumptions and limitations. It is generated from the same list of metrics that the information icons use, so it cannot differ from them.'),
      p('The worked examples use small, invented numbers unless they name a city. For the calculation with the values of your own project, click the information icon beside the figure on its screen and open "How was this calculated?".'),
      h3('A worked example from start to end: the average delay'),
      ol([
        'Mapbox returned 300 s, 360 s and 420 s for one subpath in three rounds, with typical times of 270 s, 300 s and 330 s.',
        'Delay of each reading: 300 − 270 = 30 s, 360 − 300 = 60 s, 420 − 330 = 90 s.',
        'Average delay: (30 + 60 + 90) ÷ 3 = 60 s = 1.00 min.',
        'Delay in percent: 180 s of delay ÷ 900 s of typical time = 20.0 %.',
        'In words: in these three rounds the drive took 1.00 min, or 20.0 %, longer than typical.',
      ]),
      note('"Custom Argus method" means that the method was developed for Argus. It is marked as such and is not an outside standard. References marked "pending" have not been checked against the original document.'),
    ]);

    // ---------------- 9. Dashboard and chart interpretation ----------------
    sec('charts', 'How to read each chart', [
      p('Every chart has a heading with an information icon, labelled axes with units, a legend where there is more than one series, values on hover, and a Table view with the same numbers. The sentence "What this chart tells you" below it is written from the data on the screen.'),
      h3('Traffic map (Dashboard)'),
      table(['Chart', 'Across', 'Up', 'Look for'], [
        ['Congestion over time', 'Snapshots in order of time', 'Congested road length, km', 'Peaks that return at the same time each day; gaps mean no data'],
        ['By hour of day', 'Hour', 'Mean congested length, km', 'The hours with the longest congestion, among those captured'],
        ['By day', 'Date', 'Mean congested length, km', 'Days that differ from the others; check that all have the same time windows'],
        ['Severity mix', 'Share of the congested pixels, %', 'Day or weekday', 'Whether congestion is mostly slow or often severe'],
        ['Wards by congestion index', 'WCI, 0 to 100', 'Ward', 'Wards that stand out, together with their coverage'],
        ['Congested share by road class', 'Share, %', 'Road class', 'Which kinds of road carry the congestion'],
      ]),
      h3('Travel times'),
      table(['Chart', 'Across', 'Up', 'Look for'], [
        ['By time of day', 'Time of day', 'Travel time and typical time, minutes', 'Where the travel time lies above the typical time'],
        ['By day', 'Date', 'Delay, % of the typical time', 'Days with more delay than the others'],
        ['Subpaths by time of day', 'Time of day', 'Subpath', 'Dark fields: subpath and hour with the largest delay; hatched means no data'],
        ['Over time', 'Rounds in order of time', 'Average travel time of the round, minutes', 'Single slow rounds; click a point for its readings'],
      ]),
      h3('Colours'),
      ul([
        'Traffic classes: green free, amber slow, red heavy, dark red severe. The same on every map and chart.',
        'Delay: blue faster than typical, grey about as usual (within 10 %), yellow to dark red slower.',
        'Rankings and shares: one colour that gets darker with the value.',
        'Hatched or light grey: no data.',
      ]),
      see('Explanations of the charts', ['hourly.meanCongKm', 'daily.meanCongKm', 'severityMix', 'byClass.meanCong', 'tt.byTime', 'tt.byDay', 'tt.heat', 'tt.overTime', 'tt.map']),
    ]);

    // ---------------- 11. Troubleshooting ----------------
    sec('trouble-capture', 'Captures and Mapbox', [
      table(['Message or problem', 'What to do'], [
        ['"No Mapbox access token is set."', 'Paste a token in Start Capture or in Settings and press "Save and check".'],
        ['"Mapbox refused the access token (HTTP 401)."', 'The token is wrong, was deleted or has expired. Create a new one in your Mapbox account, save it, then press Go on at the failed capture.'],
        ['"Mapbox does not allow this request (HTTP 403)."', 'Check the account, and whether the token is restricted to certain web addresses. Argus needs a token without such a restriction.'],
        ['"The request limit of this capture … is used up."', 'Raise the limit in Settings if the number of requests is intended, then press Go on. If the message also names failed readings, remove their cause first: repeated requests count, too.'],
        ['"A round … takes about …, longer than the … interval."', 'Choose a longer interval or fewer subpaths. One round needs one request for each subpath.'],
        ['"It overlaps with the capture …"', 'The same subpaths or the same map would be collected twice. Change the times, or stop the other capture.'],
        ['The capture is "Paused" after opening the project', 'It was active on another computer or in another folder. Press Resume to collect here.'],
        ['"The project folder could not be reached." or "The disk is full."', 'Connect the drive, or free some space. The capture then goes on by itself; there is no need to stop and start it again. The rounds in between are listed as missed.'],
        ['Many readings are failed', 'Open History → Rounds, or Travel times → Data quality, for the reasons. "NoRoute" and "NoSegment" mean that Mapbox found no road near a point: correct the coordinates.'],
        ['The congested length shows "–"', 'Mapbox gave no congestion level for these roads. Travel times and delays are not affected. Argus does not show the missing levels as a free road.'],
        ['The length check shows a mismatch', 'Mapbox took another road than your table. Add a via point to the subpath.'],
        ['No Travel Time Index', 'It needs readings in the low-traffic hours (23:00 to 05:00 by default). Capture some nights, or change the hours in the analysis settings.'],
        ['"Not real traffic."', 'The readings came from a test server. Do not use them in a study.'],
      ]),
    ]);
    sec('log', 'Finding out what went wrong', [
      ul([
        'History of a capture (Capture → History): each session and round with its result and message, and the log of the capture.',
        'Data and Travel times → Data quality: what is missing and why.',
        'Settings → Open log folder: the technical log of Argus. It contains no access keys.',
      ]),
    ]);
    // ---------------- 12. more questions ----------------
    sec('faq-tt', 'Questions about travel times', [
      h3('Is the typical time the free-flow time?'),
      p('No. It is the time Mapbox expects under typical conditions, and it changes during the day. In the evening peak it already contains the usual evening congestion. A delay of zero therefore means "as usual", not "free".'),
      h3('Why can the delay be negative?'),
      p('Because the drive was faster than typical at that moment. Negative values are kept, otherwise the average would be too high.'),
      h3('What does a capture cost?'),
      p('Mapbox bills by request. The Summary step shows the number: subpaths × rounds. 50 subpaths every 10 minutes for 3 hours are 50 × 19 = 950 requests. The prices are on the website of Mapbox.'),
      h3('Can I go on using the Python script?'),
      p('Yes. Argus needs no Python, but it imports the result files of the script, and it can export readings in the same format.'),
      h3('Why does Argus show fewer readings than rounds × subpaths?'),
      p('Because some failed or were missed. The coverage shows the share that is there, and Data quality gives the reasons.'),
    ]);
    return out;
  }
  return { CHAPTERS, sections };
});
