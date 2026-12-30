'use strict';
/* The map of a snapshot as the map service shows it: its display tiles (lib/view.js) for the zoom at hand, drawn pixel by
   pixel as they were delivered, the traffic over the base map. Snapshots of earlier versions and of sources without display
   tiles have none (fr.view is missing); they are shown from the analysed picture (mapviewer.js).
   Three looks: "traffic", "normal" (the map without traffic) and "marked" (the map without its colours, with the congested
   roads that Argus found).
   For other modules: A.mapView (the view that shows the whole study area), A.mapPicture (a view as a canvas) and A.mapLayer
   (a layer for a Leaflet map). */
(function () {
  const LV = window.ArgusMapLevels, S = A.S, SIZE = 512, GROUND = '#E9EDF2';
  const MISSING = 0, SAME = 1, WHOLE = 3;                                      // kinds of a tile, as in lib/view.js
  const MARKS = { 2: [255, 176, 0], 3: [229, 57, 53], 4: [128, 22, 27] };      // slow, heavy, severe, as in core/lib/imaging.js

  // A store that forgets what was not used for the longest time.
  function store(most) {
    const m = new Map(), o = {
      most,
      get(k) { const v = m.get(k); if (v !== undefined) { m.delete(k); m.set(k, v); } return v; },
      set(k, v) { m.set(k, v); while (m.size > o.most) m.delete(m.keys().next().value); return v; },
      delete: k => m.delete(k), clear: () => m.clear(),
    };
    return o;
  }
  const bases = store(48), pictures = store(8), found = store(6);
  A.bus.on('project', () => { for (const s of [bases, pictures, found]) s.clear(); });
  // Something that is made once and kept; made again after a failure.
  function keep(st, key, make) { const old = st.get(key); if (old) return old; const p = st.set(key, make()); p.catch(() => st.delete(key)); return p; }

  const bitmap = bytes => createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none' });
  // The tiles of an answer: Map 'x/y' -> { kind, img }.
  async function unpack(r) {
    const out = new Map();
    await Promise.all(r.tiles.map(async ([x, y, kind, from, len]) => { out.set(`${x}/${y}`, { kind, img: len ? await bitmap(r.data.subarray(from, from + len)) : null }); }));
    return out;
  }
  const tilesIn = r => (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  // Tiles of the base map. They are the same for many snapshots and stay decoded.
  async function baseTiles(pid, gen, z, r) {
    const out = new Map(), want = [], key = (x, y) => `${pid}|${gen}|${z}|${x}|${y}`;
    bases.most = Math.max(48, 2 * tilesIn(r));
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) { const b = bases.get(key(x, y)); if (b) out.set(`${x}/${y}`, b); else want.push([x, y]); }
    if (want.length) {
      const xs = want.map(t => t[0]), ys = want.map(t => t[1]), part = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const got = argus.frames.viewBase(pid, gen, z, part).then(unpack);
      for (const [x, y] of want) out.set(`${x}/${y}`, keep(bases, key(x, y), () => got.then(m => m.get(`${x}/${y}`) || null)));
    }
    return new Map(await Promise.all([...out].map(async ([k, p]) => [k, await p])));
  }

  const same = (a, b) => a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;
  const whole = l => ({ x0: l.x0, y0: l.y0, x1: l.x0 + l.nx - 1, y1: l.y0 + l.ny - 1 });
  const clip = (l, r) => { const a = whole(l), c = { x0: Math.max(a.x0, r.x0), y0: Math.max(a.y0, r.y0), x1: Math.min(a.x1, r.x1), y1: Math.min(a.y1, r.y1) }; return c.x0 > c.x1 || c.y0 > c.y1 ? null : c; };

  /* The levels a snapshot can be drawn from: its display tiles and, where there are none for the zoom of the project (an area
     with very many tiles, or switched off), the analysed picture. That has the same tiles in single resolution, but a part of it
     takes longer to read. */
  const drawn = new WeakMap();
  function levelsOf(fr) {
    if (!drawn.has(fr)) drawn.set(fr, fr.view.levels.some(l => l.z === fr.grid.z) ? fr.view.levels : [...fr.view.levels, Object.assign({ analysed: true }, fr.grid)].sort((a, b) => b.z - a.z));
    return drawn.get(fr);
  }
  // The grey of the marked picture (markedImage in core/lib/imaging.js).
  function grey(o, w, h) {
    o.globalCompositeOperation = 'saturation'; o.fillStyle = '#808080'; o.fillRect(0, 0, w, h);
    o.globalCompositeOperation = 'source-over'; o.fillStyle = 'rgba(255, 255, 255, .38)'; o.fillRect(0, 0, w, h);
  }
  // The tiles r of the analysed picture.
  async function analysed(fr, look, l, r, px) {
    const nx = r.x1 - r.x0 + 1, ny = r.y1 - r.y0 + 1, T = LV.TILE, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
    const im = await bitmap(await argus.frames.crop(S.project.id, { date: fr.date, hhmm: fr.hhmm, mode: look === 'traffic' ? 'traffic' : 'normal', x: (r.x0 - l.x0) * T, y: (r.y0 - l.y0) * T, w: nx * T, h: ny * T, exact: true }));
    canvas.width = nx * px; canvas.height = ny * px;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(im, 0, 0, canvas.width, canvas.height); im.close();
    if (look === 'marked') grey(ctx, canvas.width, canvas.height);
    return { canvas, z: l.z, r, holes: 0 };
  }

  /* The tiles r of one level, with px pixels per tile: { canvas, z, r, holes }. A tile whose traffic did not arrive stays
     empty: a map without traffic lines would look like a road without traffic. */
  async function compose(fr, look, z, r, px) {
    const pid = S.project.id, traffic = look === 'traffic', l = levelsOf(fr).find(q => q.z === z);
    if (l && l.analysed) return analysed(fr, look, l, r, px);
    const [under, over] = await Promise.all([baseTiles(pid, fr.view.gen, z, r), traffic ? argus.frames.viewTiles(pid, fr.date, fr.hhmm, z, r).then(unpack) : null]);
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d'), one = new OffscreenCanvas(SIZE, SIZE), o = one.getContext('2d');
    canvas.width = (r.x1 - r.x0 + 1) * px; canvas.height = (r.y1 - r.y0 + 1) * px;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    let holes = 0;
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      const b = under.get(`${x}/${y}`), t = over ? over.get(`${x}/${y}`) || { kind: MISSING } : { kind: SAME }, full = t.kind === WHOLE;
      if (t.kind === MISSING || (!full && !(b && b.img))) { holes++; continue; }
      // Both are put together at their full size first: made smaller one by one, the edges of the lines would get a seam.
      o.globalCompositeOperation = 'copy'; o.drawImage(full ? t.img : b.img, 0, 0, SIZE, SIZE);
      if (!full && t.img) { o.globalCompositeOperation = 'source-over'; o.drawImage(t.img, 0, 0, SIZE, SIZE); }
      if (look === 'marked') grey(o, SIZE, SIZE);
      ctx.drawImage(one, (x - r.x0) * px, (y - r.y0) * px, px, px);
    }
    if (over) for (const t of over.values()) if (t.img) t.img.close();
    return { canvas, z, r, holes };
  }
  // The same, kept for a while. Without traffic one picture serves all snapshots with the same base map.
  const picture = (fr, look, z, r, px) => keep(pictures, [S.project.id, look, look === 'traffic' ? `${fr.date} ${fr.hhmm} ${fr.takenAt}` : fr.view.gen, z, r.x0, r.y0, r.x1, r.y1, px].join('|'), () => compose(fr, look, z, r, px));

  // The congested roads that the analysis found, as a transparent picture of the whole extent (half as many pixels each way).
  const marks = fr => keep(found, [S.project.id, fr.date, fr.hhmm, fr.analysedAt].join('|'), async () => {
    const im = await A.loadImage(A.frameUrl(fr.date, fr.hhmm, `mask.png?${encodeURIComponent(fr.analysedAt || '')}`)), c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(im, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height), px = new Uint32Array(d.data.buffer), to = new Uint32Array(256);
    for (const [k, [r, g, b]] of Object.entries(MARKS)) to.fill((255 << 24 | b << 16 | g << 8 | r) >>> 0, k * 50 - 24, k * 50 + 25);   // a pixel holds its class × 50
    for (let i = 0; i < px.length; i++) px[i] = to[px[i] & 255];
    return createImageBitmap(d);
  });

  // The marks for a view: { im, x, y, w, h } in pixels of the analysed picture. Enlarged, the part in sight at its full resolution.
  async function marksIn(fr, v, w, h, dpr = devicePixelRatio || 1) {
    const all = await marks(fr), x = Math.max(0, Math.floor(-v.tx / v.s)), y = Math.max(0, Math.floor(-v.ty / v.s)), x2 = Math.min(fr.width, Math.ceil((w - v.tx) / v.s)), y2 = Math.min(fr.height, Math.ceil((h - v.ty) / v.s));
    if (v.s * dpr <= all.width / fr.width * 1.15 || x2 - x < 16 || y2 - y < 16) return { im: all, x: 0, y: 0, w: fr.width, h: fr.height };
    const im = await bitmap(await argus.frames.crop(S.project.id, { date: fr.date, hhmm: fr.hhmm, mode: 'marks', x, y, w: x2 - x, h: y2 - y, outW: Math.min(x2 - x, Math.round((x2 - x) * v.s * dpr)) }));
    return { im, x, y, w: x2 - x, h: y2 - y };
  }

  const LOOKS = ['traffic', 'normal', 'marked'];
  const has = (fr, look) => !!(fr && fr.view && fr.view.levels && fr.view.levels.length && LOOKS.includes(look));
  // Pixels per tile for a level that is seen at `scale` times its own size.
  const sharp = (scale, dpr = devicePixelRatio || 1) => Math.max(128, Math.min(SIZE, Math.round(LV.TILE * scale * dpr)));

  /* What a window of w × h CSS pixels shows: the level that is drawn for that size, and the tiles seen. v: { s, tx, ty }, the
     scale (CSS pixels per pixel of the analysed picture) and the place of its corner. quick: only what is read quickly. */
  function need(fr, v, w, h, dpr, quick) {
    const g = fr.grid, l = LV.levelAt(quick ? fr.view.levels : levelsOf(fr), g.z, v.s), f = 2 ** (l.z - g.z), k = LV.TILE * v.s / f;      // k: CSS pixels per tile
    const ox = v.tx - g.x0 * f * k, oy = v.ty - g.y0 * f * k, eps = 1e-6;
    const seen = { x0: Math.floor(-ox / k + eps), y0: Math.floor(-oy / k + eps), x1: Math.ceil((w - ox) / k - eps) - 1, y1: Math.ceil((h - oy) / k - eps) - 1 }, r = clip(l, seen);
    return { l, r, px: sharp(k / LV.TILE, dpr), part: !r || !same(r, seen) };                                  // part: the level does not fill the window
  }
  // Draws a picture into a window with the view v. At its own size it lies exactly on the pixels of the screen.
  function put(ctx, p, g, v, dpr) {
    const f = 2 ** (p.z - g.z), k = LV.TILE * v.s / f, nx = p.r.x1 - p.r.x0 + 1, ny = p.r.y1 - p.r.y0 + 1, exact = Math.abs(k * dpr - p.canvas.width / nx) < 0.02, at = q => (exact ? Math.round(q * dpr) / dpr : q);
    ctx.drawImage(p.canvas, at(v.tx + (p.r.x0 / f - g.x0) * LV.TILE * v.s), at(v.ty + (p.r.y0 / f - g.y0) * LV.TILE * v.s), nx * k, ny * k);
  }

  // The view in which the whole study area is seen at a size the map service draws; the closest one that fits.
  function fit(fr, w, h, area = fr.view.area) {
    const g = fr.grid, zs = fr.view ? levelsOf(fr).map(l => l.z) : [g.z - LV.DEEP, g.z], z = Math.max(Math.min(...zs), Math.min(g.z, Math.max(...zs), LV.zoomFor(area, w, h))), s = 2 ** (z - g.z), n = 2 ** g.z * LV.TILE;
    return { s, tx: w / 2 - ((LV.X(area.w) + LV.X(area.e)) / 2 * n - g.x0 * LV.TILE) * s, ty: h / 2 - ((LV.Y(area.n) + LV.Y(area.s)) / 2 * n - g.y0 * LV.TILE) * s };
  }

  /* The view { s, tx, ty } of w × h CSS pixels with the whole study area, for A.mapPicture, A.drawAoi and A.drawRings. With an
     area { s, w, n, e } it is the same for all snapshots, with and without display tiles. */
  A.mapView = function (fr, w, h, area) {
    if (area || has(fr, 'traffic')) return fit(fr, w, h, area || undefined);
    const s = Math.min(w / fr.width, h / fr.height);
    return { s, tx: (w - fr.width * s) / 2, ty: (h - fr.height * s) / 2 };
  };
  /* A view of a snapshot on w × h CSS pixels as a canvas, at the resolution of the screen or dpr. null when there are no display
     tiles for it: the caller shows the analysed picture (A.imageFor, frames.crop) in the same view. */
  A.mapPicture = async function (fr, look, v, w, h, dpr = devicePixelRatio || 1) {
    if (!has(fr, look) || !(w > 0 && h > 0)) return null;
    const n = need(fr, v, w, h, dpr), p = n.r && await picture(fr, look, n.l.z, n.r, n.px);
    if (!p || p.holes) return null;
    const c = document.createElement('canvas'), ctx = c.getContext('2d');
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    ctx.fillStyle = GROUND; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    put(ctx, p, fr.grid, v, dpr);
    if (look === 'marked') { const m = await marksIn(fr, v, w, h, dpr); ctx.drawImage(m.im, v.tx + m.x * v.s, v.ty + m.y * v.s, m.w * v.s, m.h * v.s); }
    return c;
  };

  // A snapshot ("traffic" or "normal") as a layer of a Leaflet map: every zoom of that map has the tiles drawn for it. null
  // without display tiles.
  A.mapLayer = function (fr, look, o = {}) {
    if (!has(fr, look) || look === 'marked') return null;
    const levels = levelsOf(fr), zs = levels.map(l => l.z), px = sharp(1);
    let want = [];
    // The map asks for all tiles it needs in one go; they are read together.
    async function draw() {
      const list = want; want = [];
      const l = levels.find(q => q.z === list[0].c.z), all = list.filter(q => q.c.z === l.z), xs = all.map(q => q.c.x), ys = all.map(q => q.c.y);
      if (all.length < list.length) { want = list.filter(q => q.c.z !== l.z); draw(); }
      const r = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      try {
        const p = await compose(fr, look, l.z, r, px);
        for (const q of all) { q.t.getContext('2d').drawImage(p.canvas, (r.x0 - q.c.x) * px, (r.y0 - q.c.y) * px); q.done(null, q.t); }
      } catch (e) { for (const q of all) q.done(e, q.t); }
    }
    const Layer = L.GridLayer.extend({
      createTile(c, done) {
        const t = document.createElement('canvas'), l = levels.find(q => q.z === c.z);
        t.width = t.height = px;
        // Beyond the tiles of the snapshot nothing is drawn: the map below is seen.
        if (!l || !clip(l, { x0: c.x, y0: c.y, x1: c.x, y1: c.y })) { setTimeout(() => done(null, t), 0); return t; }
        want.push({ c: { x: c.x, y: c.y, z: c.z }, t, done });
        if (want.length === 1) queueMicrotask(draw);
        return t;
      },
    });
    return new Layer(Object.assign({ minNativeZoom: Math.min(...zs), maxNativeZoom: Math.max(...zs), tileSize: LV.TILE }, o));
  };
  // For mapviewer.js.
  A.mapTiles = { has, need, put, fit, picture, marks, marksIn, whole, lowest: fr => fr.view.levels.reduce((a, l) => (l.z < a.z ? l : a)), sharp };
})();
