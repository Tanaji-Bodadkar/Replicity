'use strict';
// Metric registry: internal consistency, entries point at code that exists, unsupported measures are marked as such.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const R = require('../../../app/modules/explain/lib/metrics/registry');
const SP = require('../../../app/modules/subpaths/lib/subpaths');

const ROOT = path.join(__dirname, '..', '..', '..');

test('registry validates: required fields, labels, data types, references, related metrics', () => {
  assert.deepEqual(R.validate(), []);
});

test('every entry names a source file that exists', () => {
  const bad = R.list().filter(e => e.file && e.file !== '—' && !fs.existsSync(path.join(ROOT, e.file))).map(e => `${e.id}: ${e.file}`);
  assert.deepEqual(bad, []);
});

test('subpath entries match the functions of app/modules/subpaths/lib/subpaths.js and state what is not measured', () => {
  const sp = R.list({ cat: 'subpath' });
  assert.ok(sp.length >= 15);
  for (const e of sp) {
    if (e.supported === false) continue;
    const fn = e.fn.replace(/^subpaths\./, '').split(/[\s(]/)[0];
    assert.equal(typeof SP[fn], 'function', `${e.id}: subpaths.${fn}`);
  }
  const tt = R.get('sp.travelTime');
  assert.equal(tt.supported, false);
  assert.match(tt.simple, /Not measured by Argus/);
  for (const id of ['sp.coverage', 'sp.congShare', 'sp.freq', 'sp.index', 'sp.profile']) assert.match(R.get(id).missing, /never counted as free flow/, id);
  assert.equal(R.asRecord('sp.lengthCheck').thresholds, '5 % and 10 % of the reference length');
});

test('generated calculation inventory and reference register match the registry (npm run docs:metrics)', () => {
  const G = require('../../../scripts/gen-metric-docs');
  for (const [file, text] of [[G.OUT.inventory, G.inventory()], [G.OUT.register, G.register()]]) {
    assert.ok(fs.existsSync(file), `${path.relative(ROOT, file)} missing`);
    assert.ok(fs.readFileSync(file, 'utf8') === text, `${path.relative(ROOT, file)} is out of date: run npm run docs:metrics`);
  }
  // Every entry appears with its ID; unsupported figures are not given a method label.
  const inv = G.inventory();
  for (const e of R.list()) assert.ok(inv.includes(`\`${e.id}\``), e.id);
  assert.match(inv, /Level of service \(LOS\)\*\* \(`los`\)/);
  assert.doesNotMatch(inv.split('<a id="m-los"></a>')[1].split('<a id=')[0], /Methodology label \| Standard mathematical/);
});
