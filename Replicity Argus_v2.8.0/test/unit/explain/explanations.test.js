'use strict';
// What the information windows (ⓘ) rest on: every figure states its assumptions and limits, the named functions exist, the
// settings describe the limits of the code, and an absent part of a window is left out instead of printed as a word.
// That every ⓘ opens in the real window and agrees with the figure beside it is tested by test/e2e/run-e2e-explain.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const R = require('../../../app/modules/explain/lib/metrics/registry');
const B = require('../../../app/modules/explain/lib/metrics/basis');
const V = require('../../../app/modules/validation/lib/validation');
const SRC = require('../../support/source');

const ROOT = path.join(__dirname, '..', '..', '..'), read = f => fs.readFileSync(f, 'utf8');
const measures = R.list().filter(e => !e.param && e.supported !== false);

test('every calculated figure states at least one assumption and one limit, each once', () => {
  for (const e of measures) for (const k of ['assumptions', 'limitations']) {
    const l = e[k] || []; assert.ok(l.length, `${e.id} has no ${k}`);
    assert.equal(new Set(l).size, l.length, `${e.id}: a sentence is repeated in ${k}`);
    for (const t of l) assert.match(t, /^[A-ZÀ-Ý0-9“].{12,}[.!?]$/s, `${e.id}: ${t}`);
  }
  const ids = new Set(R.list().map(e => e.id)), used = new Set(Object.values(B.OF).flatMap(s => s.split(' ').filter(Boolean).map(k => k.split(':')[0])));
  assert.deepEqual([...Object.keys(B.OF), ...Object.keys(B.OWN)].filter(id => !ids.has(id)), [], 'sentences for figures that do not exist');
  assert.deepEqual([...used].filter(m => !B.METHODS[m]), [], 'methods without a sentence'); assert.deepEqual(Object.keys(B.METHODS).filter(m => !used.has(m)), [], 'methods no figure uses');
});

test('the functions named as the source of a figure exist in the named file', () => {
  const bad = []; let n = 0;
  for (const e of R.list()) {
    if (!e.fn || e.fn === '—') continue;
    // "module.function (field of the result)"; names of classes and globals are looked up in the file of the entry.
    for (const [, m, f] of e.fn.replace(/\([^)]*\)/g, '').matchAll(/\b([A-Za-z][\w-]*)\.([A-Za-z_]\w*)/g)) { n++; const at = SRC.named(m); if (!(at.length ? at : [path.join(ROOT, e.file)]).some(x => new RegExp(`\\b${f}\\b`).test(read(x)))) bad.push(`${e.id}: ${m}.${f}`); }
  }
  assert.ok(n > 150, String(n)); assert.deepEqual(bad, []);
});

test('the files named as the source of the data are files the program uses', () => {
  const code = SRC.files().filter(f => !SRC.uiFiles().includes(f) && !/[\\/]metrics[\\/]|[\\/]manual[^\\/]*\.js$/.test(f)).map(read);
  const all = code.join('\n'), bad = []; let n = 0;
  for (const e of R.list()) for (const t of [e.source, e.tech, e.simple, e.missing, e.noCalc, ...e.inputs.map(i => i.source), ...e.assumptions, ...e.limitations]) {
    for (const [f] of String(t || '').matchAll(/(?:[\w<>-]+\/)*[\w<>-]+\.(?:json\.gz|jsonl|geojson|json|bin|csv)\b/g)) {
      n++; const parts = f.split('/'), last = parts.pop();
      if ((!/[<>]/.test(last) && !all.includes(`'${last}'`)) || (parts.length && !all.includes(`'${parts[0]}'`))) bad.push(`${e.id}: ${f}`);
    }
  }
  assert.ok(n > 100, String(n)); assert.deepEqual(bad, []);
  // The present place of the captures; up to 2.6 the plan was part of project.json.
  assert.match(R.get('sch.total').source, /capture\/jobs\.json/); assert.equal(R.list().filter(e => /project\.json plan/.test(e.source)).length, 0);
});

test('new and changed figures say so with the reason, and the manual lists the changed ones', () => {
  const log = read(path.join(ROOT, 'CHANGELOG.md')), of = kind => R.list().filter(e => e.news && e.news.kind === kind).map(e => e.id);
  assert.deepEqual(Object.keys(B.CHANGED).filter(id => !R.get(id)), [], 'reasons for figures that do not exist'); assert.deepEqual(of('changed').sort(), Object.keys(B.CHANGED).sort());
  for (const e of R.list().filter(x => x.news)) { assert.ok(log.includes(`## ${e.news.app} `), e.id); assert.match(R.newsText(e), e.news.kind === 'new' ? /^New in Argus 2\.[78]\.0\.$/ : /^Changed in Argus 2\.[78]\.0: .+\. Before, .+\.$/, e.id); }
  assert.deepEqual(R.list().filter(e => e.news && e.news.app === '2.8.0').map(e => e.id).sort(), ['sa.secondsPerCapture', 'sa.storagePerCapture', 'sa.viewTiles', 'sch.storage']);
  assert.ok(R.list().filter(e => /^(tt|cap)\./.test(e.id)).every(e => e.news.kind === 'new')); assert.equal(R.newsText(R.get('sa.area')), ''); assert.equal(of('new').length, 41);
  const MAN = require('../../../app/modules/manual/lib/manualdoc'), text = read(path.join(ROOT, 'app', 'modules', 'manual', 'lib', 'manualtext.js')), list = /see\('Changed figures', \[([^\]]+)\]/.exec(text)[1].match(/[\w.]+/g);
  assert.deepEqual(list.slice().sort(), of('changed').sort()); assert.match(MAN.metricRecord('kpi.meanCi').news, /^Changed in/); assert.equal(MAN.metricRecord('sa.area').news, '');
});

test('the texts answer in sentences, write numbers as the screens do, and call a round a round', () => {
  // 2,70,558 as on the screens; not 270,558 or 270 558.
  const OTHER = /(?<![\d,.])\d{1,3}(?:,\d{3}){2,}(?![\d,])|(?<![\d,])\d{3},\d{3}(?![\d,])|(?<![\d.,:/])\d{1,3} \d{3}(?!\d)/, bad = [];
  assert.ok(OTHER.test('270 558') && OTHER.test('1,200,000') && OTHER.test('500,000') && !OTHER.test('12,00,000') && !OTHER.test('90,000') && !OTHER.test('2,70,558 pixels'));
  const walk = (at, v) => { if (typeof v === 'string') { if (OTHER.test(v)) bad.push(`${at}: ${v.match(OTHER)[0]}`); } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(`${at}.${k}`, x); };
  for (const e of R.list()) {
    walk(e.id, e);
    if (e.supported !== false) assert.ok(/[.?]$/.test(e.purpose) && e.purpose.split(' ').length > 3, `${e.id}: "${e.purpose}" does not say why the figure is useful`);
    assert.ok(e.id.startsWith('cap.') || !/captures/.test(e.unit), `${e.id}: a capture is what the user sets up; this counts rounds or snapshots`);
  }
  assert.deepEqual(bad, []);
});

test('validation settings: the described defaults and ranges are those of the code', () => {
  const num = t => (String(t).replace(/(\d),(?=(?:\d{2},)*\d{3}(?!\d))/g, '$1').match(/\d+(\.\d+)?/g) || []).map(Number), near = (a, b, t) => assert.ok(Math.abs(a - b) < 1e-9, `${t}: ${a} is described, ${b} is used`);
  const ID = { maxDtMin: 'valDt', pointTolM: 'valPointTol', lineTolM: 'valLineTol', radiusM: 'valRadius', minObsShare: 'valMinObsShare', minSample: 'valMinSample', minAgreement: 'valMinAgreement', minPerStratum: 'valThin', sampleSize: 'valSample', windowM: 'valWindow' };
  assert.deepEqual(Object.keys(ID).sort(), Object.keys(V.LIMITS).sort());
  for (const [k, id] of Object.entries(ID)) {
    const e = R.get('param.' + id); assert.ok(e && e.param, id); const r = num(e.param.range);
    near(num(e.param.def)[0], V.DEFAULTS[k], `${id}: default`); near(r[0], V.LIMITS[k][0], `${id}: from`); near(r[1], V.LIMITS[k][1], `${id}: to`);
  }
  assert.equal(R.get('param.valPeaks').param.def.replace(/ to /g, '-').replace(' and ', ', '), V.DEFAULTS.peaks);
  assert.deepEqual(num(R.get('param.valRatio').param.def), V.DEFAULT_THRESHOLDS);
});

// The browser's own append() and its relatives print an absent part as the word "null" or "false"; el() leaves it out.
test('no screen hands an absent part to the browser, which would print it as "null"', () => {
  const CALL = /\.(append|prepend|replaceChildren|replaceWith|before|after)\(/g, bad = []; let n = 0;
  // The arguments of the call that starts at i, with everything inside brackets and quotes taken out.
  const args = (s, i) => {
    const out = ['']; let depth = 0;
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === "'" || c === '"' || c === '`') { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++; else if (c === '`' && s[i] === '$' && s[i + 1] === '{') { let d = 1; for (i += 2; i < s.length && d; i++) d += s[i] === '{' ? 1 : s[i] === '}' ? -1 : 0; i--; } continue; }
      if ('([{'.includes(c)) { depth++; continue; }
      if (')]}'.includes(c)) { if (!depth) return out; depth--; continue; }
      if (depth) continue;
      if (c === ',') out.push(''); else out[out.length - 1] += c;
    }
    return out;
  };
  for (const file of SRC.uiFiles()) {
    const s = read(file), f = path.relative(ROOT, file);
    for (const m of s.matchAll(CALL)) for (const a of args(s, m.index + m[0].length)) { n++; const t = a.replace(/\s+/g, ' ').trim(); if (t.includes('?') ? /[:?] ?(null|undefined|false)\b/.test(t) : /&&|^(null|undefined|false)$/.test(t)) bad.push(`${f}:${s.slice(0, m.index).split('\n').length} ${m[1]}(… ${a.trim().slice(0, 60)} …)`); }
  }
  assert.ok(n > 300, String(n)); assert.deepEqual(bad, []);
});
