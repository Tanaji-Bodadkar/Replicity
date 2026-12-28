'use strict';
// The manual: its 13 chapters, that every part it points to exists, and that what it says about the app is still true:
// quoted labels occur in the app, the states and defaults are those of the code, and every worked example adds up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const APP = path.join(__dirname, '..', '..', '..', 'app');
const MAN = require('../../../app/modules/manual/lib/manualdoc');
const TEXT = require('../../../app/modules/manual/lib/manualtext');
const DIA = require('../../../app/modules/manual/lib/manualdiagrams');
const EX = require('../../../app/modules/explain/lib/metrics/examples');
const R = require('../../../app/modules/explain/lib/metrics/registry');
const DOC = require('../../../app/modules/manual/lib/doc');
const { readZip } = require('../../../app/core/lib/zip');
const SRC = require('../../support/source');

const { chapters } = MAN.manual();
const sections = chapters.flatMap(c => c.sections);
const walk = (blocks, f) => { for (const b of blocks) { f(b); if (b.blocks) walk(b.blocks, f); } };
const texts = b => [b.title, b.text, b.caption, b.label, ...(b.items || []), ...(b.head || []), ...(b.rows || []).flat()].filter(Boolean).map(String);
const written = (() => { const out = []; for (const x of sections) walk(x.blocks, b => { if (b.t !== 'metric') out.push(...texts(b).map(t => ({ id: x.id, t }))); }); return out; })();
const all = written.map(x => x.t).join('\n');
// The source of the app without the manual itself.
const source = (() => {
  const list = SRC.files().filter(f => !/^manual/.test(path.basename(f)));
  return [...list, path.join(APP, 'index.html'), ...SRC.walk(path.join(APP, 'modules')).filter(f => f.endsWith('module.json'))].map(SRC.read).join('\n').replace(/\\'/g, "'").replace(/’/g, "'").toLowerCase();
})();

test('manual: the 13 chapters in their order, each with sections and numbered', () => {
  assert.deepEqual(chapters.map(c => c.title), ['Introduction', 'Software architecture', 'Traffic data collection', 'Project creation and capture scheduling', 'Understanding traffic maps', 'Road links, routes and subpaths', 'Data processing',
    'Analytical metrics and formulas', 'Dashboard and chart interpretation', 'Exporting results', 'Troubleshooting', 'Frequently asked questions', 'Technical glossary'].map((t, i) => `${i + 1}. ${t}`));
  const ids = [...chapters.map(c => 'chapter:' + c.id), ...sections.map(s => s.id)];
  assert.equal(new Set(ids).size, ids.length, 'IDs are unique');
  for (const s of sections) { assert.ok(s.title && s.blocks.length, s.id); assert.ok(!/undefined|NaN/.test(MAN.textOf(s.blocks)), s.id); }
  // Every written section is used once.
  const used = TEXT.CHAPTERS.flatMap(c => c[2]).filter(x => x[0] !== '*'), have = Object.keys(TEXT.sections(MAN._blocks));
  assert.deepEqual([...used].sort(), [...have].sort());
  assert.equal(new Set(used).size, used.length);
  for (const c of chapters) assert.equal(c.blocks.filter(b => b.t === 'h2' && b.id).length, c.sections.length, c.id);
});

test('manual: figures, diagrams and pictures it points to exist; every figure of the registry has its entry once', () => {
  const pics = new Set(), dias = new Set(), metrics = [];
  for (const s of sections) walk(s.blocks, b => {
    if (b.t === 'see') for (const id of b.ids) assert.ok(R.get(id), `${s.id}: ${id}`);
    if (b.t === 'img') { pics.add(b.name + '.jpg'); assert.ok(b.caption); }
    if (b.t === 'diagram') { dias.add(b.id); assert.ok(b.caption); }
    if (b.t === 'metric') metrics.push(b.id);
  });
  assert.deepEqual([...pics].sort(), fs.readdirSync(path.join(APP, 'assets', 'manual')).sort(), 'every picture file is used, and there');
  for (const f of pics) { const b = fs.readFileSync(path.join(APP, 'assets', 'manual', f)); assert.ok(b[0] === 0xFF && b[1] === 0xD8 && b.length < 200000, f); }
  assert.deepEqual([...dias].sort(), [...DIA.IDS].sort());
  assert.deepEqual([...metrics].sort(), R.list().map(e => e.id).sort());
  assert.equal(new Set(metrics).size, metrics.length);
});

test('manual: the diagrams are well-formed drawings with their text', () => {
  for (const id of DIA.IDS) {
    const { svg, text } = DIA.get(id);
    assert.ok(text.length >= 3 && text.every(t => /\.$/.test(t)), id);
    assert.doesNotMatch(svg, /NaN|undefined|null/, id);
    // Every element is closed in the right order, and every label lies inside the drawing.
    const stack = [];
    for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)((?:"[^"]*"|[^">])*?)(\/?)>/g)) { if (m[1]) assert.equal(stack.pop(), m[2], id); else if (!m[4]) stack.push(m[2]); }
    assert.equal(stack.length, 0, id);
    const [w, h] = svg.match(/viewBox="0 0 (\d+) (\d+)"/).slice(1).map(Number);
    for (const m of svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="(\w+)">([^<]*)</g)) {
      const half = m[5].length * m[3] * 0.56 / (m[4] === 'middle' ? 2 : 1), x = +m[1];
      assert.ok(+m[2] <= h - 2 && +m[2] >= 8 && (m[4] === 'middle' ? x - half >= 0 : true) && x + half <= w, `${id}: "${m[5]}" leaves the drawing`);
    }
  }
  assert.equal(DIA.get('nothing'), null);
});

test('manual: labels it quotes, and the buttons and screens it names, exist in the app', () => {
  // Quotations that are not labels of the app.
  const free = new Set(['the whole city at 6 pm', 'this stretch of this road, next to this signalised junction and this market, at 6 pm on three days out of three', 'too many requests', 'windows protected your pc', 'data sources and licences', 'kinds of values', 'typical', 'not observed', 'as usual', 'free', 'latitude, longitude', 'longitude, latitude', 'lat, lon']);
  for (const { id, t } of written) for (const m of t.matchAll(/"([^"]+)"/g)) {
    if (free.has(m[1].toLowerCase())) continue;
    for (const part of m[1].split('…').map(x => x.trim().replace(/[.,]$/, '').toLowerCase()).filter(Boolean)) assert.ok(source.includes(part), `${id}: "${m[1]}" is not in the app (${part})`);
  }
  for (const label of ['New project', 'Project details', 'Start Capture', 'Snapshot now', 'Start immediately', 'Schedule for later', 'Recurring capture', 'Travel times', 'Traffic map snapshots', 'Mapbox travel times', 'Pause', 'Resume', 'Stop', 'Change', 'Go on', 'Start again', 'History', 'Sessions', 'Rounds',
    'Compare', 'Records', 'Data quality', 'Open log folder', 'Reprocess', 'Mark invalid', 'Link sets', 'New review sample', 'Study boundary', 'Understanding your results', 'How was this calculated?', 'What this chart tells you', 'Methods', 'Import project archive']) {
    assert.ok(all.toLowerCase().includes(label.toLowerCase()), `the manual does not mention ${label}`);
    assert.ok(source.includes(label.toLowerCase()), `${label} is not in the app`);
  }
});

test('manual: states, defaults and limits are those of the code', () => {
  const CJ = require('../../../app/core/lib/capturejob'), MB = require('../../../app/modules/traveltimes/lib/mapbox'), managing = sections.find(s => s.id === 'managing');
  const states = managing.blocks.find(b => b.t === 'table' && b.head[0] === 'Status').rows.map(r => r[0]).sort();
  assert.deepEqual(states, Object.values(CJ.STATUS).map(s => s.label).sort());
  const n = v => v.toLocaleString('en-US');
  const mapbox = MAN.textOf(sections.find(s => s.id === 'mapbox').blocks);
  assert.ok(mapbox.includes(`Argus sends ${MB.DEFAULTS.ratePerMin} by default`) && mapbox.includes(`(${n(MB.DEFAULTS.requestLimit)} by default`) && mapbox.includes('at most 300 requests per minute') && MB.RATE_MAX === 300);
  assert.ok(MB.DEFAULTS.maxAttempts === 3 && /three times in all by default/.test(mapbox));
  assert.ok(MAN.textOf(sections.find(s => s.id === 'intervals').blocks).includes(`${MB.DEFAULTS.ratePerMin} per minute is one every ${(60 / MB.DEFAULTS.ratePerMin).toFixed(2)} seconds`));
  const runner = fs.readFileSync(path.join(APP, 'modules', 'captures', 'lib', 'capturerunner.js'), 'utf8'), bg = MAN.textOf(sections.find(s => s.id === 'background').blocks);
  assert.ok(/retryMs \|\| 75000/.test(runner) && /RETRY_GAP = 4 \* MIN/.test(runner) && /FIRE_TOLERANCE = MIN\b/.test(runner));
  assert.ok(/more than four minutes away, the failed part is tried once more after 75 seconds/.test(bg) && /more than a minute late are recorded as missed/.test(bg));
  // 60 minutes every 10 minutes, and the example of the costs.
  const job = CJ.normalize({ mode: 'later', start: 0, intervalMin: 10, end: { kind: 'duration', minutes: 60 } });
  assert.equal(CJ.totals(job).rounds, 7); assert.ok(/60 minutes every 10 minutes are 7 rounds/.test(all));
  assert.equal(CJ.totals(Object.assign({}, job, { end: { kind: 'duration', minutes: 180 } })).rounds * 50, 950); assert.ok(/50 × 19 = 950 requests/.test(all));
  // The average delay worked out in the introduction of chapter 8.
  const TM = require('../../../app/modules/traveltimes/lib/ttmath'), rows = [[300, 270], [360, 300], [420, 330]].map(([dur, typ]) => TM.derive({ dur, typ, dist: 2000, status: 'OK' }));
  assert.equal((rows.reduce((a, x) => a + x.delayMin, 0) / 3).toFixed(2), '1.00'); assert.equal((100 * 180 / 900).toFixed(1), '20.0');
  // Values of the matching that the text names.
  assert.ok(/within 22 m/.test(all) && /20 m steps/.test(all));
});

test('manual: what Mapbox does not give is said, and outdated statements are gone', () => {
  assert.match(all, /Mapbox does not return a free-flow time, and past observations cannot be requested/);
  assert.match(all, /It is not a free-flow time/);
  assert.match(all, /"typical" traffic as the normal conditions of a typical week, estimated from past observations/); assert.doesNotMatch(all, /not explained further by Mapbox/);
  assert.match(all, /possibly without live traffic when its travel time equals the typical time, or when there is no typical time/);
  assert.match(all, /combines live and typical traffic along one route[^.]*\. A jam on a part without live traffic does not show in the delay\./);
  assert.doesNotMatch(all, /It does not measure vehicle speeds, traffic volumes or travel times|does not produce speeds, volumes or travel times|hour and weekday/);
  assert.doesNotMatch(all, /free tier|per month free|\$\s?\d/i);
  // The glossary explains the words of this version, in alphabetical order.
  const terms = MAN.glossary().terms.map(t => t[0]);
  for (const t of ['Capture', 'Session', 'Round', 'Reading', 'Subpath', 'Typical time', 'Delay', 'Free-flow time', 'Travel Time Index (TTI)', 'Coverage', 'Estimated']) assert.ok(terms.includes(t), t);
  assert.deepEqual(terms, [...terms].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'en')), 'alphabetical');
});

test('manual: names used by the app and every figure lead to the right place', () => {
  const at = n => { const h = MAN.locate(n, chapters); return h && [h.chapter.id, h.section && h.section.id, h.metric].filter(Boolean).join('/'); };
  assert.deepEqual(['Dashboard', 'Wards and links', 'Limitations', 'Validation', 'Snapshots', 'Analytical metrics', 'Network', 'glossary'].map(at),
    ['interpretation/dashboard', 'segments/wardslinks', 'intro/limits', 'processing/validation', 'processing/snapshots', 'metrics', 'maps/network', 'glossary']);
  for (const e of R.list()) assert.ok(at('metric:' + e.id).endsWith('/' + e.id) && at('metric:' + e.id).startsWith('metrics/calc-'), e.id);
  assert.equal(at('metric:none'), null); assert.equal(at('no such place'), null); assert.equal(at(''), null);
  assert.equal(MAN.chapterFor('no such place').id, 'intro');
});

test('manual search: phrases, single words in any order, titles first, and the place of the match', () => {
  const s = q => MAN.search(q, chapters);
  assert.equal(s('buffer index')[0].metric, 'tt.buffer');
  assert.equal(s('Peak hour')[0].metric, 'kpi.peakHour');
  assert.ok(s('hour peak').length > 3, 'words in another order are found');
  assert.ok(s('keep capturing in the background').some(h => h.section.id === 'background'));
  assert.ok(s('nearest road').some(h => h.section.id === 'mapping'), 'the text of a diagram or list is searched');
  assert.ok(s('sandboxed').some(h => h.section.id === 'parts'), 'folded parts are searched');
  const d = s('delay'); assert.notEqual(R.get(d[0].metric).supported, false); assert.equal(R.get('link.speed').supported, false);
  for (const q of ['delay', 'missed', 'hour peak', 'token']) for (const h of s(q)) assert.equal(h.text.slice(h.at, h.at + h.len).toLowerCase(), h.text.toLowerCase().includes(q) ? q : q.split(' ')[0], `${q}: ${h.title}`);
  assert.deepEqual(s('   '), []); assert.deepEqual(s('xyzzy'), []);
});

test('worked examples: each result follows from the numbers in its text, and every figure has one', () => {
  for (const [id, [text, calc, shown]] of Object.entries(EX.list)) {
    assert.ok(R.get(id), id); assert.equal(R.get(id).example, text, `${id} has an example of its own`);
    if (shown == null) { calc(); continue; }
    assert.ok(text.includes(shown), `${id}: "${shown}" is not in the text`);
    const digits = shown.replace(/[^0-9.]/g, ''), dec = (digits.split('.')[1] || '').length;
    assert.ok(Math.abs(+digits - Math.abs(calc())) <= 0.5 * 10 ** -dec + 1e-9, `${id}: ${calc()} is not ${shown}`);
  }
  for (const e of R.list()) if (!e.param && e.supported !== false) assert.ok(e.example, `${e.id} has no worked example`);
});

test('manual exports: every chapter, the pictures and the folded parts are in the web page, the print version and the Word file', () => {
  const doc = MAN.fullDoc(), html = DOC.toHtml(doc), print = DOC.toHtml(doc, { print: true }), pics = fs.readdirSync(path.join(APP, 'assets', 'manual')).length;
  for (const x of [html, print]) {
    for (const c of chapters) assert.ok(x.includes(`id="c-${c.id}"`), c.id);
    assert.equal((x.match(/data:image\/jpeg;base64,/g) || []).length, pics); assert.equal((x.match(/<svg /g) || []).length, DIA.IDS.length);
    // Every link inside the document has its target.
    const ids = new Set([...x.matchAll(/ id="([^"]+)"/g)].map(m => m[1])); for (const m of x.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(m[1]), m[1]);
  }
  assert.ok(/<details>/.test(html) && !/<details>/.test(print), 'nothing stays folded on paper');
  assert.ok(print.includes('Limits of the service and what Argus does about them'));
  const files = readZip(DOC.toDocx(doc)), x = files.get('word/document.xml').toString('utf8'), rels = files.get('word/_rels/document.xml.rels').toString('utf8');
  assert.equal([...files.keys()].filter(f => /^word\/media\//.test(f)).length, pics);
  for (const m of x.matchAll(/r:embed="([^"]+)"/g)) assert.ok(rels.includes(`Id="${m[1]}"`), m[1]);
  assert.ok(/Extension="jpg"/.test(files.get('[Content_Types].xml').toString('utf8')) && x.includes('Limits of the service'));
});
