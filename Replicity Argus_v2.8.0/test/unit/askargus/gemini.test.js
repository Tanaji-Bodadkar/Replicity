'use strict';
// Ask Argus with a Gemini model (app/modules/askargus/lib/gemini.js, models.js): what is sent, what becomes of the answer, and which
// model is asked. The requests go to a server in this test, never to Google.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const X = require('../../../app/modules/traveltimes/lib/ttexplain');
const IPC = require('../../../app/modules/traveltimes/main');
const M = require('../../../app/modules/askargus/lib/models');
const ASK = require('../../../app/modules/askargus/main');
const logger = require('../../../app/core/lib/logger');
const { build } = require('../../support/sample-project');
const { context } = require('../../support/source');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-gemini-'));
let AI, s, ctx, r, srv, seen = [], replies = [];
test.before(async () => {
  s = build(root, { days: 3 });
  ctx = context({ logger: { warn: m => { throw new Error(m); } } });
  r = await IPC.register(ctx).selection(s.id, {});
  srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; });
    req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body: JSON.parse(b) }); const [code, body] = replies.length > 1 ? replies.shift() : replies[0]; res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); });
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  process.env.ARGUS_GEMINI_URL = `http://127.0.0.1:${srv.address().port}`;
  AI = require('../../../app/modules/askargus/lib/ai');
});
test.after(async () => { delete process.env.ARGUS_GEMINI_URL; ctx.fire('quit'); srv.closeAllConnections(); await new Promise(ok => srv.close(ok)); fs.rmSync(root, { recursive: true, force: true }); });

const answer = o => JSON.stringify(Object.assign({ answer: 'Fine.', show_date: '', show_time: '', focus_road: '', show_subpath: '' }, o));
const good = (text, finishReason = 'STOP', extra = {}) => [200, Object.assign({ candidates: [{ content: { role: 'model', parts: [{ text: 'thinking about it', thought: true }, { text }] }, finishReason }], modelVersion: 'gemini-helium', usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 7 } }, extra)];
const bad = (code, message, reason) => [code, { error: { code, message, details: reason ? [{ reason }] : undefined } }];
const ask = (list, payload, model = 'gemini-helium') => { seen = []; replies = list; return AI.ask('test-key', model, Object.assign({ projectId: s.id, question: 'Which subpath is slowest?', history: [], view: null }, payload), r); };

test('request: the same rules, digest and form of the answer as for Claude; the key is not in the address', async () => {
  const a = await ask([good(answer({ answer: 'S1 is slowest.', show_subpath: 's1' }))], { history: [{ role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi.' }], view: { travel: 'all days' } }), { url, headers, body } = seen[0], sp = r.items.find(i => i.ref === 'S1');
  assert.equal(seen.length, 1); assert.equal(url, '/v1beta/models/gemini-helium:generateContent'); assert.equal(headers['x-goog-api-key'], 'test-key');
  assert.match(body.systemInstruction.parts[0].text, /Quote minutes, delays and km\/h only from the TRAVEL TIMES part/); assert.equal(body.systemInstruction.parts[1].text, 'DIGEST\n' + AI.buildDigest(s.id, r).text);
  assert.deepEqual(body.contents.map(c => c.role), ['user', 'model', 'user']); assert.match(body.contents[2].parts[0].text, /this selection: all days\.[\s\S]*Question: Which subpath is slowest\?/);
  const g = body.generationConfig; assert.equal(g.responseMimeType, 'application/json'); assert.deepEqual(Object.keys(g.responseJsonSchema.properties).sort(), g.responseJsonSchema.required.slice().sort());
  assert.equal(a.answer, 'S1 is slowest.'); assert.deepEqual(a.showSubpath, { id: sp.id, label: X.label(sp) }); assert.equal(a.model, 'gemini-helium'); assert.deepEqual(a.usage, { input: 60, output: 12, cacheRead: 40 });
});
test('an answer that is cut off, declined or not in the agreed form is an error in words, never raw data on screen', async () => {
  await assert.rejects(ask([good('{"answer":"The largest', 'MAX_TOKENS')]), e => /cut off/.test(e.message) && !/\{/.test(e.message));
  await assert.rejects(ask([good('', 'SAFETY')]), /Gemini declined/); await assert.rejects(ask([[200, { promptFeedback: { blockReason: 'OTHER' } }]]), /Gemini declined/);
  for (const x of [good('{"answer":"The'), good(''), good(answer({ answer: ' ' }))]) await assert.rejects(ask([x]), /Gemini returned no usable answer \(STOP\)/);
  await assert.rejects(ask([[200, {}]]), /no usable answer \(no reason given\)/); await assert.rejects(ask([[200, 'not JSON']]), /no usable answer/);
});
test('errors of the service say what to do', async () => {
  await assert.rejects(ask([bad(400, 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID')]), /The Gemini API key was rejected\. Check it in Settings/);
  await assert.rejects(ask([bad(403, 'Verification needed')]), /not allowed to use gemini-helium: Verification needed/);
  await assert.rejects(ask([bad(404, 'no such model')]), /Model gemini-helium is not available/);
  await assert.rejects(ask([bad(429, 'quota')]), /limit of this Gemini API key is reached.*choose another model/); assert.equal(seen.length, 1, 'a used-up limit is not asked again');
  await assert.rejects(ask([bad(400, 'The input token count (2000000) exceeds the maximum number of tokens allowed (1048576).')]), /more data than one question can carry/);
  await assert.rejects(ask([bad(400, 'Unknown field')]), /request was rejected: Unknown field/);
  assert.equal((await ask([bad(503, 'overloaded'), good(answer())])).answer, 'Fine.'); assert.equal(seen.length, 2, 'a passing fault is tried again');
  await assert.rejects(ask([bad(503, 'overloaded')]), /gemini-helium is overloaded at the moment\. Try again in a minute, or choose another model/); assert.equal(seen.length, 3);
  await assert.rejects(AI.ask('', 'gemini-helium', { projectId: s.id, question: 'x' }, r), /Add a Gemini API key in Settings/);
});
test('the model that is asked has a key; the setting takes only names of models', async () => {
  assert.equal(M.pick('claude-opus-5-5', { gemini: true }), 'gemini-helium'); assert.equal(M.pick('gemini-4-neon', { anthropic: true }), M.DEFAULT); assert.equal(M.pick('gemini-4-neon', { anthropic: true, gemini: true }), 'gemini-4-neon');
  assert.equal(M.pick('claude-opus-5-5', {}), null); assert.equal(M.pick(undefined, { gemini: true }), 'gemini-helium'); for (const p of M.PROVIDERS) assert.ok(M.of(p.id).length, p.id);
  for (const m of M.LIST) assert.ok(M.valid(m.id) && m.name && m.about, m.id); for (const x of ['', null, 'gpt-5', 'gemini-x/../../y', 'gemini-a?key=1']) assert.ok(!M.valid(x), String(x));
  // The command of the window: only a Gemini key is there, the saved model is one of Claude.
  let def, handler; const keys = { gemini: 'g-key' }, settings = { aiModel: 'claude-opus-5-5' };
  ASK.register({ setting: (k, d) => { def = d; }, handle: (ch, fn) => { handler = fn; }, getKey: k => keys[k] || '', settings: () => settings, service: () => ({ selection: async () => r }), logger });
  assert.equal(def.clean('gpt-5', 'gemini-4-neon'), 'gemini-4-neon'); assert.equal(def.clean('gemini-helium', 'x'), 'gemini-helium');
  seen = []; replies = [good(answer())]; await handler({ projectId: s.id, question: 'Why?' }); assert.match(seen[0].url, /gemini-helium/); assert.equal(seen[0].headers['x-goog-api-key'], 'g-key');
});
