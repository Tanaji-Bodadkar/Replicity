'use strict';
/* Tables and files made from travel-time readings. Every column is listed once in COLUMNS with its unit and the kind of
   value (Mapbox, calculated by Argus, estimated, or a record of the collection), and the package contains that list. */
const TT = require('./ttmath');
const ST = require('./ttstore');
const SCH = require('../../../core/lib/schedule');
const { toCsv, csvParts } = require('../../../core/lib/csv');

const M = 'From Mapbox', C = 'Calculated by Argus', E = 'Estimated', R = 'Record of the collection', D = 'Subpath definition';
const local = (t, tz) => { if (t == null) return ''; const p = SCH.localParts(t, tz), off = Math.round((Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10), Math.floor(p.min / 60), p.min % 60) - Math.floor(t / 60000) * 60000) / 60000); return TT.isoAt(t, off); };
const r = (v, d) => (v == null || !Number.isFinite(v) ? '' : TT.round(v, d));
const pct = (v, d = 2) => (v == null ? '' : TT.round(100 * v, d));

// ---------- one row per reading ----------
const READINGS = [
  ['project_id', '', R, 'Project folder name', x => x.pid], ['route', '', D, 'Route the subpath belongs to', x => x.def.route], ['subpath_id', '', D, 'Permanent Argus ID of the subpath', x => x.o.id],
  ['subpath_ref', '', D, 'ID of the subpath in your own list', x => x.def.ref], ['name', '', D, 'Name of the subpath', x => x.def.name], ['from', '', D, 'Start', x => x.def.from], ['to', '', D, 'End', x => x.def.to],
  ['capture_id', '', R, 'Capture (C…) or import (I…) that produced the reading', x => x.o.job || x.o.imp || ''], ['source', '', R, 'mapbox = collected by Argus, linktt = imported result of the collector script, simulated = test server', x => x.o.src],
  ['scheduled_time', '', R, 'Scheduled time of the round, project time zone', x => local(x.o.slot, x.tz)], ['request_sent', '', R, 'Time the request was sent', x => local(x.o.req, x.tz)], ['answer_received', '', R, 'Time the answer arrived', x => local(x.o.res, x.tz)],
  ['status', '', R, 'OK or the reason why there is no travel time', x => x.o.status], ['late', '', R, '1 = taken after its scheduled time (retry or waiting round)', x => (x.o.late ? 1 : 0)],
  ['duration_s', 's', M, 'routes[0].duration', x => (x.o.dur == null ? '' : r(x.o.dur, 3))], ['duration_typical_s', 's', M, 'routes[0].duration_typical', x => (x.o.typ == null ? '' : r(x.o.typ, 3))], ['distance_m', 'm', M, 'routes[0].distance', x => (x.o.dist == null ? '' : r(x.o.dist, 1))],
  ['snap_start_m', 'm', M, 'Distance from the start point to the road Mapbox used', x => r(x.o.snapS, 2)], ['snap_end_m', 'm', M, 'Distance from the end point to the road Mapbox used', x => r(x.o.snapE, 2)],
  ['congested_length_m', 'm', C, 'Length with moderate, heavy or severe congestion', x => (x.o.cong && x.o.cong.knownM > 0 ? r(x.o.cong.m.moderate + x.o.cong.m.heavy + x.o.cong.m.severe, 0) : '')], ['congestion_known_length_m', 'm', C, 'Length for which Mapbox gave a congestion level', x => (x.o.cong ? r(x.o.cong.knownM, 0) : '')],
  ['travel_time_min', 'min', M, 'duration ÷ 60', x => r(x.d.travelMin, 3)], ['typical_time_min', 'min', M, 'duration_typical ÷ 60', x => r(x.d.typicalMin, 3)], ['delay_min', 'min', C, 'travel time − typical time', x => r(x.d.delayMin, 3)], ['delay_pct', '%', C, '(travel time ÷ typical time − 1) × 100', x => r(x.d.delayPct, 2)],
  ['current_to_typical_ratio', '', C, 'travel time ÷ typical time', x => r(x.d.ratio, 4)], ['average_speed_kmh', 'km/h', C, '(distance ÷ 1000) ÷ (travel time ÷ 60)', x => r(x.d.speedKmh, 2)], ['reference_length_m', 'm', D, 'Your network length of the subpath', x => (x.def.refLengthM == null ? '' : x.def.refLengthM)],
  ['distance_deviation_pct', '%', C, '(distance − reference length) ÷ reference length × 100', x => r(x.d.deviationPct, 2)], ['distance_check', '', C, 'Within 5 %, 5 to 10 % (review), above 10 % (mismatch) or no reference length', x => x.d.check], ['route_line', '', R, 'Name of the stored route line (traveltimes/geoms.jsonl)', x => x.o.geom || ''], ['definition', '', R, 'Subpath definition the reading was collected with (traveltimes/defs.json)', x => x.o.def],
];
// In parts (csv.js csvParts), because months of readings make a large table.
function readingsCsv(pid, defs, rows, tz) {
  return csvParts(READINGS.map(c => c[0]), (function* () { for (const o of rows) { const def = defs[o.def] || {}, x = { pid, o, def, tz, d: TT.derive(o, def.refLengthM) }; yield READINGS.map(c => c[4](x)); } })());
}
// ---------- one row per subpath ----------
const SUMMARY = [
  ['route', '', D, 'Route', i => i.route], ['subpath_id', '', D, 'Permanent Argus ID', i => i.id], ['subpath_ref', '', D, 'Your ID', i => i.ref], ['name', '', D, 'Name', i => i.name], ['from', '', D, 'Start', i => i.from], ['to', '', D, 'End', i => i.to], ['reference_length_m', 'm', D, 'Your network length', i => r(i.refLengthM, 1)],
  ['readings', '', R, 'Valid readings', i => i.n], ['failed', '', R, 'Requests without a travel time', i => i.failed], ['missed', '', R, 'Scheduled readings that were not taken', i => i.missed], ['coverage_pct', '%', C, 'valid ÷ expected readings × 100', i => pct(i.coverage)],
  ['mean_travel_time_min', 'min', C, 'Mean of the travel times', i => r(i.travel, 3)], ['median_travel_time_min', 'min', C, 'Middle travel time', i => r(i.median, 3)], ['min_travel_time_min', 'min', M, 'Shortest travel time', i => r(i.min, 3)], ['max_travel_time_min', 'min', M, 'Longest travel time', i => r(i.max, 3)], ['p95_travel_time_min', 'min', C, '95th percentile (only with enough readings)', i => r(i.p95, 3)],
  ['mean_typical_time_min', 'min', C, 'Mean of the typical times', i => r(i.typical, 3)], ['mean_delay_min', 'min', C, 'Mean of the delays', i => r(i.delay, 3)], ['delay_pct', '%', C, 'total delay ÷ total typical time × 100', i => r(i.delayPct, 2)], ['mean_speed_kmh', 'km/h', C, 'Mean of the speeds of the readings', i => r(i.speed, 2)], ['distance_over_time_speed_kmh', 'km/h', C, 'total distance ÷ total time', i => r(i.flowSpeed, 2)],
  ['mean_distance_m', 'm', C, 'Mean of the route lengths', i => r(i.distM, 1)], ['mean_distance_deviation_pct', '%', C, 'Mean difference from your reference length', i => r(i.deviation, 2)], ['slower_readings_pct', '%', C, 'Readings slower than typical by at least the chosen threshold', i => pct(i.slowShare)], ['often_slower', '', C, '1 when that share reaches the chosen limit and there are enough readings', i => (i.enough ? (i.consistent ? 1 : 0) : '')], ['congested_length_pct', '%', C, 'Length with moderate, heavy or severe congestion ÷ length with a known level', i => pct(i.congShare)],
  ['buffer_index_pct', '%', C, '(95th percentile − mean) ÷ mean × 100', i => pct(i.buffer)], ['low_traffic_time_min', 'min', E, 'Median travel time in the low-traffic hours, used in place of the free-flow time that Mapbox does not provide', i => r(i.refTime, 3)], ['low_traffic_readings', '', R, 'Readings behind it', i => i.refN], ['travel_time_index', '', E, 'mean travel time ÷ low-traffic time', i => r(i.tti, 3)], ['planning_time_index', '', E, '95th percentile ÷ low-traffic time', i => r(i.pti, 3)], ['routes_seen', '', R, 'Different route lines returned by Mapbox', i => i.routesSeen], ['main_route_pct', '%', C, 'Readings on the most frequent route line', i => pct(i.mainRouteShare)],
];
const summaryCsv = (a, links) => toCsv(SUMMARY.map(c => c[0]).concat(links ? ['argus_link_ids'] : []), a.items.map(i => Object.assign(Object.fromEntries(SUMMARY.map(c => [c[0], c[4](i)])), links ? { argus_link_ids: (links[i.geom] || []).map(x => x[0]).join(' ') } : {})));
const hoursCsv = a => toCsv(['time_of_day', 'readings', 'mean_travel_time_min', 'mean_typical_time_min', 'mean_delay_min', 'delay_pct', 'mean_speed_kmh'], a.hours.map(h => ({ time_of_day: h.label, readings: h.n, mean_travel_time_min: r(h.travel, 3), mean_typical_time_min: r(h.typical, 3), mean_delay_min: r(h.delay, 3), delay_pct: r(h.delayPct, 2), mean_speed_kmh: r(h.speed, 2) })));
function routesGeojson(a, geoms, meta, links) {
  return JSON.stringify({ type: 'FeatureCollection', argus: meta, features: a.items.filter(i => i.geom && geoms.has(i.geom)).map(i => ({ type: 'Feature', id: i.id, geometry: { type: 'LineString', coordinates: geoms.get(i.geom) }, properties: Object.assign(Object.fromEntries(SUMMARY.map(c => [c[0], c[4](i)])), { geometry_source: 'Mapbox Directions, most frequent route line', argus_link_ids: links ? (links[i.geom] || []).map(x => x[0]) : undefined }) })) });
}
const columnsCsv = () => toCsv(['file', 'column', 'unit', 'kind', 'meaning'], [['readings.csv', READINGS], ['subpaths.csv', SUMMARY]].flatMap(([file, cols]) => cols.map(c => ({ file, column: c[0], unit: c[1], kind: c[2], meaning: c[3] }))));
// ---------- files as written by the collector script ----------
const collectorCsv = (defs, rows) => csvParts(TT.LINKTT_COLUMNS, (function* () { for (const o of rows) yield* ST.linkttRows(defs, [o]); })(), { bom: false });
// [name, parts] one after the other: the table of all rounds, then the CSV and the GeoJSON of each round.
function* collectorFiles(defs, rows, geoms) {
  const by = new Map();
  for (const o of rows) { if (!by.has(o.slot)) by.set(o.slot, []); by.get(o.slot).push(o); }
  yield ['LinkTT_combined.csv', collectorCsv(defs, rows)];
  for (const [slot, l] of [...by].sort((x, y) => x[0] - y[0])) { const n = ST.linkttName(slot); yield [n + '.csv', collectorCsv(defs, l)]; const g = ST.linkttGeojson(defs, l, geoms); if (g.features.length) yield [n + '.geojson', [JSON.stringify(g)]]; }
}
module.exports = { READINGS, SUMMARY, local, readingsCsv, summaryCsv, hoursCsv, routesGeojson, columnsCsv, collectorCsv, collectorFiles };
