'use strict';
// Ask Argus in Claude mode (app/modules/askargus/lib/ai.js): what is sent, and what becomes of the answer. The requests go to a server in
// this test, never to Anthropic. Every travel-time figure of the digest must be the one of the analysis.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const P = require('../../../app/core/lib/projects');
const X = require('../../../app/modules/traveltimes/lib/ttexplain');
const IPC = require('../../../app/modules/traveltimes/main');
const { build } = require('../../support/sample-project');
const { context } = require('../../support/source');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-ask-')), F = X.F;
let AI, s, svc, ctx, r, srv, seen = [], reply = null;
test.before(async () => {
  s = build(root, { days: 3 });
  ctx = context({ logger: { warn: m => { throw new Error(m); } } }); svc = IPC.register(ctx);
  r = await svc.selection(s.id, {});
  srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; });
    req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body: JSON.parse(b) }); const [code, body] = reply; res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${srv.address().port}`;
  AI = require('../../../app/modules/askargus/lib/ai');
});
test.after(async () => { delete process.env.ANTHROPIC_BASE_URL; ctx.fire('quit'); srv.closeAllConnections(); await new Promise(ok => srv.close(ok)); fs.rmSync(root, { recursive: true, force: true }); });
const message = (o, extra) => [200, Object.assign({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_sequence: null, stop_details: null, stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0 }, content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(Object.assign({ answer: 'Fine.', show_date: '', show_time: '', focus_road: '', show_subpath: '' }, o)) }] }, extra)];
const ask = (payload, model = 'claude-opus-5-5', travel = r) => { seen = []; return AI.ask('test-key', model, Object.assign({ projectId: s.id, question: 'Which subpath is slowest?', history: [], view: null }, payload), travel); };

test('digest: every travel-time figure is the one of the analysis, with its limits', () => {
  const d = AI.buildDigest(s.id, r).text, line = start => d.split('\n').find(l => l.startsWith(start)), base = m => [F.min(m.travel), F.min(m.typical), F.dmin(m.delay), F.dpct(m.delayPct)];
  assert.ok(line('all subpaths, average').includes(`travel time ${F.min(r.totals.travel)}, typical time ${F.min(r.totals.typical)}, delay ${F.dmin(r.totals.delay)} (${F.dpct(r.totals.delayPct)}), speed ${F.kmh(r.totals.speed)}`));
  assert.ok(d.includes(`${F.int(r.totals.n)} valid of ${F.int(r.totals.expected)} expected readings`)); assert.match(d, /WARNING: \d+ of these readings come from a test server and are not real traffic/);
  for (const i of r.items) { const l = line(`${i.ref} | ${i.name}`); assert.ok(l, i.ref); assert.ok(l.includes([F.int(i.n), ...base(i)].join(' | ')) && l.includes(F.kmh(i.speed)) && l.includes(F.share(i.slowShare)), l); }
  const order = r.items.slice().sort((a, b) => b.delayPct - a.delayPct).map(i => i.ref), at = order.map(x => d.indexOf(`\n${x} | `)); assert.deepEqual(at, at.slice().sort((a, b) => a - b), 'largest delay first');
  for (const h of r.hours) assert.ok(line(`${h.label} | `).includes([F.int(h.n), F.int(h.subpaths), ...base(h)].join(' | ')), h.label);
  for (const x of r.days) assert.match(d, new RegExp(`^${x.date} [A-Z][a-z]{2} \\| ${[F.int(x.n), ...base(x)].join(' | ').replace(/[.+|()]/g, '\\$&')}$`, 'm'));
  for (const row of r.heat.rows) { const code = r.items.find(i => i.id === row.id).ref, l = d.split('\n').filter(z => z.startsWith(code + ' | ')).pop(); assert.equal(l, [code, ...row.cells.map(c => (c ? `${X.nf(c.travel, 2)} (${F.dpct(c.delayPct)})` : '-'))].join(' | ')); }
  for (const x of r.routes) for (const p of x.trips) assert.ok(d.includes([F.int(p.n), ...base(p)].join(' | ')), x.route);
  for (const f of X.summary(r)) assert.ok(d.includes('- ' + f.text)); assert.match(d, /Typical is not free flow/);
  assert.match(d, /SNAPSHOTS OF THE TRAFFIC MAP: none in this project/); assert.doesNotMatch(d, /HHMM congested_km/);
  assert.doesNotMatch(d, /undefined|NaN|\bnull\b|\[object/);
});
test('digest: no readings, readings that cannot be analysed, and only failed requests are said in words', () => {
  assert.match(AI.buildDigest(s.id, null).text, /TRAVEL TIMES OF SUBPATHS: none collected in this project/);
  assert.match(AI.buildDigest(s.id, { error: 'worker stopped' }).text, /could not be analysed just now \(worker stopped\)/);
  const failed = Object.assign({}, r, { totals: Object.assign({}, r.totals, { n: 0, failed: r.totals.expected, travel: null }) }), t = AI.buildDigest(s.id, failed).text;
  assert.match(t, /No request brought a travel time, so there are no figures/); assert.doesNotMatch(t, /BY TIME OF DAY/);
});
test('digest: unknown congestion levels are called unknown, never a dash that could be read as zero', () => {
  const first = x => AI.buildDigest(s.id, x).text.split('\n').find(l => l.startsWith('all subpaths, average')), none = Object.assign({}, r, { totals: Object.assign({}, r.totals, { congShare: null, sums: Object.assign({}, r.totals.sums, { nCong: 0, congM: 0, knownM: 0 }) }) });
  assert.ok(first(r).endsWith(`; moderately to severely congested: ${F.share(r.totals.congShare)} of the length with a known level`), first(r));
  assert.match(first(none), /; congested length: unknown, these readings have no congestion levels \(this does not mean free flow\)$/); assert.doesNotMatch(first(none), /–/);
});
test('digest: many subpaths and a shared ID; what is left out is said', () => {
  const items = Array.from({ length: 150 }, (_, k) => Object.assign({}, r.items[0], { id: `SP${k}`, ref: k < 2 ? 'DOUBLE' : `R${k}`, delayPct: k })), big = Object.assign({}, r, { items, routes: [], heat: Object.assign({}, r.heat, { rows: items.map(i => ({ id: i.id, cells: r.heat.rows[0].cells })) }) });
  const d = AI.buildDigest(s.id, big).text, part = d.slice(d.indexOf('SUBPATHS, largest'), d.indexOf('BY TIME OF DAY')), rows = Math.floor(1500 / r.heat.bins.length);
  assert.equal(part.split('\n').filter(l => /^R\d+ \| /.test(l)).length, 60); assert.match(part, /^R149 \|/m); assert.match(part, /\(90 more subpaths with a smaller delay or none are not listed here/);
  assert.match(d, new RegExp(`BY SUBPATH AND TIME OF DAY, the ${Math.min(60, rows)} subpaths with the largest delay`)); assert.ok(d.length < 40000, `${d.length} characters`);
  const two = Object.assign({}, r, { items: items.slice(0, 3), routes: [], heat: big.heat }), t = AI.buildDigest(s.id, two).text; assert.match(t, /^DOUBLE \[SP0\] \|/m); assert.match(t, /^DOUBLE \[SP1\] \|/m);
});
test('digest: a very long project lists its newest snapshots one by one and all of its days', () => {
  const p = P.create({ name: 'Long', bbox: { s: 19.86, w: 75.30, n: 19.90, e: 75.35 }, provider: 'mock' }), keep = [P.frames, P.analysisFrames];
  const list = Array.from({ length: 1100 }, (_, k) => { const d = new Date(Date.UTC(2026, 0, 1 + Math.floor(k / 10))); const date = d.toISOString().slice(0, 10), hhmm = String(8 + (k % 10)).padStart(2, '0') + '00'; return { date, hhmm, key: `${date} ${hhmm}`, excluded: k === 1099, spots: 3, stats: { trafficPx: 100, ci: 0.5, slowShare: 0.2 }, links: null }; });
  P.frames = () => list; P.analysisFrames = () => list.filter(f => !f.excluded);
  try {
    const t = AI.buildDigest(p.id, null).text; assert.match(t, /SNAPSHOTS, the newest 1000 of 1099; earlier ones only as days, above/);
    // The last one is marked invalid: named as such, and listed with its figures nowhere.
    assert.match(t, new RegExp(`1 snapshot was marked invalid by the user and left out of all figures: ${list[1099].key}`)); assert.match(t, /\n2026-04-20 Mon \| 9 \| 0800-1600 /);
    const part = t.slice(t.indexOf('SNAPSHOTS, the newest'), t.indexOf('TRAVEL TIMES')); assert.equal(part.split('\n').filter(l => /^\d{4} /.test(l)).length, 1000);
    assert.equal(t.slice(t.indexOf('DAYS ('), t.indexOf('SNAPSHOTS, the newest')).split('\n').filter(l => /^2026-/.test(l)).length, 110);
  } finally { [P.frames, P.analysisFrames] = keep; }
});

test('request: the digest goes along once, with the selection on screen; the answer opens the subpath it is about', async () => {
  reply = message({ answer: 'S1 is slowest.', show_subpath: 's1' });
  const a = await ask({ view: { travel: '20/12/2026 · 17:00–21:00' }, history: [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi.' }] }), { url, headers, body } = seen[0], sp = r.items.find(i => i.ref === 'S1');
  assert.equal(seen.length, 1); assert.match(url, /^\/v1\/messages/); assert.equal(headers.authorization || `Bearer ${headers['x-api-key']}`, 'Bearer test-key'); assert.match(headers['anthropic-beta'], /server-side-fallback-2026-07-01/);
  assert.equal(body.model, 'claude-opus-5-5'); assert.equal(body.fallbacks, 'default'); assert.equal(body.output_config.format.type, 'json_schema'); assert.deepEqual(Object.keys(body.output_config.format.schema.properties).sort(), body.output_config.format.schema.required.slice().sort());
  assert.match(body.system[0].text, /Quote minutes, delays and km\/h only from the TRAVEL TIMES part/); assert.equal(body.system[1].text, 'DIGEST\n' + AI.buildDigest(s.id, r).text); assert.deepEqual(body.system[1].cache_control, { type: 'ephemeral' });
  assert.deepEqual(body.messages.map(m => m.role), ['user', 'assistant', 'user']); assert.match(body.messages[2].content, /Travel times screen is open with this selection: 20\/12\/2026 · 17:00–21:00\.[\s\S]*Question: Which subpath is slowest\?/);
  assert.deepEqual(a.showSubpath, { id: sp.id, label: X.label(sp) }); assert.equal(a.answer, 'S1 is slowest.'); assert.equal(a.show, null);
  reply = message({ show_subpath: 'N99' }); assert.equal((await ask({})).showSubpath, null, 'an ID that does not exist opens nothing');
  reply = message({ show_subpath: 'S1' }); assert.equal((await ask({}, 'claude-haiku-5-5', null)).showSubpath, null); assert.equal(seen[0].body.fallbacks, undefined); assert.equal(seen[0].headers['anthropic-beta'], undefined);
});
test('an answer that is cut off, declined or not in the agreed form is an error in words, never raw data on screen', async () => {
  reply = message('{"answer":"The largest delay was at 18:', { stop_reason: 'max_tokens' }); await assert.rejects(ask({}), e => /cut off/.test(e.message) && !/\{/.test(e.message));
  reply = message('', { stop_reason: 'refusal', content: [], stop_details: { type: 'refusal', category: null, explanation: null } }); await assert.rejects(ask({}), /declined/);
  reply = message('', { stop_reason: 'model_context_window_exceeded', content: [] }); await assert.rejects(ask({}), /more data than one question can carry/);
  for (const bad of ['{"answer":"The largest', '', '{"answer":"  "}']) { reply = message(bad); await assert.rejects(ask({}), /no usable answer \(end_turn\)/); }
  reply = [401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }]; await assert.rejects(ask({}), /API key was rejected/);
  reply = [404, { type: 'error', error: { type: 'not_found_error', message: 'model' } }]; await assert.rejects(ask({}), /Model claude-opus-5-5 is not available/);
  await assert.rejects(AI.ask('', 'claude-opus-5-5', { projectId: s.id, question: 'x' }, r), /Add an Anthropic API key/);
});
