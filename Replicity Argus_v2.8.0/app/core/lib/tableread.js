'use strict';
// Table reader for imports: Excel workbooks (.xlsx / .xlsm, Office Open XML) and delimited text (.csv, .tsv, .txt).
// No dependency: the workbook is unzipped with zip.js and its sheet XML read directly.
//   readTable(buffer, fileName) -> { format, sheets: [{ name, rows: [[cell, ...], ...], merged }] , warnings }
// Cells are strings or numbers (null when empty). Merged cells (for example a route name spanning the rows of both
// directions) are filled with the value of their top-left cell, and the number of filled cells is reported, so the
// caller can say so. Formulas are read as their cached result; a workbook saved without results has empty cells.
// Legacy .xls (BIFF) is not read: the user is asked to save as .xlsx or .csv.

const { readZip } = require('./zip');

const MAX_ROWS = 50000, MAX_COLS = 256;

function decodeXml(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === '#') { const c = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) ? String.fromCodePoint(c) : m; }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  });
}
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? decodeXml(m[1]) : null; };
// Text of an <si> / <is> element: plain <t> or rich-text runs <r><t>; phonetic hints (<rPh>) are left out.
function textOf(xml) {
  const body = String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) out += m[1] ? decodeXml(m[1]) : '';
  return out;
}
function colIndex(letters) { let n = 0; for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
function cellPos(ref) { const m = /^([A-Z]{1,3})(\d+)$/.exec(ref || ''); return m ? { c: colIndex(m[1]), r: +m[2] - 1 } : null; }

function readXlsx(buf) {
  let z;
  try { z = readZip(buf, { maxBytes: 256 * 1024 * 1024 }); } catch (e) { throw new Error('This file is not a readable Excel workbook (.xlsx): ' + e.message); }
  const get = n => { const b = z.get(n) || z.get(n.replace(/^\//, '')); return b ? b.toString('utf8') : null; };
  const wb = get('xl/workbook.xml');
  if (!wb) throw new Error('This file is not an Excel workbook (.xlsx): xl/workbook.xml is missing. Save it from Excel or LibreOffice as .xlsx or .csv.');
  const rels = new Map();
  for (const m of (get('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)) rels.set(attr(m[0], 'Id'), attr(m[0], 'Target'));
  const shared = [];
  const ss = get('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) shared.push(m[1] ? textOf(m[1]) : '');
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name') || `Sheet${sheets.length + 1}`;
    const state = attr(m[0], 'state');
    const rid = attr(m[0], 'r:id') || attr(m[0], 'id');
    let target = rels.get(rid);
    if (!target) continue;
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const xml = get(target);
    if (!xml) continue;
    const rows = [];
    let seq = -1, truncated = false;
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
      const rAttr = rm[1] || rm[3] || '';
      const rn = attr(' ' + rAttr, 'r');
      const ri = rn ? +rn - 1 : seq + 1;
      seq = ri;
      if (ri >= MAX_ROWS) { truncated = true; break; }
      if (!rm[2]) continue;
      let ci = -1;
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = ' ' + cm[1];
        const pos = cellPos(attr(tag, 'r'));
        const c = pos ? pos.c : ci + 1;
        ci = c;
        if (c >= MAX_COLS || cm[2] == null) continue;
        const t = attr(tag, 't');
        const inner = cm[2];
        const vm = inner.match(/<v>([\s\S]*?)<\/v>/);
        let v = null;
        if (t === 's') v = vm ? shared[+vm[1]] : null;
        else if (t === 'inlineStr') v = textOf((inner.match(/<is>([\s\S]*?)<\/is>/) || [])[1] || '');
        else if (t === 'str' || t === 'e') v = vm ? decodeXml(vm[1]) : null;
        else if (t === 'b') v = vm ? (vm[1] === '1' ? 'TRUE' : 'FALSE') : null;
        else if (vm) { const n = Number(vm[1]); v = Number.isFinite(n) ? n : decodeXml(vm[1]); }
        if (v === '' || v == null) continue;
        (rows[ri] || (rows[ri] = []))[c] = v;
      }
    }
    // Merged ranges take the top-left value.
    let merged = 0;
    for (const mm of xml.matchAll(/<mergeCell\b[^>]*ref="([A-Z]+\d+):([A-Z]+\d+)"/g)) {
      const a = cellPos(mm[1]), b = cellPos(mm[2]);
      if (!a || !b) continue;
      const v = rows[a.r] && rows[a.r][a.c];
      if (v == null) continue;
      for (let r = a.r; r <= Math.min(b.r, MAX_ROWS - 1); r++) for (let c = a.c; c <= Math.min(b.c, MAX_COLS - 1); c++) {
        if (r === a.r && c === a.c) continue;
        const row = rows[r] || (rows[r] = []);
        if (row[c] == null) { row[c] = v; merged++; }
      }
    }
    for (let i = 0; i < rows.length; i++) { const r = rows[i] || []; const out = new Array(r.length); for (let c = 0; c < r.length; c++) out[c] = r[c] == null ? null : r[c]; rows[i] = out; }
    sheets.push({ name, hidden: state === 'hidden' || state === 'veryHidden', rows, merged, truncated });
  }
  if (!sheets.length) throw new Error('The workbook has no readable worksheet.');
  return { format: 'XLSX', sheets };
}

// RFC 4180 text with the delimiter detected from the first lines (comma, semicolon, tab or pipe).
function parseDelimited(text, delim) {
  const t = String(text).replace(/^\uFEFF/, '');
  if (!delim) {
    const head = t.split(/\r?\n/).slice(0, 5).join('\n');
    const count = d => (head.match(new RegExp(d === '|' ? '\\|' : d === '\t' ? '\\t' : d, 'g')) || []).length;
    delim = [',', ';', '\t', '|'].map(d => [d, count(d)]).sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows = [];
  let row = [], cell = '', q = false, quoted = false;
  const push = () => { const s = quoted ? cell : cell.trim(); row.push(s === '' ? null : s); cell = ''; quoted = false; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell.trim() === '') { q = true; quoted = true; cell = ''; }
    else if (ch === delim) push();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      push(); rows.push(row); row = [];
      if (rows.length >= MAX_ROWS) break;
    } else cell += ch;
  }
  if (cell !== '' || row.length) { push(); rows.push(row); }
  // Numbers stay text here; the caller converts the columns it needs (a leading zero in an ID must survive).
  return { delim, rows: rows.filter(r => r.some(c => c != null)) };
}

function readTable(buf, fileName = '') {
  const ext = (String(fileName).match(/\.([a-z0-9]+)$/i) || [])[1];
  const e = ext ? ext.toLowerCase() : '';
  const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  if (e === 'xls' || (buf.length > 8 && buf.readUInt32LE(0) === 0xE011CFD0)) throw new Error('Old Excel files (.xls) cannot be read. Open the file in Excel or LibreOffice and save it as .xlsx or .csv.');
  if (e === 'xlsx' || e === 'xlsm' || isZip) return readXlsx(buf);
  const text = buf.toString('utf8');
  if (/\u0000/.test(text.slice(0, 2000))) throw new Error('This file is not a text table. Use .xlsx, .csv or .tsv.');
  const r = parseDelimited(text, e === 'tsv' ? '\t' : null);
  const names = { ',': 'CSV', ';': 'CSV (semicolon)', '\t': 'TSV', '|': 'Text (pipe-delimited)' };
  return { format: names[r.delim] || 'CSV', sheets: [{ name: fileName.replace(/^.*[\\/]/, '') || 'Table', rows: r.rows, merged: 0 }] };
}

module.exports = { readTable, readXlsx, parseDelimited, decodeXml };
