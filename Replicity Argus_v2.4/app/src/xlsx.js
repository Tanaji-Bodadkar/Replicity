'use strict';
// Small, dependency-free XLSX (Office Open XML SpreadsheetML, ECMA-376) writer for Argus reports:
// shared strings, styles, column widths, frozen panes, auto-filters, conditional formatting
// (cell rules, colour scales, data bars) and native bar / column / line charts with cached values,
// so charts render in Excel, LibreOffice and other viewers without recalculation. Element order follows
// the ECMA-376 schema sequences, which Excel enforces.
const { ZipWriter } = require('./zip');

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_R = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL = {
  doc: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
  core: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  app: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  sheet: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet',
  styles: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles',
  sst: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings',
  theme: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme',
  drawing: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing',
  chart: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart',
};
const CT = {
  wb: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
  ws: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
  styles: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml',
  sst: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml',
  theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
  drawing: 'application/vnd.openxmlformats-officedocument.drawing+xml',
  chart: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
  core: 'application/vnd.openxmlformats-package.core-properties+xml',
  app: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
};
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// XML 1.0 forbids most control characters; strip them and escape markup.
function esc(s) {
  return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
}
function colName(c) { let s = ''; for (let n = c; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }
function cellRef(r, c) { return colName(c) + r; }
function rangeRef(r1, c1, r2, c2) { return `${cellRef(r1, c1)}:${cellRef(r2, c2)}`; }
function quoteSheet(name) { return `'${String(name).replace(/'/g, "''")}'`; }
function absRange(sheet, r1, c1, r2, c2) {
  const a = `$${colName(c1)}$${r1}`;
  return `${quoteSheet(sheet)}!${a}${r2 != null ? `:$${colName(c2)}$${r2}` : ''}`;
}
// Excel 1900 date system serial for wall-clock components (no time zone).
function excelSerial(y, mo, d, h = 0, mi = 0, s = 0) { return (Date.UTC(y, mo - 1, d, h, mi, s) - Date.UTC(1899, 11, 30)) / 86400000; }
function argb(hex) { const h = String(hex).replace('#', '').toUpperCase(); return h.length === 8 ? h : 'FF' + h; }
function safeSheetName(name, taken) {
  let n = String(name).replace(/[\\/?*[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet';
  let k = 2, base = n;
  while (taken.has(n.toLowerCase())) { const suf = ` (${k++})`; n = base.slice(0, 31 - suf.length) + suf; }
  taken.add(n.toLowerCase());
  return n;
}

const BUILTIN_FMT = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10 };

class Styles {
  constructor() {
    this.fonts = ['<font><sz val="11"/><color rgb="FF13202D"/><name val="Calibri"/><family val="2"/></font>'];
    this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    this.numFmts = [];
    this.xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
    this.dxfs = [];
    this.idx = new Map();
  }
  _intern(list, key, xml) {
    const k = key + '|' + xml;
    if (this.idx.has(k)) return this.idx.get(k);
    list.push(xml);
    this.idx.set(k, list.length - 1);
    return list.length - 1;
  }
  font(f = {}) {
    if (!f || !Object.keys(f).length) return 0;
    const xml = `<font>${f.bold ? '<b/>' : ''}${f.italic ? '<i/>' : ''}${f.underline ? '<u/>' : ''}<sz val="${f.size || 11}"/><color rgb="${argb(f.color || '13202D')}"/><name val="${esc(f.name || 'Calibri')}"/><family val="2"/></font>`;
    return this._intern(this.fonts, 'font', xml);
  }
  fill(color) {
    if (!color) return 0;
    return this._intern(this.fills, 'fill', `<fill><patternFill patternType="solid"><fgColor rgb="${argb(color)}"/><bgColor indexed="64"/></patternFill></fill>`);
  }
  border(b) {
    if (!b) return 0;
    const side = (name, spec) => spec ? `<${name} style="${spec.style || 'thin'}"><color rgb="${argb(spec.color || 'D9DEE5')}"/></${name}>` : `<${name}/>`;
    const all = typeof b === 'string' ? { style: b } : b;
    const spec = all.left || all.right || all.top || all.bottom ? all : { left: all, right: all, top: all, bottom: all };
    return this._intern(this.borders, 'border', `<border>${side('left', spec.left)}${side('right', spec.right)}${side('top', spec.top)}${side('bottom', spec.bottom)}<diagonal/></border>`);
  }
  numFmt(code) {
    if (code == null || code === 'General') return 0;
    if (code in BUILTIN_FMT) return BUILTIN_FMT[code];
    const found = this.numFmts.find(n => n.code === code);
    if (found) return found.id;
    const id = 164 + this.numFmts.length;
    this.numFmts.push({ id, code });
    return id;
  }
  // spec: { font: {...}, fill: 'RRGGBB', border: 'thin' | {...}, numFmt: '0.00', align: { h, v, wrap, indent } }
  xf(spec = {}) {
    const fontId = this.font(spec.font), fillId = this.fill(spec.fill), borderId = this.border(spec.border), numFmtId = this.numFmt(spec.numFmt);
    const al = spec.align;
    const alXml = al ? `<alignment${al.h ? ` horizontal="${al.h}"` : ''}${al.v ? ` vertical="${al.v}"` : ''}${al.wrap ? ' wrapText="1"' : ''}${al.indent ? ` indent="${al.indent}"` : ''}/>` : '';
    const attrs = `numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"` +
      `${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${al ? ' applyAlignment="1"' : ''}`;
    const id = this._intern(this.xfs, 'xf', alXml ? `<xf ${attrs}>${alXml}</xf>` : `<xf ${attrs}/>`);
    if (!this.fmtOfXf) this.fmtOfXf = new Map();
    this.fmtOfXf.set(id, spec.numFmt || 'General');
    return id;
  }
  // Approximate displayed text of a number under a format code (used only to size columns).
  display(v, xf) {
    const code = (this.fmtOfXf && this.fmtOfXf.get(xf)) || 'General';
    if (/[ymdh]/i.test(code) && !/[#0]/.test(code.replace(/\[[^\]]*\]/g, ''))) return code.replace(/\[[^\]]*\]|"/g, '');
    const dec = (code.match(/\.(0+)/) || [null, ''])[1].length;
    let s = /%/.test(code) ? (v * 100).toFixed(dec) + '%' : code === 'General' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(6))) : v.toFixed(dec);
    if (/#,##/.test(code)) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return s;
  }
  // Differential format for conditional formatting. Note: solid dxf fills use bgColor.
  dxf(spec = {}) {
    const f = spec.font ? `<font>${spec.font.bold ? '<b/>' : ''}${spec.font.color ? `<color rgb="${argb(spec.font.color)}"/>` : ''}</font>` : '';
    const fill = spec.fill ? `<fill><patternFill patternType="solid"><bgColor rgb="${argb(spec.fill)}"/></patternFill></fill>` : '';
    return this._intern(this.dxfs, 'dxf', `<dxf>${f}${fill}</dxf>`);
  }
  toXml() {
    const nf = this.numFmts.length ? `<numFmts count="${this.numFmts.length}">${this.numFmts.map(n => `<numFmt numFmtId="${n.id}" formatCode="${esc(n.code)}"/>`).join('')}</numFmts>` : '';
    return XML_HEAD + `<styleSheet xmlns="${NS_MAIN}">${nf}` +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` +
      '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>';
  }
}

class Sheet {
  constructor(wb, name, opts = {}) {
    this.wb = wb; this.name = name; this.opts = opts;
    this.rows = new Map(); this.widths = new Map(); this.heights = new Map();
    this.merges = []; this.cfs = []; this.charts = []; this.frozen = null; this.filter = null;
    this.maxR = 0; this.maxC = 0;
  }
  // Sets one cell (1-based). value: string | number | boolean | null; style: xf index from wb.style().
  set(r, c, value, style = 0) {
    if (value === undefined) return this;
    if (typeof value === 'number' && !Number.isFinite(value)) value = null;
    let row = this.rows.get(r);
    if (!row) this.rows.set(r, row = new Map());
    row.set(c, { v: value, s: style });
    if (r > this.maxR) this.maxR = r;
    if (c > this.maxC) this.maxC = c;
    return this;
  }
  // Writes an array of values from column `startCol`; styles may be one index or an array.
  row(r, values, styles = 0, startCol = 1) {
    values.forEach((v, i) => this.set(r, startCol + i, v, Array.isArray(styles) ? (styles[i] || 0) : styles));
    return this;
  }
  width(c, w) { this.widths.set(c, w); return this; }
  height(r, h) { this.heights.set(r, h); return this; }
  merge(r1, c1, r2, c2) { this.merges.push(rangeRef(r1, c1, r2, c2)); return this; }
  freeze(row, col = 1) { this.frozen = { row, col }; return this; } // first scrolling cell
  autoFilter(r1, c1, r2, c2) { this.filter = { r1, c1, r2: Math.max(r1, r2), c2 }; return this; }
  // rule: { type: 'cellIs', operator, formula, dxf } | { type: 'containsText', text, dxf }
  //     | { type: 'colorScale', colors: [min, (mid,) max] } | { type: 'dataBar', color } | { type: 'expression', formula, dxf }
  conditional(r1, c1, r2, c2, rule) { if (r2 >= r1) this.cfs.push({ ref: rangeRef(r1, c1, r2, c2), r1, c1, rule }); return this; }
  chart(spec) { this.charts.push(spec); return this; }

  // Column widths from content (characters), clamped.
  autoFit(opts = {}) {
    const min = opts.min || 8, max = opts.max || 60, skip = opts.skipRows || new Set();
    const len = new Map();
    for (const [r, row] of this.rows) {
      if (skip.has(r)) continue;
      for (const [c, cell] of row) {
        if (cell.v == null) continue;
        const s = typeof cell.v === 'number' ? this.wb.styles.display(cell.v, cell.s) : String(cell.v);
        const w = Math.max(...s.split('\n').map(x => x.length)) * (opts.boldRows && opts.boldRows.has(r) ? 1.12 : 1);
        if (w > (len.get(c) || 0)) len.set(c, w);
      }
    }
    for (const [c, w] of len) if (!this.widths.has(c)) this.widths.set(c, Math.min(max, Math.max(min, Math.ceil(w * 1.08 + 2.5))));
    return this;
  }

  toXml(sheetIdx, hasDrawing) {
    const wb = this.wb;
    const dim = this.maxR ? `A1:${cellRef(this.maxR, Math.max(1, this.maxC))}` : 'A1';
    let pane = '';
    if (this.frozen && (this.frozen.row > 1 || this.frozen.col > 1)) {
      const ys = this.frozen.row - 1, xs = this.frozen.col - 1, tl = cellRef(this.frozen.row, this.frozen.col);
      const ap = ys && xs ? 'bottomRight' : ys ? 'bottomLeft' : 'topRight';
      pane = `<pane${xs ? ` xSplit="${xs}"` : ''}${ys ? ` ySplit="${ys}"` : ''} topLeftCell="${tl}" activePane="${ap}" state="frozen"/><selection pane="${ap}" activeCell="${tl}" sqref="${tl}"/>`;
    }
    const tab = this.opts.tabColor ? `<sheetPr><tabColor rgb="${argb(this.opts.tabColor)}"/></sheetPr>` : '';
    const views = `<sheetViews><sheetView workbookViewId="0"${sheetIdx === 0 ? ' tabSelected="1"' : ''}${this.opts.gridLines === false ? ' showGridLines="0"' : ''}>${pane}</sheetView></sheetViews>`;
    const cols = this.widths.size ? `<cols>${[...this.widths.entries()].sort((a, b) => a[0] - b[0]).map(([c, w]) => `<col min="${c}" max="${c}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const rowsXml = [];
    for (const r of [...this.rows.keys()].sort((a, b) => a - b)) {
      const row = this.rows.get(r);
      const cells = [];
      for (const c of [...row.keys()].sort((a, b) => a - b)) {
        const { v, s } = row.get(c);
        const ref = cellRef(r, c), sa = s ? ` s="${s}"` : '';
        if (v == null || v === '') { if (s) cells.push(`<c r="${ref}"${sa}/>`); continue; }
        if (typeof v === 'number') cells.push(`<c r="${ref}"${sa}><v>${v}</v></c>`);
        else if (typeof v === 'boolean') cells.push(`<c r="${ref}"${sa} t="b"><v>${v ? 1 : 0}</v></c>`);
        else cells.push(`<c r="${ref}"${sa} t="s"><v>${wb._sst(String(v))}</v></c>`);
      }
      const h = this.heights.get(r);
      rowsXml.push(`<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells.join('')}</row>`);
    }
    const af = this.filter ? `<autoFilter ref="${rangeRef(this.filter.r1, this.filter.c1, this.filter.r2, this.filter.c2)}"/>` : '';
    const mc = this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
    let prio = 1;
    const cf = this.cfs.map(({ ref, r1, c1, rule }) => {
      const p = prio++;
      let x;
      if (rule.type === 'cellIs') x = `<cfRule type="cellIs" dxfId="${rule.dxf}" priority="${p}" operator="${rule.operator || 'equal'}"><formula>${esc(rule.formula)}</formula>${rule.formula2 != null ? `<formula>${esc(rule.formula2)}</formula>` : ''}</cfRule>`;
      else if (rule.type === 'containsText') x = `<cfRule type="containsText" dxfId="${rule.dxf}" priority="${p}" operator="containsText" text="${esc(rule.text)}"><formula>${esc(`NOT(ISERROR(SEARCH("${rule.text.replace(/"/g, '""')}",${cellRef(r1, c1)})))`)}</formula></cfRule>`;
      else if (rule.type === 'expression') x = `<cfRule type="expression" dxfId="${rule.dxf}" priority="${p}"><formula>${esc(rule.formula)}</formula></cfRule>`;
      else if (rule.type === 'colorScale') {
        const cs = rule.colors;
        const cfvo = cs.length === 3 ? '<cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/>' : '<cfvo type="min"/><cfvo type="max"/>';
        x = `<cfRule type="colorScale" priority="${p}"><colorScale>${cfvo}${cs.map(c => `<color rgb="${argb(c)}"/>`).join('')}</colorScale></cfRule>`;
      } else if (rule.type === 'dataBar') x = `<cfRule type="dataBar" priority="${p}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${argb(rule.color || '638EC6')}"/></dataBar></cfRule>`;
      else return '';
      return `<conditionalFormatting sqref="${ref}">${x}</conditionalFormatting>`;
    }).join('');
    const margins = '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>';
    const pageSetup = this.opts.landscape ? '<pageSetup orientation="landscape" paperSize="9"/>' : '';
    const drawing = hasDrawing ? '<drawing r:id="rId1"/>' : '';
    return XML_HEAD + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_R}">${tab}<dimension ref="${dim}"/>${views}<sheetFormatPr defaultRowHeight="15"/>${cols}` +
      `<sheetData>${rowsXml.join('')}</sheetData>${af}${mc}${cf}${margins}${pageSetup}${drawing}</worksheet>`;
  }
}

// ---------- charts (DrawingML) ----------
function strCache(values) {
  return `<c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v == null ? '' : v)}</c:v></c:pt>`).join('')}</c:strCache>`;
}
function numCache(values, fmt) {
  const pts = values.map((v, i) => (v == null || !Number.isFinite(v) ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`)).join('');
  return `<c:numCache><c:formatCode>${esc(fmt || 'General')}</c:formatCode><c:ptCount val="${values.length}"/>${pts}</c:numCache>`;
}
function richText(text, size, bold, rot) {
  return `<c:tx><c:rich><a:bodyPr${rot ? ` rot="${rot}" vert="horz"` : ''}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size}" b="${bold ? 1 : 0}"/></a:pPr>` +
    `<a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="13202D"/></a:solidFill></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx>`;
}
const LINE = (w, color) => `<a:ln w="${w}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:ln>`;
const PALETTE = ['257DE0', 'F47230', '00B894', 'F2A600', '8C1C1C', '7B5EA7'];

// spec: { type: 'bar' (horizontal) | 'column' | 'line', title, sheet, categories: { r1, c1, r2, values },
//         series: [{ name, values: { r1, c1, r2, data }, color }], xTitle, yTitle, numFmt, anchor: { col, row, cols, rows } }
function chartXml(spec) {
  const AX1 = 50010, AX2 = 50020;
  const cat = spec.categories;
  const isLine = spec.type === 'line';
  const many = cat.values.length > 40;
  const ser = spec.series.map((s, i) => {
    const color = (s.color || PALETTE[i % PALETTE.length]).replace('#', '');
    const tx = s.nameRef ? `<c:tx><c:strRef><c:f>${absRange(spec.sheet, s.nameRef.r, s.nameRef.c)}</c:f>${strCache([s.name])}</c:strRef></c:tx>` : `<c:tx><c:v>${esc(s.name)}</c:v></c:tx>`;
    const catXml = `<c:cat><c:strRef><c:f>${absRange(spec.sheet, cat.r1, cat.c1, cat.r2, cat.c1)}</c:f>${strCache(cat.values)}</c:strRef></c:cat>`;
    const valXml = `<c:val><c:numRef><c:f>${absRange(spec.sheet, s.values.r1, s.values.c1, s.values.r2, s.values.c1)}</c:f>${numCache(s.values.data, spec.numFmt)}</c:numRef></c:val>`;
    if (isLine) {
      const marker = many ? '<c:marker><c:symbol val="none"/></c:marker>' : `<c:marker><c:symbol val="circle"/><c:size val="4"/><c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>`;
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}<c:spPr><a:ln w="22225" cap="rnd"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:round/></a:ln></c:spPr>${marker}${catXml}${valXml}<c:smooth val="0"/></c:ser>`;
    }
    return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/>${tx}<c:spPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${catXml}${valXml}</c:ser>`;
  }).join('');
  const horizontal = spec.type === 'bar';
  const plot = isLine
    ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/><c:axId val="${AX1}"/><c:axId val="${AX2}"/></c:lineChart>`
    : `<c:barChart><c:barDir val="${horizontal ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="${spec.series.length > 1 ? 80 : 55}"/><c:axId val="${AX1}"/><c:axId val="${AX2}"/></c:barChart>`;
  const axisTitle = (t, rot) => t ? `<c:title>${richText(t, 900, false, rot)}<c:overlay val="0"/></c:title>` : '';
  const skip = many ? `<c:tickLblSkip val="${Math.ceil(cat.values.length / 16)}"/><c:tickMarkSkip val="${Math.ceil(cat.values.length / 16)}"/>` : '';
  const txPr = (rot) => `<c:txPr><a:bodyPr${rot != null ? ` rot="${rot}" vert="horz"` : ''}/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="800"/></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  // A horizontal bar chart lists categories top-down (reversed axis); the value axis then crosses at the maximum category.
  const catAx = `<c:catAx><c:axId val="${AX1}"/><c:scaling><c:orientation val="${horizontal ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/>` +
    `<c:axPos val="${horizontal ? 'l' : 'b'}"/>${axisTitle(spec.xTitle, horizontal ? '-5400000' : null)}<c:numFmt formatCode="General" sourceLinked="0"/>` +
    `<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr>${LINE(6350, 'C2C2C2')}</c:spPr>${txPr(!horizontal && cat.values.length > 8 ? '-2700000' : null)}` +
    `<c:crossAx val="${AX2}"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${skip}<c:noMultiLvlLbl val="0"/></c:catAx>`;
  const valAx = `<c:valAx><c:axId val="${AX2}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/>` +
    `<c:axPos val="${horizontal ? 'b' : 'l'}"/><c:majorGridlines><c:spPr>${LINE(6350, 'E7E7E7')}</c:spPr></c:majorGridlines>${axisTitle(spec.yTitle, horizontal ? null : '-5400000')}` +
    `<c:numFmt formatCode="${esc(spec.numFmt || 'General')}" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>` +
    `<c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txPr(null)}<c:crossAx val="${AX1}"/><c:crosses val="${horizontal ? 'max' : 'autoZero'}"/><c:crossBetween val="between"/></c:valAx>`;
  const legend = spec.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : '';
  return XML_HEAD + '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + NS_R + '">' +
    '<c:roundedCorners val="0"/><c:chart>' +
    (spec.title ? `<c:title>${richText(spec.title, 1100, true)}<c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>` : '<c:autoTitleDeleted val="1"/>') +
    `<c:plotArea><c:layout/>${plot}${catAx}${valAx}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>` +
    `<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>${LINE(9525, 'D9DEE5')}</c:spPr>` +
    '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="566779"/></a:solidFill><a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>' +
    '</c:chartSpace>';
}
function drawingXml(anchors) {
  const parts = anchors.map((a, i) =>
    '<xdr:twoCellAnchor editAs="oneCell">' +
    `<xdr:from><xdr:col>${a.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${a.col + a.cols}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${a.row + a.rows}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Chart ${i + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>` +
    '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">' +
    `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${NS_R}" r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`).join('');
  return XML_HEAD + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' + parts + '</xdr:wsDr>';
}
function rels(list) {
  return XML_HEAD + `<Relationships xmlns="${NS_PKG_R}">${list.map((r, i) => `<Relationship Id="${r.id || 'rId' + (i + 1)}" Type="${r.type}" Target="${esc(r.target)}"/>`).join('')}</Relationships>`;
}
const THEME = XML_HEAD + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme"><a:themeElements>' +
  '<a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
  '<a:dk2><a:srgbClr val="12263A"/></a:dk2><a:lt2><a:srgbClr val="F3F5F8"/></a:lt2><a:accent1><a:srgbClr val="257DE0"/></a:accent1><a:accent2><a:srgbClr val="F47230"/></a:accent2>' +
  '<a:accent3><a:srgbClr val="00B894"/></a:accent3><a:accent4><a:srgbClr val="F2A600"/></a:accent4><a:accent5><a:srgbClr val="8C1C1C"/></a:accent5><a:accent6><a:srgbClr val="7B5EA7"/></a:accent6>' +
  '<a:hlink><a:srgbClr val="1B5FB0"/></a:hlink><a:folHlink><a:srgbClr val="7B5EA7"/></a:folHlink></a:clrScheme>' +
  '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
  '<a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
  '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
  '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
  '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>' +
  '</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';

class Workbook {
  constructor(props = {}) {
    this.props = props; this.sheets = []; this.styles = new Styles();
    this.sst = new Map(); this.sstList = []; this.sstCount = 0; this.names = new Set();
  }
  style(spec) { return this.styles.xf(spec); }
  dxf(spec) { return this.styles.dxf(spec); }
  addSheet(name, opts) { const s = new Sheet(this, safeSheetName(name, this.names), opts); this.sheets.push(s); return s; }
  _sst(s) {
    this.sstCount++;
    if (s.length > 32767) s = s.slice(0, 32764) + '…';
    let i = this.sst.get(s);
    if (i == null) { i = this.sstList.length; this.sst.set(s, i); this.sstList.push(s); }
    return i;
  }
  toBuffer() {
    const z = new ZipWriter(null);
    const sheetXml = [];
    let chartNo = 0, drawingNo = 0;
    const drawings = [], charts = [];
    this.sheets.forEach((s, i) => {
      const has = s.charts.length > 0;
      sheetXml.push(s.toXml(i, has)); // builds the shared-string table as a side effect
      if (has) {
        drawingNo++;
        const ids = s.charts.map(c => { chartNo++; charts.push({ no: chartNo, xml: chartXml(Object.assign({ sheet: s.name }, c)) }); return chartNo; });
        drawings.push({ no: drawingNo, sheet: i + 1, charts: ids, xml: drawingXml(s.charts.map(c => c.anchor)) });
        s._drawingNo = drawingNo;
      }
    });
    const now = (this.props.created || new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const overrides = [
      ['/xl/workbook.xml', CT.wb], ['/xl/styles.xml', CT.styles], ['/xl/sharedStrings.xml', CT.sst], ['/xl/theme/theme1.xml', CT.theme],
      ['/docProps/core.xml', CT.core], ['/docProps/app.xml', CT.app],
      ...this.sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, CT.ws]),
      ...drawings.map(d => [`/xl/drawings/drawing${d.no}.xml`, CT.drawing]),
      ...charts.map(c => [`/xl/charts/chart${c.no}.xml`, CT.chart]),
    ];
    z.add('[Content_Types].xml', XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      overrides.map(([p, t]) => `<Override PartName="${p}" ContentType="${t}"/>`).join('') + '</Types>');
    z.add('_rels/.rels', rels([{ type: REL.doc, target: 'xl/workbook.xml' }, { type: REL.core, target: 'docProps/core.xml' }, { type: REL.app, target: 'docProps/app.xml' }]));
    z.add('docProps/core.xml', XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(this.props.title || '')}</dc:title><dc:subject>${esc(this.props.subject || '')}</dc:subject><dc:creator>${esc(this.props.creator || 'Replicity Argus')}</dc:creator>` +
      `<cp:keywords>${esc(this.props.keywords || '')}</cp:keywords><dc:description>${esc(this.props.description || '')}</dc:description>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
    z.add('docProps/app.xml', XML_HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      `<Application>${esc(this.props.application || 'Replicity Argus')}</Application><DocSecurity>0</DocSecurity><ScaleCrop>false</ScaleCrop>` +
      `<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>${this.sheets.length}</vt:i4></vt:variant></vt:vector></HeadingPairs>` +
      `<TitlesOfParts><vt:vector size="${this.sheets.length}" baseType="lpstr">${this.sheets.map(s => `<vt:lpstr>${esc(s.name)}</vt:lpstr>`).join('')}</vt:vector></TitlesOfParts>` +
      `<Company>${esc(this.props.company || '')}</Company><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0300</AppVersion></Properties>`);
    const definedNames = this.sheets.map((s, i) => s.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${esc(absRange(s.name, s.filter.r1, s.filter.c1, s.filter.r2, s.filter.c2))}</definedName>` : '').join('');
    z.add('xl/workbook.xml', XML_HEAD + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_R}"><workbookPr defaultThemeVersion="164011"/>` +
      '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="15000" activeTab="0"/></bookViews>' +
      `<sheets>${this.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
      (definedNames ? `<definedNames>${definedNames}</definedNames>` : '') + '<calcPr calcId="191029"/></workbook>');
    const n = this.sheets.length;
    z.add('xl/_rels/workbook.xml.rels', rels([
      ...this.sheets.map((_, i) => ({ type: REL.sheet, target: `worksheets/sheet${i + 1}.xml` })),
      { id: `rId${n + 1}`, type: REL.styles, target: 'styles.xml' }, { id: `rId${n + 2}`, type: REL.sst, target: 'sharedStrings.xml' }, { id: `rId${n + 3}`, type: REL.theme, target: 'theme/theme1.xml' },
    ]));
    this.sheets.forEach((s, i) => {
      z.add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml[i]);
      if (s._drawingNo) z.add(`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, rels([{ type: REL.drawing, target: `../drawings/drawing${s._drawingNo}.xml` }]));
    });
    for (const d of drawings) {
      z.add(`xl/drawings/drawing${d.no}.xml`, d.xml);
      z.add(`xl/drawings/_rels/drawing${d.no}.xml.rels`, rels(d.charts.map(no => ({ type: REL.chart, target: `../charts/chart${no}.xml` }))));
    }
    for (const c of charts) z.add(`xl/charts/chart${c.no}.xml`, c.xml);
    z.add('xl/theme/theme1.xml', THEME);
    z.add('xl/styles.xml', this.styles.toXml());
    z.add('xl/sharedStrings.xml', XML_HEAD + `<sst xmlns="${NS_MAIN}" count="${this.sstCount}" uniqueCount="${this.sstList.length}">` +
      this.sstList.map(s => `<si><t${/^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : ''}>${esc(s)}</t></si>`).join('') + '</sst>');
    return z.toBuffer();
  }
}

module.exports = { Workbook, colName, cellRef, rangeRef, absRange, excelSerial, esc };
