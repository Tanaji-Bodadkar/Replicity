'use strict';
/* Spot window: one congested spot in the traffic, normal and marked view, its surroundings and its day. */
(function () {
  const { el, $, clear, icon, fmt, hm, modal, tip } = A;
  const S = A.S;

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
    let stripCells = [];
    const sInfo = () => ({ fig: 'spot', s: spot, mPerPx: A.mPerPx(frame) });
    const canvas = el('canvas');
    const imgwrap = el('div.imgwrap', canvas);
    const info = el('div.row', { style: { fontSize: '12.5px', color: 'var(--ink-2)', gap: '12px' } });
    const strip = el('div');
    const zoomBtns = el('div.row', { style: { gap: '4px' } },
      el('button.btn.sm', { title: 'Wider view (-)', onclick: () => { st.k *= 1.5; loadImg(); } }, icon('zoomout', 's14'), 'Wider'),
      el('button.btn.sm', { title: 'Closer view (+)', onclick: () => { st.k = Math.max(0.6, st.k / 1.5); loadImg(); } }, icon('zoomin', 's14'), 'Closer'),
      el('button.btn.sm', { title: 'Show this place on the Spatial map', onclick: () => { m.close(); A.setView('map'); A.focusPoint(center().lat, center().lon, st.radius); } }, icon('map', 's14'), 'Open in map'));
    const left = el('div.left', imgwrap, el('div.row', info, el('div.spacer'), zoomBtns), el('div', el('div.sect-h', { style: { margin: '2px 0 6px' } }, 'This area through the day', A.explain.icon('spot.strip', () => ({ fig: 'strip', cells: stripCells })), el('span.r.faint', 'click a cell to jump')), strip));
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
      m.setTitle(t, `${fmt.dateLong(st.date)} · ${fmt.ampm(st.hhmm)}${spot ? '' : A.blankFrame(frame) ? ' · no traffic data in this snapshot' : ' · no congested spot here at this time'}`);
      clear(info);
      if (spot) {
        const lenM = Math.round((spot.slowPx + spot.heavyPx + spot.severePx) / 5 * A.mPerPx(frame));
        info.append(el('span.lvl.' + spot.level, el('i'), spot.level), A.explain.icon('spot.index', sInfo), el('span', `≈ ${fmt.m(lenM)} of slow road`, A.explain.icon('spot.estLength', sInfo)), el('span', `heavy ${Math.round(100 * (spot.heavyPx + spot.severePx) / Math.max(1, spot.slowPx + spot.heavyPx + spot.severePx))}%`),
          spot.roads && spot.roads.length > 1 ? el('span', 'Also: ' + spot.roads.slice(1).join(', ')) : '');
      }
    }
    // The part `box` of the analysed picture in the middle of the window: scale, and place of the picture's corner.
    const viewOf = (box, r) => { const s = Math.min(r.width / box.w, r.height / box.h); return { s, tx: r.width / 2 - (box.x + box.w / 2) * s, ty: r.height / 2 - (box.y + box.h / 2) * s }; };
    let imSeq = 0, shown = null;   // { box, r } and pic: the map drawn for this window, or im: that part of the analysed picture
    async function loadImg() {
      const seq = ++imSeq;
      const sp = { x: st.area.x, y: st.area.y, w: st.area.w, h: st.area.h };
      const box = A.spotBox(sp, frame, st.k, 520 * st.k / 1.6);
      const r = imgwrap.getBoundingClientRect();
      const outW = Math.min(box.w, Math.round(r.width * (devicePixelRatio || 1)));
      try {
        let im = null;
        const pic = await Promise.resolve(A.mapPicture(frame, st.mode, viewOf(box, r), r.width, r.height)).catch(() => null);
        if (!pic) im = await A.loadImage(A.bufToUrl(await argus.frames.crop(S.project.id, { date: st.date, hhmm: st.hhmm, mode: st.mode, x: box.x, y: box.y, w: box.w, h: box.h, outW: Math.max(outW, 600) })));
        if (seq !== imSeq) return;
        shown = { box, r, pic, im };
        draw();
      } catch (e) { if (seq === imSeq) A.toast(e.message, 'err'); }
    }
    function draw() {
      if (!shown) return;
      const r = imgwrap.getBoundingClientRect(), dpr = devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#E9EDF2'; ctx.fillRect(0, 0, r.width, r.height);
      const { box, pic, im } = shown, v = viewOf(box, r), ox = Math.max(0, v.tx + box.x * v.s), oy = Math.max(0, v.ty + box.y * v.s);
      ctx.imageSmoothingQuality = 'high';
      if (pic) { const w = viewOf(box, shown.r), k = v.s / w.s; ctx.drawImage(pic, v.tx - w.tx * k, v.ty - w.ty * k, shown.r.width * k, shown.r.height * k); }
      else ctx.drawImage(im, ox, oy, box.w * v.s, box.h * v.s);
      if (spot) A.drawRings(ctx, [spot], v.s, v.tx, v.ty, null, false);
      ctx.font = '600 13px Inter, sans-serif';
      const label = `${fmt.dateLong(st.date)} · ${fmt.ampm(st.hhmm)}${spot ? ' · Spot ' + spot.id : ''}`;
      const tw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(18,38,58,.86)'; ctx.beginPath(); ctx.roundRect(ox + 10, oy + 10, tw, 26, 6); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(label, ox + 20, oy + 23);
    }
    // Another size of the window: the picture is stretched at once and then drawn anew.
    let later = null;
    new ResizeObserver(() => { draw(); const r = imgwrap.getBoundingClientRect(); if (shown && shown.pic && r.width && (r.width !== shown.r.width || r.height !== shown.r.height)) { clearTimeout(later); later = setTimeout(loadImg, 150); } }).observe(imgwrap);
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
          el('div', { style: { fontSize: '12px', color: 'var(--ink-2)' } }, `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`), el('div.spacer'), radSel, A.explain.icon('param.contextRadius'));
        right.append(A.renderContext(prof, { header: head }));
      } catch (e) { clear(right); right.append(el('div.sect', el('div.notice', icon('warn', 's16'), e.message))); }
    }
    async function loadStrip() {
      const sp = st.area;
      const cells = await argus.analysis.boxTimeline(S.project.id, { dates: [st.date] }, sp);
      clear(strip); stripCells = cells;
      const cur = cells.findIndex(c => c.hhmm === st.hhmm);
      const mlen = A.mPerPx(frame) * 2 / 2.5;
      strip.append(A.heatStrip(cells.map(c => ({ v: c.w, time: fmt.hhmm(c.hhmm), label: c.w == null ? 'No traffic data here' : c.w ? `≈ ${fmt.m((c.slow + c.heavy + c.severe) * mlen)} slow road` : 'No slow road (traffic colours are clear)', hhmm: c.hhmm })), {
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

})();
