#!/usr/bin/env node
'use strict';
// End-to-end test of the map of the snapshots: does the screen show what the map service draws? The window runs at double
// resolution, where every pixel of a tile of the service lies on one pixel of the screen, so that "the same" is compared pixel
// by pixel with check sums of the server's own tiles (test/support/map-project.js).
//   node test/e2e/run-e2e-maps.js [network] [screens] [scaled] [large]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, check: once, click, js, launch, runParts } = require('../support/window');
const { sum } = require('../support/tile-sum');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-maps-'));
// Tiles are read while the previous picture stays on the screen; on a busy computer that takes longer. So a check waits for its state.
const check = (expr, what) => once(`(async () => { let v; const end = Date.now() + 8000; for (;;) { try { v = await (${expr}); } catch (e) { v = e.message; } if (v === true || Date.now() > end) return v; await new Promise(r => setTimeout(r, 150)); } })()`, what);

async function main() {
  const t0 = Date.now(), PARTS = {}, SEED = path.join(WORK, 'seed');
  fs.rmSync(SEED, { recursive: true, force: true }); fs.mkdirSync(SEED, { recursive: true });
  const made = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'test/support/map-project.js'], { cwd: ROOT, env: Object.assign({}, process.env, { ARGUS_TEST_DIR: SEED, TZ: 'Asia/Kolkata' }), encoding: 'utf8', timeout: 120000 });
  if (made.status !== 0) throw new Error('The test project could not be made: ' + made.stderr.slice(-800));
  const X = JSON.parse(fs.readFileSync(path.join(SEED, 'expected.json'), 'utf8')), D = X.date, zs = X.levels.map(l => l.z), low = Math.min(...zs), env = { ARGUS_BG: '1', ARGUS_AUTOFETCH: '0', ARGUS_MOCK_TILES: 'http://127.0.0.1:9', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', TZ: 'Asia/Kolkata' };
  const seed = part => { const d = path.join(WORK, part, 'projects'); fs.rmSync(path.join(WORK, part), { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); fs.cpSync(path.join(SEED, 'projects', X.id), path.join(d, X.id), { recursive: true }); };

  /* In the page. V: the viewer of Network. seen(viewer, sums, least): takes what is drawn beside the map away, reads every tile
     that lies in the window as a whole and compares it with the tile of the server; true when at least `least` were seen. */
  const HELP = js(`${sum} window.sum = sum;
    window.V = A.netViewer(); window.X = ${JSON.stringify(X)};
    window.seen = (v, sums, least = 2) => {
      if (!v.now) return 'no map tiles are shown';
      const p = v.now, g = v.fr.grid, f = 2 ** (p.z - g.z), dpr = devicePixelRatio, k = 256 * v.s / f, over = v.o.overlay, bad = []; let n = 0;
      if (k * dpr !== 512) return 'a tile is ' + k * dpr + ' pixels wide';
      v.o.overlay = null; v.draw();
      for (let y = p.r.y0; y <= p.r.y1; y++) for (let x = p.r.x0; x <= p.r.x1; x++) {
        const px = Math.round((v.tx + (x / f - g.x0) * 256 * v.s) * dpr), py = Math.round((v.ty + (y / f - g.y0) * 256 * v.s) * dpr);
        if (px < 0 || py < 0 || px + 512 > v.canvas.width || py + 512 > v.canvas.height) continue;
        n++; if (sum(new Uint32Array(v.ctx.getImageData(px, py, 512, 512).data.buffer)) !== sums[p.z + '/' + x + '/' + y]) bad.push(p.z + '/' + x + '/' + y);
      }
      v.o.overlay = over; v.draw();
      return (!bad.length && n >= least) || n + ' tiles seen, not as the service draws them: ' + (bad.join(' ') || 'none');
    };
    window.view = v => [v.s, v.tx, v.ty].map(q => q.toFixed(4)).join();
    window.pixel = (v, x, y) => { const over = v.o.overlay; v.o.overlay = null; v.draw(); const d = [...v.ctx.getImageData(Math.round((v.tx + x * v.s) * devicePixelRatio), Math.round((v.ty + y * v.s) * devicePixelRatio), 1, 1).data]; v.o.overlay = over; v.draw(); return d; };`);
  const READY = 'A.S.project && !A.homeVisible() && A.S.frames.length === 6';
  const OPEN = [{ wait: 1500 }, { resize: [1280, 800] }, { wait: 300 }, click('.pcard'), { waitFor: READY, timeout: 15000 }, js('if (A.S.chatOpen) document.querySelector("#chatToggle").click(); A.setView("network")'), { wait: 500 }, HELP];
  const drawn = 'V.fr && V.fr.hhmm === A.S.frame.hhmm && (V.now || V.img) && !V.move';
  const goto = h => [{ eval: `A.goTo('${D}', '${h}').then(() => 1)` }, { waitFor: `A.S.frame && A.S.frame.hhmm === '${h}' && ${drawn}`, timeout: 10000 }, { wait: 250 }];
  const settled = [{ wait: 350 }, { waitFor: 'V.now && !V.last && !V.move', timeout: 8000 }], MID = [420, 420];
  const key = k => [{ key: k }, { wait: 450 }];
  const note = (re, what) => check(`(n => ${re ? `!n.classList.contains('hidden') && ${re}.test(n.title)` : "n.classList.contains('hidden')"} || n.title)(document.querySelector('.viewer .plain-look'))`, what);
  const double = ['--force-device-scale-factor=2'];

  // ================================================================= Network: every zoom, every time, the three views
  PARTS.network = () => {
    seed('network');
    return launch(WORK, 'network', [...OPEN, ...goto('0830'),
      check('devicePixelRatio === 2 || devicePixelRatio', 'the window runs at double resolution'),
      check(`(() => { const a = V.fr.view.area, n = 2 ** V.fr.grid.z, { w, h } = V.size(), at = (lon, lat) => [V.tx + (ArgusMapLevels.X(lon) * n - V.fr.grid.x0) * 256 * V.s, V.ty + (ArgusMapLevels.Y(lat) * n - V.fr.grid.y0) * 256 * V.s], [x0, y0] = at(a.w, a.n), [x1, y1] = at(a.e, a.s); return (x0 >= 0 && y0 >= 0 && x1 <= w && y1 <= h && Number.isInteger(Math.log2(V.s))) || [x0, y0, x1, y1, w, h, V.s]; })()`, 'the snapshot opens with the whole study area, at a zoom level of the map service'),
      check("seen(V, X.sums['0830'])", 'at the first sight the map is, pixel by pixel, the map of the service'), note(null, 'nothing has to be explained'),
      js('V.fit(); while (V.s > 2 ** (Math.min(...X.levels.map(l => l.z)) - V.fr.grid.z)) V.zoom(0.5)'), ...settled,
      check(`V.now.z === ${low} && seen(V, X.sums['0830'])`, 'the farthest zoom level is as the service draws it'), js('window.far = V.s; V.zoom(0.5)'), { wait: 300 }, check('V.s === far || V.s', 'farther than the stored levels the map cannot be zoomed'),
      { wheel: [...MID, 120] }, ...settled, check(`V.now.z === ${low + 1} && V.s === far * 2 || [V.now.z, V.s]`, 'one notch of the wheel is one zoom level'), check("seen(V, X.sums['0830'])", 'the next level is drawn anew, as by the service'),
      { drag: [500, 500, 380, 420] }, ...settled, check("seen(V, X.sums['0830'])", 'after moving the map it is still the same map'),
      js('window.kept = view(V)'), ...goto('0930'), check("view(V) === kept && seen(V, X.sums['0930'])", 'another time shows its own traffic at the same place'), check("seen(V, X.sums['0830']) !== true", 'and not that of the time before'),
      ...key('n'), check("V.mode === 'normal' && view(V) === kept && seen(V, X.sums.base)", 'the normal map is the map of the service without traffic'), ...key('t'),
      // Small steps, as from a touch pad.
      js("window.was = V.s; for (let i = 0; i < 3; i++) V.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 20, clientX: 420, clientY: 420, cancelable: true }))"), { wait: 500 }, check('V.s === was / 2 || [V.s, was]', 'small steps of a touch pad add up to one level'),
      click('.viewer .zoomctl button:nth-child(1)'), ...settled, check('V.s === was || [V.s, was]', 'the plus button goes one level closer'),
      js('V.zoom(2); V.zoom(2); V.zoom(2); V.zoom(2)'), { wait: 400 }, check(`V.s === 4 && V.now.z === ${Math.max(...zs)} || [V.s, V.now.z]`, 'beyond the closest level it is enlarged, up to four times'),
      click('.viewer .zoomctl button:nth-child(3)'), ...settled,
      check('(u => u.pathname === "/maps/@" && u.host === "www.google.com" && +u.searchParams.get("zoom") === V.now.z && u.searchParams.get("layer") === "traffic" && Math.abs(+u.searchParams.get("center").split(",")[0] - (V.fr.view.area.n + V.fr.view.area.s) / 2) < 0.002 || u.href)(new URL(A.googleMapsUrl()))', 'the link for comparing opens the same place at the same zoom'),
      // The marks of Argus.
      check('!A.S.rings && !A.S.labels', 'the traffic view is the plain map, without rings and numbers'), ...key('c'),
      check('A.S.rings && A.S.labels && !!V.marks && V.mode === "marked"', 'the marked view has rings and numbers'),
      check(`Promise.all([A.mapTiles.picture(V.fr, 'normal', V.now.z, V.now.r, 512), A.mapTiles.picture(V.fr, 'marked', V.now.z, V.now.r, 512)]).then(([a, b]) => {
        const get = p => p.canvas.getContext('2d').getImageData(0, 0, p.canvas.width, Math.min(p.canvas.height, 700)).data, p = get(a), q = get(b); let far = 0;
        for (let i = 0; i < p.length; i += 4 * 7) { const want = 255 - (255 - (0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2])) * 0.62; far = Math.max(far, Math.abs(q[i] - want), Math.abs(q[i + 1] - want), Math.abs(q[i + 2] - want)); }
        return far <= 3 || far; })`, 'its map is the same one in the grey of the marked picture'),
      ...[['at the first sight', []], ['enlarged', [js('V.zoom(2)'), { wait: 1300 }, check('!!V.detail', 'enlarged, the marks are read at full resolution')]]].flatMap(([when, steps]) => [...steps,
        check(`(() => {
          const over = V.o.overlay; V.o.overlay = null; V.draw(); const c = V.canvas, d = V.ctx.getImageData(0, 0, c.width, c.height).data; V.o.overlay = over; V.draw();
          const inside = ArgusAoi.prepare(A.S.project.studyArea.geometry), at = (x, y) => { const p = A.pxToLatLon(V.fr.grid, (x / devicePixelRatio - V.tx) / V.s, (y / devicePixelRatio - V.ty) / V.s); return inside.contains(p.lon, p.lat); }, e = 6 * devicePixelRatio * Math.max(1, V.s); let on = 0, out = 0;
          for (let y = 0; y < c.height; y += 3) for (let x = 0; x < c.width; x += 3) { const i = (y * c.width + x) * 4; if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 60) continue; on++; if (![[0, 0], [e, 0], [-e, 0], [0, e], [0, -e]].some(([a, b]) => at(x + a, y + b))) out++; }
          return (on > 1500 && !out) || on + ' marked, ' + out + ' outside'; })()`, `${when} the marks lie inside the study area only`)]),
      ...key('t'), check('!A.S.rings', 'back in the traffic view the rings are gone'), ...key('r'), check('A.S.rings', 'the user can switch them on there'), ...key('c'), ...key('t'), check('A.S.rings', 'and that choice stays'), ...key('r'),
      // A click opens the place on Google Maps (here only noted); a double-click, a drag and Shift do not.
      js("V.fit(); window.went = []; window.openPlace = A.openPlace; A.openPlace = (...q) => went.push(q); const r = V.canvas.getBoundingClientRect(); window.at = (x, y) => { const q = V.toFull(x - r.left, y - r.top), g = V.fr.grid, n = 2 ** g.z, lon = (g.x0 + q.x / 256) / n * 360 - 180; return [q, lon, g.y0 + q.y / 256, n]; }"), ...settled,
      { click: MID }, { wait: 600 }, check(`(() => { const [, lon, y, n] = at(...${JSON.stringify(MID)}), w = went[0] || []; return (went.length === 1 && Math.abs(w[1] - lon) < 1e-6 && Math.abs(ArgusMapLevels.Y(w[0]) * n - y) < 1e-4) || [went, lon, y]; })()`, 'a click opens exactly the place under the mouse'),
      check("A.googlePlaceUrl(26.857442, 80.941837) === 'https://www.google.com/maps/place/26.857442,80.941837/@26.857442,80.941837,17z/data=!5m1!1e1'", 'with a pin and the traffic'),
      js('window.was = V.s'), { dbl: MID }, ...settled, { wait: 500 }, check('went.length === 1 && V.s === was * 2 || [went.length, V.s, was]', 'a double-click zooms and opens nothing'), { drag: [500, 500, 420, 460] }, { wait: 500 }, check('went.length === 1 || went.length', 'moving the map opens nothing'),
      ...key('c'), js('V.fit()'), ...settled, { clickAt: "(() => { const s = V.fr.spots[0], r = V.canvas.getBoundingClientRect(); return { x: Math.round(r.left + V.tx + (s.x + s.w / 2) * V.s), y: Math.round(r.top + V.ty + (s.y + s.h / 2) * V.s) }; })()" }, { wait: 600 }, check("went.length === 2 && !document.querySelector('.spotm') || went.length", 'a click on a ring opens the place, too'),
      js("const s = V.fr.spots[0], r = V.canvas.getBoundingClientRect(), o = { clientX: r.left + V.tx + (s.x + s.w / 2) * V.s, clientY: r.top + V.ty + (s.y + s.h / 2) * V.s, shiftKey: true, bubbles: true, button: 0, detail: 1 }; V.canvas.dispatchEvent(new MouseEvent('mousedown', o)); V.canvas.dispatchEvent(new MouseEvent('mouseup', o))"), { wait: 600 }, check("went.length === 2 && !!document.querySelector('.spotm') || went.length", 'with Shift the window of the spot opens'), { key: 'Escape' }, { wait: 300 },
      js('A.openPlace = openPlace'), ...key('t'),
      // A time-lapse.
      js('V.fit(); A.S.fps = 8; A.play()'), { wait: 1800 }, js('A.play()'), { wait: 400 }, ...goto('1830'), check("seen(V, X.sums['1830'])", 'after a time-lapse the map is right as well'),
      // Snapshots that are not complete.
      ...goto('1230'), check('!V.tiled && !V.now && !!V.img && V.full.w === V.fr.width', 'a snapshot of an earlier version is shown from its stored picture'), note('/^Without map tiles for display/', 'a note says why it looks different'), js('window.was = V.s; V.zoom(1.4); V.zoom(1.4); V.zoom(1.4)'), { wait: 1300 }, check('Math.abs(V.s / was - 1.4 ** 3) < 0.01 && !!V.detail || [V.s / was, !!V.detail]', 'it can be zoomed freely, with its full resolution'),
      ...goto('1730'), js('V.fit()'), ...settled, js('while (V.s < 2 ** (X.gap.z - V.fr.grid.z)) V.zoom(2)'), ...settled, { wait: 400 }, check('V.now.z === X.gap.z && V.now.holes === 1 && !!V.img || [V.now.z, V.now.holes, !!V.img]', 'a tile that did not arrive is known'),
      check(`(() => { const x = (X.gap.x + 0.5 - V.fr.grid.x0) * 256, y = (X.gap.y + 0.5 - V.fr.grid.y0) * 256, p = pixel(V, x, y); return p[3] === 255 || p; })()`, 'in its place the analysed picture is seen'),
      ...goto('1930'), check('V.broken === true && !V.now && !!V.img', 'with damaged display tiles the analysed picture is shown'), note('/cannot be read/', 'with the reason'), js('V.zoom(2)'), { wait: 500 }, check('!!V.img && !V.now', 'also after zooming'),
      ...goto('1830'), js('V.fit()'), ...settled, check("!V.broken && seen(V, X.sums['1830'])", 'the next good snapshot is the map of the service again'), { shot: 'network' }, { quit: true }], env, { args: double });
  };

  // ================================================================= Snapshots, Spatial, spot window and film
  PARTS.screens = () => {
    seed('screens');
    const G = 'A.gallery.viewer.pictures()', M = i => `${G}[${i}].viewer`, title = '(document.querySelector(".gl-vt") || {}).textContent', now = i => ({ waitFor: `A.gallery.viewer && ${G}[${i}] && ${M(i)}.now && !${M(i)}.last && !${M(i)}.move`, timeout: 10000 });
    const tiles = h => `(() => { const all = new Set(Object.values(X.sums['${h}'])), c = [...document.querySelectorAll('#leaf .leaflet-tile-pane canvas')].filter(t => t.width === 512), s = c.map(t => { const d = t.getContext('2d').getImageData(0, 0, 512, 512).data; return d[3] ? sum(new Uint32Array(d.buffer)) : null; }).filter(q => q !== null), bad = s.filter(q => !all.has(q)); return (s.length >= 4 && !bad.length) || s.length + ' tiles, ' + bad.length + ' not as the service draws them'; })()`;
    return launch(WORK, 'screens', [...OPEN, ...goto('0830'), js("A.setView('gallery')"), { waitFor: 'document.querySelectorAll(".gl-card").length === 6', timeout: 10000 }, { wait: 400 },
      click('.gl-card:nth-of-type(5)'), { waitFor: 'document.querySelector("#glSide.on, .gl-side.on") && A.gallery.sel', timeout: 8000 }, js('window.picked = A.gallery.sel; [...document.querySelectorAll("button")].find(b => /Full size/.test(b.textContent)).click()'), now(0),
      check(`picked.slice(11) === ${M(0)}.fr.hhmm && ${title}.includes(picked.slice(11, 13) + ':' + picked.slice(13)) || [picked, ${title}]`, 'Full size opens the snapshot that was chosen'), { key: 'Escape' }, { wait: 300 }, check('!document.querySelector(".gl-viewer")', 'Escape closes the viewer'),
      { eval: `A.openSnapshot('${D} 0930').then(() => 1)` }, now(0), check(`${title}.includes('09:30') && ${M(0)}.fr.hhmm === '0930' || ${title}`, 'a snapshot is opened by its time from other screens'),
      check(`seen(${M(0)}, X.sums['0930'], 4)`, 'the viewer shows the map as the service draws it'),
      js(`const s = [...document.querySelectorAll('.gl-vbar select')][1]; s.value = '${D} 1830'; s.dispatchEvent(new Event('change'))`), now(1), { wait: 300 }, { wheel: [300, 400, 120] }, { wait: 700 }, now(0), now(1),
      check(`view(${M(0)}) === view(${M(1)}) || [view(${M(0)}), view(${M(1)})]`, 'side by side, both snapshots show the same place'), check(`seen(${M(0)}, X.sums['0930'], 1)`, 'the left one is the map of its time'), check(`seen(${M(1)}, X.sums['1830'], 1)`, 'and the right one that of its own'),
      click('.gl-vbar button[data-m=processed]'), { wait: 900 }, check(`${G}.every(p => p.viewer.mode === 'marked' && p.viewer.marks)`, 'Processed shows what Argus found on the same map'),
      click('.gl-vbar button[data-m=original]'), { waitFor: '[...document.querySelectorAll(".gl-vpane .gl-zimg")].every(i => i.complete && i.naturalWidth)', timeout: 8000 }, check(`(i => i.src.endsWith('/frames/${D}/0930/traffic.png') && i.naturalWidth === V.fr.width && i.offsetParent !== null || i.src)(document.querySelector('.gl-vpane .gl-zimg'))`, 'Original is the analysed image as it was delivered'), { key: 'Escape' }, { wait: 300 },
      // Spatial
      js("A.setView('map')"), { wait: 1200 }, { eval: `A.goTo('${D}', '0930').then(() => 1)` }, js('[...document.querySelectorAll(".lyr")].find(l => /Captured traffic image/.test(l.textContent)).querySelector("input").click()'), { waitFor: `${tiles('0930')} === true`, timeout: 10000 },
      check(tiles('0930'), 'on the Spatial map the captured map has the tiles of the service'), { eval: `A.goTo('${D}', '1830').then(() => 1)` }, { waitFor: `${tiles('1830')} === true`, timeout: 10000 }, check(tiles('1830'), 'another time replaces it as a whole'), { shot: 'spatial' },
      { eval: `A.goTo('${D}', '1230').then(() => 1)` }, { wait: 700 }, check('(l => l.length === 1 && /1230.preview\\.jpg/.test(l[0].src) || l.map(i => i.src))([...document.querySelectorAll("#leaf .leaflet-image-layer")])', 'a snapshot of an earlier version lies there as its stored picture'),
      // Spot window and film: any part of the map at any size.
      { eval: `A.goTo('${D}', '1830').then(() => 1)` }, { wait: 300 }, js('A.openSpot({ date: A.S.frame.date, hhmm: A.S.frame.hhmm, spotId: A.S.frame.spots[0].id })'), { wait: 1200 },
      check(`(() => { const c = document.querySelector('.spotm .imgwrap canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let grey = 0, lines = 0; for (let i = 0; i < d.length; i += 4 * 11) { if (d[i] === 233 && d[i + 1] === 237 && d[i + 2] === 242) grey++; if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 90) lines++; } return (grey / (d.length / 44) < 0.02 && lines > 300) || [grey, lines]; })()`, 'the spot window is filled with the map'), { shot: 'spot' }, { key: 'Escape' }, { wait: 300 },
      check(`(async () => {
        const f = h => A.getFrame('${D}', h), a = await f('1830'), b = await f('1230'), box = A.S.project.bbox, v = A.mapView(a, 1536, 752, box), w = A.mapView(b, 1536, 752, box); if (JSON.stringify(v) !== JSON.stringify(w)) return [v, w];
        if (await A.mapPicture(b, 'traffic', w, 1536, 752, 2) !== null) return 'a picture without tiles';
        const c = await A.mapPicture(a, 'traffic', v, 1536, 752, 2), z = a.grid.z + Math.log2(v.s), ctx = c.getContext('2d'); let n = 0, bad = 0;
        for (const k of Object.keys(X.sums['1830'])) { const [q, x, y] = k.split('/').map(Number); if (q !== z) continue; const f = 2 ** (z - a.grid.z), px = Math.round((v.tx + (x / f - a.grid.x0) * 256 * v.s) * 2), py = Math.round((v.ty + (y / f - a.grid.y0) * 256 * v.s) * 2); if (px < 0 || py < 0 || px + 512 > c.width || py + 512 > c.height) continue; n++; if (sum(new Uint32Array(ctx.getImageData(px, py, 512, 512).data.buffer)) !== X.sums['1830'][k]) bad++; }
        return (n >= 4 && !bad) || [n, bad]; })()`, 'the film shows the map of the service, and all its snapshots in the same view'),
      { quit: true }], env, { args: double });
  };

  // ================================================================= a screen at 125 %, as many notebooks have
  PARTS.scaled = () => {
    seed('scaled');
    return launch(WORK, 'scaled', [...OPEN, ...goto('0830'),
      check('devicePixelRatio === 1.25 || devicePixelRatio', 'the window runs at 125 %'),
      check('(p => p.canvas.width / (p.r.x1 - p.r.x0 + 1) === 320 || p.canvas.width)(V.now)', 'a tile is made for the 320 pixels it has there'), check('V.canvas.width / V.canvas.getBoundingClientRect().width === 1.25 || V.canvas.width / V.canvas.getBoundingClientRect().width', 'and the canvas is not stretched'),
      // The same tiles, made smaller by the browser in one go: the difference is what rounding leaves.
      check(`(async () => { const p = V.now, x = p.r.x0 + 1, y = p.r.y0 + 1, r = { x0: x, y0: y, x1: x, y1: y }, one = await A.mapTiles.picture(V.fr, 'traffic', p.z, r, 512), c = new OffscreenCanvas(320, 320).getContext('2d'); if (sum(new Uint32Array(one.canvas.getContext('2d').getImageData(0, 0, 512, 512).data.buffer)) !== X.sums['0830'][p.z + '/' + x + '/' + y]) return 'not the tile of the service'; c.imageSmoothingQuality = 'high'; c.drawImage(one.canvas, 0, 0, 320, 320);
        const over = V.o.overlay; V.o.overlay = null; V.draw(); const f = 2 ** (p.z - V.fr.grid.z), a = c.getImageData(0, 0, 320, 320).data, b = V.ctx.getImageData(Math.round((V.tx + (x / f - V.fr.grid.x0) * 256 * V.s) * 1.25), Math.round((V.ty + (y / f - V.fr.grid.y0) * 256 * V.s) * 1.25), 320, 320).data; V.o.overlay = over; V.draw(); let e = 0; for (let i = 0; i < a.length; i++) e = Math.max(e, Math.abs(a[i] - b[i])); return e <= 4 || e; })()`, 'the tile on the screen is the tile of the service at that size'),
      { shot: 'scaled' },
      // The setting: what is stored of the map, and what it costs.
      js("window.est = () => argus.capture.estimate({ geometry: A.S.project.studyArea.geometry, zoom: A.S.project.zoom, provider: 'google' }); A.openSettings()"), { waitFor: 'document.querySelector("#setMapDetail")', timeout: 5000 }, { wait: 300 }, { shot: 'setting' },
      check('(s => s.value === "map" && s.options.length === 5 || s.value)(document.querySelector("#setMapDetail"))', 'sharp is the usual setting'),
      check('est().then(e => e.viewLevels[0].z === A.S.project.zoom + 2 && e.viewTiles <= ArgusMapLevels.SHARP || e)', 'it stores the map two levels closer than the capture zoom'),
      js('document.querySelector("#setMapDetail").value = "map0"; [...document.querySelectorAll(".settingsm button")].find(b => b.textContent === "Save").click()'), { waitFor: '!document.querySelector("#setMapDetail")', timeout: 5000 },
      { eval: 'est().then(e => { window.cost = e; return 1; })' }, check('cost.viewTiles === cost.viewLevels.reduce((n, l) => n + l.nx * l.ny, 0) && cost.viewTiles > cost.tiles && cost.viewLevels[0].z === A.S.project.zoom || cost', 'the estimate names the tiles for display of every zoom level'),
      js('A.openSettings()'), { waitFor: 'document.querySelector("#setMapDetail")', timeout: 5000 }, js('document.querySelector("#setMapDetail").value = "map1"; [...document.querySelectorAll(".settingsm button")].find(b => b.textContent === "Save").click()'), { waitFor: '!document.querySelector("#setMapDetail")', timeout: 5000 },
      check('est().then(e => e.viewLevels.length === cost.viewLevels.length + 1 && e.viewLevels[0].z === A.S.project.zoom + 1 && e.tiles === cost.tiles && e.mbPerFrame > cost.mbPerFrame && e.secondsPerFrame >= cost.secondsPerFrame || e)', 'one level closer needs more tiles, space and time, and the analysed picture stays the same'),
      js('A.openSettings()'), { waitFor: 'document.querySelector("#setMapDetail")', timeout: 5000 }, check('document.querySelector("#setMapDetail").value === "map1"', 'the choice is remembered'), js('document.querySelector("#setMapDetail").value = "off"; [...document.querySelectorAll(".settingsm button")].find(b => b.textContent === "Save").click()'), { waitFor: '!document.querySelector("#setMapDetail")', timeout: 5000 },
      check('est().then(e => e.viewTiles === 0 && e.tiles === cost.tiles && e.mbPerFrame === +(e.tiles * 0.045).toFixed(1) || e)', 'switched off, a snapshot costs what it did in earlier versions'),
      { quit: true }], env, { args: ['--force-device-scale-factor=1.25'] });
  };

  // ================================================================= an area with very many tiles: none for display at the project's own zoom
  PARTS.large = () => {
    seed('large');
    const frames = path.join(WORK, 'large', 'projects', X.id, 'frames', D);
    for (const h of fs.readdirSync(frames)) { const f = path.join(frames, h, 'frame.json'), o = JSON.parse(fs.readFileSync(f, 'utf8')); if (o.view) o.view.levels = o.view.levels.filter(l => l.z !== o.grid.z); else o.appVersion = '2.6.0'; fs.writeFileSync(f, JSON.stringify(o)); }
    // The window against a stored picture of the analysis, every pixel in sight.
    const like = (file, what) => check(`(async () => {
      const im = await A.loadImage(${file}), c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight).getContext('2d'), over = V.o.overlay, X0 = Math.round(V.tx), Y0 = Math.round(V.ty); c.drawImage(im, 0, 0);
      const x = Math.max(0, X0), y = Math.max(0, Y0), w = Math.min(V.canvas.width, X0 + im.naturalWidth) - x, h = Math.min(V.canvas.height, Y0 + im.naturalHeight) - y; if (V.s !== 1 || w < 400 || h < 300) return [V.s, w, h];
      V.o.overlay = null; V.draw(); const a = V.ctx.getImageData(x, y, w, h).data, b = c.getImageData(x - X0, y - Y0, w, h).data; V.o.overlay = over; V.draw();
      let bad = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) bad++; return !bad || bad + ' of ' + a.length; })()`, what);
    const own = h => `A.frameUrl('${D}', '${h}', 'traffic.png')`, close = { waitFor: 'V.now && V.now.z === V.fr.grid.z && !V.last && !V.move', timeout: 10000 };
    return launch(WORK, 'large', [...OPEN, ...goto('0830'), check('devicePixelRatio === 1 && !V.fr.view.levels.some(l => l.z === V.fr.grid.z)', 'the closest level has no tiles for display'),
      js('while (V.s < 1) V.zoom(2)'), close, { wait: 300 }, like(own('0830'), 'the analysed picture stands in: the same tiles, pixel by pixel'),
      ...goto('0930'), close, { wait: 200 }, like(own('0930'), 'another time shows its own picture'),
      ...key('n'), close, like('A.dataUrl(`base/normal_z${V.fr.grid.z}.png`)', 'the normal map, too'), ...key('c'), close, check('V.mode === "marked" && !!V.marks', 'and the marked view'), ...key('t'), close,
      js('window.seenZ = new Set(); window.watch = setInterval(() => { if (V.now && A.S.playing) seenZ.add(V.now.z); }, 30); A.S.fps = 8; A.play()'), { wait: 1600 }, { waitFor: 'seenZ.size > 0', timeout: 8000 }, js('A.play(); clearInterval(watch)'),
      check('seenZ.size === 1 && seenZ.has(V.fr.grid.z - 1) || [...seenZ]', 'a time-lapse uses the next level, which is read quickly'), ...goto('1830'), close, { wait: 200 }, like(own('1830'), 'when it stops, the sharp picture comes back'),
      js('V.zoom(2)'), { wait: 300 }, close, check('V.s === 2', 'it can be enlarged as well'), js('V.fit()'), ...settled, check('V.now.z < V.fr.grid.z', 'farther away the tiles for display are shown'), note(null, 'no note'),
      ...goto('1230'), note('/^Taken with Argus 2\\.6\\.0\\. So the map is the picture that is analysed/', 'a snapshot of version 2.6.0 says so'), { shot: 'older' }, js('document.querySelector(".viewer .plain-look").click()'), { wait: 700 },
      check('(() => { const a = document.querySelector(".manual article"), t = a && [...a.querySelectorAll("*")].find(n => !n.children.length && /Only one zoom level stored/.test(n.textContent)), r = t && t.getBoundingClientRect(), b = a && a.getBoundingClientRect(); return !!r && r.top >= b.top && r.bottom <= b.bottom || [!!a, r && r.top, b && b.bottom]; })()', 'and leads to the answer in the manual, which is in sight'), { shot: 'manual' }, { key: 'Escape' }, { wait: 300 }, ...goto('1830'),
      // Spatial: the tiles of the map with the project's zoom.
      js("A.setView('map')"), { wait: 1200 }, js('[...document.querySelectorAll(".lyr")].find(l => /Captured traffic image/.test(l.textContent)).querySelector("input").click()'), { wait: 900 },
      check(`(async () => {
        const im = await A.loadImage(${own('1830')}), c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight).getContext('2d'), g = V.fr.grid; c.drawImage(im, 0, 0);
        const want = new Set(); for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) want.add(sum(new Uint32Array(c.getImageData(x * 256, y * 256, 256, 256).data.buffer)));
        const all = () => [...document.querySelectorAll('#leaf .leaflet-tile-pane canvas')].filter(t => t.width === 256), hits = () => all().filter(t => want.has(sum(new Uint32Array(t.getContext('2d').getImageData(0, 0, 256, 256).data.buffer)))).length;
        for (let i = 0; i < 8 && hits() < 4; i++) { document.querySelector('#leaf .leaflet-control-zoom-in').click(); await new Promise(r => setTimeout(r, 900)); }
        return hits() >= 4 || [all().length, hits()]; })()`, 'on the Spatial map the analysed picture stands in at that zoom, too'),
      { shot: 'large' }, { quit: true }], env, { args: ['--force-device-scale-factor=1'] });
  };
  await runParts(PARTS, [], WORK, t0);
}
main().catch(e => { console.error(e); process.exit(1); });
