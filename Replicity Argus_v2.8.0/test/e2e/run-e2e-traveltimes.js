#!/usr/bin/env node
'use strict';
// End-to-end test of the Travel times screen in the real app window. The sample project holds a week of simulated
// readings (test/support/sample-project.js). Every figure on the screen is worked out here a second time, directly from
// the values the readings were made with, and compared with the text in the window.
//   node test/e2e/run-e2e-traveltimes.js [figures] [select] [import] [export] [chat] [gemini] [damaged]
// The parts do not depend on each other: each has its own project and settings, and two run side by side.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, T, same, click, by, put, js, answer, say, exportFrom, START, launch: run, runParts } = require('../support/window');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-tt-'));
const launch = (part, steps, env) => run(WORK, part, steps, env);
// Waits until the figures of the current filter are drawn.
const READY = { waitFor: "A.tt.r && !document.querySelector('#ttBody').classList.contains('lv-loading') && document.querySelector('[data-kpi=travel] .v')", timeout: 15000 };
const settle = [{ wait: 250 }, READY, { wait: 250 }];

// ---------- the figures a second time ----------
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0), mean = (l, f) => sum(l, f) / l.length;
const g = (v, d) => { const [a, b] = Math.abs(v).toFixed(d).split('.'); return a.replace(/\B(?=(\d{3})+$)/g, ',') + (b ? '.' + b : ''); };   // enough for values below 100,000
const signed = (v, d, unit) => (v < 0 && +Math.abs(v).toFixed(d) ? '−' : +Math.abs(v).toFixed(d) ? '+' : '') + g(v, d) + unit;
function figures(rows, expected, subpaths) {
  const typ = sum(rows, x => x.typ), slow = s => subpaths.filter(id => { const l = rows.filter(x => x.id === id); return l.length && l.filter(x => x.dur >= x.typ * (1 + s.slow / 100)).length / l.length >= s.share / 100; }).length;
  return { n: rows.length, travel: g(mean(rows, x => x.dur / 60), 2) + ' min', typical: g(typ / rows.length / 60, 2) + ' min', delay: signed(mean(rows, x => (x.dur - x.typ) / 60), 2, ' min'), delayPct: signed(100 * sum(rows, x => x.dur - x.typ) / typ, 1, '%'),
    speed: g(mean(rows, x => x.dist / 1000 / (x.dur / 3600)), 1) + ' km/h', coverage: g(100 * rows.length / expected, 1) + '%', slow };
}
const kpis = (f, label) => ['travel', 'typical', 'delay', 'delayPct', 'speed'].map(k => check(same(`[data-kpi=${k}] .v`, f[k]), `${label}: ${k} is ${f[k]}`));

const OPEN = [click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 }, by('.rail-btn', '/Travel/'), READY, { wait: 500 }];

async function main() {
  const { build, TZ } = require('../support/sample-project'), ST = require('../../app/modules/traveltimes/lib/ttstore'), SCH = require('../../app/core/lib/schedule'), { collectorFiles } = require('../../app/modules/traveltimes/lib/ttexport');
  fs.mkdirSync(WORK, { recursive: true });
  const env = { ARGUS_BG: '1', ARGUS_MOCK_TILES: 'http://127.0.0.1:9', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_OVERPASS_GAP_MS: '0', ARGUS_MAPBOX_URL: 'http://127.0.0.1:9', ARGUS_MAPBOX_ACCESS_TOKEN: '', MAPBOX_ACCESS_TOKEN: '', TZ: process.env.ARGUS_TEST_TZ || 'Asia/Kolkata' };
  const t0 = Date.now(), PARTS = {}, after = [];
  const seed = (part, o) => { const s = build(path.join(WORK, part, 'projects'), o), rows = [...s.expected].map(([k, v]) => { const [id, t] = k.split('|'), p = SCH.localParts(+t, TZ); return Object.assign({ id, t: +t, date: p.date, min: p.min, dow: SCH.weekday(p.date) }, v); }); return Object.assign(s, { rows, ids: s.items.map(i => i.id) }); };

  // ================================================================= figures, explanations, filters, settings, export
  PARTS.figures = () => {
    const s = seed('figures', { days: 7 }), all = figures(s.rows, 1400, s.ids), at = f => figures(s.rows.filter(f), 1, s.ids);
    const eve = at(x => x.min >= 1020 && x.min <= 1260), mon = at(x => x.dow === 1), north = at(x => ['SP0001', 'SP0002'].includes(x.id)), one = at(x => x.id === 'SP0003'), day = at(x => x.date === s.to);
    // Reads every key figure, opens its explanation and its calculation, and compares the result with the card.
    const breakdowns = `(async () => { const nap = ms => new Promise(r => setTimeout(r, ms)), bad = []; for (const k of document.querySelectorAll('.db-kpi')) { const v = k.querySelector('.v').innerText; k.querySelector('.ex-ico').click(); await nap(60); const d = document.querySelector('.ex-calc'); d.open = true; await nap(80); const r = d.querySelector('.ex-result'), c = d.querySelector('.ex-check'); if (!r || !(' ' + r.innerText + ' ').includes(v) || !c || !c.classList.contains('ok')) bad.push([k.dataset.kpi, v, r && r.innerText]); A.explain.close(); } return bad.length ? bad : true; })()`;
    after.push(() => {
      const dir = path.join(WORK, 'figures', 'saved'), f = fs.existsSync(dir) ? fs.readdirSync(dir) : [], csv = f.find(x => /readings.*\.csv$/.test(x)), zip = f.find(x => /\.zip$/.test(x));
      if (!csv || !zip) return [{ name: `figures: files written (${f.join(', ')})`, ok: false }];
      const l = fs.readFileSync(path.join(dir, csv), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).map(x => x.split(',')), h = l[0].indexOf('duration_s'), st = l[0].indexOf('status'), ok = l.slice(1).filter(x => x[st] === 'OK');
      return [{ name: 'figures: the CSV of all readings has one row per reading, failed ones included', ok: l.length - 1 === 1372 && ok.length === s.rows.length }, { name: 'figures: the travel times in the CSV add up to those of the readings', ok: Math.abs(sum(ok, x => +x[h]) - sum(s.rows, x => x.dur)) < 0.01 }];
    });
    return launch('figures', [...START,
      check(`/1,372 travel-time readings/.test(${T('.pcard')}) && !/No snapshots/.test(${T('.pcard')}) || ${T('.pcard')}`, 'the project card counts the readings'), ...OPEN,
      { shot: '01-top' }, check("getComputedStyle(document.querySelector('#timebar')).display === 'none' && document.querySelector('#body').getBoundingClientRect().bottom === innerHeight", 'the snapshot player is not shown on this screen'),
      check("(() => { const r = document.querySelector('#rail').getBoundingClientRect(), b = [...document.querySelectorAll('.rail-btn')].pop().getBoundingClientRect(); return b.bottom <= r.bottom + 1; })()", 'the whole side bar fits, Manual included'),
      check(`/Not real traffic/.test(${T('#ttNotes')})`, 'simulated readings are announced'), ...kpis(all, 'all readings'), check(same('[data-kpi=coverage] .v', all.coverage), `coverage is ${all.coverage}`),
      check(same('[data-kpi=consistent] .v', `${all.slow({ slow: 25, share: 50 })} of 4`), 'consistently slow subpaths'),
      check(breakdowns, 'every key figure equals the result of its own calculation'),
      check("document.querySelectorAll('.db-chart svg').length === 4 && document.querySelectorAll('.chart-note').length >= 4 || [document.querySelectorAll('.db-chart svg').length, document.querySelectorAll('.chart-note').length]", 'four charts, each with what it tells'),
      check("(r => r.hours.reduce((a, h) => a + h.n, 0) === r.totals.n && r.days.reduce((a, d) => a + d.n, 0) === r.totals.n && r.items.reduce((a, i) => a + i.n, 0) === r.totals.n && r.slots.reduce((a, s) => a + s.n, 0) === r.totals.n)(A.tt.r)", 'every chart is drawn from the same readings'),
      // filters
      by('#ttFilters .seg button', '/Evening/'), ...settle, ...kpis(eve, 'evening peak'), check(`/17:00–21:00/.test(${T('#ttSub')})`, 'the heading names the time window'), by('#ttFilters .seg button', '/All day/'), ...settle,
      by('#ttFilters .chip', '/Mon/'), ...settle, ...kpis(mon, 'Mondays').slice(0, 2), by('#ttFilters .chip', '/Mon/'), ...settle,
      click('[data-pick=routes]'), { wait: 250 }, click('.tt-pick [data-v="North road"]'), { wait: 100 }, by('.tt-pick button', '/Show/'), ...settle, ...kpis(north, 'one route').slice(0, 3), check(`document.querySelector('[data-pick=routes]').innerText.trim() === '1 of 2' && A.tt.r.items.length === 2`, 'the route filter shows two subpaths'),
      click('[data-pick=routes]'), { wait: 250 }, by('.tt-pick button', '/no filter/'), { wait: 100 }, by('.tt-pick button', '/Show/'), ...settle,
      click('[data-pick=ids]'), { wait: 250 }, click('.tt-pick [data-v="SP0003"]'), { wait: 100 }, { key: 'Escape' }, ...settle, ...kpis(one, 'one subpath').slice(0, 3),
      click('[data-pick=ids]'), { wait: 250 }, by('.tt-pick button', '/no filter/'), { wait: 100 }, { key: 'Escape' }, ...settle,
      put('#ttFilters input[aria-label="First day"]', s.to), ...settle, ...kpis(day, 'one day').slice(0, 3), click('#ttMore'), { wait: 300 }, check(`(t => (t.includes(${JSON.stringify(SCH.toDMY(SCH.addDays(s.to, -1)))}) && /matched pairs/.test(t)) || t)(${T('.uyr')})`, 'a chosen day is compared with the day before'), click('#ttMore'), { wait: 200 },
      by('#ttFilters button', '/All days/'), ...settle, check(same('[data-kpi=travel] .v', all.travel), 'without filters the first figures are back'),
      // limits
      click('#ttSet'), { wait: 400 }, put('.modal [data-k=slowPct]', '0'), by('.modal button', '/^Save/'), { wait: 300 }, check(`/whole number from 1 to 500/.test(${T('.modal')})`, 'a limit outside its range is refused with the range'),
      put('.modal [data-k=slowPct]', '10'), put('.modal [data-k=consistentPct]', '20'), by('.modal button', '/^Save/'), { wait: 500 }, ...settle, check(same('[data-kpi=consistent] .v', `${all.slow({ slow: 10, share: 20 })} of 4`), 'new limits change the consistently slow subpaths'),
      check(breakdowns, 'the calculations use the new limits'), click('#ttSet'), { wait: 400 }, by('.modal button', '/Reset/'), { wait: 500 }, ...settle, check(same('[data-kpi=consistent] .v', `${all.slow({ slow: 25, share: 50 })} of 4`), 'the defaults are back'),
      // export
      ...exportFrom('Travel times', '/Every reading/'), { wait: 1200 }, ...exportFrom('Travel times', '/Everything/'), { wait: 1800 }, { shot: '02-end' },
      { quit: true },
    ], env);
  };

  // ================================================================= selecting and comparing subpaths, two periods, records
  PARTS.select = () => {
    const s = seed('select', { days: 7, still: true }), of = id => figures(s.rows.filter(x => x.id === id), 1, [id]), s2 = of('SP0004'), failed = 1372 - s.rows.length;
    const lines = id => `document.querySelectorAll('.db-chart[data-id="${id}"] svg path[stroke]').length`, det = `(document.querySelector('.tt-det') || { innerText: '' }).innerText`;
    return launch('select', [...START, ...OPEN,
      check("[...document.querySelectorAll('.tt-li b, .tt-li')].length > 0 && document.querySelector('.tt-li').dataset.id === 'SP0004'", 'the list beside the map starts with the largest delay'),
      click('.tt-li[data-id="SP0004"]'), { wait: 900 }, { shot: '01-one' }, check(`${JSON.stringify([s2.travel, s2.typical, s2.delay, s2.delayPct, s2.speed])}.every(x => ${det}.includes(x)) || ${det}`, 'the details show the figures of that subpath'),
      check(`(() => { const r = document.querySelector('[data-row="SP0004"]').innerText; return ${JSON.stringify([s2.travel, s2.typical, s2.delay, s2.delayPct, s2.speed])}.every(x => r.includes(x)) || r; })()`, 'the table shows the same figures'),
      check(`(async () => { const nap = ms => new Promise(r => setTimeout(r, ms)), bad = []; let n = 0; for (const b of [...document.querySelectorAll('.tt-det .ex-ico')]) { b.click(); await nap(40); const d = document.querySelector('.ex-calc'); if (d) { d.open = true; await nap(60); const c = d.querySelector('.ex-check'); if (d.querySelector('.ex-result')) n++; if (c && !c.classList.contains('ok')) bad.push(b.title); } A.explain.close(); } return bad.length ? bad : n >= 14 || n; })()`, 'the calculations of its figures agree with what is shown'),
      check(`/Only S2/.test(${T('[data-legend=hours]')}) || /Only/.test(${T('[data-legend=hours]')})`, 'the charts say that they show one subpath'),
      js("document.querySelector('.tt-li') || 0; document.querySelector('[data-sel=\"SP0003\"]').click()"), { wait: 500 }, js("document.querySelector('[data-sel=\"SP0001\"]').click()"), { wait: 900 }, { shot: '02-three' },
      check("A.tt.on.length === 3 && new Set(A.tt.on.map(i => A.tt.color.get(i))).size === 3", 'three subpaths, three colours'), check(`document.querySelector('[data-legend=hours]').querySelectorAll('.db-legend span').length === 3`, 'a legend names each line'),
      js("window._c = A.tt.color.get('SP0001'); document.querySelector('[data-sel=\"SP0003\"]').click()"), { wait: 500 }, check("A.tt.on.length === 2 && A.tt.color.get('SP0001') === window._c", 'a line keeps its colour when another one is taken away'),
      by('[data-legend=hours] button', '/Speed/'), { wait: 400 }, check("A.tt.cmpBy === 'speed' && document.querySelector('[data-legend=rounds] button.on').innerText === 'Speed'", 'the charts can compare another figure'),
      by('[data-card=hours] .seg button', '/Table/'), { wait: 400 }, check("document.querySelectorAll('[data-table=hours] tbody tr').length === A.tt.r.heat.bins.length", 'the chart has a table view'), by('[data-card=hours] .seg button', '/Chart/'), { wait: 400 },
      js("document.querySelector('[data-row=\"SP0002\"]').click()"), { wait: 500 }, js("document.querySelector('[data-row=\"SP0002\"]').click()"), { wait: 500 }, check("A.tt.on.length === 0 && document.querySelectorAll('.tt-li').length === 4", 'a second click clears the choice'),
      by('[data-card=map] .seg button', '/Speed/'), { wait: 400 }, check("document.querySelector('.tt-side-h').innerText.includes('Slowest first') && /km\\/h/.test(document.querySelector('[data-card=map] .lv-legend').innerText)", 'the map can be coloured by another figure'), by('[data-card=map] .seg button', '/Delay/'), { wait: 300 },
      by('#ttTable .tt-sort', '/^Subpath/'), { wait: 300 }, check("(l => l.join() === l.slice().sort().join() || l)([...document.querySelectorAll('#ttTable tbody tr')].map(r => r.children[1].innerText.toLowerCase()))", 'the table sorts by the clicked column'),
      // records
      by('#ttRec .seg button', '/Failed/'), { wait: 700 }, check(`document.querySelectorAll('#ttRec tbody tr').length === ${failed}`, `the records list the ${failed} failed readings`),
      check(`(t => /Mapbox did not answer in time/.test(t) && !/ReadTimeout/.test(t) || t)(${T('#ttRec')})`, 'the list says in words why a reading failed'), js("document.querySelector('#ttRec tbody tr').click()"), { wait: 500 },
      check(`(t => /Result\\s*Mapbox did not answer in time \\(ReadTimeout\\)/.test(t) || t)(${T('.modal')})`, 'its window adds the status that is stored and exported'), { key: 'Escape' }, { wait: 300 }, by('#ttRec .seg button', '/All/'), { wait: 700 },
      check(`(t => /Possibly without live traffic\\s*4\\b/.test(t) && /Without congestion level\\s*4\\b/.test(t) || t)(${T('[data-card=quality]')})`, 'the last round had no live traffic: its 4 readings are counted'),
      check(`(t => t.includes('Mapbox did not answer in time: ${failed} readings') || t)(${T('[data-card=quality]')})`, 'the data quality card names the reasons in words'),
      js("document.querySelector('#ttRec tbody tr').click()"), { wait: 500 }, check(`(t => /Live traffic\\s*possibly missing: the travel time equals the typical one/.test(t) && /unknown [\\d.]+ km/.test(t) || t)(${T('.modal')})`, 'such a reading says so'), { key: 'Escape' }, { wait: 300 },
      check(`/1–100 of 1,372/.test(${T('#ttRec')})`, 'long lists come in pages'), by('#ttRec button', '/Older/'), { wait: 700 }, check(`/101–200 of 1,372/.test(${T('#ttRec')})`, 'the next page'),
      js("document.querySelector('#ttRec tbody tr').click()"), { wait: 500 }, { shot: '03-record' }, check(`(t => /duration_typical/.test(t) && /Calculated by Argus/i.test(t) && /traveltimes\\/obs\\//.test(t) && !/Live traffic/.test(t) || t)(${T('.modal')})`, 'a record separates the values of Mapbox from the calculated ones and names its file'), { key: 'Escape' }, { wait: 300 },
      // two periods
      click('#ttCmp'), { wait: 300 }, by('.menu .mi', '/Choose days/'), { wait: 400 }, put('.modal input[type=date]', s.from), js(`const l = document.querySelectorAll('.modal input[type=date]'); l[1].value = ${JSON.stringify(s.from)}`), by('.modal button', '/^Compare/'), { wait: 400 }, ...settle, { shot: '04-compare' },
      check("(c => c.pairs > 150 && Math.abs(c.diff.travel - (c.a.travel - c.b.travel)) < 1e-9 && !!document.querySelector('[data-card=compare]'))(A.tt.r.compare)", 'two periods are compared over matched pairs only'), check("!!document.querySelector('#ttTable th:last-child') && /A to B/.test(document.querySelector('#ttTable thead').innerText)", 'the table shows the change of each subpath'),
      by('#ttNotes button', '/Stop comparing/'), { wait: 300 }, ...settle, check("!A.tt.r.compare && !document.querySelector('[data-card=compare]')", 'the comparison can be ended'),
      // a small window
      { resize: [1024, 640] }, { wait: 900 }, { shot: '05-small' }, check("(b => b.scrollWidth <= b.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth || [b.scrollWidth, b.clientWidth, document.documentElement.scrollWidth])(document.querySelector('#ttScroll'))", 'nothing is cut off in a window of 1024 × 640'),
      check("(() => { const r = document.querySelector('#rail').getBoundingClientRect(), b = [...document.querySelectorAll('.rail-btn')].pop().getBoundingClientRect(); return b.bottom <= r.bottom + 1 || [b.bottom, r.bottom]; })()", 'the side bar fits there, too'),
      { quit: true },
    ], env);
  };

  // ================================================================= empty project, import of the collector script's files, Dashboard
  PARTS.import = () => {
    seed('import', { days: 0, name: 'Empty project' });
    const s = build(path.join(WORK, 'source'), { days: 2 }), rows = [...s.expected.values()], all = figures(rows, 1, s.items.map(i => i.id));
    const dir = path.join(WORK, 'linktt'); fs.mkdirSync(dir, { recursive: true });
    const files = [...collectorFiles(ST.readDefs(s.pdir), ST.readings(s.pdir, {}).rows, ST.readGeoms(s.pdir))].filter(([n]) => !/combined/.test(n)).map(([n, parts]) => { const f = path.join(dir, n); fs.writeFileSync(f, typeof parts === 'string' ? parts : [...parts].join('')); return f; });
    return launch('import', [...START, check(`/No snapshots yet/.test(${T('.pcard')})`, 'the card of an empty project says so'), click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 }, by('.rail-btn', '/Travel/'), { waitFor: "document.querySelector('.tt-empty')", timeout: 10000 }, { wait: 400 }, { shot: '01-empty' },
      check(`/No travel times yet/.test(${T('.tt-empty')}) && /4 subpaths ready/.test(${T('.tt-empty')}) && document.querySelector('#ttCmp').disabled`, 'an empty project explains what to do'),
      ...exportFrom('Travel times'), check("(l => l.length === 2 && l[1].classList.contains('disabled') && /no travel times yet/.test(l[1].innerText))([...document.querySelectorAll('.menu .mi')])", 'and has no travel times to export'), { key: 'Escape' }, { wait: 200 },
      click('#ttImp'), { waitFor: "document.querySelector('#ttImpGo')", timeout: 20000 }, { wait: 300 }, { shot: '02-import' }, check(`/New readings/.test(${T('.modal')}) && /Import ${rows.length.toLocaleString('en-IN')} readings|Import [\\d,]+ readings/.test(${T('#ttImpGo')}) && A.tt.stats.readings === 0`, 'the import shows what it found before anything is stored'),
      click('#ttImpGo'), { wait: 1500 }, ...settle, { shot: '03-imported' }, ...kpis(all, 'imported'), check("(m => m.linktt > 0 && !m.mapbox)(A.tt.r.meta.sources)", 'imported readings keep their source'),
      check(`(t => /imported/i.test(t) && /Possibly without live traffic\\s*0\\b/.test(t) && new RegExp('Without congestion level\\\\s*${rows.length}\\\\b').test(t) || t)(${T('[data-card=quality]')})`, 'the data quality card names the import; imported readings have no congestion levels'),
      click('#ttImp'), { waitFor: "document.querySelector('#ttImpGo')", timeout: 20000 }, { wait: 300 }, check(`document.querySelector('#ttImpGo').disabled && /Already in this project/.test(${T('.modal')}) || ${T('.modal')}.slice(0, 200)`, 'the same files are not counted twice'), { key: 'Escape' }, { wait: 300 },
      by('.rail-btn', '/Dashboard/'), { waitFor: "document.querySelector('[data-card=traveltimes]')", timeout: 15000 }, { wait: 600 }, { shot: '04-dashboard' }, check(same('[data-card=traveltimes] [data-kpi=travel] b', all.travel), 'the Dashboard shows the same average travel time'), check(`(t => /What the readings show: The largest delay was at \\d\\d:\\d\\d/.test(t) && !/two lines/.test(t) || t)(${T('[data-card=traveltimes]')})`, 'the card gives findings, not a note about a chart it does not have'),
      check(`/travel-time reading/.test(${T('#chat .msgs')}) && !!document.querySelector('#chat [data-act=traveltimes]') || ${T('#chat .msgs')}`, 'Ask Argus says where the travel times are'), click('#dbTT'), READY, { wait: 300 }, check("A.S.view === 'traveltimes'", 'the card opens the screen'),
      { quit: true },
    ], Object.assign({}, env, { ARGUS_OPEN_LINKTT: files.join(path.delimiter) }));
  };

  // ================================================================= export window, package and report of a project that has travel times but no snapshots
  PARTS.export = () => {
    const s = seed('export', { days: 3 }), all = figures(s.rows, 588, s.ids), day = s.rows.filter(x => x.date === s.to), pv = T('.ex-preview'), go = [click('#exGo'), { waitFor: "!document.querySelector('.exportm')", timeout: 20000 }, { wait: 300 }];
    after.push(() => {
      const { ZipFile } = require('../../app/core/lib/zip'), { readTable } = require('../../app/core/lib/tableread'), dir = path.join(WORK, 'export', 'saved'), f = fs.existsSync(dir) ? fs.readdirSync(dir) : [], ok = (name, v) => ({ name: `export: ${name}${v === true ? '' : ` (${JSON.stringify(v)})`}`, ok: v === true });
      const one = re => { const n = f.filter(x => re.test(x)); return n.length === 1 ? path.join(dir, n[0]) : null; }, html = one(/\.html$/), pdf = one(/\.pdf$/), readings = one(/readings.*\.csv$/), subpaths = one(/by_subpath.*\.csv$/), pack = one(/project\.zip$/);
      if (!html || !pdf || !readings || !subpaths || !pack) return [ok('every file was written', f)];
      const text = fs.readFileSync(html, 'utf8').replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), rows = x => readTable(fs.readFileSync(x), x).sheets[0].rows, z = new ZipFile(pack), names = z.entries.map(e => e.name);
      const sub = rows(subpaths), at = sub[0].indexOf('mean_travel_time_min'), wb = readTable(z.readEntry(z.entries.find(e => e.name === 'report.xlsx')), 'report.xlsx').sheets.find(x => x.name === 'Travel Times');
      return [ok('the report shows the figures of the readings', [all.travel, all.typical, all.delay, all.delayPct, all.speed].every(v => text.includes(v)) || text.slice(0, 900)), ok('the report names the test readings and says that there are no snapshots', /588 travel-time readings come from a test server/.test(text) && /No snapshots match this selection/.test(text)),
        ok('the PDF is a PDF with content', fs.readFileSync(pdf).subarray(0, 4).toString() === '%PDF' && fs.statSync(pdf).size > 30000), ok('one row per reading of the chosen day', rows(readings).length - 1 === 196 || rows(readings).length - 1),
        ok('one row per subpath, with the average of its readings', sub.length === 5 && s.ids.every((id, k) => Math.abs(+sub.find(r => r.includes(id))[at] - mean(s.rows.filter(x => x.id === id), x => x.dur / 60)) < 0.0006)),
        ok('the package holds the travel times as files and in the workbook', ['readings.csv', 'subpaths.csv', 'times_of_day.csv', 'routes.geojson', 'columns.csv', 'metadata.json'].every(n => names.includes('traveltimes/' + n)) && !!wb && wb.rows.length === 8 || [names.filter(n => /travel/.test(n)), wb && wb.rows.length])];
    });
    return launch('export', [...START, click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 },
      js("A.openExport('xlsx')"), { wait: 900 }, check(`/0 snapshots/.test(${pv}) && /This format needs snapshots/.test(${pv}) && document.querySelector('#exGo').disabled || ${pv}`, 'a workbook without snapshots is not offered, the travel times are'),
      by('.ex-preview button', '/Travel times/'), { wait: 700 }, { shot: '01-dialog' }, check(`/^588 readings in this selection/.test(${pv}) && /test server/.test(${pv}) && !document.querySelector('#exGo').disabled && /3 days/.test(document.querySelector('.ex-filters select').innerText) || ${pv}`, 'the window counts the readings and their days'),
      check("[...document.querySelectorAll('.ex-filters label')].filter(x => x.offsetParent).map(x => x.innerText).join() === 'Dates,Time of day'", 'only filters that apply are offered'),
      put('.ex-filters select', 'range'), { wait: 500 }, check(`[...document.querySelectorAll('.ex-filters input[type=date]')].map(x => x.value).join() === '${s.from},${s.to}'`, 'the range starts with the days of the readings'),
      put('.ex-filters input[type=date]', s.to), { wait: 700 }, check(`/^196 readings/.test(${pv}) || ${pv}`, 'the dates apply'), put('.ex-opts select', 'readings-csv'), { wait: 100 }, ...go,
      js("A.openExport('traveltimes')"), { wait: 900 }, put('.ex-filters select', 'range'), put('.ex-filters input[type=date]', '2020-01-01'), js("const e = document.querySelectorAll('.ex-filters input[type=date]')[1]; e.value = '2020-01-02'; e.dispatchEvent(new Event('change'))"), { wait: 700 },
      check(`/^0 readings/.test(${pv}) && document.querySelector('#exGo').disabled || ${pv}`, 'without readings nothing can be exported'), put('.ex-filters select', 'all'), put('.ex-opts select', 'summary-csv'), { wait: 700 }, ...go,
      js("A.openExport('project')"), { wait: 900 }, ...go,
      by('.rail-btn', '/Dashboard/'), { waitFor: "document.querySelector('[data-card=traveltimes]')", timeout: 15000 }, { wait: 500 }, ...exportFrom('Dashboard'), { shot: '02-menu' },
      check("(l => l === '0,0,0,1,1' || l)([...document.querySelectorAll('.menu .mi')].map(x => +x.classList.contains('disabled')).join())", 'the Dashboard offers the report, not the snapshot tables'),
      by('.menu .mi', '/Report .HTML/'), { waitFor: "/Report saved.*html/.test(document.body.innerText)", timeout: 20000 }, ...exportFrom('Dashboard', '/Report .PDF/'), { waitFor: "/Report saved.*pdf/.test(document.body.innerText)", timeout: 30000 }, { wait: 200 },
      { quit: true },
    ], env);
  };

  // ================================================================= Ask Argus: travel times on this PC, open questions to Claude (here a server of this test)
  PARTS.chat = async () => {
    const s = seed('chat', { days: 3 }), of = f => figures(s.rows.filter(f), 1, s.ids), all = of(() => true), sub = id => of(x => x.id === id), s1 = sub('SP0003'), s2 = sub('SP0004'), n1 = sub('SP0001'), d1 = SCH.addDays(s.to, -1);
    const dm = d => `${+d.slice(8)} ${['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][+d.slice(5, 7) - 1]}`, hour = x => Math.floor(x.min / 60), asked = [];
    const nine = of(x => x.id === 'SP0001' && hour(x) === 9), eve = of(x => x.date === s.to && x.min >= 1020 && x.min <= 1200);
    const pct = l => 100 * sum(l, x => x.dur - x.typ) / sum(l, x => x.typ), top = [...new Set(s.rows.map(hour))].sort((a, b) => pct(s.rows.filter(x => hour(x) === b)) - pct(s.rows.filter(x => hour(x) === a)))[0], peak = of(x => hour(x) === top), hh = String(top).padStart(2, '0');
    // Two days: only where both have a reading of the same subpath at the same time.
    const key = x => x.id + '|' + x.min, on = d => new Set(s.rows.filter(x => x.date === d).map(key)), [ka, kb] = [on(d1), on(s.to)], both = d => figures(s.rows.filter(x => x.date === d && ka.has(key(x)) && kb.has(key(x))), 1, s.ids), pairs = [...ka].filter(k => kb.has(k)).length;
    const srv = require('http').createServer((req, res) => {
      let b = ''; req.on('data', d => { b += d; });
      req.on('end', () => { asked.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify({ answer: 'An answer of the test server.', show_date: '', show_time: '', focus_road: '', show_subpath: 'S1' }) }], usage: { input_tokens: 1, output_tokens: 1 } })); });
    });
    await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
    after.push(() => { const b = asked[0] || { system: [{}, { text: '' }], messages: [{ content: '' }] }; return [{ name: `chat: one question went to Claude, with the travel times of the project (${asked.length})`, ok: asked.length === 1 && b.system[1].text.includes('TRAVEL TIMES OF SUBPATHS') && b.system[1].text.includes(`travel time ${all.travel}, typical time ${all.typical}, delay ${all.delay} (${all.delayPct})`) }, { name: 'chat: and with the selection of the open screen', ok: /Travel times screen is open with this selection: all days · all day · 1 subpath/.test(b.messages[b.messages.length - 1].content) }]; });
    const has = (label, ...parts) => check(`(t => ${JSON.stringify(parts)}.every(p => t.includes(p)) || t)(${answer})`, label), row = f => `${f.travel} ${f.typical} ${f.delayPct}`, open = "[...[...document.querySelectorAll('#chat .msg.bot')].pop().querySelectorAll('button')].pop().click()";
    const r = await launch('chat', [...START, click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { waitFor: "/588/.test(document.querySelector('#chat').innerText)", timeout: 10000 },
      has('the greeting names the readings', 'no snapshots of the traffic map yet, but 588 travel-time readings'), check("[...document.querySelectorAll('#chat .chips .chip')].map(x => x.innerText).join('|') === 'Travel times|Largest delay by subpath|When is the delay largest'", 'only suggestions that work here'),
      ...say('Travel times'), has('travel times: the averages of all readings', `A trip took ${all.travel} on average`, `${all.delay.slice(1)} or ${all.delayPct.slice(1)} longer than typical (${all.typical})`, `${s.rows.length} valid readings`, 'Not real traffic: 588 of these readings come from a test server', 'it is not free flow'),
      ...say('largest delay by subpath'), has('subpaths by delay, each with its figures', `Lake ${row(s2)} ${s2.speed}`, `Mill Corner ${row(s1)} ${s1.speed}`, `Station ${row(n1)} ${n1.speed}`), check(`(t => t.indexOf('S2 Mill') < t.indexOf('S1 Fort') && t.indexOf('S1 Fort') < t.indexOf('N2 Station') && t.indexOf('N2 Station') < t.indexOf('N1 Mill') || t)(${answer})`, 'the largest delay is first'), { shot: '01-ranking' },
      ...say('travel time of N1 at 9 am'), has('one subpath at one time of day', 'N1 Mill Corner to Station', 'at 09:00–09:59', `A trip took ${nine.travel} on average, against ${nine.typical} typical: a delay of ${nine.delay} (${nine.delayPct})`),
      ...say(`travel times 5 to 8 pm on ${dm(s.to)}`), has('a time window of one day', `on ${SCH.toDMY(s.to)}, between 17:00 and 20:00`, `A trip took ${eve.travel} on average`, `(${eve.typical})`),
      ...say(`compare travel times ${dm(d1)} and ${dm(s.to)}`), has('two days, matched', row(both(d1)), row(both(s.to)), `${pairs} matched pairs`), { shot: '02-compare' },
      ...say('when is the delay largest?'), has('times of day by delay', `The largest delay was at ${hh}:00–${hh}:59: ${peak.delayPct}`, `${hh}:00–${hh}:59 ${row(peak)}`),
      ...say('travel times on monday 3 march 2020'), has('a day without readings is said, with the days there are', 'There are no valid travel times on 03/03/2020', `from ${SCH.toDMY(s.from)} to ${SCH.toDMY(s.to)}`),
      ...say('how long does it take from mill corner to lake'), has('a subpath by its two ends', 'S2 Mill Corner to Lake', `The trip took ${s2.travel} on average`, s2.speed), { shot: '03-subpath' }, js(open), READY, { wait: 400 }, READY,
      check(`A.S.view === 'traveltimes' && A.tt.r.items.length === 1 && document.querySelector('[data-kpi=travel] .v').innerText === ${JSON.stringify(s2.travel)} || [A.S.view, A.tt.r.items.length, document.querySelector('[data-kpi=travel] .v').innerText]`, 'the button opens the screen with the same selection and the same figure'),
      ...say('most congested time'), has('a question about the traffic map says that there are no snapshots', 'no snapshots of the traffic map yet'),
      ...say('why is the delay on S1 so large'), has('an open question goes to Claude', 'An answer of the test server.', 'Open S1 Fort Gate to Mill Corner on Travel times'), { shot: '04-claude' }, js(open), { wait: 300 }, READY, { wait: 400 }, READY, check(`document.querySelector('[data-kpi=travel] .v').innerText === ${JSON.stringify(s1.travel)} || document.querySelector('[data-kpi=travel] .v').innerText`, 'its button opens the subpath'),
      js("A.S.settings.hasKey.anthropic = false; A.bus.emit('settings')"), { wait: 100 }, ...say('why is the delay on S1 so large'), has('without a key the same question is answered from the readings', `The trip took ${s1.travel} on average`), check("document.querySelector('#chat .mode-chip').innerText.toLowerCase() === 'offline'", 'the mode is shown'),
      { quit: true },
    ], Object.assign({}, env, { ARGUS_ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${srv.address().port}` }));
    srv.closeAllConnections(); srv.close();
    return r;
  };

  // ================================================================= Ask Argus: a Gemini key from Settings, and the choice of the model
  PARTS.gemini = async () => {
    fs.rmSync(path.join(WORK, 'gemini', 'userData'), { recursive: true, force: true });   // no key of an earlier run
    seed('gemini', { days: 2 }); const asked = [], text = JSON.stringify({ answer: 'An answer of the test server.', show_date: '', show_time: '', focus_road: '', show_subpath: '' });
    const srv = require('http').createServer((req, res) => {
      req.resume(); req.on('end', () => {
        const g = /generateContent/.test(req.url); asked.push(g ? `${req.url.split('/').pop().split(':')[0]} ${req.headers['x-goog-api-key']}` : 'claude'); res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(g ? { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], modelVersion: req.url.split('/').pop().split(':')[0] } : { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } }));
      });
    });
    await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
    after.push(() => [{ name: `gemini: each question went to the chosen model, with the key from Settings (${asked.join(', ')})`, ok: asked.join() === 'gemini-helium typed-key-0123456789,gemini-4-hydrogen typed-key-0123456789,claude' }]);
    const chip = n => check(`(t => t === ${JSON.stringify(n)} || t)(document.querySelector('#chat .mode-chip').innerText.trim())`, `the button names the model: ${n}`), menu = [click('#chat .mode-chip'), { wait: 250 }], why = q => [...say(q), check(`(t => t.includes('An answer of the test server.') || t)(${answer})`, 'the answer is shown')];
    const url = `http://127.0.0.1:${srv.address().port}`, r = await launch('gemini', [...START, click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, js('if (!A.S.chatOpen) document.querySelector("#chatToggle").click()'), { wait: 400 }, chip('Claude Opus 5.5'),
      ...menu, check("[...document.querySelectorAll('.menu .mi')].length === 4 && /Gemini: add a key/.test(document.querySelector('.menu').innerText)", 'without a Gemini key the menu leads to Settings'), { shot: '01-menu' }, by('.menu .mi', '/add a key/'), { waitFor: "document.querySelector('.settingsm')", timeout: 5000 }, { wait: 300 },
      put('.settingsm input[placeholder*="Gemini"]', 'typed-key-0123456789'), put('#setAiModel', 'gemini-helium'), { shot: '02-settings' }, by('.settingsm button', '/^Save$/'), { waitFor: "!document.querySelector('.settingsm')", timeout: 8000 }, { wait: 300 }, chip('Gemini Helium'), ...why('why is the delay on S1 so large'),
      ...menu, { shot: '03-models' }, check("[...document.querySelectorAll('.menu .mi')].length === 9", 'with both keys all models are offered'), by('.menu .mi', '/Gemini Hydrogen/'), { wait: 400 }, chip('Gemini Hydrogen'), ...why('why is the delay on S1 so large'), { shot: '04-answer' },
      ...menu, by('.menu .mi', '/Claude Opus/'), { wait: 400 }, chip('Claude Opus 5.5'), ...why('why is the delay on S1 so large'), check("argus.info().then(i => i.settings.aiModel === 'claude-opus-5-5' && !JSON.stringify(i.settings).includes('typed-key'))", 'the choice is saved, and the window never gets the key'),
      { quit: true },
    ], Object.assign({}, env, { ARGUS_ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: url, ARGUS_GEMINI_URL: url }));
    srv.closeAllConnections(); srv.close();
    return r;
  };

  // ================================================================= damaged files: put aside and reported; nothing else is lost
  PARTS.damaged = () => {
    const s = seed('damaged', { days: 2 }), dir = path.join(WORK, 'damaged'), all = figures(s.rows, 1, s.ids), jobs = path.join(s.pdir, 'capture', 'jobs.json'), set = path.join(dir, 'userData', 'settings.json'), broken = path.join(dir, 'projects', 'broken', 'project.json');
    const bad = { [jobs]: '{"version":1,"seq":1,"jobs":[{"id":', [set]: '{"externalProjects":{"far":"/data/far"},"recent', [broken]: '{"id":"broken","name":"Bro' };
    for (const [f, t] of Object.entries(bad)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
    const toasts = "[...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | ')";
    after.push(() => {
      const aside = f => fs.readdirSync(path.dirname(f)).filter(n => n.startsWith(path.basename(f) + '.unreadable-')).map(n => fs.readFileSync(path.join(path.dirname(f), n), 'utf8')), log = fs.readFileSync(path.join(s.pdir, 'capture.log'), 'utf8');
      return [{ name: 'damaged: the damaged settings and captures are kept beside the new files, unchanged', ok: [jobs, set].every(f => aside(f).length === 1 && aside(f)[0] === bad[f]) }, { name: 'damaged: a damaged project file is left where it is', ok: fs.readFileSync(broken, 'utf8') === bad[broken] && !aside(broken).length },
        { name: 'damaged: the log of the project names the file', ok: /jobs\.json/.test(log) }, { name: 'damaged: new settings are written and readable', ok: !!JSON.parse(fs.readFileSync(set, 'utf8')) }];
    });
    return launch('damaged', [...START, { shot: '01-start' }, check(`(t => /settings\\.json/.test(t) || t)(${toasts})`, 'a damaged settings file is announced and the message stays'), check(`(t => /jobs\\.json/.test(t) || t)(${toasts})`, 'so is a damaged list of captures'),
      check("(c => c && /damaged and cannot be read/.test(c.innerText) && [...c.querySelectorAll('button')].some(b => /Open folder/.test(b.innerText)) && ![...c.querySelectorAll('button')].some(b => /Remove/.test(b.innerText)) || (c ? c.innerText : 'no card'))(document.querySelector('.pcard[data-id=broken]'))", 'a project that cannot be read stays in the list, with the reason'),
      click(`.pcard[data-id="${s.id}"]`), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 }, by('.rail-btn', '/Travel/'), READY, { wait: 400 }, check(same('[data-kpi=travel] .v', all.travel), 'the readings of the other project are all there'),
      { quit: true },
    ], env);
  };

  await runParts(PARTS, after, WORK, t0);
}
main().catch(e => { console.error(e); process.exit(1); });
