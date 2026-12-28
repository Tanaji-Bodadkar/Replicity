'use strict';
// RFC 4180 CSV writer. UTF-8, CRLF line ends, optional byte-order mark (Excel on Windows needs it to read
// non-ASCII place names correctly; LibreOffice, QGIS and pandas with encoding="utf-8-sig" accept it).
// Text that a spreadsheet would run as a formula (starting with =, +, -, @, tab or CR; for example a
// crafted OSM name) gets a leading apostrophe, as OWASP's CSV-injection guidance recommends. Plain
// numbers such as -12.5 are left alone so numeric columns stay numeric.

function cell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  let s = String(v);
  if (!/^[=+\-@\s]|[",\r\n]|\s$/.test(s)) return s; // nothing to protect, like most values
  if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) s = "'" + s; // CSV/formula injection guard
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// The table as texts of up to 5,000 lines, one after the other: a large table is written to its file without being in
// memory as a whole. rows: any list or generator of objects or of lists of values.
function* csvParts(columns, rows, opts = {}) {
  const keys = columns.map(c => (typeof c === 'string' ? c : c.key));
  let lines = [(opts.bom === false ? '' : '\ufeff') + keys.map(cell).join(',')];
  for (const r of rows) {
    if (lines.length === 5000) { yield lines.join('\r\n') + '\r\n'; lines = []; }
    lines.push(Array.isArray(r) ? r.map(cell).join(',') : keys.map(k => cell(r[k])).join(','));
  }
  yield lines.join('\r\n') + '\r\n';
}
const toCsv = (columns, rows, opts) => [...csvParts(columns, rows, opts)].join('');
module.exports = { toCsv, csvParts, cell };
