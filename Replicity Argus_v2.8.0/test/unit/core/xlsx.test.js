'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Workbook, colName, excelSerial, absRange } = require('../../../app/core/lib/xlsx');
const { readZip } = require('../../../app/core/lib/zip');
const { parseXml } = require('../../../app/core/lib/boundary-import');

test('column names, serial dates and references', () => {
  assert.deepEqual([1, 26, 27, 52, 703, 16384].map(colName), ['A', 'Z', 'AA', 'AZ', 'AAA', 'XFD']);
  assert.equal(excelSerial(1900, 3, 1), 61);
  assert.equal(excelSerial(2026, 12, 14, 18, 30), 46370 + 18.5 / 24);
  assert.equal(absRange("Bob's sheet", 1, 1, 5, 2), "'Bob''s sheet'!$A$1:$B$5");
});

function buildSample() {
  const wb = new Workbook({ title: 'Test', created: new Date('2026-12-16T10:00:00Z') });
  const head = wb.style({ font: { bold: true, color: 'FFFFFF' }, fill: '12263A', border: 'thin', align: { h: 'center', wrap: true } });
  const num = wb.style({ numFmt: '0.00' });
  const pct = wb.style({ numFmt: '0.0%' });
  const sev = wb.dxf({ font: { color: 'FFFFFF', bold: true }, fill: '8C1C1C' });
  const s = wb.addSheet('Road Segment Analysis', { tabColor: 'E8952B' });
  s.row(1, ['Corridor', 'Congestion (km·h)', 'Recurrence', 'Severity'], head);
  const names = ['Jalna Road', 'Paithan Road', 'Beed Bypass & Co <x>', ' Spaces '];
  names.forEach((n, i) => s.row(2 + i, [n, 10 - i * 2.5, 0.9 - i * 0.2, i ? 'Heavy' : 'Severe'], [0, num, pct, 0]));
  s.freeze(2, 2).autoFilter(1, 1, 5, 4).autoFit();
  s.conditional(2, 4, 5, 4, { type: 'cellIs', operator: 'equal', formula: '"Severe"', dxf: sev });
  s.conditional(2, 3, 5, 3, { type: 'colorScale', colors: ['FFFFFF', 'F8696B'] });
  s.conditional(2, 2, 5, 2, { type: 'dataBar', color: '257DE0' });
  s.conditional(2, 4, 5, 4, { type: 'containsText', text: 'Heavy', dxf: wb.dxf({ fill: 'F9C4BC' }) });
  s.chart({ type: 'bar', title: 'Top corridors', categories: { r1: 2, c1: 1, r2: 5, values: names }, series: [{ name: 'km·h', values: { r1: 2, c1: 2, r2: 5, data: [10, 7.5, 5, 2.5] } }], anchor: { col: 6, row: 1, cols: 7, rows: 15 } });
  s.chart({ type: 'line', title: 'Trend', categories: { r1: 2, c1: 1, r2: 5, values: names }, series: [{ name: 'A', values: { r1: 2, c1: 2, r2: 5, data: [1, 2, null, 4] } }, { name: 'B', values: { r1: 2, c1: 3, r2: 5, data: [0.9, 0.7, 0.5, 0.3] } }], anchor: { col: 6, row: 17, cols: 7, rows: 15 } });
  const t = wb.addSheet('Road Segment Analysis'); // duplicate name gets a suffix
  t.set(1, 1, 'second');
  wb.addSheet('Bad/Name:[x]*?').set(1, 1, true);
  return wb;
}

test('workbook package structure is complete and well formed', () => {
  const files = readZip(buildSample().toBuffer());
  for (const p of ['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'docProps/app.xml', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
    'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/theme/theme1.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml',
    'xl/worksheets/_rels/sheet1.xml.rels', 'xl/drawings/drawing1.xml', 'xl/drawings/_rels/drawing1.xml.rels', 'xl/charts/chart1.xml', 'xl/charts/chart2.xml']) assert.ok(files.has(p), p);
  const ct = files.get('[Content_Types].xml').toString();
  for (const p of [...files.keys()].filter(k => k.endsWith('.xml') && !k.startsWith('[') && !k.includes('_rels'))) assert.ok(ct.includes(`PartName="/${p}"`), `content type for ${p}`);
  const wbXml = files.get('xl/workbook.xml').toString();
  assert.match(wbXml, /<sheet name="Road Segment Analysis" sheetId="1"/);
  assert.match(wbXml, /<sheet name="Road Segment Analysis \(2\)"/);
  assert.match(wbXml, /<sheet name="Bad Name  x"/);
  assert.match(wbXml, /_xlnm\._FilterDatabase" localSheetId="0" hidden="1">'Road Segment Analysis'!\$A\$1:\$D\$5</);
  const sheet = files.get('xl/worksheets/sheet1.xml').toString();
  // ECMA-376 order of the worksheet children that are present.
  const order = ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'autoFilter', 'conditionalFormatting', 'pageMargins', 'drawing'];
  const at = order.map(t => sheet.indexOf('<' + t));
  assert.ok(at.every(i => i >= 0), 'all parts present');
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'children in schema order');
  assert.match(sheet, /<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"\/>/);
  assert.equal((sheet.match(/priority="/g) || []).length, 4);
  const sst = files.get('xl/sharedStrings.xml').toString();
  assert.match(sst, /Beed Bypass &amp; Co &lt;x&gt;/);
  assert.match(sst, /<t xml:space="preserve"> Spaces <\/t>/);
  // Every XML part parses and has exactly one root element.
  for (const [name, buf] of files) if (/\.(xml|rels)$/.test(name)) {
    const roots = parseXml(buf.toString()).children;
    assert.equal(roots.length, 1, `${name} root count`);
  }
  const chart = files.get('xl/charts/chart1.xml').toString();
  assert.match(chart, /<c:barDir val="bar"\/>/);
  assert.match(chart, /<c:f>'Road Segment Analysis'!\$B\$2:\$B\$5<\/c:f>/);
  const chart2 = files.get('xl/charts/chart2.xml').toString();
  assert.match(chart2, /<c:lineChart>/);
  assert.match(chart2, /<c:legend>/, 'two series get a legend');
  assert.ok(!/<c:pt idx="2"><c:v>null/.test(chart2), 'null values are left out of the cache');
});
