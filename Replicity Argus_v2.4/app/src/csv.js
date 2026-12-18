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
  if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(s)) s = "'" + s; // CSV/formula injection guard
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCsv(columns, rows, opts = {}) {
  const head = columns.map(c => cell(typeof c === 'string' ? c : c.key)).join(',');
  const keys = columns.map(c => (typeof c === 'string' ? c : c.key));
  const lines = [head];
  for (const r of rows) lines.push(Array.isArray(r) ? r.map(cell).join(',') : keys.map(k => cell(r[k])).join(','));
  return (opts.bom === false ? '' : '﻿') + lines.join('\r\n') + '\r\n';
}
module.exports = { toCsv, cell };
