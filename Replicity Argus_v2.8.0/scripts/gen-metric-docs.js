#!/usr/bin/env node
'use strict';
// Generates the calculation inventory and the methodology reference register from the metric registry
// (app/modules/explain/lib/metrics/registry.js), so the documents cannot drift from the application (ARG-002, ARG-017, ARG-018).
//   node scripts/gen-metric-docs.js           write docs/02_CALCULATION_INVENTORY.md and
//                                             docs/manuals/METHODOLOGY_REFERENCE_REGISTER.md
//   node scripts/gen-metric-docs.js --check   exit 1 if either file differs from what the registry gives
// The output depends only on the registry (no clock), so --check is stable.
const fs = require('fs');
const path = require('path');
const R = require('../app/modules/explain/lib/metrics/registry');

const ROOT = path.join(__dirname, '..');
const OUT = {
  inventory: path.join(ROOT, 'docs', '02_CALCULATION_INVENTORY.md'),
  register: path.join(ROOT, 'docs', 'manuals', 'METHODOLOGY_REFERENCE_REGISTER.md'),
};

const cell = v => String(v == null || v === '' ? '–' : v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const list = a => (a && a.length ? a : null);
const bullets = a => a.map(x => `  - ${x}`).join('\n');
const anchor = id => 'm-' + id.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const LAT = R.VERSION;

function refLine(k) {
  const r = R.REFERENCES[k];
  if (!r) return `${k} (unknown reference)`;
  return `${r.author} (${r.year}). *${r.title}*${r.edition ? `, ${r.edition}` : ''}. ${r.url || ''} — ${r.status}${r.accessed ? `, accessed ${r.accessed}` : ''}`;
}
function citedBy() {
  const m = new Map();
  for (const e of R.list()) for (const k of e.refs || []) { if (!m.has(k)) m.set(k, []); m.get(k).push(e.id); }
  return m;
}

// ------------------------------------------------------------------ calculation inventory
function inventory() {
  const all = R.list();
  const cats = Object.keys(R.CATEGORIES).filter(c => all.some(e => e.cat === c));
  for (const e of all) if (!cats.includes(e.cat)) cats.push(e.cat);
  const count = f => all.filter(f).length;
  const L = [];
  L.push('# Replicity Argus — 02 Calculation Inventory', '');
  L.push(`Generated from the metric registry (\`app/modules/explain/lib/metrics/registry.js\`, methodology version **${LAT}**, entries verified against the code on ${all[0] ? all[0].verified : '–'}) by \`scripts/gen-metric-docs.js\`. Do not edit by hand: change the registry and run \`npm run docs:metrics\`. A unit test fails when this file is out of date.`, '');
  L.push('Every entry was written by reading the function named under *Function* in the file named under *Source file*; no calculation is inferred from its displayed name. Entries marked **not supported** are figures Argus deliberately does not produce, with the reason.', '');
  L.push('## Summary', '');
  L.push(`* ${all.length} entries in ${cats.length} categories; ${count(e => e.param)} of them settings; ${count(e => e.supported === false)} not supported.`);
  L.push(`* Methodology labels: ${Object.entries(R.LABELS).map(([k, v]) => `${v} ${count(e => e.label === k)}`).join(' · ')}.`);
  L.push(`* Data types: ${Object.entries(R.LEVELS).map(([k, v]) => `${v.label} ${count(e => e.level === k)}`).join(' · ')}.`);
  L.push(`* Reference status of the entries: ${['verified', 'partly verified', 'bibliographic only', 'pending', 'none (Argus method or standard arithmetic)'].map(s => `${s} ${count(e => e.refStatus === s)}`).join(' · ')}.`);
  L.push('', 'A reference listed with an entry supports the part of the method its *relevance* names (see the reference register); it never turns an Argus-specific formula or threshold into an external standard.', '');
  L.push('### Not supported', '');
  for (const e of all.filter(x => x.supported === false)) L.push(`* **${e.name}** (\`${e.id}\`): ${e.simple}`);
  L.push('');
  L.push('## Index', '');
  for (const c of cats) {
    L.push(`### ${R.CATEGORIES[c] || c}`, '');
    L.push('| ID | Metric | Unit | Shown in | Function | Label | Data type | References |', '|---|---|---|---|---|---|---|---|');
    for (const e of all.filter(x => x.cat === c)) {
      L.push(`| [\`${e.id}\`](#${anchor(e.id)}) | ${cell(e.name)}${e.supported === false ? ' *(not supported)*' : ''} | ${cell(e.unit)} | ${cell((e.ui || []).join('; '))} | ${cell(e.fn)} | ${e.supported === false ? '– (not produced)' : cell(e.methodLabel)} | ${e.supported === false ? '–' : cell(e.levelLabel)} | ${cell(e.refStatus)} |`);
    }
    L.push('');
  }
  L.push('## Entries', '');
  for (const c of cats) {
    L.push(`### ${R.CATEGORIES[c] || c}`, '');
    for (const e of all.filter(x => x.cat === c)) {
      L.push(`<a id="${anchor(e.id)}"></a>`, `#### ${e.name} — \`${e.id}\``, '');
      if (e.supported === false) L.push('**Not supported by Argus.**', '');
      L.push(`${e.simple}`, '');
      const rows = [
        ['Module (category)', R.CATEGORIES[e.cat] || e.cat],
        ['UI location', (e.ui || []).join('; ')],
        ['Internal variable / ID', `\`${e.id}\``],
        ['Source file', e.file ? `\`${e.file}\`` : '–'],
        ['Function', e.fn ? `\`${e.fn}\`` : '–'],
        ['Purpose', e.purpose],
        ['Input dataset', e.source],
        ['Actual calculation', e.tech],
        ['Formula', e.formula ? `\`${e.formula}\`` : '–'],
        ['Measurement unit', e.unit],
        ['Numerator', e.num],
        ['Denominator', e.den],
        ['Aggregation method', e.agg && e.agg !== 'none' ? e.agg : '–'],
        ['Spatial calculation', e.spatial],
        ['Temporal calculation', e.temporal],
        ['Thresholds / classification', e.thresholds],
        ...(e.param ? [['Default', e.param.def], ['Accepted range', e.param.range], ['Effect of a higher value', e.param.up], ['Effect of a lower value', e.param.down], ['Effect on the results', e.param.effect]] : []),
        ['Missing data handling', e.missing],
        ['Rounding', e.rounding],
        ['Interpretation', e.interpret],
        ['Worked example', e.example],
        ['Calculation method', e.method],
        ['Methodology label', e.supported === false ? '– (not produced by Argus)' : e.methodLabel],
        ['Data type', e.supported === false ? '–' : e.levelLabel],
        ['Confidence', e.confidence],
        ['Reference status', e.refStatus],
        ['Verified against the code', e.verified],
        ['Methodology version', e.since],
        ...(e.news ? [['New or changed', R.newsText(e)]] : []),
        ['Related metrics', (e.related || []).map(r => `[\`${r}\`](#${anchor(r)})`).join(', ')],
      ];
      L.push('| Field | Value |', '|---|---|');
      for (const [k, v] of rows) L.push(`| ${k} | ${cell(v)} |`);
      L.push('');
      if (list(e.inputs)) { L.push('Input variables:', '', bullets(e.inputs.map(i => `\`${i.name}\` — ${i.meaning}${i.source && i.source !== e.source ? ` (${i.source})` : ''}`)), ''); }
      if (list(e.assumptions)) { L.push('Assumptions:', '', bullets(e.assumptions), ''); }
      if (list(e.limitations)) { L.push('Limitations:', '', bullets(e.limitations), ''); }
      if (list(e.refs)) { L.push('Existing references:', '', bullets(e.refs.map(refLine)), ''); }
    }
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

// ------------------------------------------------------------------ reference register
function register() {
  const by = citedBy();
  const refs = Object.entries(R.REFERENCES);
  const L = [];
  L.push('# Methodology & References — reference register', '');
  L.push(`Generated from the metric registry (\`app/modules/explain/lib/metrics/registry.js\`, methodology version **${LAT}**) by \`scripts/gen-metric-docs.js\`. Do not edit by hand.`, '');
  L.push('## How to read this register', '');
  L.push('Argus separates four things for every figure (Methodology & References screen):', '');
  L.push('1. **Data source** — where the observation came from (traffic map tiles, OpenStreetMap, an imported survey, user GIS data, project-generated data).');
  L.push('2. **Calculation source** — the computation (percentage, length-weighted mean, spatial intersection, pixel classification, temporal aggregation, statistics, clustering).');
  L.push('3. **Scientific or technical reference** — a publication or official document that supports a named part of the method. Listed below with its verification status.');
  L.push('4. **Argus-specific methodology** — custom formulas, weights, thresholds and algorithms developed for Argus. They are labelled as such; no reference below makes them an industry standard.', '');
  L.push('Reference status:', '');
  L.push('* **verified** — bibliographic details and the cited content were checked on a primary or official source on the access date;');
  L.push('* **bibliographic** — the publication exists as cited, but the specific content was not checked;');
  L.push('* **pending** — not checked yet; not used as support for any method.', '');
  L.push('Argus does **not** derive vehicle counts, traffic volume, demand, capacity, measured speed, travel time or level of service from traffic colours. Those figures are listed in the calculation inventory as *not supported*, with the reason. The travel times, delays and speeds of subpaths are not among them: they have another source, the Mapbox Directions API (entries `tt.*`).', '');
  L.push('## Methodology labels', '', '| Label | Entries |', '|---|---|');
  for (const [k, v] of Object.entries(R.LABELS)) L.push(`| ${v} | ${R.list().filter(e => e.label === k).length} |`);
  L.push('', '## Data types', '', '| Type | Meaning | Entries |', '|---|---|---|');
  for (const [k, v] of Object.entries(R.LEVELS)) L.push(`| ${v.label} | ${cell(v.meaning)} | ${R.list().filter(e => e.level === k).length} |`);
  L.push('', '## References', '');
  L.push('| Key | Reference | Author or organisation | Year | Edition / version | Section verified | URL or DOI | Accessed | Status | Relevance | Cited by |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [k, r] of refs) {
    const ids = (by.get(k) || []).map(id => `\`${id}\``).join(', ');
    L.push(`| \`${k}\` | ${cell(r.title)} | ${cell(r.author)} | ${cell(r.year)} | ${cell(r.edition)} | ${cell(r.section)} | ${cell(r.url)} | ${cell(r.accessed)} | ${cell(r.status)} | ${cell(r.relevance)} | ${ids || '– (listed for context only)'} |`);
  }
  L.push('', '## Methodology version history', '', '| Version | Date | Changes |', '|---|---|---|');
  for (const h of R.HISTORY) L.push(`| ${h.version} | ${h.date} | ${cell(h.changes)} |`);
  L.push('', 'Exports and the explanation panels state the methodology version a result was produced with, so older results keep their method when the registry changes.', '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

function main() {
  const files = [[OUT.inventory, inventory()], [OUT.register, register()]];
  if (process.argv.includes('--check')) {
    const stale = files.filter(([f, txt]) => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== txt).map(([f]) => path.relative(ROOT, f));
    if (stale.length) { console.error(`Out of date (run npm run docs:metrics): ${stale.join(', ')}`); process.exit(1); }
    console.log('Metric documents are up to date.');
    return;
  }
  for (const [f, txt] of files) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, txt);
    console.log(`${path.relative(ROOT, f)}: ${txt.split('\n').length} lines`);
  }
}
if (require.main === module) main();
module.exports = { inventory, register, OUT };
