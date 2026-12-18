'use strict';
/* Network view: whole-city snapshot with congested-spot rings, three map modes, KPIs, spot list. */
(function () {
  const { el, $, clear, icon, fmt, hm, tip } = A;
  const S = A.S;

  // ---------- zoomable image viewer ----------
  class Viewer {
    constructor(host) {
      this.host = host;
      this.canvas = el('canvas');
      host.append(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.img = null; this.full = { w: 1, h: 1 }; this.s = 1; this.tx = 0; this.ty = 0;
      this.spots = []; this.hover = null; this.detail = null; this.onSpot = null; this.fitted = false;
      new ResizeObserver(() => { if (!this.fitted) this.fit(); else this.draw(); }).observe(host);
      this.bind();
    }
    set(img, fullW, fullH, spots) {
      const sizeChanged = fullW !== this.full.w || fullH !== this.full.h;
      this.img = img; this.full = { w: fullW, h: fullH }; this.spots = spots || [];
      if (sizeChanged || !this.fitted) this.fit(); else this.draw();
      this.scheduleDetail();
    }
    fit() {
      const r = this.host.getBoundingClientRect();
      if (!r.width || !this.full.w) return;
      this.s = Math.min(r.width / this.full.w, r.height / this.full.h) * 0.98;
      this.tx = (r.width - this.full.w * this.s) / 2; this.ty = (r.height - this.full.h * this.s) / 2;
      this.fitted = true; this.detail = null;
      this.draw();
    }
    zoomAt(f, sx, sy) {
      const r = this.host.getBoundingClientRect();
      const minS = Math.min(r.width / this.full.w, r.height / this.full.h) * 0.5;
      const ns = Math.max(minS, Math.min(4, this.s * f));
      const k = ns / this.s;
      this.tx = sx - (sx - this.tx) * k; this.ty = sy - (sy - this.ty) * k; this.s = ns;
      this.detail = null; this.draw(); this.scheduleDetail();
    }
    toFull(sx, sy) { return { x: (sx - this.tx) / this.s, y: (sy - this.ty) / this.s }; }
    bind() {
      const c = this.canvas;
      c.addEventListener('wheel', e => { e.preventDefault(); const r = c.getBoundingClientRect(); this.zoomAt(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
      let drag = null;
      c.addEventListener('mousedown', e => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false }; });
      addEventListener('mousemove', e => {
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
          if (drag.moved) { this.tx = drag.tx + dx; this.ty = drag.ty + dy; this.detail = null; this.draw(); }
          return;
        }
        if (e.target !== c) return;
        const r = c.getBoundingClientRect();
        const p = this.toFull(e.clientX - r.left, e.clientY - r.top);
        const h = this.hit(p);
        if (h !== this.hover) { this.hover = h; this.draw(); }
        c.style.cursor = h ? 'pointer' : 'grab';
        if (h && S.rings) tip(e.clientX, e.clientY, el('span', el('b', `Spot ${h.id}`), ' ', el('span.t2', `${h.label || ''}${h.label ? ' · ' : ''}${h.level}`)));
        else tip(0, 0, null);
      });
      addEventListener('mouseup', e => {
        if (!drag) return;
        const d = drag; drag = null;
        if (d.moved) { this.scheduleDetail(); return; }
        if (e.target !== c) return;
        const r = c.getBoundingClientRect();
        const h = this.hit(this.toFull(e.clientX - r.left, e.clientY - r.top));
        if (h && this.onSpot) this.onSpot(h);
      });
      c.addEventListener('mouseleave', () => { this.hover = null; tip(0, 0, null); this.draw(); });
      c.addEventListener('dblclick', e => { const r = c.getBoundingClientRect(); this.zoomAt(2, e.clientX - r.left, e.clientY - r.top); });
    }
    hit(p) {
      if (!S.rings) return null;
      const pad = 18 / Math.min(1, this.s * 2);
      let best = null;
      for (const sp of this.spots) {
        if (p.x >= sp.x - pad && p.x <= sp.x + sp.w + pad && p.y >= sp.y - pad && p.y <= sp.y + sp.h + pad) {
          if (!best || sp.w * sp.h < best.w * best.h) best = sp;
        }
      }
      return best;
    }
    scheduleDetail() {
      clearTimeout(this._dt);
      if (S.playing) return;
      this._dt = setTimeout(() => this.loadDetail(), 260);
    }
    async loadDetail() {
      if (!this.img || !S.frame || !this.requestCrop) return;
      const r = this.host.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      const previewScale = this.img.naturalWidth / this.full.w;
      if (this.s * dpr <= previewScale * 1.15) { this.detail = null; return; }
      const a = this.toFull(0, 0), b = this.toFull(r.width, r.height);
      const x = Math.max(0, Math.floor(a.x)), y = Math.max(0, Math.floor(a.y));
      const x2 = Math.min(this.full.w, Math.ceil(b.x)), y2 = Math.min(this.full.h, Math.ceil(b.y));
      if (x2 - x < 16 || y2 - y < 16) return;
      const key = `${S.frame.date}${S.frame.hhmm}${S.mode}${x},${y},${x2},${y2}`;
      if (this.detail && this.detail.key === key) return;
      const outW = Math.min(x2 - x, Math.round((x2 - x) * this.s * dpr));
      const tag = `${S.frame.date}${S.frame.hhmm}${S.mode}`;
      const view = `${this.s},${this.tx},${this.ty}`;
      try {
        const buf = await this.requestCrop({ x, y, w: x2 - x, h: y2 - y, outW });
        const im = await A.loadImage(A.bufToUrl(buf));
        if (!S.frame || tag !== `${S.frame.date}${S.frame.hhmm}${S.mode}` || view !== `${this.s},${this.tx},${this.ty}`) return;
        this.detail = { key, im, x, y, w: x2 - x, h: y2 - y };
        this.draw();
      } catch { /* ignore */ }
    }
    draw() {
      const c = this.canvas, ctx = this.ctx;
      const r = this.host.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      if (!this.img) return;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.img, this.tx, this.ty, this.full.w * this.s, this.full.h * this.s);
      if (this.detail) {
        const d = this.detail;
        ctx.drawImage(d.im, this.tx + d.x * this.s, this.ty + d.y * this.s, d.w * this.s, d.h * this.s);
      }
      drawAoi(ctx, S.frame, this.s, this.tx, this.ty, { dim: 0.3 });
      if (S.rings) drawRings(ctx, this.spots, this.s, this.tx, this.ty, this.hover, S.labels);
    }
  }

  function drawRings(ctx, spots, s, tx, ty, hover, labels) {
    const pad = Math.max(10, 18 * Math.min(1, s * 2));
    for (const sp of spots) {
      const x = tx + sp.x * s - pad, y = ty + sp.y * s - pad;
      const w = Math.max(sp.w * s + 2 * pad, 22), h = Math.max(sp.h * s + 2 * pad, 22);
      const on = hover && hover.id === sp.id;
      ctx.lineWidth = on ? 3 : 1.75;
      ctx.strokeStyle = on ? '#E8952B' : 'rgba(206, 32, 60, 0.92)';
      roundRect(ctx, x, y, w, h, 4); ctx.stroke();
      if (labels) {
        const t = String(sp.id);
        ctx.font = '600 10.5px Inter, sans-serif';
        const tw = ctx.measureText(t).width + 8;
        ctx.fillStyle = on ? '#E8952B' : 'rgba(18, 38, 58, 0.9)';
        roundRect(ctx, x, y - 15, tw, 14, 3); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.fillText(t, x + 4, y - 8);
      }
    }
  }
  // Study-area outline on a snapshot, with the excluded surroundings dimmed. Drawn only when the snapshot
  // was analysed with the project's current boundary (same hash), so it never misrepresents older snapshots.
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
    if (opts.dim) { ctx.beginPath(); ctx.rect(tx, ty, fr.width * s, fr.height * s); path(); ctx.fillStyle = `rgba(18, 38, 58, ${opts.dim})`; ctx.fill('evenodd'); }
    ctx.beginPath(); path(); ctx.closePath();
    ctx.lineWidth = 2; ctx.strokeStyle = '#E8952B'; ctx.setLineDash([]); ctx.stroke();
    ctx.restore();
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
  function preloadAround() {
    for (let k = 1; k <= 4; k++) {
      const f = S.dayFrames[(S.idx + k) % S.dayFrames.length];
      if (f) imageFor(f.date, f.hhmm, S.mode);
    }
  }

  // ---------- view ----------
  let viewer, panel, stampEl, emptyEl, legendEl;
  const segBtns = {};
  A.initNetwork = function () {
    const v = $('#view-network');
    const modeSeg = el('div.seg', [['traffic', 'Traffic view', 'T'], ['normal', 'Normal map', 'N'], ['marked', 'Congested roads marked', 'C']].map(([k, label, key]) =>
      segBtns[k] = el('button', { title: `${label} (${key})`, onclick: () => A.setMode(k) }, label)));
    const ringT = el('button.toggle', { title: 'Ring congested spots (R)', onclick: () => { S.rings = !S.rings; A.bus.emit('mode'); } }, icon('ring', 's16'), 'Rings');
    const labT = el('button.toggle', { title: 'Spot numbers', onclick: () => { S.labels = !S.labels; A.bus.emit('mode'); } }, icon('tag', 's16'), 'Numbers');
    const head = el('div.vhead', el('h1', 'Network snapshot'), el('span#netSub.sub', ''), el('div.spacer'), modeSeg, ringT, labT,
      el('button.btn', { title: 'Export the day as a time-lapse video', onclick: () => A.exportVideo() }, icon('video', 's16'), 'Export video'));
    const host = el('div.viewer');
    stampEl = el('div.stamp.hidden');
    legendEl = el('div.legend', [['Free flow', '#1DB97A'], ['Slow', '#F5B731'], ['Heavy', '#E5483B'], ['Severe', '#8C1C1C']].map(([t, c]) => el('span.k', el('i', { style: { background: c } }), t)));
    emptyEl = el('div.empty.hidden');
    const zoom = el('div.zoomctl',
      el('button', { title: 'Zoom in', onclick: () => { const r = host.getBoundingClientRect(); viewer.zoomAt(1.4, r.width / 2, r.height / 2); } }, icon('plus', 's16')),
      el('button', { title: 'Zoom out', onclick: () => { const r = host.getBoundingClientRect(); viewer.zoomAt(1 / 1.4, r.width / 2, r.height / 2); } }, icon('zoomout', 's16')),
      el('button', { title: 'Fit to window (double-click zooms in)', onclick: () => viewer.fit() }, icon('fit', 's16')));
    panel = el('div.panel', el('div#netPanel.panel-scroll'));
    v.append(head, el('div.vbody', host, panel));
    viewer = new Viewer(host);
    host.append(stampEl, legendEl, zoom, emptyEl);
    viewer.onSpot = sp => A.openSpot({ date: S.frame.date, hhmm: S.frame.hhmm, spotId: sp.id });
    viewer.requestCrop = q => argus.frames.crop(S.project.id, Object.assign({ date: S.frame.date, hhmm: S.frame.hhmm, mode: S.mode }, q));
    const syncToggles = () => {
      for (const [k, b] of Object.entries(segBtns)) b.classList.toggle('on', S.mode === k);
      ringT.classList.toggle('on', S.rings); labT.classList.toggle('on', S.labels);
    };
    syncToggles();
    A.bus.on('mode', () => { syncToggles(); viewer.detail = null; refresh(); });
    A.bus.on('time', () => refresh());
    A.bus.on('project', () => { imgCache.clear(); viewer.fitted = false; refresh(); });
    A.bus.on('layout', () => setTimeout(() => viewer.fit(), 30));
    A.bus.on('playing', p => { if (!p) { viewer.scheduleDetail(); renderPanel(true); } });
  };

  let refreshSeq = 0;
  async function refresh() {
    const seq = ++refreshSeq;
    const f = S.frame;
    if (!S.project || !f) {
      viewer.set(null, 1, 1, []);
      stampEl.classList.add('hidden'); legendEl.classList.add('hidden');
      emptyEl.classList.remove('hidden'); clear(emptyEl);
      emptyEl.append(el('div.empty-box', icon('radar', 's20'), el('h2', S.project ? 'No snapshots yet' : 'No project open'),
        el('div', S.project ? 'Start a capture schedule or take a snapshot now. Each snapshot records live traffic for the whole study area.' : 'Create a project for your city to begin.'),
        el('div', { style: { marginTop: '14px', display: 'flex', gap: '8px', justifyContent: 'center' } },
          S.project ? el('button.btn.accent', { onclick: () => A.setView('capture') }, icon('radar', 's16'), 'Go to Capture') : el('button.btn.accent', { onclick: () => A.newProject() }, icon('plus', 's16'), 'New project'))));
      $('#netSub').textContent = '';
      renderPanel();
      return;
    }
    emptyEl.classList.add('hidden');
    try {
      const im = await imageFor(f.date, f.hhmm, S.mode);
      if (seq !== refreshSeq) return;
      viewer.set(im, f.width, f.height, f.spots);
    } catch (e) { console.warn(e); }
    preloadAround();
    stampEl.classList.remove('hidden'); clear(stampEl);
    stampEl.append(el('span', fmt.ampm(f.hhmm)), el('span.d', fmt.dateLong(f.date)));
    legendEl.classList.toggle('hidden', S.mode === 'normal');
    $('#netSub').textContent = `${S.project.name} · ${fmt.dateLong(f.date)} · ${fmt.hhmm(f.hhmm)}`;
    renderPanel(!S.playing);
  }

  let thumbSeq = 0;
  function renderPanel(withThumbs) {
    const p = $('#netPanel');
    clear(p);
    const f = S.frame;
    if (!f) return;
    const idx = S.dayFrames.findIndex(x => x.hhmm === f.hhmm && x.date === f.date);
    const prev = idx > 0 ? S.dayFrames[idx - 1] : null;
    const km = f.linkSummary ? f.linkSummary.congKm : null;
    if (km != null) {
      const pk = prev && prev.links ? prev.links.congKm : null;
      const d = pk != null ? km - pk : null;
      p.append(el('div.hero', el('div.lab', 'Congested road length'), el('div.val', fmt.km(km), el('small', 'km')),
        el('div.delta', d == null ? `of ${fmt.km(f.linkSummary.coveredKm)} km with live traffic` : [el('span.' + (d > 0 ? 'up' : 'down'), (d > 0 ? '+' : '') + d.toFixed(1) + ' km'), ` vs ${fmt.hhmm(prev.hhmm)} · of ${fmt.km(f.linkSummary.coveredKm)} km with traffic`])));
    } else {
      p.append(el('div.hero', el('div.lab', 'Congested spots'), el('div.val', String(f.spots.length)), el('div.delta', 'Fetch OSM context to measure congested road length')));
    }
    const st = f.stats;
    p.append(el('div.tiles',
      el('div.tile', el('div.lab', 'Congested spots'), el('div.val', String(f.spots.length))),
      el('div.tile', el('div.lab', 'Congestion index'), el('div.val', st.ci.toFixed(2), el('small', '/ 3'))),
      el('div.tile', el('div.lab', 'Slow-moving share'), el('div.val', fmt.pct(st.slowShare))),
      el('div.tile', el('div.lab', 'Heavy + severe road'), el('div.val', f.linkSummary ? fmt.km(f.linkSummary.heavyKm) : '–', f.linkSummary ? el('small', 'km') : null)),
    ));
    if (f.linkSummary && f.linkSummary.top && f.linkSummary.top.length) {
      const sect = el('div.sect', el('div.sect-h', 'Most congested roads now'));
      // Named roads are summed over their OSM ways; unnamed ways stay separate (merging them by
      // class would add up unrelated streets).
      const byName = new Map();
      for (const l of f.links || []) {
        const nm = l.name || l.ref;
        const k = nm || '#' + l.rid;
        const e = byName.get(k) || { label: nm || 'Unnamed ' + (l.hw || 'road').replace(/_/g, ' '), v: 0 };
        e.v += l.congM; byName.set(k, e);
      }
      const items = [...byName.values()].sort((a, b) => b.v - a.v).slice(0, 6).map(e => ({ label: e.label, value: Math.round(e.v), tip: `m congested on ${e.label}` }));
      const bl = A.barList(items.map(i => Object.assign(i, { icon: 'road' })), { onClick: it => { A.setView('map'); A.focusRoad && A.focusRoad(it.label); } });
      sect.append(bl, el('div.note', 'Metres of congested carriageway (slow, heavy or severe) at this time.'));
      p.append(sect);
    }
    const list = el('div.spots');
    p.append(el('div.sect', { style: { paddingBottom: '6px' } }, el('div.sect-h', `Congested spots (${f.spots.length})`, el('span.r.faint', 'click to enlarge'))), list);
    const seq = ++thumbSeq;
    const spots = f.spots.slice(0, 80);
    for (const sp of spots) {
      const th = el('div.th', el('b', String(sp.id)));
      const lenM = Math.round((sp.slowPx + sp.heavyPx + sp.severePx) / 5 * mPerPx(f));
      const row = el('div.spot', { onclick: () => A.openSpot({ date: f.date, hhmm: f.hhmm, spotId: sp.id }), onmouseenter: () => { viewer.hover = sp; viewer.draw(); }, onmouseleave: () => { viewer.hover = null; viewer.draw(); } },
        th, el('div', el('div.t1', sp.label || `Spot ${sp.id}`), el('div.t2', el('span.lvl.' + sp.level, el('i'), sp.level), `≈ ${fmt.m(lenM)} slow road`)));
      list.append(row);
      row._th = th; row._sp = sp;
    }
    if (withThumbs) loadThumbs(list, f, seq);
  }
  function mPerPx(f) {
    const lat = (S.project.bbox.s + S.project.bbox.n) / 2;
    return 2 * Math.PI * 6378137 * Math.cos(lat * Math.PI / 180) / (256 * Math.pow(2, f.zoom || 15));
  }
  A.mPerPx = mPerPx;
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
