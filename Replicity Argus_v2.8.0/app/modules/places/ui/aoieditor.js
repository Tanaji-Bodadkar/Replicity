'use strict';
/* Study-area editor on a Leaflet map.
   Draw:  rectangle (press and drag, or click two corners) · polygon (click corners; finish with Enter,
          a double-click or a click on the first corner; Backspace removes the last corner; Esc cancels).
   Edit:  rectangles have corner and edge handles; polygons have corner handles, "+" handles on edges to
          add a corner and right-click on a corner to delete it. The centre handle moves the whole area.
   Geometry is GeoJSON (Polygon / MultiPolygon, [lon, lat]) via ArgusAoi, so it matches the main process. */
(function () {
  const Aoi = window.ArgusAoi;
  const COLOR = '#E8952B';
  const SHAPE = { color: COLOR, weight: 2.5, fillColor: COLOR, fillOpacity: 0.07, lineJoin: 'round' };
  const MAX_HANDLES = 400;
  const PZ = 22; // projection zoom for exact pixel maths
  const handleIcon = cls => L.divIcon({ className: '', html: `<div class="aoi-h ${cls}"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] });

  class AoiEditor {
    constructor(map, opts = {}) {
      this.map = map; this.opts = opts;
      this.geom = null; this.kind = 'rectangle'; this.mode = 'view'; this.editing = false;
      this.shape = L.layerGroup().addTo(map);
      this.handles = L.layerGroup().addTo(map);
      this.draft = L.layerGroup().addTo(map);
      this.history = []; this.listeners = [];
      this._keys = e => this._onKey(e);
      document.addEventListener('keydown', this._keys, true);
    }
    on(fn) { this.listeners.push(fn); return this; }
    _emit(reason) { for (const fn of this.listeners) { try { fn(this.geom, { kind: this.kind, mode: this.mode, reason }); } catch (e) { console.error(e); } } }
    get() { return this.geom ? { geometry: this.geom, kind: this.kind } : null; }
    tooManyCorners() { return this.geom && Aoi.vertexCount(this.geom) > MAX_HANDLES; }

    // Replace the geometry. opts: { fit, record (undo), reason }
    set(geom, kind, opts = {}) {
      if (opts.record !== false && this.geom) this._push();
      this.geom = geom ? Aoi.orient(geom) : null;
      this.kind = kind || (geom && Aoi.isRectangle(this.geom) ? 'rectangle' : 'polygon');
      this.render();
      if (opts.fit) this.fit();
      this._emit(opts.reason || 'set');
    }
    clear(opts = {}) { if (this.geom && opts.record !== false) this._push(); this.geom = null; this.render(); this._emit('clear'); }
    _push() { this.history.push({ geom: this.geom, kind: this.kind }); if (this.history.length > 40) this.history.shift(); }
    undo() {
      const h = this.history.pop();
      if (!h) return false;
      this.geom = h.geom; this.kind = h.kind; this.render(); this._emit('undo');
      return true;
    }
    fit(pad = 40) {
      if (!this.geom) return;
      const b = Aoi.bbox(this.geom);
      this.map.invalidateSize();
      this.map.fitBounds([[b.s, b.w], [b.n, b.e]], { padding: [pad, pad] });
    }
    setEditing(on) { this.editing = !!on; this.render(); this._emit('editing'); }
    destroy() { document.removeEventListener('keydown', this._keys, true); this.cancelDraw(); this.shape.remove(); this.handles.remove(); this.draft.remove(); }

    // ---------- rendering ----------
    render() {
      this.shape.clearLayers(); this.handles.clearLayers();
      if (!this.geom) return;
      const ll = Aoi.toLatLngs(this.geom);
      this.poly = L.polygon(ll, Object.assign({ interactive: false }, SHAPE)).addTo(this.shape);
      if (this.editing && this.mode === 'view') this._handles(ll);
    }
    _handles(ll) {
      const m = this.map;
      const c = Aoi.centroid(this.geom);
      // Move handle: translate in Web Mercator pixels so the shape stays exactly as seen on screen.
      const mover = L.marker([c.lat, c.lon], { draggable: true, keyboard: false, zIndexOffset: 1200, icon: L.divIcon({ className: '', html: '<div class="aoi-move" title="Drag to move the whole area"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }) }).addTo(this.handles);
      let start = null, orig = null;
      // Unrounded Web Mercator pixels at a fixed high zoom (latLngToLayerPoint rounds to whole pixels).
      mover.on('dragstart', e => { start = m.project(e.target.getLatLng(), PZ); orig = Aoi.toLatLngs(this.geom); this._push(); });
      mover.on('drag', e => {
        const d = m.project(e.target.getLatLng(), PZ).subtract(start);
        const moved = orig.map(poly => poly.map(ring => ring.map(p => { const r = m.unproject(m.project(L.latLng(p[0], p[1]), PZ).add(d), PZ); return [r.lat, r.lng]; })));
        this.poly.setLatLngs(moved);
        this._live = moved;
      });
      mover.on('dragend', () => { if (this._live) { this.geom = Aoi.fromLatLngs(this._live); this._live = null; } this.render(); this._emit('move'); });
      if (this.kind === 'rectangle') return this._rectHandles();
      if (this.tooManyCorners()) return;
      ll.forEach((poly, pi) => poly.forEach((ring, ri) => {
        ring.forEach((p, vi) => {
          const h = L.marker(p, { draggable: true, keyboard: false, zIndexOffset: 1000, icon: handleIcon('v') }).addTo(this.handles);
          h.on('dragstart', () => this._push());
          h.on('drag', e => { const q = e.target.getLatLng(); ll[pi][ri][vi] = [q.lat, q.lng]; this.poly.setLatLngs(ll); });
          h.on('dragend', () => { this.geom = Aoi.fromLatLngs(ll); this.render(); this._emit('vertex'); });
          h.on('contextmenu', e => {
            L.DomEvent.stop(e);
            if (ring.length <= 3) { A.toast('A polygon needs at least three corners.', 'warn'); return; }
            this._push(); ring.splice(vi, 1); this.geom = Aoi.fromLatLngs(ll); this.render(); this._emit('delete');
          });
          // "+" handle halfway to the next corner: drag it to insert a corner.
          const nx = ring[(vi + 1) % ring.length];
          const mid = m.unproject(m.project(L.latLng(p[0], p[1]), PZ).add(m.project(L.latLng(nx[0], nx[1]), PZ)).divideBy(2), PZ);
          const g = L.marker(mid, { draggable: true, keyboard: false, zIndexOffset: 900, icon: handleIcon('mid') }).addTo(this.handles);
          let at = -1;
          g.on('dragstart', () => { this._push(); at = vi + 1; ring.splice(at, 0, [mid.lat, mid.lng]); });
          g.on('drag', e => { const q = e.target.getLatLng(); ring[at] = [q.lat, q.lng]; this.poly.setLatLngs(ll); });
          g.on('dragend', () => { this.geom = Aoi.fromLatLngs(ll); this.render(); this._emit('insert'); });
        });
      }));
    }
    _rectHandles() {
      const b = Aoi.bbox(this.geom);
      const box = { s: b.s, w: b.w, n: b.n, e: b.e };
      const upd = () => this.poly.setLatLngs([[[box.s, box.w], [box.s, box.e], [box.n, box.e], [box.n, box.w]]]);
      const commit = () => {
        const n = { s: Math.min(box.s, box.n), n: Math.max(box.s, box.n), w: Math.min(box.w, box.e), e: Math.max(box.w, box.e) };
        this.geom = Aoi.orient(Aoi.fromBbox(n)); this.render(); this._emit('resize');
      };
      const H = (lat, lon, cls, fn) => {
        const h = L.marker([lat, lon], { draggable: true, keyboard: false, zIndexOffset: 1000, icon: handleIcon(cls) }).addTo(this.handles);
        h.on('dragstart', () => this._push());
        h.on('drag', e => { fn(e.target.getLatLng()); upd(); });
        h.on('dragend', commit);
      };
      const mlat = (box.s + box.n) / 2, mlon = (box.w + box.e) / 2;
      H(box.n, box.w, 'v', q => { box.n = q.lat; box.w = q.lng; }); H(box.n, box.e, 'v', q => { box.n = q.lat; box.e = q.lng; });
      H(box.s, box.w, 'v', q => { box.s = q.lat; box.w = q.lng; }); H(box.s, box.e, 'v', q => { box.s = q.lat; box.e = q.lng; });
      H(box.n, mlon, 'edge ns', q => { box.n = q.lat; }); H(box.s, mlon, 'edge ns', q => { box.s = q.lat; });
      H(mlat, box.w, 'edge ew', q => { box.w = q.lng; }); H(mlat, box.e, 'edge ew', q => { box.e = q.lng; });
    }

    // ---------- drawing ----------
    _begin(mode) {
      this.cancelDraw();
      this.mode = mode;
      this.render();
      this.map.getContainer().classList.add('aoi-drawing');
      this._emit('mode');
    }
    cancelDraw() {
      if (this._off) { this._off(); this._off = null; }
      this.draft.clearLayers();
      const was = this.mode;
      this.mode = 'view';
      this.map.getContainer().classList.remove('aoi-drawing');
      if (was !== 'view') { this.render(); this._emit('mode'); }
    }
    startRect() {
      this._begin('draw-rect');
      const m = this.map;
      let start = null, rect = null, moved = false, startPt = null;
      m.dragging.disable(); m.boxZoom.disable();
      const down = e => {
        if (e.originalEvent && e.originalEvent.button !== 0) return;
        if (start) return; // second click of a click-click rectangle: handled on mouseup
        start = e.latlng; startPt = e.containerPoint; moved = false;
        rect = L.rectangle([start, start], Object.assign({ dashArray: '6 4', interactive: false }, SHAPE)).addTo(this.draft);
      };
      const move = e => {
        if (!start) return;
        if (e.containerPoint.distanceTo(startPt) > 6) moved = true;
        rect.setBounds(L.latLngBounds(start, e.latlng));
      };
      const up = e => {
        if (!start) return;
        if (!moved && e.containerPoint.distanceTo(startPt) <= 6) { moved = 'click'; return; } // wait for the second click
        const b = L.latLngBounds(start, e.latlng);
        if (m.latLngToContainerPoint(b.getNorthWest()).distanceTo(m.latLngToContainerPoint(b.getSouthEast())) < 12) { A.toast('Drag a larger box to draw the study area.', 'warn'); start = null; this.draft.clearLayers(); return; }
        const geom = Aoi.fromBbox({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() });
        this.cancelDraw();
        this.set(geom, 'rectangle', { reason: 'draw' });
      };
      m.on('mousedown', down); m.on('mousemove', move); m.on('mouseup', up);
      this._off = () => { m.off('mousedown', down); m.off('mousemove', move); m.off('mouseup', up); m.dragging.enable(); m.boxZoom.enable(); };
    }
    startPolygon() {
      this._begin('draw-poly');
      const m = this.map, pts = [];
      m.doubleClickZoom.disable();
      const line = L.polyline([], { color: COLOR, weight: 2.5, interactive: false }).addTo(this.draft);
      const rubber = L.polyline([], { color: COLOR, weight: 1.5, dashArray: '5 5', interactive: false }).addTo(this.draft);
      const dots = L.layerGroup().addTo(this.draft);
      const redraw = cursor => {
        line.setLatLngs(pts);
        rubber.setLatLngs(cursor && pts.length ? (pts.length >= 2 ? [pts[pts.length - 1], cursor, pts[0]] : [pts[pts.length - 1], cursor]) : []);
      };
      const add = ll => {
        pts.push(ll);
        const isFirst = pts.length === 1;
        const d = L.circleMarker(ll, { radius: isFirst ? 6 : 4, color: '#fff', weight: 2, fillColor: COLOR, fillOpacity: 1, bubblingMouseEvents: false }).addTo(dots);
        if (isFirst) d.on('click', e => { L.DomEvent.stop(e); if (pts.length >= 3) this.finishPolygon(); });
        redraw();
        this._emit('point');
      };
      const click = e => add(e.latlng);
      const move = e => redraw(e.latlng);
      const dbl = e => {
        L.DomEvent.stop(e);
        // The double-click's second click added a duplicate corner: drop it.
        if (pts.length >= 2 && m.latLngToContainerPoint(pts[pts.length - 1]).distanceTo(m.latLngToContainerPoint(pts[pts.length - 2])) < 4) pts.pop();
        if (pts.length >= 3) this.finishPolygon();
      };
      m.on('click', click); m.on('mousemove', move); m.on('dblclick', dbl);
      this._poly = { pts, undo: () => { pts.pop(); const ls = dots.getLayers(); if (ls.length) dots.removeLayer(ls[ls.length - 1]); redraw(); } };
      this._off = () => { m.off('click', click); m.off('mousemove', move); m.off('dblclick', dbl); setTimeout(() => m.doubleClickZoom.enable(), 300); this._poly = null; };
    }
    drawingPoints() { return this._poly ? this._poly.pts.length : 0; }
    finishPolygon() {
      if (!this._poly || this._poly.pts.length < 3) return false;
      const ring = this._poly.pts.map(p => [p.lat, p.lng]);
      const geom = Aoi.fromLatLngs([[ring]]);
      const v = Aoi.validate(geom);
      this.cancelDraw();
      this.set(geom, 'polygon', { reason: 'draw' });
      if (!v.ok) A.toast(v.errors[0], 'warn');
      return true;
    }
    _onKey(e) {
      const t = (e.target.tagName || '').toLowerCase();
      if ((t === 'input' && !/^(checkbox|radio)$/.test(e.target.type)) || t === 'textarea' || t === 'select') return;
      if (document.querySelector('.overlay')) return;
      if (!this.map.getContainer().offsetParent) return; // map not on screen
      if (this.mode === 'draw-poly') {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.finishPolygon(); }
        else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); this._poly && this._poly.undo(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelDraw(); }
      } else if (this.mode === 'draw-rect' && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelDraw(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && this.history.length) { e.preventDefault(); e.stopPropagation(); this.undo(); }
    }
  }
  A.AoiEditor = AoiEditor;
})();
