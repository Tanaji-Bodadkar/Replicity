'use strict';
// The manual / methodology content model and the HTML + DOCX exporters. One block model (modules/manual/lib/manualdoc.js) feeds
// the in-app manual, the Methods screen and the downloads, generated from the metric registry so it cannot drift.
const test = require('node:test');
const assert = require('node:assert/strict');
const MAN = require('../../../app/modules/manual/lib/manualdoc');
const DOC = require('../../../app/modules/manual/lib/doc');
const R = require('../../../app/modules/explain/lib/metrics/registry');
const { readZip } = require('../../../app/core/lib/zip');

test('the user manual has chapters, each with content, and clean (not mojibaked) text', () => {
  const m = MAN.manual();
  assert.ok(m.chapters.length >= 12);
  for (const c of m.chapters) { assert.ok(c.id && c.title); assert.ok(c.blocks.length); }
  const text = JSON.stringify(m);
  assert.doesNotMatch(text, /Ã—|â€™|â†’|Â©|â‰¥/, 'no double-encoded characters');
});

test('the calculation manual documents every registry metric, grouped by category', () => {
  const calc = MAN.calcManual();
  const ids = new Set();
  for (const c of calc.chapters) for (const b of c.blocks) if (b.t === 'metric') ids.add(b.id);
  const supported = R.list();
  for (const e of supported) assert.ok(ids.has(e.id), `metric ${e.id} missing from the calculation manual`);
  assert.equal(ids.size, supported.length);
});

test('a metric record gives the full A–N fields a reader can reproduce', () => {
  const rec = MAN.metricRecord('congKm');
  assert.ok(rec);
  const labels = rec.fields.map(f => f[0]);
  assert.ok(labels.some(l => l.startsWith('A.')) && labels.some(l => l.startsWith('N.')));
  assert.equal(rec.fields.length, 14);
  for (const [, v] of rec.fields) assert.ok(v != null);
  // The interpretation never judges the value good or bad.
  const interp = rec.fields.find(f => f[0].startsWith('J.'))[1];
  assert.match(interp, /does not judge the value/i);
});

test('references and glossary come through as block chapters', () => {
  const r = MAN.referencesChapter();
  assert.equal(r.id, 'references');
  assert.ok(r.blocks.some(b => b.t === 'table' && b.rows.length >= 10));
  const g = MAN.glossaryChapter();
  assert.ok(g.blocks.some(b => b.t === 'table' && b.rows.some(row => /WCI/.test(row[0]))));
});

test('HTML export is a valid, escaped, standalone page covering the metrics', () => {
  const html = DOC.toHtml(MAN.fullDoc());
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /Congested road length/);
  assert.ok(!/<script>/.test(html.replace(/&lt;script&gt;/g, '')), 'any angle brackets in content are escaped');
  assert.match(html, /Analytical metrics and formulas/);
});

test('DOCX export is a valid OOXML package that opens as a Word document', () => {
  const buf = DOC.toDocx(MAN.fullDoc());
  assert.ok(Buffer.isBuffer(buf) && buf.length > 2000);
  const files = readZip(buf); // also verifies every entry's CRC
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']) assert.ok(files.has(part), `missing ${part}`);
  const doc = files.get('word/document.xml').toString('utf8');
  assert.match(doc, /<w:document/);
  assert.match(doc, /<\/w:body><\/w:document>$/);
  // Content is XML-escaped (no raw ampersand that would break the part).
  assert.doesNotMatch(doc, /&(?!amp;|lt;|gt;|quot;|#)/);
  assert.match(doc, /Congested road length/);
});
