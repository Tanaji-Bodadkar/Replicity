#!/usr/bin/env node
'use strict';
// End-to-end test of the snapshot screens with a project of two days (test/support/days-project.js): one snapshot came without
// traffic colours and one is marked invalid. The expected answers are worked out here from the figures of the snapshots.
//   node test/e2e/run-e2e-days.js [screens] [links] [archive]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, check, T, click, by, put, js, answer, say, exportFrom, START, launch, runParts } = require('../support/window');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-days-'));

async function main() {
  const t0 = Date.now(), PARTS = {}, after = [], SEED = path.join(WORK, 'seed');
  fs.rmSync(SEED, { recursive: true, force: true }); fs.mkdirSync(SEED, { recursive: true });
  const made = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'test/support/days-project.js'], { cwd: ROOT, env: Object.assign({}, process.env, { ARGUS_TEST_DIR: SEED, TZ: 'Asia/Kolkata' }), encoding: 'utf8', timeout: 120000 });
  if (made.status !== 0) throw new Error('The test project could not be made: ' + made.stderr.slice(-800));
  const X = JSON.parse(fs.readFileSync(path.join(SEED, 'expected.json'), 'utf8')), env = { ARGUS_BG: '1', ARGUS_AUTOFETCH: '0', ARGUS_MOCK_TILES: 'http://127.0.0.1:9', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_MAPBOX_URL: 'http://127.0.0.1:9', ARGUS_ANTHROPIC_API_KEY: '',
    TZ: 'America/New_York',   // the clock of the computer is another one than that of the project: every time on the screens is the project's
    ARGUS_OPEN_FILE: path.join(SEED, 'city-links.geojson'), ARGUS_OPEN_ARCHIVE: path.join(SEED, 'archive.zip') };
  const seed = part => { const d = path.join(WORK, part, 'projects'); fs.rmSync(path.join(WORK, part), { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); fs.cpSync(path.join(SEED, 'projects', X.id), path.join(d, X.id), { recursive: true }); return path.join(d, X.id); };
  const OPEN = [click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible() && A.S.frames.length === 12', timeout: 15000 }, { wait: 600 }];
  const D1 = '2026-12-14', D2 = '2026-12-15', used = X.frames.filter(f => !f.excluded && f.px), km = f => f.km.toFixed(1), at = (d, h) => X.frames.find(f => f.date === d && f.hhmm === h), hh = f => { const h = +f.hhmm.slice(0, 2); return `${String(h % 12 || 12).padStart(2, '0')}:${f.hhmm.slice(2)} ${h < 12 ? 'AM' : 'PM'}`; };
  const max = l => l.reduce((a, b) => (b.km > a.km ? b : a)), min = l => l.reduce((a, b) => (b.km < a.km ? b : a)), mean = l => l.reduce((s, f) => s + f.km, 0) / l.length;
  const has = (label, ...parts) => check(`(t => ${JSON.stringify(parts)}.every(p => t.includes(p)) || t)(${answer})`, label), panel = T('#netPanel');
  const goto = (d, h) => [{ eval: `A.goTo('${d}', '${h}').then(() => 1)` }, { waitFor: `A.S.frame && A.S.frame.date === '${d}' && A.S.frame.hhmm === '${h}'`, timeout: 10000 }, { wait: 300 }];
  // The text a mark shows when the pointer is over it.
  const hover = sel => `(() => { const e = document.querySelector('${sel}'); if (!e) return 'nothing at ${sel}'; const b = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: b.left + 3, clientY: b.top + 3 })); return [...document.querySelectorAll('.tip, #tip')].map(x => x.innerText).join(' '); })()`;

  // ================================================================= snapshots without data and snapshots marked invalid
  PARTS.screens = () => {
    seed('screens');
    const day2 = used.filter(f => f.date === D2), am = at(D2, '0830'), eve = at(D2, '1930'), pm = at(D2, '1730'), d1 = X.frames.filter(f => f.date === D1), signed = (a, b) => { const d = a.km - b.km; return (d > 0 ? '+' : '') + d.toFixed(1); };
    return launch(WORK, 'screens', [...START, ...OPEN, by('.rail-btn', '/^\\s*Network/'), { wait: 300 },
      ...goto(D2, '0930'), check(`(t => /No data/.test(t) && /missing data, not free-flowing traffic/.test(t) || t)(${panel})`, 'a snapshot without traffic colours is shown as missing data'), { shot: '01-blank' },
      ...goto(D2, '1030'), check(`(t => t.includes('${signed(at(D2, '1030'), am)} km') && t.includes('vs 08:30') || t)(${panel})`, 'the next snapshot is compared with the last one that has data'),
      ...goto(D2, '1830'), check(`(t => /Marked invalid: Wrong capture time/.test(t) && t.includes('${km(at(D2, '1830'))}') || t)(${panel})`, 'a snapshot marked invalid says so, with its own figures'), { shot: '02-invalid' },
      ...goto(D2, '1930'), check(`(t => t.includes('${signed(eve, pm)} km') && t.includes('vs 17:30') || t)(${panel})`, 'and is no basis for a comparison'),
      check("(l => l === '09:30 No traffic data, 18:30 Marked invalid' || l)(A.S.dayFrames.filter(f => A.frameValue(f, true) == null).map(f => `${f.hhmm.slice(0, 2)}:${f.hhmm.slice(2)} ${A.noValue(f)}`).join(', '))", 'both have no value in the line of the day'),
      // one place through the day
      ...goto(D2, '0830'), js("A.openSpot({ date: A.S.frame.date, hhmm: A.S.frame.hhmm, spotId: A.S.frame.spots[0].id })"), { waitFor: "document.querySelectorAll('.spotm .heat > div').length >= 5", timeout: 10000 }, { wait: 300 },
      check(`(t => /No traffic data here/.test(t) && !/clear|flow/i.test(t) || t)(${hover('.spotm .heat > div.nd')})`, 'the strip of a place calls the time without data by its name'), { shot: '03-spot' },
      { key: 'ArrowRight' }, { wait: 900 }, check(`(t => /9:30/.test(t) && /no traffic data in this snapshot/.test(t) || t)(${T('.spotm')})`, 'so does the title of the window'),
      check(`(t => /No traffic data here/.test(t) || t)(${hover('.spotm .heat > div.nd')})`, 'the short explanation is back under the pointer'), { key: 'Escape' }, { wait: 300 },
      check("!document.querySelector('.spotm') && [...document.querySelectorAll('.tip, .ac-tip')].every(t => !t.offsetParent && getComputedStyle(t).display === 'none')", 'and goes with the window when that is closed with a key'),
      // the video leaves out the snapshot marked invalid
      ...exportFrom('Network', '/Time-lapse video/'), { waitFor: "document.querySelector('#vidGo')", timeout: 8000 }, { wait: 200 }, check("(t => t.join() === 'Selected day (15 Dec, 5 snapshots),All days (11 snapshots)' || t)([...document.querySelectorAll('.modal select')].find(x => /Selected day/.test(x.innerText)).innerText.trim().split(/\\s*\\n\\s*/))", 'the video counts the snapshots it will show'), { key: 'Escape' }, { wait: 300 },
      // Ask Argus
      ...say('most congested time on 15 dec'), has('the worst time leaves both out', hh(max(day2)), `${km(max(day2))} km congested against an average of ${mean(day2).toFixed(1)} km over ${day2.length} snapshots`, '1 without traffic data left out'),
      check(`(t => (t.match(/Dr\\. Bhapkar Marg/g) || []).length === 1 || t)(${answer})`, 'a road is named once, not once for each of its parts'),
      ...say('least congested time on 15 dec'), has('the calmest time is not the one without data', hh(min(day2)), `${km(min(day2))} km congested`),
      ...say('summary of 15 dec'), has('the day in short', `5 snapshots`, `${km(max(day2))} km`, `${km(min(day2))} km`),
      ...say('compare 14 dec and 15 dec'), has('two days compared', km(max(d1)), km(max(day2))), { shot: '04-compare' },
      ...say('list snapshots'), has('the list counts every snapshot and names the invalid one', '12 snapshots over 2 days', '1 of them is marked invalid and left out of every analysis'),
      ...say('show 6:30 pm on 15 dec'), has('an invalid snapshot can be opened, with a note', '06:30 PM', 'marked invalid: it is left out of every analysis'),
      ...say('congested roads today'), has('today is the day at the place of the project', new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }).format(new Date())),
      ...say('congested roads 10 pm to 2 am'), has('a window over midnight is explained, not misread', 'A time window has to end on the day it starts', '22:00 to midnight'),
      check("(r => JSON.stringify(r) === '[[\"2300\",\"2359\"],[\"0900\",\"1700\"],[\"0000\",\"0600\"]]' || r)(['11 pm to 12 am', '9 to 5 pm', 'midnight to 6 am'].map(q => A._chat.parseTime(q).range))", 'windows to and from midnight are read correctly'),
      // the time a snapshot was taken, on a computer in another time zone
      js("A.openSnapshot('2026-12-14 0830')"), { waitFor: "/Scheduled slot/.test((document.querySelector('#glSide') || {}).innerText || '')", timeout: 15000 },
      check("(t => /Scheduled slot\\s+14\\/12\\/2026 08:30/.test(t) && /Taken\\s+14\\/12\\/2026 08:30:00/.test(t) && !/Filed under/.test(t) || (t.match(/Scheduled slot[^]{0,80}/) || [t.slice(0, 300)])[0])(document.querySelector('#view-gallery').innerText)", 'the capture time is shown in the time zone of the project'),
      check("(async () => { const s = document.querySelector('#glSide'), nap = ms => new Promise(r => setTimeout(r, ms)), gone = []; s.scrollTop = 1e6; const y = () => Math.round(s.querySelector('.gl-det').getBoundingClientRect().top), at = y(), w = setInterval(() => { if (!/Scheduled slot/.test(s.innerText)) gone.push(1); }, 2); await A.gallery.load(); await nap(500); clearInterval(w); return s.scrollTop > 0 && !gone.length && Math.abs(y() - at) < 2 || [at, gone.length, y(), s.scrollTop]; })()", 'the open details stay, and keep their place, while the list is read again'), { key: 'Escape' }, { wait: 300 }, { shot: '05-taken' },
      // charts over two days
      by('.rail-btn', '/^\\s*Hotspots/'), { waitFor: "document.querySelector('#hsDetail canvas')", timeout: 15000 }, js("const s = [...document.querySelectorAll('#view-hotspots select')].find(x => [...x.options].some(o => /all days/i.test(o.text))); s.value = [...s.options].find(o => /all days/i.test(o.text)).value; s.dispatchEvent(new Event('change', { bubbles: true }))"), { waitFor: `/days one after another/i.test(${T('#hsDetail')})`, timeout: 10000 }, { wait: 900 }, check(`/days one after another/i.test(${T('#hsDetail')})`, 'a road over two days: the days stand one after another'), { shot: '05-hotspots' },
      check("(o => o.join() === '14/12,15/12' || o)(A.daySeries(A.S.frames, f => A.frameValue(f, true)).opts.ticks.map(t => t.label))", 'with a mark at the start of each day'),
      by('.rail-btn', '/^\\s*Links/'), { waitFor: "A.linkData.K.data && A.linkData.K.data.links.length", timeout: 20000 }, js("A.openLink(A.linkData.K.data.links.filter(l => l.valid).sort((a, b) => b.length - a.length)[0].id)"), { waitFor: "document.querySelector('#lkPanel canvas')", timeout: 10000 }, { wait: 900 }, { shot: '06-link' },
      check(`(t => /10 valid|of 10|10 of/.test(t) || t.slice(0, 900))(${T('#lkPanel')})`, 'a link is judged by the ten snapshots that count'),
      { quit: true },
    ], env);
  };

  // ================================================================= link sets of other sources, keys of the area map
  PARTS.links = () => {
    const roadData = (want, label) => [js("A.setView('dataquality')"), { waitFor: "[...document.querySelectorAll('.dq-tile')].some(t => /Snapshots without road data/.test(t.innerText))", timeout: 20000 }, { wait: 500 },
      check(`(t => t.includes(${JSON.stringify(want)}) || t)([...document.querySelectorAll('.dq-tile')].find(t => /Snapshots without road data/.test(t.innerText)).innerText.replace(/\\n\\s*/g, '\\n'))`, label)];
    // One snapshot belongs to an older download of the road network.
    const old = path.join(seed('links'), 'frames', D1, '0830'), OBS = require('../../app/core/lib/obs'), o = OBS.read(old); OBS.write(old, Object.assign({}, o.header, { net: '2026-01-01T00:00:00.000Z' }), o.ways);
    return launch(WORK, 'links', [...START, ...OPEN, ...roadData('1\nnot matched to the present road network yet', 'a snapshot of an older road network counts as one without road data'), by('.rail-btn', '/^\\s*Links/'), { waitFor: "A.linkData.K.data && A.linkData.K.data.links.length", timeout: 20000 }, js('A.extLinks.open()'), { waitFor: "document.querySelector('.ex-man')", timeout: 5000 }, by('.ex-man button', '/Import link file/'), { waitFor: "document.querySelector('.ex-impm')", timeout: 10000 }, { wait: 300 }, { shot: '01-form' },
      check("(b => b.length === 5 && b.every(([l, c]) => l.right <= c.left + 1 && Math.abs(l.top - c.top) < 30 && c.right <= innerWidth) || b.map(([l, c]) => [Math.round(l.right), Math.round(c.left), Math.round(l.top), Math.round(c.top)]))([...document.querySelectorAll('.ex-impm .xl-f')].map(r => [...r.children].map(x => x.getBoundingClientRect())))", 'the form has its labels beside its fields'),
      check("(v => v.join() === 'seg_id,road' || v)([...document.querySelectorAll('.ex-impm select')].map(s => s.value))", 'the fields with the ID and the name are found'),
      put('.ex-impm textarea', 'Test network of the window test'), by('.ex-impm button', '/Import and match/'), { waitFor: "/CITY-9/.test((document.querySelector('#lkPanel') || {}).innerText || '')", timeout: 20000 }, { wait: 500 }, { shot: '02-set' },
      check("(r => r.join('|') === 'CITY-1 matched|CITY-2 matched|CITY-3 matched|CITY-9 unmatched' || r)([...document.querySelectorAll('#lkPanel tr.r')].map(tr => `${tr.cells[0].innerText} ${tr.cells[3].innerText.trim().toLowerCase()}`).sort())", 'three roads are found again and the far line is not'),
      // the Export button saves the link set from another screen, with no set open
      check("![...document.querySelectorAll('#lkPanel button')].some(b => /export/i.test(b.textContent))", 'the panel of a link set has no Export button of its own'), js('A.extLinks.exit()'),
      // the area map: a tick box keeps the focus after a click, the keys of the drawing still work
      by('.rail-btn', '/^\\s*Capture/'), { waitFor: "document.querySelector('#aoiPoly') && A.captureEditor()", timeout: 10000 }, { wait: 900 },
      ...exportFrom('Link sets', '/Crosswalk/'), { waitFor: "/Saved .*crosswalk/.test(document.body.innerText)", timeout: 20000 }, check("A.S.view === 'capture' && !A.extLinks.active() && /Saved .*crosswalk/.test(document.body.innerText)", 'the crosswalk of a link set is saved from Capture'), js("const c = document.createElement('input'); c.type = 'checkbox'; c.id = 'tmpBox'; document.querySelector('#capSide').prepend(c)"), click('#aoiPoly'), { wait: 200 },
      ...[[19.862, 75.318], [19.862, 75.338], [19.874, 75.330]].flatMap(([a, b]) => [{ clickAt: `A.capturePx(${a}, ${b})` }, { wait: 420 }]), click('#tmpBox'), { wait: 100 }, check("document.activeElement.id === 'tmpBox' && A.captureEditor().drawingPoints() === 3 || [document.activeElement.id, A.captureEditor().drawingPoints()]", 'three corners are placed and a tick box has the focus'),
      { key: 'Enter' }, { wait: 300 }, check("A.captureEditor().mode === 'view' && /Not saved/i.test(document.querySelector('#areaCard').innerText) || [A.captureEditor().mode, document.querySelector('#areaCard').innerText.slice(0, 80)]", 'Enter finishes the area'), { shot: '03-area' },
      ...roadData('0\nall matched', 'and is matched again when Links is opened'),
      { quit: true },
    ], env);
  };

  // ================================================================= import of a complete archive
  PARTS.archive = () => {
    const dir = seed('archive'), list = d => fs.readdirSync(d, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(d, path.join(e.parentPath || e.path, e.name))).sort(), before = list(path.join(dir, 'frames')).map(f => fs.readFileSync(path.join(dir, 'frames', f)).length).join();
    after.push(() => {
      const root = path.join(WORK, 'archive', 'projects'), ids = fs.readdirSync(root).filter(x => !x.startsWith('.')), other = ids.find(x => x !== X.id);
      return [{ name: `archive: the import is a project of its own (${ids.join(', ')})`, ok: ids.length === 2 }, { name: 'archive: the project that was there is unchanged', ok: list(path.join(dir, 'frames')).map(f => fs.readFileSync(path.join(dir, 'frames', f)).length).join() === before },
        { name: 'archive: every file of the snapshots came along', ok: !!other && list(path.join(root, other, 'frames')).join() === list(path.join(dir, 'frames')).join() }];
    });
    return launch(WORK, 'archive', [...START, js("window.seen = []; argus.on.task(t => seen.push(t.done)); new MutationObserver(() => { const t = [...document.querySelectorAll('.toast')].map(x => x.innerText).find(x => /Importing the project/.test(x)); if (t) window.shown = t; }).observe(document.body, { childList: true, subtree: true, characterData: true })"),
      by('button', '/Import project archive/'), { waitFor: "/Imported “Two days/.test([...document.querySelectorAll('.toast')].map(t => t.innerText).join(' '))", timeout: 30000 }, { wait: 400 }, { shot: '01-imported' },
      check('(seen.length > 1 && seen.every((x, i) => !i || x >= seen[i - 1]) && /Importing the project… \\d+ \\/ \\d+ files/.test(window.shown || "")) || [seen.length, window.shown]', 'the number of files is shown while the archive is unpacked'),
      check("(t => (t.match(/12 snapshots/g) || []).length === 2 || t)([...document.querySelectorAll('.pcard')].map(c => c.innerText).join(' '))", 'both projects have twelve snapshots'),
      { quit: true },
    ], env);
  };

  await runParts(PARTS, after, WORK, t0);
}
main().catch(e => { console.error(e); process.exit(1); });
