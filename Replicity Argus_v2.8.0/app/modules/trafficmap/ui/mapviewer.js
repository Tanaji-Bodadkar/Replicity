'use strict';
/* A.MapViewer: a snapshot to zoom and move, on Network and in the full-size viewer of Snapshots.
   The map is drawn from the display tiles (mappicture.js): every step of the zoom is a level of the map service with its own
   names and road widths, as on the service's own page. In the marked view the congested roads that the analysis found
   (marks) lie on it. Snapshots without display tiles show a picture of the analysis (img) at any size. Marks and pictures of
   the analysis get a sharper part (detail) when they are enlarged.
   Positions are pixels of the analysed picture; s, tx, ty: CSS pixels per such pixel, and where its corner lies. */
(function () {
  const { el, tip } = A;
  const S = A.S, T = A.mapTiles, ZOOM_MS = 170;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  A.MapViewer = class {
    /* o: { overlay(ctx, viewer)  draws on the map after every change
            hit(p)                the thing at a position (a spot), onHover(thing, event), onPick(thing)
            onClick(p)            a single click at the position p of the map; then onPick needs the Shift key
            onView(v)             the user zoomed or moved: for a second viewer beside this one } */
    constructor(host, o = {}) {
      this.host = host; this.o = o;
      this.canvas = el('canvas'); host.append(this.canvas);
      this.ctx = this.canvas.getContext('2d');
      this.fr = null; this.mode = 'traffic'; this.full = { w: 1, h: 1 }; this.s = 1; this.tx = 0; this.ty = 0;
      this.img = null; this.marks = null; this.detail = null;   // pictures of the analysis: under the tiles, on them, and the sharper part
      this.now = null; this.last = null; this.back = null;  // display tiles: this view, the one before while this one loads, and around it
      this.hover = null; this.fitted = false;
      this.own = false;                                     // the user zoomed or moved the picture: a change of size keeps that view
      this.seq = 0; this.wheel = { sum: 0, last: 0, at: 0 };   // small steps so far, the last step, the last change of the zoom
      this.end = new AbortController();
      const sized = new ResizeObserver(() => { if (!this.fitted || !this.own) this.fit(); else { this.draw(); this.load(); } });
      sized.observe(host); this.end.signal.addEventListener('abort', () => sized.disconnect());
      this.bind(this.end.signal);
    }
    // For a viewer in a window that is closed again.
    destroy() { this.end.abort(); this.show(null); this.canvas.remove(); }
    get tiled() { return T.has(this.fr, this.mode) && !this.broken; }
    size() { const r = this.host.getBoundingClientRect(); return { w: r.width, h: r.height }; }

    /* Shows a snapshot (null: nothing). The old one stays until the new one can be drawn. → false when another one was
       asked for in the meantime. */
    async show(fr, mode) {
      const seq = ++this.seq;
      if (!fr) { Object.assign(this, { fr: null, img: null, marks: null, now: null, last: null, back: null, detail: null, full: { w: 1, h: 1 }, fitted: false }); this.draw(); return true; }
      const { w, h } = this.size(), other = fr.width !== this.full.w || fr.height !== this.full.h, kind = this.fr && !!this.fr.view !== !!fr.view, fresh = !this.fitted || other || (kind && !this.own);
      let broken = false, img = null, marks = null, now = null;
      if (T.has(fr, mode)) {
        const v = fresh ? T.fit(fr, w || 900, h || 600) : this, n = T.need(fr, v, w || 900, h || 600, undefined, true);   // sharper in loadTiles(), if that takes longer
        try { [now, marks] = await Promise.all([n.r && T.picture(fr, mode, n.l.z, n.r, n.px), mode === 'marked' ? T.marks(fr) : null]); } catch (e) { broken = true; console.warn(`The map tiles of ${fr.date} ${fr.hhmm} cannot be read: ${e.message}`); }
      }
      // Beside tiles that did not arrive the analysed picture is seen.
      if (!T.has(fr, mode) || broken || (now && now.holes)) img = await A.imageFor(fr.date, fr.hhmm, mode);
      if (seq !== this.seq) return false;
      const moved = this.fr !== fr || this.mode !== mode;
      Object.assign(this, { fr, mode, img, marks: broken ? null : marks, now: broken ? null : now, broken, full: { w: fr.width, h: fr.height }, last: null, detail: null });
      if (moved) this.back = null;
      if (fresh) this.fit(); else { this.draw(); this.load(); }
      return true;
    }
    // Reads what follows into the store, so that a time-lapse runs smoothly.
    preload(fr, mode) {
      if (!this.fitted || !this.fr || !fr || fr.width !== this.full.w || fr.height !== this.full.h) return;
      if (!T.has(fr, mode)) { A.imageFor(fr.date, fr.hhmm, mode).catch(() => {}); return; }
      const { w, h } = this.size(), n = T.need(fr, this, w, h, undefined, true);
      if (n.r) T.picture(fr, mode, n.l.z, n.r, n.px).catch(() => {});
      if (mode === 'marked') T.marks(fr).catch(() => {});
    }

    // ---------- the view ----------
    fit() {
      const { w, h } = this.size();
      this.own = false; this.move = null;
      // While the screen is hidden or there is no picture nothing can be measured: fit when it is shown.
      if (!w || !h || !this.fr) { this.fitted = false; this.draw(); return; }
      // The marked view of a snapshot with display tiles keeps the same view: switching between them does not move the map.
      if (this.fr.view) Object.assign(this, T.fit(this.fr, w, h));
      else { this.s = Math.min(w / this.full.w, h / this.full.h) * 0.98; this.tx = (w - this.full.w * this.s) / 2; this.ty = (h - this.full.h * this.s) / 2; }
      this.fitted = true; this.detail = null;
      this.draw(); this.load();
    }
    // One level closer (f > 1) or farther; snapshots without display tiles are zoomed by the factor itself.
    zoomAt(f, sx, sy) {
      if (!this.fr) return;
      const { w, h } = this.size();
      let ns;
      if (this.fr.view) {
        const low = 2 ** (T.lowest(this.fr).z - this.fr.grid.z);
        ns = Math.max(low, Math.min(4, 2 ** (f > 1 ? Math.floor(Math.log2(this.s) + 1.001) : Math.ceil(Math.log2(this.s) - 1.001))));
      } else ns = Math.max(Math.min(w / this.full.w, h / this.full.h) * 0.5, Math.min(4, this.s * f));
      this.to(ns, sx, sy);
    }
    // The scale ns, with the place at (sx, sy) staying where it is; without a place, the middle of the window.
    to(ns, sx, sy) {
      if (!this.fr || ns === this.s) return;
      const { w, h } = this.size(), from = this.move ? this.at() : { s: this.s, tx: this.tx, ty: this.ty }, k = ns / this.s;
      if (sx == null) { sx = w / 2; sy = h / 2; }
      this.tx = sx - (sx - this.tx) * k; this.ty = sy - (sy - this.ty) * k; this.s = ns; this.own = true; this.detail = null;
      if (this.now) { this.last = this.now; this.now = null; }
      if (this.fr.view && !calm.matches) { this.move = { from, sx, sy, t0: performance.now() }; requestAnimationFrame(() => this.step()); }
      this.draw(); this.load(); this.tell();
    }
    zoom(f) { const { w, h } = this.size(); this.zoomAt(f, w / 2, h / 2); }
    // The view on the way from one level to the next.
    at() {
      const m = this.move, t = m ? Math.min(1, (performance.now() - m.t0) / ZOOM_MS) : 1;
      if (t >= 1) { this.move = null; return this; }
      const s = m.from.s * (this.s / m.from.s) ** (1 - (1 - t) ** 3), k = s / m.from.s;
      return { s, tx: m.sx - (m.sx - m.from.tx) * k, ty: m.sy - (m.sy - m.from.ty) * k };
    }
    step() { if (!this.move) return; this.draw(); if (this.move) requestAnimationFrame(() => this.step()); else this.draw(); }
    tell() { if (this.o.onView) this.o.onView({ s: this.s, tx: this.tx, ty: this.ty }); }
    // The view of another viewer that shows the same place.
    put(v) { this.s = v.s; this.tx = v.tx; this.ty = v.ty; this.own = true; this.fitted = true; this.move = null; this.detail = null; this.draw(); this.load(); }
    toFull(sx, sy) { return { x: (sx - this.tx) / this.s, y: (sy - this.ty) / this.s }; }

    // ---------- what the view needs ----------
    load() {
      clearTimeout(this.timer);
      if (!this.fr || !this.fitted) return;
      if (this.tiled) this.loadTiles();
      if ((this.marks || !this.tiled) && !S.playing) this.timer = setTimeout(() => this.loadDetail(), 260);
    }
    async loadTiles() {
      const { w, h } = this.size(), seq = this.seq, fr = this.fr, mode = this.mode, n = T.need(fr, this, w, h, undefined, S.playing), low = T.lowest(fr), view = `${this.s},${this.tx},${this.ty}`;
      const fresh = () => seq === this.seq && this.fr === fr;
      if (!w || !h) return;
      try {
        if (n.r) {
          const p = await T.picture(fr, mode, n.l.z, n.r, n.px);
          if (!fresh()) return;
          if (`${this.s},${this.tx},${this.ty}` === view) { this.now = p; this.last = null; this.draw(); }
        }
        // Beyond the tiles of this level the farthest one is seen, enlarged.
        if (n.part && n.l.z !== low.z && !(this.back && this.backOf === fr)) { const p = await T.picture(fr, mode, low.z, T.whole(low), T.sharp(1)); if (fresh()) { this.back = p; this.backOf = fr; this.draw(); } }
        if (this.now && this.now.holes && !this.img) { const im = await A.imageFor(fr.date, fr.hhmm, mode); if (fresh()) { this.img = im; this.draw(); } }
      } catch (e) {
        // The analysed picture instead, in the same view.
        if (!fresh()) return;
        console.warn(`The map tiles of ${fr.date} ${fr.hhmm} cannot be read: ${e.message}`);
        const im = await A.imageFor(fr.date, fr.hhmm, mode).catch(() => null);
        if (fresh()) { Object.assign(this, { broken: true, img: im, now: null, last: null, back: null, marks: null, detail: null }); this.draw(); }
      }
    }
    async loadDetail() {
      const fr = this.fr, mode = this.mode, img = this.img, on = this.marks, { w, h } = this.size(), dpr = devicePixelRatio || 1, view = `${this.s},${this.tx},${this.ty}`;
      const still = () => this.fr === fr && this.mode === mode && this.img === img && this.marks === on && view === `${this.s},${this.tx},${this.ty}`;
      if (!fr || !w || !h) return;
      if (on) {
        const m = await T.marksIn(fr, this, w, h, dpr).catch(() => null);
        if (m && m.im !== on && still()) { this.detail = m; this.draw(); }
        return;
      }
      if (!img || this.s * dpr <= img.naturalWidth / this.full.w * 1.15) { this.detail = null; return; }
      const a = this.toFull(0, 0), b = this.toFull(w, h);
      const x = Math.max(0, Math.floor(a.x)), y = Math.max(0, Math.floor(a.y)), x2 = Math.min(this.full.w, Math.ceil(b.x)), y2 = Math.min(this.full.h, Math.ceil(b.y));
      if (x2 - x < 16 || y2 - y < 16) return;
      const key = `${fr.date}${fr.hhmm}${mode}${x},${y},${x2},${y2}`, outW = Math.min(x2 - x, Math.round((x2 - x) * this.s * dpr));
      if (this.detail && this.detail.key === key) return;
      try {
        const url = A.bufToUrl(await argus.frames.crop(S.project.id, { date: fr.date, hhmm: fr.hhmm, mode, x, y, w: x2 - x, h: y2 - y, outW })), im = await A.loadImage(url);
        URL.revokeObjectURL(url);
        if (!still()) return;
        this.detail = { key, im, x, y, w: x2 - x, h: y2 - y };
        this.draw();
      } catch { /* the smaller picture stays */ }
    }

    // ---------- mouse ----------
    bind(signal) {
      const c = this.canvas, pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, hit = e => (this.o.hit && this.fr ? this.o.hit(this.toFull(...pos(e)), this) : null);
      c.addEventListener('wheel', e => {
        e.preventDefault();
        if (!this.fr) return;
        const d = e.deltaY * [1, 33, 400][e.deltaMode], w = this.wheel, t = performance.now();
        if (!this.fr.view) { this.zoomAt(d < 0 ? 1.18 : 1 / 1.18, ...pos(e)); return; }
        // One notch of a mouse wheel is one level; the many small steps of a touch pad are added up.
        if (t - w.last > 400 || w.sum * d < 0) w.sum = 0;
        w.sum += d; w.last = t;
        if (Math.abs(w.sum) < 50 || t - w.at < 130) return;
        w.sum = 0; w.at = t;
        this.zoomAt(d < 0 ? 2 : 0.5, ...pos(e));
      }, { passive: false });
      let drag = null, due = 0, single = null;
      const inside = p => this.tiled || (p.x >= 0 && p.y >= 0 && p.x <= this.full.w && p.y <= this.full.h);
      signal.addEventListener('abort', () => clearTimeout(single));
      c.addEventListener('mousedown', e => { if (e.button !== 0) return; clearTimeout(single); this.move = null; drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false, menu: !!document.querySelector('.menu') }; });
      addEventListener('mousemove', e => {
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
          if (drag.moved) { this.own = true; this.tx = drag.tx + dx; this.ty = drag.ty + dy; this.detail = null; this.draw(); if (this.tiled && performance.now() - due > 140) { due = performance.now(); this.load(); } this.tell(); }
          return;
        }
        if (e.target !== c) return;
        const x = hit(e);
        if (x !== this.hover) { this.hover = x; this.draw(); }
        c.style.cursor = x || (this.o.onClick && this.fr && inside(this.toFull(...pos(e)))) ? 'pointer' : 'grab';
        if (this.o.onHover) this.o.onHover(x, e); else tip(0, 0, null);
      }, { signal });
      addEventListener('mouseup', e => {
        if (!drag) return;
        const d = drag; drag = null;
        if (d.moved) { this.load(); return; }
        if (e.target !== c || !this.fr) return;
        const x = hit(e), p = this.toFull(...pos(e));
        if (x && this.o.onPick && (e.shiftKey || !this.o.onClick)) { this.o.onPick(x); return; }
        // Not for a click that closes a menu, and only when no second click follows: a double-click zooms.
        if (this.o.onClick && !d.menu && e.detail < 2 && inside(p)) single = setTimeout(() => this.o.onClick(p), 350);
      }, { signal });
      c.addEventListener('mouseleave', () => { this.hover = null; tip(0, 0, null); this.draw(); });
      c.addEventListener('dblclick', e => this.zoomAt(2, ...pos(e)));
    }

    // ---------- drawing ----------
    draw() {
      const c = this.canvas, ctx = this.ctx, { w, h } = this.size(), dpr = devicePixelRatio || 1, W = Math.round(w * dpr), H = Math.round(h * dpr);
      // The canvas is exactly as large as its pixels, so that nothing is stretched on a screen with 125 % or 150 %.
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = `${W / dpr}px`; c.style.height = `${H / dpr}px`; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w + 1, h + 1);
      if (!this.fr) return;
      const v = this.at();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      const all = im => ctx.drawImage(im, v.tx, v.ty, this.full.w * v.s, this.full.h * v.s), d = this.detail, part = () => ctx.drawImage(d.im, v.tx + d.x * v.s, v.ty + d.y * v.s, d.w * v.s, d.h * v.s);
      if (this.img && (!this.tiled || (this.now && this.now.holes))) { all(this.img); if (d && !this.marks) part(); }
      if (this.tiled) for (const p of [this.back, this.last, this.now]) if (p) T.put(ctx, p, this.fr.grid, v, dpr);
      // The sharper part holds all marks in sight: the coarse ones would show at its edges.
      if (this.marks) { if (d) part(); else all(this.marks); }
      if (this.o.overlay) this.o.overlay(ctx, this, v);
    }
  };
})();
