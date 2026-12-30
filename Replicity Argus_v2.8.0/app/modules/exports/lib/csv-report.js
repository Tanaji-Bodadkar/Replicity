'use strict';
// CSV writer for the export dataset: one RFC 4180 file per table, same columns as the XLSX sheets.
const { toCsv } = require('../../../core/lib/csv');
const T = require('./tables');

const DATASETS = {
  corridors: 'Road corridors (Hotspots ranking)', hotspots: 'Congestion hotspots (recurring points)', junctions: 'Junctions',
  captures: 'Capture history', roadSegments: 'Road network segments (OSM ways)', recurring: 'Recurring congested stretches',
  hourly: 'Hourly distribution', daily: 'Daily distribution', peaks: 'Peak periods', context: 'Spatial context and land use', vertices: 'Study-area coordinates',
  stretches: 'Congested stretches by snapshot (temporal)',
  wards: 'Ward congestion (ward ranking)', wardHourly: 'Ward hourly profile', links: 'Links (link analysis)',
};
function fmtValue(v, col) {
  if (v == null) return null;
  if (col.fmt === '0.000000' && typeof v === 'number') return +v.toFixed(6);
  return v;
}
function tableCsv(d, key, opts = {}) {
  if (key === 'context') {
    const rows = T.contextRows(d);
    return toCsv(T.CONTEXT_COLS.map(c => c.csv), rows.map(r => T.CONTEXT_COLS.map(c => r[c.k])), opts);
  }
  const t = T.TABLES[key];
  if (!t) throw new Error('Unknown table ' + key);
  const rows = t.rows(d) || [];
  return toCsv(t.cols.map(c => c.csv), rows.map(r => t.cols.map(c => fmtValue(T.value(c, r, d.meta), c))), opts);
}
function fileName(key) { return (key === 'context' ? 'spatial_context' : T.TABLES[key].csv) + '.csv'; }

module.exports = { DATASETS, tableCsv, fileName };
