'use strict';
/* A.kit: number formats, key figures, small charts and empty states shared by the screens that show figures. */
(function () {
  const { el, clear, icon } = A;
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const PAL = ['#257DE0', '#E5483B', '#00B894', '#7B5EA7', '#E8952B', '#12263A'];
  const num = (v, d = 1) => (v == null ? '–' : (+v).toFixed(d));
  const hh = h => (h == null ? '–' : `${String(h).padStart(2, '0')}:00`);
  const pctN = v => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  const pct0 = v => (v == null ? '–' : `${Math.round(v * 100)}%`);
  const linkName = r => r.name || r.ref || `Unnamed ${String(r.functional || 'road').toLowerCase()} road`;

  // ---------------- small charts ----------------
  // Multi-series line chart over hours 0–23. series: [{ name, color, pts: [{ x: hour, y }] }]
  function hourChart(canvas, series, opts = {}) {
    const draw = () => {
      const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = w * dpr; canvas.height = h * dpr;
      const c = canvas.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const pad = { l: 36, r: 8, t: 8, b: 18 };
      const ymax = opts.ymax || Math.max(0.05, ...series.flatMap(s => s.pts.map(p => p.y)));
      const X = x => pad.l + x / 23 * (w - pad.l - pad.r), Y = y => h - pad.b - y / ymax * (h - pad.t - pad.b);
      c.font = '10.5px Inter, sans-serif'; c.fillStyle = '#8595A6'; c.strokeStyle = '#E7E7E7'; c.lineWidth = 1;
      for (const t of [0, ymax / 2, ymax]) {
        const y = Math.round(Y(t)) + 0.5;
        c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke();
        c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(opts.fmt ? opts.fmt(t) : t.toFixed(2), pad.l - 5, y);
      }
      c.textAlign = 'center'; c.textBaseline = 'top';
      for (let x = 0; x <= 23; x += 3) c.fillText(hh(x), X(x), h - pad.b + 4);
      for (const s of series) {
        if (!s.pts.length) continue;
        c.strokeStyle = s.color; c.lineWidth = 2; c.lineJoin = 'round';
        c.beginPath();
        let prev = null;
        for (const p of s.pts) { if (prev != null && p.x !== prev + 1) c.moveTo(X(p.x), Y(p.y)); else if (prev == null) c.moveTo(X(p.x), Y(p.y)); else c.lineTo(X(p.x), Y(p.y)); prev = p.x; }
        c.stroke();
        c.fillStyle = s.color;
        for (const p of s.pts) { c.beginPath(); c.arc(X(p.x), Y(p.y), 2.2, 0, 7); c.fill(); }
      }
    };
    canvas.onmousemove = e => {
      const r = canvas.getBoundingClientRect();
      const x = Math.round((e.clientX - r.left - 36) / (r.width - 44) * 23);
      if (x < 0 || x > 23) { A.tip(0, 0, null); return; }
      const rows = series.map(s => { const p = s.pts.find(v => v.x === x); return p ? el('div', el('b', { style: { color: s.color } }, s.name + ' '), opts.fmt ? opts.fmt(p.y) : p.y, p.n != null ? el('span.t2', ` (${p.n})`) : null) : null; }).filter(Boolean);
      A.tip(e.clientX, e.clientY, rows.length ? el('div', el('div.t2', hh(x)), ...rows) : null);
    };
    canvas.onmouseleave = () => A.tip(0, 0, null);
    requestAnimationFrame(draw);
    return { draw };
  }
  function legendRow(series) { return el('div.lv-leg', series.map(s => el('span', el('i', { style: { background: s.color } }), s.name))); }
  // Horizontal bars with labels and values.
  function bars(items, fmtV, opts = {}) {
    const max = opts.max || Math.max(1e-9, ...items.map(i => i.v || 0));
    return el('div.lv-bars', items.map(i => el('div.lv-b' + (i.onClick ? '.click' : ''), { title: i.tip || '', onclick: i.onClick || null },
      el('span.l', i.label), el('span.t', el('i', { style: { width: Math.max(1, 100 * (i.v || 0) / max) + '%', background: i.color || '#257DE0' } })), el('span.v', i.v == null ? '–' : fmtV(i.v)))));
  }
  // info: the ⓘ of the figure (A.explain.icon).
  function kpi(label, value, sub, tip, info) { return el('div.lv-kpi', { title: tip || '' }, el('div.k', el('span', label), info || null), el('div.v', value), sub ? el('div.s', sub) : null); }
  function emptyMsg(title, text, actions) {
    return el('div.lv-empty', icon('info', 's20'), el('div', el('b', title), el('div.faint', text), actions && actions.length ? el('div.row', { style: { gap: '8px', marginTop: '10px', flexWrap: 'wrap' } }, actions) : null));
  }
  function classes5(vals) { // five equal classes over the data range
    const v = vals.filter(x => x != null);
    if (!v.length) return { lo: 0, hi: 1, k: () => -1, empty: true };
    const lo = Math.min(...v), hi = Math.max(...v);
    const span = hi - lo || 1;
    return { lo, hi, k: x => (x == null ? -1 : Math.min(4, Math.floor((x - lo) / span * 5))) };
  }
  const RAMP5 = [0.2, 0.4, 0.6, 0.8, 1].map(t => A.rampColor(t));
  function legend(box, title, cls, f) {
    clear(box);
    if (cls.empty) { box.append(el('div.lt', title), el('div.lr', el('span', el('i.nd'), 'No value in this selection'))); return; }
    const step = (cls.hi - cls.lo) / 5;
    box.append(el('div.lt', title), el('div.lr', RAMP5.map((c, i) => el('span', el('i', { style: { background: c } }), `${f(cls.lo + step * i)}–${f(cls.lo + step * (i + 1))}`))), el('div.lr', el('span', el('i.nd'), 'No valid data')));
  }
  A.kit = { pct0, num, hh, pctN, DOWN, PAL, RAMP5, classes5, emptyMsg, kpi, bars, hourChart, legendRow, legend, linkName };
})();
