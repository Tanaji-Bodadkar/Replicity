'use strict';
/* What every figure rests on: its assumptions (a) and its limits (l). Shown under "Technical" in the information window
   and in the manual, the exports and the generated documents. Used by registry.js.
   A figure lists the methods and data it uses (OF); each method has one pair of sentences (METHODS), so the same method
   always says the same. "name:a" or "name:l" takes only one of the two. Sentences for a single figure are in OWN.
   Written from the functions named in the registry: change a method, and its sentences here change with it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusMetricBasis = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TEXT = {
    NO_SPEED: 'Map colours are categories drawn by the traffic provider; they are not measured speeds, volumes or travel times.',
    // Measured on 24/12/2026 with 31 snapshots of two real projects (24 and 7); the calculation is that of Argus 0.2 to 2.6.
    LAST_BIN: 'The last step of a road is usually shorter than 20 m but counts as 20 m, so the total is slightly too high. In two real projects the congested length was 2.3% and 5.0%, the coloured length 1.3% and 3.0% above the exact length. Ward and link figures use exact lengths.',
    TYPICAL: 'Mapbox’s typical time contains everyday congestion and changes during the day. It is not a free-flow time.',
    ESTIMATE: 'Mapbox estimates the time from its traffic data. It is not a measured vehicle run.',
    MIXED: 'Mapbox combines live and typical traffic along a route and does not say which part has which. A jam on a part without live traffic does not show in the delay.',
    ONE_LINE: 'On two-way roads drawn as one line both directions have the same colour.',
    RADIUS: 'The distance of 150 m is a fixed choice of Argus, not a standard.',
    WORST_BIN: 'A 20 m piece of road takes the worst colour found on it.',
    CHECK_LINE: 'A matching length does not prove that the route is the same. Check the line on the map.',
    TEN: 'Ten valid snapshots are enough for a reliable figure.',
    HISTORY: 'The history of the captures lists every planned round.',
    ONEWAY_TAG: 'The one-way tags in OpenStreetMap are right.',
    CLASS_TAG: 'The road classes in OpenStreetMap are right.',
  };

  const METHODS = {
    // ---- maps and roads
    ground: { a: 'The ground is taken as even: slopes add neither area nor length.', l: 'The result follows the outline as drawn or imported. A coarse outline gives a coarse result.' },
    osm: { a: 'OpenStreetMap shows the roads as they are today.', l: 'Roads that are missing or wrong in OpenStreetMap are missing or wrong here too.' },
    links: { a: 'A road is one link from one junction to the next, or to the place where its name, class or another attribute changes.' },
    name: { a: 'Pieces of road with the same name, or the same number, are one road.', l: 'Roads with the same name in different places are one corridor.' },
    // ---- colours of the traffic map
    colours: { a: 'The colour bands were set with Google map tiles of one city (Chh. Sambhajinagar, 12/12/2026). They are taken as valid for other places and map sources.', l: TEXT.NO_SPEED },
    pixels: { a: 'Every coloured pixel counts the same.', l: 'Pixel counts depend on zoom and line width: compare only snapshots captured with the same zoom and source.' },
    steps: { a: 'Slow, heavy and severe are equal steps: 1, 2, 3.', l: 'The steps are a choice of Argus, not a standard.' },
    match: { a: 'A coloured pixel belongs to the nearest mapped road within 22 m.', l: 'Roads close together can take each other’s colour.' },
    bins: { a: TEXT.WORST_BIN, l: TEXT.LAST_BIN },
    piece: { a: TEXT.WORST_BIN, l: 'A short queue counts with the whole 20 m piece it lies on.' },
    over40: { a: 'Less than 40 m of congestion on a road is too little to count.', l: 'Only ways with ≥ 40 m congested are stored per snapshot.' },
    seen: { a: 'The roads with traffic colour stand for the place.', l: 'Roads without traffic colour are not part of the figure.' },
    half: { a: 'A snapshot counts when enough of the road shows a colour (setting, half of it by default). The visible part stands for the whole.', l: 'What happens on the part without colour is not known.' },
    route: { a: 'The route Argus found is the way the traffic takes. Add via points where it is not.', l: TEXT.ONE_LINE },
    lines: { l: TEXT.ONE_LINE },
    spots: { a: 'Congested pixels close together are one spot.', l: 'The number depends on the setting “Spot detection sensitivity”.' },
    junction: { a: 'Congestion within 150 m of a junction belongs to this junction.', l: TEXT.RADIUS },
    place: { a: 'Spots within 150 m of each other are the same place.', l: TEXT.RADIUS },
    weights: { a: 'Class weights express relative severity; they are Argus defaults, not from a standard.', l: 'Indices with different weights cannot be compared.' },
    setting: { l: 'The limit is a choice that you can change, not a standard.' },
    // ---- snapshots over time
    blank: { a: 'A snapshot without any traffic colour is a failed picture, not an empty road.' },
    alike: { a: 'Every snapshot counts the same, and together they stand for the time you want to describe.', l: 'With few snapshots one unusual moment changes the result.' },
    interval: { a: 'Each snapshot stands for one interval, the usual gap between two snapshots of a day.', l: 'Missed snapshots add nothing, so gaps lower the total.' },
    hours: { a: 'The hours with snapshots contain the real peak.', l: 'Only hours in which snapshots were taken can be the peak.' },
    worst: { a: 'The captured times contain the worst moment.', l: 'Only times that were captured can be found.' },
    few: { l: 'With few valid snapshots the value changes a lot with every new one.' },
    // ---- travel times
    now: { a: 'The answer describes the traffic at the moment of the request.', l: TEXT.ESTIMATE },
    way: { a: 'The route Mapbox returned is the road you want to study.', l: 'Mapbox can choose another road when that is faster; see the share of the main route.' },
    usual: { a: 'The typical time of Mapbox is the usual situation on this route.', l: TEXT.TYPICAL },
    reads: { a: 'Every valid reading counts the same, and together they stand for the time you want to describe.', l: 'With few readings one unusual value changes the result.' },
    lost: { a: 'The missing readings would have been like the others.', l: 'Failed and missed readings are left out; the coverage shows how many.' },
    table: { a: 'The reference length in your table is right and belongs to the same route.' },
    // ---- captures and validation
    plan: { a: 'The capture runs as planned: no pause, no failure, and the computer is on.', l: 'It is a planned number, not what will be stored in the end.' },
    clock: { a: 'The clock of the computer is right.', l: 'Argus collects only while it is running and the computer is awake.' },
    reference: { a: 'The reference observations are right and belong to the same place and time.', l: 'The result holds for the places and times that were checked, not for the whole project.' },
  };

  const OF = {
    'sa.area': 'ground', 'sa.perimeter': 'ground', 'sa.roadKmByClass': 'osm:a', 'sa.junctions': 'osm:a',
    'col.snapshots': 'blank', 'col.expected': 'plan', 'col.status': 'clock',
    'px.traffic': 'colours', 'px.free': 'colours pixels', 'px.slow': 'colours pixels', 'px.heavy': 'colours pixels', 'px.severe': 'colours pixels',
    ci: 'colours', slowShare: 'colours', heavyKm: 'match bins', severeKm: 'match bins', coveredKm: 'match bins', congPctObserved: 'seen',
    spots: 'spots:a colours', 'spot.index': 'steps:a', 'spot.strip': 'steps', severityMix: 'colours',
    'kpi.meanCongKm': 'alike blank bins', 'kpi.meanCi': 'alike blank steps', 'kpi.slowShare': 'alike blank', 'kpi.meanSpots': 'alike blank spots', 'kpi.peakHour': 'hours blank',
    'hourly.meanCongKm': 'alike blank bins', 'daily.meanCongKm': 'alike blank bins', congKmh: 'interval:a bins', 'peaks.standard': 'blank', 'peaks.observed': 'hours:a blank',
    'corridor.kmh': 'name interval:a', 'corridor.heavyKmh': 'name interval over40:l', 'corridor.severeKmh': 'name interval over40:l', 'corridor.recurrence': 'name blank', 'corridor.peak': 'name worst', 'corridor.series': 'name over40',
    'junction.frames': 'junction', 'junction.recurrence': 'junction alike', 'junction.weight': 'junction steps', 'hotspot.frequency': 'place blank', 'hotspot.severity': 'place steps:a', 'recurring.share': 'blank',
    'ward.wci': 'half', 'ward.pctCongested': 'half piece', 'ward.frequency': 'half setting', 'ward.valid': 'half setting', 'ward.congestedKm': 'half piece', 'ward.severity': 'half colours', 'ward.peakHour': 'hours half:a few',
    'ward.peak': 'worst half:a', 'ward.byTime': 'half', 'ward.byClass': 'half', 'ward.spots': 'spots', 'ward.rank': 'weights half:a', 'area.wci': 'weights half:a',
    'link.count': 'links osm', 'link.length': 'osm:l', 'link.freq': 'half setting few', 'link.valid': 'half setting', 'link.index': 'weights half', 'link.meanCong': 'half few', 'link.heavyFreq': 'half setting few', 'link.peak': 'worst half:a',
    'link.congHours': 'interval half:a', 'link.peakHour': 'hours few', 'link.dir': 'lines', 'kpi.recurringLinks': 'half', 'byClass.meanCong': 'half',
    'dq.noData': 'blank',
    'val.agreement': 'reference', 'val.kappa': 'reference', 'val.f1': 'reference', 'val.verdict': 'reference',
    'ctx.junctions': 'osm', 'ctx.places': 'osm:a', 'ext.freq': 'few', 'ext.meanCong': 'few',
    'sch.perWindow': 'plan', 'sch.days': 'plan', 'sch.total': 'plan', 'sch.storage': 'plan', 'sch.sessions': 'plan', 'sch.requests': 'plan', 'sch.roundTime': 'plan:a',
    'sp.count': 'route:a osm', 'sp.lengthCheck': 'table', 'sp.oneway': 'lines', 'sp.coverage': 'route:a seen', 'sp.valid': 'route:a half setting', 'sp.congShare': 'route half:a', 'sp.heavyShare': 'route half:a',
    'sp.index': 'route weights half:a', 'sp.freq': 'route half:a setting', 'sp.congHours': 'interval route:a', 'sp.peakHour': 'hours few route:a', 'sp.profile': 'route piece', 'sp.longest': 'route piece:a',
    'tt.reading': 'now way', 'tt.travelTime': 'reads lost', 'tt.typical': 'usual reads', 'tt.delay': 'usual reads', 'tt.delayPct': 'usual lost', 'tt.ratio': 'usual lost', 'tt.distance': 'way', 'tt.range': 'now lost', 'tt.speed': 'reads way:a', 'tt.flowSpeed': 'now way lost', 'tt.congShare': 'lost',
    'tt.slowShare': 'usual reads', 'tt.consistent': 'usual', 'tt.median': 'reads lost', 'tt.sd': 'reads lost', 'tt.p95': 'reads lost', 'tt.buffer': 'reads lost', 'tt.deviation': 'table', 'tt.trip': 'way',
    'tt.byTime': 'lost', 'tt.byDay': 'usual lost', 'tt.heat': 'usual lost', 'tt.overTime': 'lost:l', 'tt.ranking': 'lost reads:l', 'tt.records': 'now',
    'cap.missed': 'clock', 'cap.duration': 'clock:a',
  };

  const OWN = {
    'sa.bbox': { a: 'The area does not cross the 180° meridian.', l: 'The box is larger than the area, unless the area is itself a rectangle.' },
    'sa.centroid': { a: 'Within one study area the grid of degrees can be treated as flat.', l: 'Holes are not taken out. The middle of a bent area can lie outside it.' },
    'sa.resolution': { a: 'The map tiles follow the Web Mercator projection with 256 pixels per tile.', l: 'It is taken for the middle of the picture. North and south of it the value differs slightly.' },
    'sa.tiles': { a: 'The map source delivers square tiles of 256 pixels in the Web Mercator grid.' },
    'sa.viewTiles': { a: 'A window of the screen shows at most about 1,560 × 900 pixels of map around the study area.', l: 'On a larger map the edges stay empty.' },
    'sa.insideShare': { a: 'A pixel belongs to the area when its centre lies inside the boundary.', l: 'It describes the picture, not the traffic. A small area inside large tiles has a small share.' },
    'sa.secondsPerCapture': { a: 'Eight tiles are loaded at the same time, and each group of eight takes 0.35 s.' },
    'sa.landuse': { a: 'Where mapped areas overlap, the smallest one shows the real use.', l: 'The share comes from sample points, not from exact areas.' },
    'sa.landcover': { a: 'The land cover of 2021 still holds.', l: 'The share comes from sample points, not from exact areas.' },
    'sa.wards': { a: 'Every polygon of the imported file is one ward.', l: 'Argus does not compare the outlines with official ward boundaries.' },
    'col.snapshots': { l: 'It says how many snapshots there are, not how they are spread over the day.' },
    'col.expected': { l: 'A capture without an end has no total.' },
    'col.duration': { a: 'The clock of the computer is not changed during the snapshot.', l: 'It contains the waiting time for the network. It says nothing about the traffic.' },
    'col.missingTiles': { a: 'A tile that fails three times is not available for this snapshot.', l: 'The number does not say which roads are affected; the grey areas in the picture do.' },
    'spot.index': { l: 'The limits of the levels (1.5 and 2.2) are a fixed choice of Argus, not a standard.' },
    'spot.estLength': { l: 'All congested pixels of the spot count, also those of crossing roads and of the other direction. It is not the length of one queue.' },
    severityMix: { l: 'Shares of pixels, not of road length.' },
    'kpi.meanCi': { l: 'It comes from pixels: not comparable across zooms or sources.' },
    'kpi.slowShare': { l: 'It is the mean of the shares of the single snapshots, not the share of all their pixels together.' },
    'hourly.meanCongKm': { l: 'The hours can hold different days and numbers of snapshots.' },
    'daily.meanCongKm': { l: 'Days captured at different hours are not directly comparable.' },
    'peaks.standard': { a: 'The usual peaks lie in these windows.', l: 'The windows (08:00–11:00, 11:00–16:00, 17:00–21:00) are a fixed choice of Argus. They are not verified local peaks.' },
    'dq.interval': { a: 'The usual gap between two snapshots of a day is the planned interval.', l: 'One value stands for all days, also when the interval was changed.' },
    'corridor.recurrence': { a: '100 m of congestion is enough to call a road congested.', l: 'A long road reaches 100 m more easily than a short one.' },
    'junction.recurrence': { l: 'A junction counts only through spots. Short queues that form no spot are not seen.' },
    'junction.weight': { l: 'The weight grows with the number of pixels: wide lines and a higher zoom weigh more.' },
    'hotspot.severity': { l: 'The limits of the levels (1.5 and 2.2) are a fixed choice of Argus, not a standard.' },
    'recurring.share': { a: 'Neighbouring 20 m pieces with nearly the same number of congested snapshots are one stretch.', l: 'Stretches congested in less than 5% of the snapshots are not listed.' },
    'ward.pctCongested': { l: 'Longer roads weigh more than short ones.' },
    'ward.coverage': { a: 'The road length in OpenStreetMap is the real road length of the ward.', l: 'A road counts as covered after one single snapshot with colour.' },
    'ward.byClass': { a: TEXT.CLASS_TAG },
    'ward.byLanduse': { a: 'A link belongs to the land use mapped beside it.', l: 'It shows what occurs together, not the cause.' },
    'ward.rank': { l: 'Wards with close values can change places with every new snapshot.' },
    'area.wci': { l: 'Wards with more observed road weigh more than others.' },
    'link.length': { a: 'The line in OpenStreetMap follows the middle of the road.' },
    'link.coverage': { a: 'The part of the link inside the study area is the part that can be observed.', l: 'Only valid snapshots are part of the mean; those that showed too little of the link are not.' },
    'link.conf': { a: TEXT.TEN, l: 'The limits (3 and 10 snapshots, 10% and 40% ambiguous length) are a choice of Argus. It is not a statistical confidence level.' },
    'link.amb': { a: 'Parallel roads closer than 10 m that do not join nearby can take each other’s colour.', l: 'It shows where a mix-up is possible, not that it happened.' },
    'link.dir': { a: TEXT.ONEWAY_TAG },
    'kpi.recurringLinks': { l: 'The limit of 50% of the snapshots is a fixed choice of Argus, not a standard.' },
    'byClass.meanCong': { a: TEXT.CLASS_TAG, l: 'Classes with less than 1 km or fewer than 5 links are small samples.' },
    'dq.completeness': { a: TEXT.HISTORY },
    'dq.matchCoverage': { a: 'A link that showed a colour once can be observed.', l: 'It counts a link after one single snapshot with colour. How often the link was visible is not part of it.' },
    'dq.unobservedKm': { a: 'A link that showed a colour once can be observed.', l: 'It counts a link as observed after one single snapshot with colour.' },
    'dq.obsMissing': { a: 'Observations made with an older road network do not fit the present one.', l: 'It counts snapshots, not roads. The snapshots stay stored and are prepared again in the background.' },
    'byClass.links': { a: 'The road class in OpenStreetMap is right.', l: 'A link with a single valid observation counts like one with many.' },
    'byClass.length': { a: 'The road class in OpenStreetMap is right.', l: 'It is the length that showed a colour at least once, not the whole length of the class.' },
    'col.days': { a: 'Every date is a day of its own, with the date in the time zone of the project.', l: 'It says nothing about the kind of day: a Sunday counts like a Monday.' },
    'corridor.days': { a: 'At least 100 m of congestion in one snapshot make a day with congestion.', l: 'It is limited by when snapshots were taken: a day with few snapshots shows congestion less often.' },
    'dq.status': { a: 'The median number of coloured pixels in the project is the usual one.', l: 'It says whether the picture can be used, not whether its traffic colours are right. The limits are a fixed choice of Argus, not a standard.' },
    'ctx.junctions': { l: 'The distance is a straight line, not the way along the road.' },
    'ctx.landuse': { a: 'Where mapped areas overlap, the smallest one shows the real use.', l: 'The share comes from sample points, not from exact areas.' },
    'ctx.landcover': { a: 'The land cover of 2021 still holds.', l: 'The share comes from sample points, not from exact areas.' },
    'ctx.places': { l: 'A place that nobody has entered in OpenStreetMap is missing. The number says nothing about its size or its visitors.' },
    'ctx.signals': { a: 'What is mapped nearby, and usual at this time of day, can matter here.', l: 'Signals are points to check, not causes: Argus does not observe why traffic is slow. Weights, limits and hours are a choice of Argus, not a standard.' },
    'ext.match': { a: 'Lines close together with the same direction are the same road.', l: 'Parallel roads closer than the matching distance can be mixed up. Check such places on the map, or set the links by hand.' },
    'ext.freq': { a: 'The matched links stand for the imported line.', l: 'It describes only the part of the line with valid observations; see the observed length.' },
    'ext.meanCong': { a: 'The matched links stand for the imported line.', l: 'It describes only the part of the line with valid observations; see the observed length.' },
    'ext.observed': { a: 'A link with one valid observation counts in full.', l: 'It does not say how often the road was observed; see the valid observations.' },
    'ext.valid': { a: 'The link with the fewest observations decides how far the values can be trusted.', l: 'One short link can lower the number for the whole line.' },
    'val.assign': { a: 'The reviewer compared every stretch with the original picture.', l: 'It holds for the reviewed stretches, not for the whole road network.' },
    'val.agreement': { l: 'A high agreement can come from one frequent class; see Cohen’s kappa.' },
    'val.kappa': { a: 'Map and reference were judged independently of each other.', l: 'When nearly all comparisons fall into one class, kappa can be low although the agreement is high.' },
    'val.f1': { l: 'Classes without a reference observation have no value and are left out of the macro F1.' },
    'val.verdict': { l: 'The two limits are a choice of the project, not a standard.' },
    'sch.storage': { a: 'A snapshot needs 0.045 MB per analysed tile and 0.02 MB per tile for display.', l: 'Real sizes depend on how busy the map is.' },
    'sch.requests': { a: 'Every request is answered at the first try.', l: 'Requests that are sent again after a failure are not included. For the bill, the count of Mapbox decides.' },
    'sch.roundTime': { a: 'Mapbox answers without a noticeable delay.', l: 'Slow answers and repeated requests make a round longer.' },
    'sp.lengthCheck': { l: TEXT.CHECK_LINE },
    'sp.snap': { a: 'The road Argus joined is the one you meant.', l: 'With inaccurate coordinates a parallel road can be nearer.' },
    'sp.oneway': { a: TEXT.ONEWAY_TAG },
    'sp.detour': { a: 'The route is meant to lead directly from A to B.', l: 'A route that is meant to go round an area has a high factor without being wrong.' },
    'sp.sufficiency': { a: TEXT.TEN, l: 'The limits (3 and 10 snapshots) are a choice of Argus. They do not say whether the snapshots cover the whole day.' },
    'tt.congShare': { a: 'Moderate, heavy and severe together mean “congested”.' },
    'tt.coverage': { a: TEXT.HISTORY },
    'tt.consistent': { a: 'The minimum number of readings is enough for a judgement (setting).' },
    'tt.mainRoute': { a: 'The most frequent route line is the way you want to study.', l: 'Readings without a stored route line are not part of it.' },
    'tt.trip': { a: 'Subpaths whose ends lie within 150 m of each other follow each other on the road.' },
    'tt.compare': { a: 'The pairs with readings in both periods stand for the two periods.' },
    'tt.byTime': { a: 'Readings planned for the same time of day belong together, whatever the day.' },
    'tt.overTime': { a: 'The readings of one round belong to the same moment.' },
    'tt.routes': { a: 'The route names in your table say which subpaths belong together.', l: 'Every reading counts the same, so a subpath with more readings weighs more.' },
    'tt.map': { a: 'The most frequent route line stands for the subpath.' },
    'tt.records': { l: 'Readings imported from the collector script hold only what the script saved; they have no congestion levels.' },
    'cap.observations': { a: 'A reading is valid when Mapbox returned a route with a time and a length.', l: 'The number says nothing about gaps; see the failed readings and the missed rounds.' },
    'cap.failed': { a: 'A later answer would describe other traffic, so a failed reading stays a gap.', l: 'It counts readings, not requests: one reading can need several requests.' },
    'cap.missed': { a: 'Traffic up to one minute late still belongs to the planned time.' },
    'cap.duration': { l: 'It contains pauses and gaps. It is not the time in which Argus collected.' },
  };

  // Figures that a version of Argus calculates for the first time, and those that can differ from the version before it for the
  // same data, with the reason. Shown in the explanation, in the calculation and in the manual.
  const SINCE_28 = ['sa.viewTiles', 'sa.storagePerCapture', 'sa.secondsPerCapture', 'sch.storage'], appOf = id => (SINCE_28.includes(id) ? '2.8.0' : '2.7.0');
  const SHOWN = 'The map tiles for display are included. Before, a snapshot had none.';
  const NO_COLOUR = 'Snapshots without any traffic colour are missing data and are left out. Before, they counted as zero and lowered the result.';
  const HOURLY = 'The averages leave out snapshots without any traffic colour. Before, such snapshots counted as zero and lowered the average of their hour.';
  const USABLE = 'The share is taken over the snapshots that have traffic colours and are matched to roads. Before, all snapshots counted, so missing data lowered the share.';
  const OWN_PLAN = 'Each day is compared with the plan that was valid on that day. Before, all days were compared with the present daily schedule.';
  const CHANGED = {
    'col.snapshots': 'Snapshots without any traffic colour are counted separately. Before, they were part of this number.',
    'kpi.meanCongKm': NO_COLOUR, 'kpi.meanCi': NO_COLOUR, 'kpi.slowShare': NO_COLOUR, 'kpi.meanSpots': NO_COLOUR,
    'hourly.meanCongKm': NO_COLOUR, 'daily.meanCongKm': NO_COLOUR, 'peaks.standard': NO_COLOUR, 'kpi.peakHour': HOURLY, 'peaks.observed': HOURLY,
    'congKmh': 'A period without any snapshot has no value. Before, it was 0.',
    'corridor.series': 'A snapshot without any traffic colour leaves a gap. Before, it was drawn as 0.',
    'corridor.recurrence': USABLE, 'junction.recurrence': USABLE, 'hotspot.frequency': USABLE, 'recurring.share': USABLE,
    'spot.strip': 'Times without traffic data are shown as such. Before, they were called free-flowing.',
    'dq.completeness': OWN_PLAN, 'col.expected': OWN_PLAN,
    'dq.obsMissing': 'Snapshots that were matched to an older road network are counted, too. Before, they were not.',
    'sa.storagePerCapture': SHOWN, 'sa.secondsPerCapture': SHOWN, 'sch.storage': SHOWN,
  };
  const isNew = id => /^(tt|cap)\./.test(id) || ['sch.sessions', 'sch.requests', 'sch.roundTime', 'sa.viewTiles'].includes(id);

  // Adds the sentences to a registry entry: first its own, then those of the methods it uses; each only once.
  function apply(e) {
    const own = OWN[e.id] || {}, used = (OF[e.id] || '').split(' ').filter(Boolean).map(k => { const [name, only] = k.split(':'), m = METHODS[name]; return only ? { [only]: m[only] } : m; });
    const join = (field, k) => [...new Set([...(e[field] || []), own[k], ...used.map(x => x[k])].filter(Boolean))];
    e.assumptions = join('assumptions', 'a'); e.limitations = join('limitations', 'l');
    e.news = isNew(e.id) ? { kind: 'new', app: appOf(e.id), text: '' } : CHANGED[e.id] ? { kind: 'changed', app: appOf(e.id), text: CHANGED[e.id] } : null;
    return e;
  }
  return { TEXT, METHODS, OF, OWN, CHANGED, apply };
});
