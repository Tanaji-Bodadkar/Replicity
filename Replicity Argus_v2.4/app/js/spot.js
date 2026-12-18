'use strict';
/* Spot modal (Traffic view / Normal map / Congested roads marked) + context panel renderer. */
(function () {
  const { el, $, clear, icon, fmt, hm, modal, tip } = A;
  const S = A.S;

  const POI_ICON = { education: 'edu', health: 'health', religious: 'worship', market: 'shop', food: 'food', leisure: 'leisure', tourism: 'tourism', transit: 'transit', busstop: 'bus', parking: 'parking', civic: 'civic', finance: 'bank', office: 'office', events: 'events', industry: 'industry' };
  const POI_LABEL = { education: 'Education', health: 'Health', religious: 'Religious', market: 'Markets & shops', food: 'Food & hotels', leisure: 'Leisure', tourism: 'Tourism & heritage', transit: 'Transit hubs', busstop: 'Bus stops', parking: 'Parking & fuel', civic: 'Civic & govt', finance: 'Banks', office: 'Offices & IT', events: 'Event venues', industry: 'Industry' };
  A.POI_ICON = POI_ICON; A.POI_LABEL = POI_LABEL;
  const jnIcon = j => /Signal/.test(j.control) ? 'signal' : /Roundabout/.test(j.control) ? 'roundabout' : 'junction';

  // ---------- context panel ----------
  A.renderContext = function (p, opts = {}) {
    const box = el('div');
    if (!p) return box;
    if (!p.road && !p.landcover.length && !(p.junctions || []).length) {
      box.append(el('div.sect', el('div.notice', icon('info', 's16'), el('div', 'No OSM or land-cover context for this project yet. Open Capture → Context data and fetch it; every stored snapshot is then matched to roads.'))));
      return box;
    }
    if (opts.header) box.append(opts.header);
    // Road
    if (p.road) {
      const r = p.road;
      const tags = [r.classLabel, r.functional, r.highwayType, r.ref && !r.name ? null : r.ref, r.lanes ? `${r.lanes} lane${r.lanes > 1 ? 's' : ''}` : 'Lanes not mapped',
        r.divided ? 'Divided carriageway' : r.oneway ? 'One-way' : 'Undivided, two-way', r.maxspeed ? `Limit ${r.maxspeed}` : null, r.bridge ? 'Bridge / flyover' : null, r.surface ? `Surface: ${r.surface}` : null].filter(Boolean);
      box.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Road'),
        el('div.big-name.selectable', r.name || r.ref || `Unnamed ${r.classLabel.toLowerCase()}`),
        el('div.tags', tags.map(t => el('span.tagc', t)))));
    }
    // Junctions
    const js = (p.junctions || []).slice(0, 4);
    if (js.length) {
      const s = el('div.sect', el('div.sect-h', icon('junction', 's14'), 'Junctions nearby'));
      for (const j of js) s.append(el('div.jn', el('div.ic', icon(jnIcon(j), 's16')), el('div', el('div.t1', j.label), el('div.t2', `${j.shape} · ${j.control} · ${fmt.dist(j.dist)}${j.flyover ? ' · flyover above' : ''}`), j.hierarchy ? el('div.t2', j.hierarchy) : null)));
      box.append(s);
    }
    // Land use
    if ((p.landuse || []).length) {
      const un = (p.landuse.find(x => x.cls === 'unmapped') || {}).pct || 0;
      const s = el('div.sect', el('div.sect-h', icon('landuse', 's14'), `Land use within ${p.radius} m`, el('span.r.faint', 'OpenStreetMap')));
      s.append(A.segBar(p.landuse.map(x => ({ label: x.label, color: x.color, pct: x.pct }))));
      if (un >= 70) s.append(el('div.note', `${Math.round(un)}% of this buffer has no land-use polygon in OSM; read it together with land cover and the places below.`));
      box.append(s);
    }
    // Land cover
    if ((p.landcover || []).length) {
      const s = el('div.sect', el('div.sect-h', icon('leaf', 's14'), `Land cover within ${p.radius} m`, el('span.r.faint', 'ESA WorldCover 10 m')));
      s.append(A.segBar(p.landcover.map(x => ({ label: x.label, color: x.color, pct: x.pct }))));
      box.append(s);
    }
    // Places
    const counts = Object.entries((p.pois || {}).counts || {}).sort((a, b) => b[1] - a[1]);
    {
      const s = el('div.sect', el('div.sect-h', icon('pin', 's14'), `Places within ${p.radius} m`, el('span.r.faint', `${(p.pois && p.pois.total) || 0} in OSM`)));
      if (counts.length) {
        s.append(A.barList(counts.slice(0, 8).map(([k, v]) => ({ label: POI_LABEL[k] || k, value: v, icon: POI_ICON[k], tip: `${POI_LABEL[k] || k} within ${p.radius} m` }))));
        const pl = el('div.places');
        for (const x of (p.pois.nearest || []).slice(0, 10)) pl.append(el('div.place', el('span.ic', icon(POI_ICON[x.cat] || 'pin', 's14')), el('span.nm', { title: `${x.name} (${x.sub})` }, x.name, el('small', x.sub)), el('span.d', fmt.dist(x.dist))));
        s.append(pl);
      } else s.append(el('div.faint', { style: { fontSize: '12px' } }, 'No mapped places in this buffer.'));
      box.append(s);
    }
    // Signals
    if ((p.signals || []).length) {
      const s = el('div.sect', el('div.sect-h', icon('spark', 's14'), 'Context signals', el('span.r.faint', 'preliminary')));
      for (const g of p.signals.slice(0, 6)) s.append(el('div.sig', el('div.t1', g.title, el('span.str.' + g.strength, g.strength)), el('div.t2', g.detail)));
      s.append(el('div.note', 'Signals combine the road, junctions and nearby land uses with the time of day. They are leads for site checks, not established causes.'));
      box.append(s);
    }
    return box;
  };

  // ---------- spot modal ----------
  A.openSpot = async function (q) {
    if (!S.project) return;
    const st = { date: q.date, hhmm: q.hhmm, spotId: q.spotId, mode: S.mode === 'marked' ? 'marked' : S.mode === 'normal' ? 'normal' : 'traffic', k: 1.6, radius: 300, area: null };
    let frame = await A.getFrame(st.date, st.hhmm);
    let spot = frame.spots.find(s => s.id === st.spotId) || null;
    st.area = spot ? { x: spot.x, y: spot.y, w: spot.w, h: spot.h } : q.box;
    const segBtns = {};
    const seg = el('div.seg', [['traffic', 'Traffic view'], ['normal', 'Normal map'], ['marked', 'Congested roads marked']].map(([k, l], i) =>
      segBtns[k] = el('button', { title: `${l} (${i + 1})`, onclick: () => { st.mode = k; sync(); loadImg(); } }, l)));
    const nav = el('div.row', { style: { gap: '4px' } },
      el('button.btn.icon', { title: 'Earlier snapshot (←)', onclick: () => stepTime(-1) }, icon('prev', 's16')),
      el('button.btn.icon', { title: 'Later snapshot (→)', onclick: () => stepTime(1) }, icon('next', 's16')),
      el('span', { style: { width: '6px' } }),
      el('button.btn.icon', { title: 'Previous spot (↑)', onclick: () => stepSpot(-1) }, icon('up', 's16')),
      el('button.btn.icon', { title: 'Next spot (↓)', onclick: () => stepSpot(1) }, icon('down', 's16')));
    const canvas = el('canvas');
    const imgwrap = el('div.imgwrap', canvas);
    const info = el('div.row', { style: { fontSize: '12.5px', color: 'var(--ink-2)', gap: '12px' } });
    const strip = el('div');
    const zoomBtns = el('div.row', { style: { gap: '4px' } },
      el('button.btn.sm', { title: 'Wider view (-)', onclick: () => { st.k *= 1.5; loadImg(); } }, icon('zoomout', 's14'), 'Wider'),
      el('button.btn.sm', { title: 'Closer view (+)', onclick: () => { st.k = Math.max(0.6, st.k / 1.5); loadImg(); } }, icon('zoomin', 's14'), 'Closer'),
      el('button.btn.sm', { title: 'Show this place on the Spatial map', onclick: () => { m.close(); A.setView('map'); A.focusPoint && A.focusPoint(center().lat, center().lon, st.radius); } }, icon('map', 's14'), 'Open in map'));
    const left = el('div.left', imgwrap, el('div.row', info, el('div.spacer'), zoomBtns), el('div', el('div.sect-h', { style: { margin: '2px 0 6px' } }, 'This area through the day', el('span.r.faint', 'click a cell to jump')), strip));
    const radSel = el('select.input', { style: { height: '26px', fontSize: '12px' }, onchange: e => { st.radius = +e.target.value; loadContext(); } }, [150, 300, 500, 800].map(r => el('option', { value: r, selected: r === st.radius }, `${r} m buffer`)));
    const right = el('div.right');
    const m = modal({ title: '', sub: '', cls: 'spotm', header: el('div.row', { style: { gap: '12px' } }, seg, nav), body: [left, right] });
    const onKey = e => {
      if (!document.body.contains(m.el)) { removeEventListener('keydown', onKey); return; }
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
      const k = e.key;
      if (k === '1' || k === 't') { st.mode = 'traffic'; sync(); loadImg(); }
      else if (k === '2' || k === 'n') { st.mode = 'normal'; sync(); loadImg(); }
      else if (k === '3' || k === 'c') { st.mode = 'marked'; sync(); loadImg(); }
      else if (k === 'ArrowLeft') stepTime(-1);
      else if (k === 'ArrowRight') stepTime(1);
      else if (k === 'ArrowUp') stepSpot(-1);
      else if (k === 'ArrowDown') stepSpot(1);
      else if (k === '+' || k === '=') { st.k = Math.max(0.6, st.k / 1.5); loadImg(); }
      else if (k === '-') { st.k *= 1.5; loadImg(); }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);

    function center() {
      if (spot && spot.anchor) return { lat: spot.anchor.lat, lon: spot.anchor.lon, rid: spot.anchor.rid };
      if (spot) return { lat: spot.lat, lon: spot.lon };
      const g = frame.grid, cx = st.area.x + st.area.w / 2, cy = st.area.y + st.area.h / 2;
      return A.pxToLatLon(g, cx, cy);
    }
    function sync() {
      for (const [k, b] of Object.entries(segBtns)) b.classList.toggle('on', st.mode === k);
      const t = spot ? `Spot ${spot.id} · ${spot.label || 'Congested spot'}` : 'Area of interest';
      m.setTitle(t, `${fmt.dateLong(st.date)} · ${fmt.ampm(st.hhmm)}${spot ? '' : ' · no congested spot here at this time'}`);
      clear(info);
      if (spot) {
        const lenM = Math.round((spot.slowPx + spot.heavyPx + spot.severePx) / 5 * A.mPerPx(frame));
        info.append(el('span.lvl.' + spot.level, el('i'), spot.level), el('span', `≈ ${fmt.m(lenM)} of slow road`), el('span', `heavy ${Math.round(100 * (spot.heavyPx + spot.severePx) / Math.max(1, spot.slowPx + spot.heavyPx + spot.severePx))}%`),
          spot.roads && spot.roads.length > 1 ? el('span', 'Also: ' + spot.roads.slice(1).join(', ')) : null);
      }
    }
    let imSeq = 0, lastIm = null, lastBox = null;
    async function loadImg() {
      const seq = ++imSeq;
      const sp = { x: st.area.x, y: st.area.y, w: st.area.w, h: st.area.h };
      const box = A.spotBox(sp, frame, st.k, 520 * st.k / 1.6);
      const r = imgwrap.getBoundingClientRect();
      const outW = Math.min(box.w, Math.round(r.width * (devicePixelRatio || 1)));
      try {
        const buf = await argus.frames.crop(S.project.id, { date: st.date, hhmm: st.hhmm, mode: st.mode, x: box.x, y: box.y, w: box.w, h: box.h, outW: Math.max(outW, 600) });
        if (seq !== imSeq) return;
        lastIm = await A.loadImage(A.bufToUrl(buf)); lastBox = box;
        draw();
      } catch (e) { A.toast(e.message, 'err'); }
    }
    function draw() {
      if (!lastIm) return;
      const r = imgwrap.getBoundingClientRect(), dpr = devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#E9EDF2'; ctx.fillRect(0, 0, r.width, r.height);
      const s = Math.min(r.width / lastBox.w, r.height / lastBox.h);
      const ox = (r.width - lastBox.w * s) / 2, oy = (r.height - lastBox.h * s) / 2;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(lastIm, ox, oy, lastBox.w * s, lastBox.h * s);
      if (spot) A.drawRings(ctx, [spot], s, ox - lastBox.x * s, oy - lastBox.y * s, null, false);
      ctx.font = '600 13px Inter, sans-serif';
      const label = `${fmt.dateLong(st.date)} · ${fmt.ampm(st.hhmm)}${spot ? ' · Spot ' + spot.id : ''}`;
      const tw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(18,38,58,.86)'; ctx.beginPath(); ctx.roundRect(ox + 10, oy + 10, tw, 26, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, ox + 20, oy + 23);
    }
    new ResizeObserver(() => draw()).observe(imgwrap);
    let ctxSeq = 0;
    async function loadContext() {
      const seq = ++ctxSeq;
      clear(right);
      right.append(el('div.sect', el('div.faint', 'Reading road, junction, land-use and land-cover context…')));
      const c = center();
      try {
        const prof = await argus.context.profile(S.project.id, c.lat, c.lon, st.radius, { hhmm: st.hhmm, date: st.date, rid: c.rid });
        if (seq !== ctxSeq) return;
        clear(right);
        const head = el('div.sect', { style: { display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '10px', paddingBottom: '10px' } },
          el('div', { style: { fontSize: '12px', color: 'var(--ink-2)' } }, `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`), el('div.spacer'), radSel);
        right.append(A.renderContext(prof, { header: head }));
      } catch (e) { clear(right); right.append(el('div.sect', el('div.notice', icon('warn', 's16'), e.message))); }
    }
    async function loadStrip() {
      const sp = st.area;
      const cells = await argus.analysis.boxTimeline(S.project.id, { dates: [st.date] }, sp);
      clear(strip);
      const cur = cells.findIndex(c => c.hhmm === st.hhmm);
      const mlen = A.mPerPx(frame) * 2 / 2.5;
      strip.append(A.heatStrip(cells.map(c => ({ v: c.w, time: fmt.hhmm(c.hhmm), label: c.w ? `≈ ${fmt.m((c.slow + c.heavy + c.severe) * mlen)} slow road` : 'Free flowing', hhmm: c.hhmm })), {
        current: cur, onClick: c => goTime(c.hhmm),
      }));
    }
    async function goTime(hhmm) {
      st.hhmm = hhmm;
      frame = await A.getFrame(st.date, st.hhmm);
      // Follow the same place: the spot overlapping the original area most.
      let best = null, bo = 0;
      for (const s of frame.spots) {
        const ox = Math.max(0, Math.min(s.x + s.w, st.area.x + st.area.w) - Math.max(s.x, st.area.x));
        const oy = Math.max(0, Math.min(s.y + s.h, st.area.y + st.area.h) - Math.max(s.y, st.area.y));
        if (ox * oy > bo) { bo = ox * oy; best = s; }
      }
      spot = best;
      sync(); loadImg(); loadContext(); loadStrip();
    }
    function stepTime(d) {
      const df = S.frames.filter(f => f.date === st.date);
      const i = df.findIndex(f => f.hhmm === st.hhmm);
      const n = df[i + d];
      if (n) goTime(n.hhmm);
    }
    function stepSpot(d) {
      if (!frame.spots.length) return;
      const i = spot ? frame.spots.findIndex(s => s.id === spot.id) : -1;
      const n = frame.spots[(i + d + frame.spots.length) % frame.spots.length];
      spot = n; st.area = { x: n.x, y: n.y, w: n.w, h: n.h };
      sync(); loadImg(); loadContext(); loadStrip();
    }
    sync();
    requestAnimationFrame(() => { loadImg(); loadContext(); loadStrip(); });
  };

  // Tile maths in the renderer (for map overlays and box centres).
  A.pxToLatLon = (g, px, py) => {
    const n = Math.pow(2, g.z);
    const lon = (g.x0 + px / 256) / n * 360 - 180;
    const y = g.y0 + py / 256;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    return { lat, lon };
  };
})();
