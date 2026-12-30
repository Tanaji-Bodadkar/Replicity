'use strict';
/* Network view: a snapshot of the whole study area in three views, its key figures and its congested spots.
   Traffic view and Normal map show the map as the map service does (mapviewer.js). What Argus found is drawn on it in the
   view "Congested roads marked", and in the others when the user switches it on. */
(function () {
  const { el, $, clear, icon, fmt, hm, tip, toast } = A;
  const S = A.S;

  // The congested spot at a position of the map; the smallest one when they overlap.
  function spotAt(p, v) {
    if (!S.rings) return null;
    const pad = 18 / Math.min(1, v.s * 2);
    let best = null;
    for (const sp of v.fr.spots || []) if (p.x >= sp.x - pad && p.x <= sp.x + sp.w + pad && p.y >= sp.y - pad && p.y <= sp.y + sp.h + pad && (!best || sp.w * sp.h < best.w * best.h)) best = sp;
    return best;
  }

  // How a ring looks for each level of a spot: colour as the marked roads, line width, colour of the number; worse ones lie on top.
  const RING = { Moderate: { c: '#F08C00', lw: 1.75, ink: '#12263A', z: 0 }, Heavy: { c: '#E53935', lw: 2.25, ink: '#fff', z: 1 }, Severe: { c: '#80161B', lw: 2.75, ink: '#fff', z: 2 } };
  /* A ring around each congested spot: round, with a white edge so that it stands out on every map, in the colour of its level.
     The one under the mouse (hover) glows and lies on top. All numbers are drawn after all rings, so that no ring crosses one. */
  function drawRings(ctx, spots, s, tx, ty, hover, labels) {
    // On a small picture of a whole city the rings are smaller and thinner, so that they do not cover each other.
    const k = Math.max(0.5, Math.min(1, s * 5)), pad = Math.max(8 * k, 18 * Math.min(1, s * 2));
    const rings = spots.map(sp => {
      const w = Math.max(sp.w * s + 2 * pad, 24 * k), h = Math.max(sp.h * s + 2 * pad, 24 * k);
      // Up to 3.4 × pad the rounded corners cannot cut off a corner of the spot.
      return { sp, q: RING[sp.level] || RING.Heavy, on: !!hover && hover.id === sp.id, w, h, r: Math.min(w / 2, h / 2, pad * 2.4), x: tx + (sp.x + sp.w / 2) * s - w / 2, y: ty + (sp.y + sp.h / 2) * s - h / 2 };
    }).sort((a, b) => a.on - b.on || a.q.z - b.q.z);
    ctx.save();
    ctx.setLineDash([]);
    const stroke = (c, lw, alpha = 1) => { ctx.globalAlpha = alpha; ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.stroke(); ctx.globalAlpha = 1; };
    for (const { q, on, x, y, w, h, r } of rings) {
      const lw = q.lw * k + (on ? 1 : 0);
      roundRect(ctx, x, y, w, h, r);
      if (on) { ctx.globalAlpha = 0.08; ctx.fillStyle = q.c; ctx.fill(); stroke(q.c, lw + 10, 0.3); }
      stroke('#fff', lw + 2.5 * k, 0.92);
      stroke(q.c, lw);
    }
    if (labels) {
      ctx.font = '700 10.5px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const { sp, q, x, y, r } of rings) {
        // A badge on the upper left bend of the ring.
        const t = String(sp.id), bh = 16, bw = Math.max(bh, ctx.measureText(t).width + 9), cx = x + r * 0.29, cy = y + r * 0.29;
        roundRect(ctx, cx - bw / 2, cy - bh / 2, bw, bh, bh / 2);
        ctx.fillStyle = q.c; ctx.fill(); stroke('#fff', 1.5);
        ctx.fillStyle = q.ink; ctx.fillText(t, cx, cy + 0.5);
      }
    }
    ctx.restore();
  }
  // Study-area outline on a snapshot, with the excluded surroundings dimmed (opts.dim; opts.size: the whole window, not only
  // the analysed picture). Drawn only when the snapshot was analysed with the project's current boundary (same hash), so it
  // never misrepresents older snapshots. → true when it was drawn
  let aoiKey = null, aoiHash = null;
  function drawAoi(ctx, fr, s, tx, ty, opts = {}) {
    if (!fr || !fr.aoi || !fr.aoi.masked || !fr.grid || !S.project || !S.project.studyArea) return;
    const geom = S.project.studyArea.geometry;
    if (aoiKey !== geom) { aoiKey = geom; aoiHash = window.ArgusAoi.hash(geom); }
    if (aoiHash !== fr.aoi.hash) return;
    const n = Math.pow(2, fr.grid.z);
    const pt = (lon, lat) => [tx + ((lon + 180) / 360 * n - fr.grid.x0) * 256 * s, ty + ((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n - fr.grid.y0) * 256 * s];
    const path = () => { for (const poly of window.ArgusAoi.polygonsOf(geom)) for (const ring of poly) ring.forEach((p, i) => { const [x, y] = pt(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); };
    ctx.save();
    if (opts.dim) { ctx.beginPath(); if (opts.size) ctx.rect(0, 0, opts.size.w, opts.size.h); else ctx.rect(tx, ty, fr.width * s, fr.height * s); path(); ctx.fillStyle = `rgba(18, 38, 58, ${opts.dim})`; ctx.fill('evenodd'); }
    ctx.beginPath(); path(); ctx.closePath();
    ctx.lineWidth = 2; ctx.strokeStyle = '#E8952B'; ctx.setLineDash([]); ctx.stroke();
    ctx.restore();
    return true;
  }
  A.drawAoi = drawAoi;
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  A.drawRings = drawRings;

  // ---------- image cache for playback ----------
  const imgCache = new Map();
  function imageFor(date, hhmm, mode) {
    const url = mode === 'normal' ? A.baseUrl() : A.frameUrl(date, hhmm, mode === 'marked' ? 'marked.jpg' : 'preview.jpg');
    if (imgCache.has(url)) return imgCache.get(url);
    const p = A.loadImage(url);
    imgCache.set(url, p);
    p.catch(() => imgCache.delete(url));
    if (imgCache.size > 60) imgCache.delete(imgCache.keys().next().value);
    return p;
  }
  A.imageFor = imageFor;
  // The next snapshots of the day, one after the other, while they are still the next ones.
  async function preloadAround() {
    const from = S.frame, day = S.dayFrames, mode = S.mode;
    for (let k = 1; k <= 4 && k < day.length; k++) {
      const f = day[(S.idx + k) % day.length], fr = f && await A.getFrame(f.date, f.hhmm).catch(() => null);
      if (S.frame !== from || S.mode !== mode) return;
      viewer.preload(fr, mode);
    }
  }

  // ---------- view ----------
  // Rings and numbers: remembered for each view.
  const marks = { traffic: { rings: false, labels: false }, normal: { rings: false, labels: false }, marked: { rings: true, labels: true } };
  let markedFor = null;
  function syncMarks() {
    if (markedFor === S.mode) marks[S.mode] = { rings: S.rings, labels: S.labels };
    else { markedFor = S.mode; Object.assign(S, marks[S.mode]); }
  }
  // The colours of the lines: as the map service draws them, and as Argus marks them.
  const LINES = [['Free flow', 'px.free', '#16E098', null], ['Slow', 'px.slow', '#FFCF43', '#FFB000'], ['Heavy', 'px.heavy', '#F24E42', '#E53935'], ['Severe', 'px.severe', '#A92727', '#80161B']];
  // The same place, now, on the page of Google Maps (its documented address for links).
  A.googleMapsUrl = () => {
    const v = viewer, fr = v && v.fr; if (!fr) return null;
    const { w, h } = v.size(), c = v.toFull(w / 2, h / 2), p = A.pxToLatLon(fr.grid, c.x, c.y);
    return `https://www.google.com/maps/@?api=1&map_action=map&center=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&zoom=${Math.round(fr.grid.z + Math.log2(v.s))}&basemap=roadmap&layer=traffic`;
  };
  // One place on Google Maps: a pin, and the traffic of this moment. The last part of the address switches the traffic on; Google
  // does not document it, and without it the page still shows the place.
  A.googlePlaceUrl = (lat, lon) => { const p = `${lat.toFixed(6)},${lon.toFixed(6)}`; return `https://www.google.com/maps/place/${p}/@${p},17z/data=!5m1!1e1`; };
  A.openPlace = (lat, lon) => { argus.openExternal(A.googlePlaceUrl(lat, lon)); toast(`${lat.toFixed(5)}, ${lon.toFixed(5)} opens in Google Maps in your browser`, 'info'); };
  let viewer, panel, stampEl, plainEl, emptyEl, legendEl, creditEl;
  const segBtns = {};
  A.exports.section({
    place: 20, icon: 'network', title: 'Network', view: 'network',
    items: () => [{ label: 'Time-lapse video (MP4)…', icon: 'video', sub: 'The selected day or all days, as shown on Network', disabled: !S.frames.length, onClick: () => A.exportVideo() }],
  });
  A.initNetwork = function () {
    const v = $('#view-network');
    const modeSeg = el('div.seg', [['traffic', 'Traffic view', 'T'], ['normal', 'Normal map', 'N'], ['marked', 'Congested roads marked', 'C']].map(([k, label, key]) =>
      segBtns[k] = el('button', { title: `${label} (${key})`, onclick: () => A.setMode(k) }, label)));
    const ringT = el('button.toggle', { title: 'Ring congested spots (R)', onclick: () => { S.rings = !S.rings; A.bus.emit('mode'); } }, icon('ring', 's16'), 'Rings');
    const labT = el('button.toggle', { title: 'Spot numbers', onclick: () => { S.labels = !S.labels; A.bus.emit('mode'); } }, icon('tag', 's16'), 'Numbers');
    const head = el('div.vhead', el('h1', 'Network snapshot'), el('span#netSub.sub', ''), el('div.spacer'), modeSeg, ringT, labT);
    const host = el('div.viewer');
    stampEl = el('div.stamp.hidden');
    plainEl = el('button.plain-look.hidden', { onclick: () => A.openManual('network') }, icon('info', 's14'), 'Only one zoom level stored');
    creditEl = el('div.credit.hidden', el('span', 'Map data © Google'), el('button', { title: 'Opens this place at this zoom on the page of Google Maps, with the traffic of this moment', onclick: () => { const u = A.googleMapsUrl(); if (u) argus.openExternal(u); } }, 'Compare on Google Maps', icon('external', 's14')));
    legendEl = el('div.legend', LINES.map(([t, id, c]) => el('span.k', el('i', { style: { background: c } }), t, A.explain.icon(id, () => (S.frame ? A.snapshotInfo(S.frame, null)() : null)))));
    emptyEl = el('div.empty.hidden');
    const zoom = el('div.zoomctl',
      el('button', { title: 'Zoom in', onclick: () => viewer.zoom(1.4) }, icon('plus', 's16')),
      el('button', { title: 'Zoom out', onclick: () => viewer.zoom(1 / 1.4) }, icon('zoomout', 's16')),
      el('button', { title: 'Fit to window (double-click zooms in)', onclick: () => viewer.fit() }, icon('fit', 's16')));
    panel = el('div.panel', el('div#netPanel.panel-scroll'));
    v.append(head, el('div.vbody', host, panel));
    viewer = new A.MapViewer(host, {
      hit: spotAt, onPick: sp => A.openSpot({ date: S.frame.date, hhmm: S.frame.hhmm, spotId: sp.id }),
      onClick: p => { const q = A.pxToLatLon(viewer.fr.grid, p.x, p.y); A.openPlace(q.lat, q.lon); },
      onHover: (h, e) => (h ? tip(e.clientX, e.clientY, el('span', el('b', `Spot ${h.id}`), ' ', el('span.t2', `${h.label || ''}${h.label ? ' · ' : ''}${h.level}`), el('div.t2', 'Click: Google Maps · Shift + click: details'))) : tip(0, 0, null)),
      overlay(ctx, v, at) {
        const dim = v.mode === 'marked' ? 0.3 : 0, size = v.size();
        // Without a boundary the whole analysed picture counts: what lies around it was not looked at.
        if (!drawAoi(ctx, v.fr, at.s, at.tx, at.ty, { dim, size }) && dim && v.tiled) { ctx.beginPath(); ctx.rect(0, 0, size.w, size.h); ctx.rect(at.tx, at.ty, v.full.w * at.s, v.full.h * at.s); ctx.fillStyle = `rgba(18, 38, 58, ${dim})`; ctx.fill('evenodd'); }
        // The spot under the mouse, in the list or on the map, is always shown.
        const spots = S.rings ? v.fr.spots : v.hover ? [v.hover] : [];
        drawRings(ctx, spots, at.s, at.tx, at.ty, v.hover, S.labels);
      },
    });
    A.netViewer = () => viewer; // automated UI tests
    host.append(stampEl, plainEl, el('div.mapfoot', legendEl, creditEl), zoom, emptyEl);
    const syncToggles = () => {
      for (const [k, b] of Object.entries(segBtns)) b.classList.toggle('on', S.mode === k);
      ringT.classList.toggle('on', S.rings); labT.classList.toggle('on', S.labels);
    };
    syncMarks(); syncToggles();
    A.bus.on('mode', () => { syncMarks(); syncToggles(); refresh(); });
    A.bus.on('time', () => refresh());
    A.bus.on('project', () => { imgCache.clear(); viewer.fitted = false; refresh(); });
    A.bus.on('layout', () => setTimeout(() => viewer.fit(), 30));
    A.bus.on('playing', p => { if (!p) { viewer.load(); renderPanel(true); } });
  };

  let refreshSeq = 0;
  async function refresh() {
    const seq = ++refreshSeq;
    const f = S.frame;
    if (!S.project || !f) {
      viewer.show(null);
      for (const n of [stampEl, plainEl, legendEl, creditEl]) n.classList.add('hidden');
      emptyEl.classList.remove('hidden'); clear(emptyEl);
      // One list of what is missing instead of an empty map beside an empty panel.
      if (S.project) emptyEl.append(A.readiness(el('div')));
      else emptyEl.append(el('div.empty-box', icon('radar', 's20'), el('h2', 'No project open'), el('div', 'Create a project for your city to begin.'),
        el('div', { style: { marginTop: '14px', display: 'flex', gap: '8px', justifyContent: 'center' } }, el('button.btn.accent', { onclick: () => A.newProject() }, icon('plus', 's16'), 'New project'))));
      $('#netSub').textContent = S.project ? S.project.name : '';
      panel.classList.add('hidden');
      renderPanel();
      return;
    }
    emptyEl.classList.add('hidden'); clear(emptyEl);
    panel.classList.remove('hidden');
    try { await viewer.show(f, S.mode); } catch (e) { console.warn(e); }
    if (seq !== refreshSeq) return;
    preloadAround();
    stampEl.classList.remove('hidden'); clear(stampEl);
    stampEl.append(el('span', fmt.ampm(f.hhmm)), el('span.d', fmt.dateLong(f.date)));
    legendEl.classList.toggle('hidden', S.mode === 'normal');
    [...legendEl.children].forEach((n, i) => { const c = LINES[i][S.mode === 'marked' ? 3 : 2]; n.classList.toggle('hidden', !c); n.firstChild.style.background = c || ''; });
    creditEl.classList.toggle('hidden', f.provider !== 'google');
    // Why this one does not look as on the page of its map service.
    const plain = !viewer.tiled && !!(S.info.providers[f.provider] || {}).view;
    plainEl.classList.toggle('hidden', !plain);
    if (plain) plainEl.title = `${viewer.broken ? 'The file with the map tiles of this snapshot cannot be read' : /^2\.[89]|^[3-9]|^\d\d/.test(f.appVersion || '') ? 'Without map tiles for display: they were switched off in Settings, or did not arrive' : `Taken with ${f.appVersion ? `Argus ${f.appVersion}` : 'an earlier version of Argus'}`}. So the map is the picture that is analysed, made larger or smaller. New snapshots look as on the map service at every zoom. The figures are the same either way.`;
    $('#netSub').textContent = `${S.project.name} · ${fmt.dateLong(f.date)} · ${fmt.hhmm(f.hhmm)}`;
    renderPanel(!S.playing);
  }

  let thumbSeq = 0;
  // What the explanations of a snapshot need: the snapshot, the one it is compared with, and its road sections (read on demand).
  A.snapshotInfo = (f, prev) => () => ({
    fig: 'snapshot', f, prev, sections: f._sections,
    load: f._sections === undefined ? async x => { x.sections = f._sections = await argus.frames.sections(S.project.id, f.date, f.hhmm); } : null,
  });
  // The same for a screen that knows only the date and the time of the snapshot: everything is read on demand.
  A.snapshotLoad = (date, hhmm) => async x => { const i = A.snapshotInfo(await A.getFrame(date, hhmm), null)(); if (i.load) await i.load(i); x.f = i.f; x.sections = i.sections; };
  function renderPanel(withThumbs) {
    const p = $('#netPanel');
    clear(p);
    const f = S.frame;
    if (!f) return;
    const idx = S.dayFrames.findIndex(x => x.hhmm === f.hhmm && x.date === f.date);
    // The last earlier snapshot of the day with a congested length: one without traffic data is nothing to compare with.
    const prev = S.dayFrames.slice(0, Math.max(0, idx)).reverse().find(x => A.frameValue(x, true) != null) || null;
    if (A.blankFrame(f)) {
      p.append(el('div.hero', el('div.lab', 'Traffic in this snapshot'), el('div.val.none', 'No data'), el('div.delta', 'The map showed no traffic colour inside the study area.')),
        el('div.sect', el('div.notice', icon('warn', 's16'), el('div', 'This is missing data, not free-flowing traffic. The map may have come back blank, or the source has no live traffic here. Argus leaves this snapshot out of every average, share and ranking.',
          el('div', { style: { marginTop: '9px' } }, el('button.btn.sm', { onclick: () => A.setView('gallery') }, 'Open Snapshots'))))));
      return;
    }
    const mine = S.dayFrames[idx];
    if (mine && mine.excluded) p.append(el('div.sect', el('div.notice', icon('eyeoff', 's16'), el('div', `Marked invalid${mine.reason ? `: ${mine.reason}` : ''}. The figures below describe this snapshot only; it is left out of every average, share and ranking.`))));
    const km = f.linkSummary ? f.linkSummary.congKm : null, ctx = A.snapshotInfo(f, prev), info = id => A.explain.icon(id, ctx);
    if (km != null) {
      const d = prev ? km - prev.links.congKm : null;
      p.append(el('div.hero', el('div.lab', 'Congested road length', info('congKm')), el('div.val', fmt.km(km), el('small', 'km')),
        el('div.delta', d == null ? `of ${fmt.km(f.linkSummary.coveredKm)} km with live traffic` : [el('span.' + (d > 0 ? 'up' : 'down'), (d > 0 ? '+' : '') + d.toFixed(1) + ' km'), ` vs ${fmt.hhmm(prev.hhmm)} · of ${fmt.km(f.linkSummary.coveredKm)} km with traffic`]),
        el('div.hero-now', el('span', ArgusFigures.valueSentence('congPctObserved', ctx())), info('congPctObserved'))));
    } else {
      p.append(el('div.hero', el('div.lab', 'Congested spots', info('spots')), el('div.val', String(f.spots.length)), el('div.delta', 'Road lengths appear once the road network is downloaded.')));
    }
    const st = f.stats;
    p.append(el('div.tiles',
      el('div.tile', el('div.lab', 'Congested spots', info('spots')), el('div.val', String(f.spots.length))),
      el('div.tile', el('div.lab', 'Congestion index', info('ci')), el('div.val', st.ci.toFixed(2), el('small', '/ 3'))),
      el('div.tile', el('div.lab', 'Slow-moving share', info('slowShare')), el('div.val', fmt.pct(st.slowShare))),
      el('div.tile', el('div.lab', 'Heavy + severe road', info('heavyKm')), el('div.val', f.linkSummary ? fmt.km(f.linkSummary.heavyKm) : '–', f.linkSummary ? el('small', 'km') : null)),
    ));
    if (f.linkSummary && f.linkSummary.top && f.linkSummary.top.length) {
      const sect = el('div.sect', el('div.sect-h', 'Most congested roads now', info('congKm')));
      const ranked = ArgusFigures.roadRanking(f.links);
      const items = ranked.slice(0, 6).map(e => ({ label: e.label, value: Math.round(e.v), tip: `m congested on ${e.label}` }));
      const bl = A.barList(items.map(i => Object.assign(i, { icon: 'road' })), { onClick: it => { A.setView('map'); A.focusRoad && A.focusRoad(it.label); } });
      sect.append(bl, el('div.note', 'Metres of congested carriageway (slow, heavy or severe) at this time.'), A.explain.chartNote(ArgusFigures.note('roads', { f, roads: ranked })));
      p.append(sect);
    }
    const list = el('div.spots');
    p.append(el('div.sect', { style: { paddingBottom: '6px' } }, el('div.sect-h', `Congested spots (${f.spots.length})`, f.spots.length ? A.explain.icon('spot.index', () => ({ fig: 'spot', s: f.spots[0], mPerPx: A.mPerPx(f) })) : null, el('span.r.faint', 'click to enlarge'))), list);
    const seq = ++thumbSeq;
    const spots = f.spots.slice(0, 80);
    for (const sp of spots) {
      const th = el('div.th', el('b', String(sp.id)));
      const lenM = Math.round((sp.slowPx + sp.heavyPx + sp.severePx) / 5 * A.mPerPx(f));
      const row = el('div.spot', { onclick: () => A.openSpot({ date: f.date, hhmm: f.hhmm, spotId: sp.id }), onmouseenter: () => { viewer.hover = sp; viewer.draw(); }, onmouseleave: () => { viewer.hover = null; viewer.draw(); } },
        th, el('div', el('div.t1', sp.label || `Spot ${sp.id}`), el('div.t2', el('span.lvl.' + sp.level, el('i'), sp.level), `≈ ${fmt.m(lenM)} slow road`)));
      list.append(row);
      row._th = th; row._sp = sp;
    }
    if (withThumbs) loadThumbs(list, f, seq);
  }
  async function loadThumbs(list, f, seq) {
    for (const row of [...list.children]) {
      if (seq !== thumbSeq) return;
      const sp = row._sp;
      const box = spotBox(sp, f, 1.5);
      try {
        const buf = await argus.frames.crop(S.project.id, { date: f.date, hhmm: f.hhmm, mode: S.mode === 'normal' ? 'traffic' : S.mode, x: box.x, y: box.y, w: box.w, h: box.h, outW: 184, quality: 82 });
        if (seq !== thumbSeq) return;
        row._th.style.backgroundImage = `url(${A.bufToUrl(buf)})`;
      } catch { /* ignore */ }
    }
  }
  // Crop box around a spot with a 3:2 aspect and a minimum size.
  function spotBox(sp, f, k = 1.6, minW = 560) {
    let w = Math.max(minW, sp.w * k + 120), h = Math.max(minW / 1.5, sp.h * k + 120);
    if (w / h > 1.5) h = w / 1.5; else w = h * 1.5;
    const cx = sp.x + sp.w / 2, cy = sp.y + sp.h / 2;
    return { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w: Math.round(w), h: Math.round(h) };
  }
  A.spotBox = spotBox;
})();
