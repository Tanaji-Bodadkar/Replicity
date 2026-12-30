'use strict';
// SVG charts shared by the Dashboard screen (renderer, as window.ArgusCharts) and the HTML / PDF report (main process,
// require). Each builder returns { svg, geo }: the SVG markup (every label XML-escaped) and the geometry the screen
// needs for its hover and click layer. Mark specs follow the app's chart rules: hairline solid grid, 2 px lines with a
// 10% wash, markers of radius 4 with a 2 px surface ring, bars at most 24 px thick with a 4 px rounded data end and a
// square base, 2 px surface gaps between stacked segments, text in text colours (never in series colours).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusCharts = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const C = {
    surface: '#FFFFFF', grid: '#E7E7E7', axis: '#C2C2C2', text: '#13202D', text2: '#566779', text3: '#8595A6',
    s1: '#257DE0', s2: '#F47230', ref: '#566779',
    // Traffic severity (the map's semantic heat scale; slow darkened to clear 2:1 on white for chart marks).
    slow: '#D99A14', heavy: '#E5483B', severe: '#8C1C1C',
  };
  const FONT = 'Inter, "Segoe UI", system-ui, sans-serif';
  const esc = s => String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
  const n2 = v => Math.round(v * 100) / 100;
  const textW = (s, px = 11) => String(s).length * px * 0.56;   // rough width of Inter text
  const fit = (s, maxW, px = 11) => { s = String(s); if (textW(s, px) <= maxW) return s; let t = s; while (t.length > 1 && textW(t + '…', px) > maxW) t = t.slice(0, -1); return t + '…'; };
  function niceMax(v) {
    if (!(v > 0)) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
    return 10 * e;
  }
  const svgOpen = (w, h, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" font-family='${FONT}' style="display:block;max-width:100%"><title>${esc(label)}</title>`;
  const txt = (x, y, s, o = {}) => `<text x="${n2(x)}" y="${n2(y)}" font-size="${o.size || 11}" fill="${o.fill || C.text3}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.base ? ` dominant-baseline="${o.base}"` : ''}${o.weight ? ` font-weight="${o.weight}"` : ''}>${esc(s)}</text>`;
  // A bar from a baseline: square at the base, 4 px rounded at the data end. dir: 'right' (horizontal) | 'up' (vertical).
  function barPath(x, y, w, h, dir) {
    if (w <= 0 || h <= 0) return '';
    if (dir === 'right') { const r = Math.min(4, w / 2, h / 2); return `<path d="M${n2(x)} ${n2(y)}h${n2(w - r)}a${r} ${r} 0 0 1 ${r} ${r}v${n2(h - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${r}h${n2(-(w - r))}z"`; }
    const r = Math.min(4, w / 2, h / 2);
    return `<path d="M${n2(x)} ${n2(y + h)}v${n2(-(h - r))}a${r} ${r} 0 0 1 ${r} ${-r}h${n2(w - 2 * r)}a${r} ${r} 0 0 1 ${r} ${r}v${n2(h - r)}z"`;
  }
  const yTicks = (ymax, Y, x0, x1, fmt) => [0, ymax / 2, ymax].map(t => `<line x1="${x0}" x2="${x1}" y1="${n2(Math.round(Y(t)) + 0.5)}" y2="${n2(Math.round(Y(t)) + 0.5)}" stroke="${C.grid}" stroke-width="1"/>` + txt(x0 - 6, Y(t), fmt(t), { anchor: 'end', base: 'middle' })).join('');
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dm = t => { const d = new Date(t); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
  const hm = t => { const d = new Date(t); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  // 'YYYY-MM-DD' + 'HHMM' -> a time value in "local clock" milliseconds (UTC fields carry the local clock).
  const tOf = (date, hhmm) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +hhmm.slice(0, 2), +hhmm.slice(2, 4));

  // Values over time. series: [{ name, color, points: [{ t, y, tip }], dash (a reference: dashed), plain (no wash) }]; opts: { w, h, label, yFmt, ref: { y, label } }.
  // Days sit side by side, each showing the same span of the day (the earliest to the latest snapshot time in the
  // selection), so nights and unselected hours take no width. Within a day, a gap longer than 3 × the usual interval
  // breaks the line: no line is drawn across missing snapshots.
  function timeSeries(series, o = {}) {
    const w = o.w || 640, h = o.h || 220, pad = { l: 44, r: 14, t: 14, b: 28 };
    const all = series.flatMap(s => s.points);
    let out = svgOpen(w, h, o.label || 'Time series');
    if (!all.length) return { svg: out + '</svg>', geo: null };
    const DAY = 86400000, MIN = 60000;
    const dayOf = t => Math.floor(t / DAY), todOf = t => t - Math.floor(t / DAY) * DAY;
    const days = [...new Set(all.map(p => dayOf(p.t)))].sort((x, y) => x - y);
    const s0 = series[0].points.slice().sort((x, y) => x.t - y.t);
    const steps = [];
    for (let i = 1; i < s0.length; i++) if (dayOf(s0[i].t) === dayOf(s0[i - 1].t)) steps.push(s0[i].t - s0[i - 1].t);
    const med = steps.length ? steps.sort((x, y) => x - y)[Math.floor(steps.length / 2)] : 0;
    let tod0 = Math.min(...all.map(p => todOf(p.t))), tod1 = Math.max(...all.map(p => todOf(p.t)));
    const half = med ? med / 2 : 15 * MIN;
    tod0 = Math.max(0, tod0 - half); tod1 = Math.min(DAY, tod1 + half);
    if (tod1 - tod0 < 60 * MIN) { const c = (tod0 + tod1) / 2; tod0 = Math.max(0, c - 30 * MIN); tod1 = Math.min(DAY, c + 30 * MIN); }
    const nD = days.length, plotW = w - pad.l - pad.r;
    const gap = nD > 1 ? Math.max(2, Math.min(8, plotW * 0.06 / nD)) : 0;
    const pw = (plotW - gap * (nD - 1)) / nD;
    const di = new Map(days.map((d, i) => [d, i]));
    const px0 = i => pad.l + i * (pw + gap);
    const inPanel = (i, tod) => px0(i) + (tod - tod0) / (tod1 - tod0) * pw, X = t => inPanel(di.get(dayOf(t)), todOf(t));
    // The axis starts at zero; below it only when there are negative values (delays).
    const low = Math.min(0, ...all.map(p => p.y || 0)), high = Math.max(o.yMin || 0, ...all.map(p => p.y || 0)), R = low < 0 ? niceMax(Math.max(high, -low) * 1.05) : 0;
    const ymax = low < 0 ? (high > R / 2 ? R : R / 2) : niceMax(high * 1.05), ymin = low < 0 ? (-low > R / 2 ? -R : -R / 2) : 0;
    const Y = y => h - pad.b - (y - ymin) / (ymax - ymin) * (h - pad.t - pad.b);
    const yf = o.yFmt || (v => (v >= 10 ? Math.round(v) : +v.toFixed(1)));
    // Grid and baseline per day panel (the white gaps mark the day breaks); y labels once.
    const ticks = []; if (low < 0) for (let t = ymin; t <= ymax + 1e-9; t += R / 2) ticks.push(Math.abs(t) < 1e-9 ? 0 : t);
    for (const t of low < 0 ? ticks : [0, ymax / 2, ymax]) {
      const y = n2(Math.round(Y(t)) + 0.5);
      for (let i = 0; i < nD; i++) out += `<line x1="${n2(px0(i))}" x2="${n2(px0(i) + pw)}" y1="${y}" y2="${y}" stroke="${t ? C.grid : C.axis}" stroke-width="1"/>`;
      out += txt(pad.l - 6, Y(t), yf(t), { anchor: 'end', base: 'middle' });
    }
    if (nD === 1) {
      const span = tod1 - tod0, step = span > 12 * 3600000 ? 3 * 3600000 : span > 6 * 3600000 ? 2 * 3600000 : span > 2 * 3600000 ? 3600000 : 30 * MIN;
      for (let t = Math.ceil(tod0 / step) * step; t <= tod1; t += step) {
        const x = Math.round(inPanel(0, t)) + 0.5, l = t === DAY ? '24:00' : hm(t);   // the end of the day belongs to this panel, not to the next day
        out += `<line x1="${x}" x2="${x}" y1="${h - pad.b}" y2="${h - pad.b + 4}" stroke="${C.axis}"/>` + txt(Math.min(w - pad.r - textW(l) / 2, Math.max(pad.l + textW(l) / 2, x)), h - pad.b + 16, l, { anchor: 'middle' });
      }
    } else {
      const every = Math.max(1, Math.ceil(nD / Math.max(1, Math.floor(plotW / 46))));
      days.forEach((d, i) => { if (i % every === 0) out += txt(px0(i) + pw / 2, h - pad.b + 16, dm(d * DAY), { anchor: 'middle' }); });
    }
    const geo = { pad, w, h, ymax, series: [] };
    series.forEach(s => {
      const pts = s.points.slice().sort((x, y) => x.t - y.t);
      if (!pts.length) return;
      const runs = []; let run = [pts[0]];
      for (let i = 1; i < pts.length; i++) { if (dayOf(pts[i].t) !== dayOf(pts[i - 1].t) || (med && pts[i].t - pts[i - 1].t > 3 * med)) { runs.push(run); run = []; } run.push(pts[i]); }
      runs.push(run);
      for (const r of runs) {
        if (r.length > 1) {
          const d = r.map((p, i) => `${i ? 'L' : 'M'}${n2(X(p.t))} ${n2(Y(p.y))}`).join('');
          if (!s.dash && !s.plain) out += `<path d="${d}L${n2(X(r[r.length - 1].t))} ${n2(Y(0))}L${n2(X(r[0].t))} ${n2(Y(0))}Z" fill="${s.color}" fill-opacity="0.1"/>`;
          out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"${s.dash ? ' stroke-dasharray="5 4"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
        } else out += `<circle cx="${n2(X(r[0].t))}" cy="${n2(Y(r[0].y))}" r="4" fill="${s.color}" stroke="${C.surface}" stroke-width="2"/>`;
      }
      geo.series.push({ name: s.name, color: s.color, pts: pts.map(p => ({ x: n2(X(p.t)), y: n2(Y(p.y)), tip: p.tip || null })) });
    });
    // o.tips: [{ t, tip }] one tooltip per time for all lines together.
    if (o.tips) geo.targets = o.tips.map(p => ({ x: n2(X(p.t)), y: pad.t + 10, tip: p.tip }));
    if (o.ref && Number.isFinite(o.ref.y)) {
      const y = Math.round(Y(o.ref.y)) + 0.5;
      out += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="${C.ref}" stroke-width="1.5" stroke-dasharray="6 4"/>`;
      out += `<rect x="${n2(w - pad.r - textW(o.ref.label) - 8)}" y="${y - 16}" width="${n2(textW(o.ref.label) + 8)}" height="14" fill="${C.surface}" fill-opacity="0.85"/>` + txt(w - pad.r - 4, y - 5, o.ref.label, { anchor: 'end', fill: C.text2 });
    }
    // Hover layer placeholders (the screen and the HTML report move them; the PDF leaves them hidden).
    out += `<line data-role="cross" x1="0" x2="0" y1="${pad.t - 4}" y2="${h - pad.b}" stroke="rgba(18,38,58,.45)" stroke-width="1" visibility="hidden"/>`;
    series.forEach((s, i) => { out += `<circle data-role="dot" data-s="${i}" r="4" fill="${s.color}" stroke="${C.surface}" stroke-width="2" visibility="hidden"/>`; });
    out += `<rect data-role="overlay" x="${pad.l}" y="${pad.t}" width="${w - pad.l - pad.r}" height="${h - pad.t - pad.b}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Columns per hour of day (0–23). series: [{ name, color, values: [24 × number | null] }]; grouped when 2 series.
  function hourProfile(series, o = {}) {
    const w = o.w || 640, h = o.h || 200, pad = { l: 44, r: 10, t: 14, b: 28 };
    let out = svgOpen(w, h, o.label || 'Hourly profile');
    const vals = series.flatMap(s => s.values.filter(v => v != null));
    if (!vals.length) return { svg: out + '</svg>', geo: null };
    const ymax = niceMax(Math.max(...vals) * 1.05);
    const Y = y => h - pad.b - y / ymax * (h - pad.t - pad.b);
    const band = (w - pad.l - pad.r) / 24, ns = series.length;
    const bw = Math.min(24 / ns, (band - 4) / ns);
    out += yTicks(ymax, Y, pad.l, w - pad.r, o.yFmt || (v => +v.toFixed(1)));
    const geo = { pad, w, h, band, items: [] };
    for (let hr = 0; hr < 24; hr++) {
      const bx = pad.l + hr * band;
      series.forEach((s, si) => {
        const v = s.values[hr];
        if (v == null) return;
        const x = bx + (band - bw * ns - (ns - 1) * 2) / 2 + si * (bw + 2);
        out += barPath(x, Y(v), bw, Y(0) - Y(v), 'up') + ` fill="${s.color}"/>`;
      });
      geo.items.push({ x0: n2(bx), x1: n2(bx + band), i: hr, tip: o.tips ? o.tips[hr] : null });
      if (hr % 3 === 0) out += txt(bx + band / 2, h - pad.b + 16, `${String(hr).padStart(2, '0')}:00`, { anchor: 'middle' });
    }
    out += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b + 0.5}" y2="${h - pad.b + 0.5}" stroke="${C.axis}"/>`;
    out += `<rect data-role="overlay" x="${pad.l}" y="${pad.t}" width="${w - pad.l - pad.r}" height="${h - pad.t - pad.b}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Vertical columns, one per category (days). items: [{ label, sub, value }]; the largest value is labelled.
  function columns(items, o = {}) {
    const w = o.w || 640, h = o.h || 200, pad = { l: 44, r: 10, t: 18, b: o.sub ? 40 : 28 };
    let out = svgOpen(w, h, o.label || 'Columns');
    if (!items.length) return { svg: out + '</svg>', geo: null };
    if (items.some(i => i.value < 0)) return signedColumns(items, o, out, { w, h, pad });
    const ymax = niceMax(Math.max(...items.map(i => i.value || 0)) * 1.1);
    const Y = y => h - pad.b - y / ymax * (h - pad.t - pad.b);
    const band = (w - pad.l - pad.r) / items.length, bw = Math.max(2, Math.min(24, band - 4));
    const yf = o.yFmt || (v => +v.toFixed(1));
    out += yTicks(ymax, Y, pad.l, w - pad.r, yf);
    const every = Math.max(1, Math.ceil(items.length / Math.max(1, Math.floor((w - pad.l - pad.r) / 44))));
    let maxI = 0; items.forEach((it, i) => { if ((it.value || 0) > (items[maxI].value || 0)) maxI = i; });
    const geo = { pad, w, h, band, items: [] };
    items.forEach((it, i) => {
      const x = pad.l + i * band + (band - bw) / 2;
      if (it.value != null) out += barPath(x, Y(it.value), bw, Y(0) - Y(it.value), 'up') + ` fill="${it.color || o.color || C.s1}"/>`;
      if (i % every === 0) { out += txt(x + bw / 2, h - pad.b + 16, it.label, { anchor: 'middle' }); if (o.sub && it.sub) out += txt(x + bw / 2, h - pad.b + 29, it.sub, { anchor: 'middle', size: 10 }); }
      if (i === maxI && it.value) out += txt(x + bw / 2, Y(it.value) - 5, yf(it.value), { anchor: 'middle', fill: C.text2 });
      geo.items.push({ x0: n2(pad.l + i * band), x1: n2(pad.l + (i + 1) * band), i, tip: it.tip || null });
    });
    out += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b + 0.5}" y2="${h - pad.b + 0.5}" stroke="${C.axis}"/>`;
    out += `<rect data-role="overlay" x="${pad.l}" y="${pad.t}" width="${w - pad.l - pad.r}" height="${h - pad.t - pad.b}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Columns with values on both sides of zero (a delay can be negative): the bars start at the zero line.
  function signedColumns(items, o, out, { w, h, pad }) {
    const vals = items.map(i => i.value).filter(v => v != null), hi = Math.max(0, ...vals), lo = Math.min(0, ...vals);
    const R = niceMax(Math.max(hi, -lo) * 1.1), top = hi > R / 2 ? R : hi > 0 ? R / 2 : 0, bot = -lo > R / 2 ? -R : lo < 0 ? -R / 2 : 0;
    const Y = y => pad.t + (top - y) / (top - bot) * (h - pad.t - pad.b), yf = o.yFmt || (v => +v.toFixed(1));
    const band = (w - pad.l - pad.r) / items.length, bw = Math.max(2, Math.min(24, band - 4));
    for (let t = bot; t <= top + 1e-9; t += R / 2) out += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${n2(Math.round(Y(t)) + 0.5)}" y2="${n2(Math.round(Y(t)) + 0.5)}" stroke="${Math.abs(t) < 1e-9 ? C.axis : C.grid}" stroke-width="1"/>` + txt(pad.l - 6, Y(t), yf(t), { anchor: 'end', base: 'middle' });
    const every = Math.max(1, Math.ceil(items.length / Math.max(1, Math.floor((w - pad.l - pad.r) / 44))));
    const geo = { pad, w, h, band, items: [] };
    items.forEach((it, i) => {
      const x = pad.l + i * band + (band - bw) / 2, y0 = Y(0), v = it.value;
      if (v > 0) out += barPath(x, Y(v), bw, y0 - Y(v), 'up') + ` fill="${it.color || o.color || C.s1}"/>`;
      if (v < 0) { const d = Y(v) - y0, r = Math.min(4, bw / 2, d); out += `<path d="M${n2(x)} ${n2(y0)}v${n2(d - r)}a${n2(r)} ${n2(r)} 0 0 0 ${n2(r)} ${n2(r)}h${n2(bw - 2 * r)}a${n2(r)} ${n2(r)} 0 0 0 ${n2(r)} ${n2(-r)}v${n2(-(d - r))}z" fill="${it.color || o.color || C.s1}"/>`; }
      if (i % every === 0) { out += txt(x + bw / 2, h - pad.b + 16, it.label, { anchor: 'middle' }); if (o.sub && it.sub) out += txt(x + bw / 2, h - pad.b + 29, it.sub, { anchor: 'middle', size: 10 }); }
      geo.items.push({ x0: n2(pad.l + i * band), x1: n2(pad.l + (i + 1) * band), i, tip: it.tip || null });
    });
    out += `<rect data-role="overlay" x="${pad.l}" y="${pad.t}" width="${w - pad.l - pad.r}" height="${h - pad.t - pad.b}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Fields of a table by colour. rows: [{ label, cells: [{ color, tip } | null], mean: { color, text, tip } | null }];
  // o.cols: column labels. A field without data is an empty outline, never a colour. The last column carries the row's
  // own figure as text, so no reading depends on colour alone.
  function heat(rows, o = {}) {
    const cols = o.cols || [], w = o.w || 640, row = o.row || 20, lw = o.labelW || Math.min(210, Math.round(w * 0.28)), mw = rows.some(r => r.mean) ? 64 : 0, top = 20;
    const h = top + rows.length * row + 4, x0 = lw + 8, x1 = w - mw - (mw ? 8 : 2), cw = (x1 - x0) / Math.max(1, cols.length);
    let out = svgOpen(w, h, o.label || 'Heatmap');
    if (!rows.length || !cols.length) return { svg: out + '</svg>', geo: null };
    const every = Math.max(1, Math.ceil(38 / cw)), gx = cw > 8 ? 2 : cw > 4 ? 1 : 0;
    cols.forEach((c, k) => { if (k % every === 0) out += txt(x0 + k * cw, 12, c, {}); });
    if (mw && o.meanLabel) out += txt(w, 12, o.meanLabel, { anchor: 'end' });
    const geo = { w, h, nc: cols.length + (mw ? 1 : 0), cells: [] };
    rows.forEach((r, i) => {
      const y = top + i * row;
      out += txt(lw, y + row / 2, fit(r.label, lw - 4), { anchor: 'end', base: 'middle', fill: r.on ? C.s1 : C.text, weight: r.on ? 600 : null });
      r.cells.forEach((c, k) => {
        const x = x0 + k * cw;
        out += c ? `<rect x="${n2(x)}" y="${y + 1}" width="${n2(Math.max(0.5, cw - gx))}" height="${row - 2}" fill="${c.color}"/>` : cw > 5 ? `<rect x="${n2(x + 0.5)}" y="${y + 1.5}" width="${n2(cw - gx - 1)}" height="${row - 3}" fill="none" stroke="${C.grid}"/>` : '';
        geo.cells.push({ x0: n2(x), x1: n2(x + cw), y0: y, y1: y + row, i, k, tip: c ? c.tip : r.none ? r.none(k) : null });
      });
      if (mw) {
        const m = r.mean;
        if (m) out += `<rect x="${w - 12}" y="${y + (row - 10) / 2}" width="10" height="10" rx="2" fill="${m.color}"/>` + txt(w - 17, y + row / 2, m.text, { anchor: 'end', base: 'middle', fill: C.text2 });
        geo.cells.push({ x0: n2(x1), x1: w, y0: y, y1: y + row, i, k: -1, tip: m ? m.tip : null });
      }
    });
    out += `<rect data-role="overlay" x="0" y="${top}" width="${w}" height="${h - top}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Ranked horizontal bars. items: [{ label, sub, value }] (already ordered); one colour for every bar.
  function hbars(items, o = {}) {
    const w = o.w || 420, row = o.row || 26, bh = Math.min(24, o.barH || 14), lw = o.labelW || Math.min(170, Math.round(w * 0.4)), vw = 54;
    const h = Math.max(row, items.length * row) + 4;
    let out = svgOpen(w, h, o.label || 'Ranked bars');
    if (!items.length) return { svg: out + '</svg>', geo: null };
    const max = o.max || Math.max(...items.map(i => (i.na ? 0 : i.value || 0))) || 1;
    const x0 = lw + 8, x1 = w - vw;
    const vf = o.valueFmt || (v => String(v));
    const geo = { w, h, row, items: [] };
    items.forEach((it, i) => {
      const y = i * row + 2, by = y + (row - bh) / 2;
      out += txt(lw, y + row / 2, fit(it.label, lw - 4), { anchor: 'end', base: 'middle', fill: C.text });
      // it.na: a reason the value is not drawn (shown instead of the bar; the value stays in the tooltip and table).
      const bw = it.na ? 0 : Math.max(it.value > 0 ? 2 : 0, (it.value || 0) / max * (x1 - x0));
      out += `<line x1="${x0 + 0.5}" x2="${x0 + 0.5}" y1="${y + 3}" y2="${y + row - 3}" stroke="${C.axis}"/>`;
      if (bw > 0) out += barPath(x0, by, bw, bh, 'right') + ` fill="${it.color || o.color || C.s1}"/>`;
      if (it.na) out += txt(x0 + 6, y + row / 2, fit(it.na, w - x0 - 8), { base: 'middle', fill: C.text3 });
      else out += txt(x0 + bw + 6, y + row / 2, it.value == null ? '–' : vf(it.value), { base: 'middle', fill: C.text2 });
      geo.items.push({ y0: y, y1: y + row, i, tip: it.tip || null });
    });
    out += `<rect data-role="overlay" x="0" y="0" width="${w}" height="${h}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // 100% stacked horizontal bars (parts of one whole per row), 2 px surface gaps, legend above.
  // items: [{ label, parts: [numbers] }]; o.names, o.colors: per part.
  function stack(items, o = {}) {
    const w = o.w || 640, row = 26, bh = 14, lw = o.labelW || 92, legendH = 22;
    const h = legendH + Math.max(1, items.length) * row + 4;
    let out = svgOpen(w, h, o.label || 'Composition');
    let lx = lw + 8;
    (o.names || []).forEach((nm, k) => { out += `<rect x="${lx}" y="5" width="12" height="10" rx="2" fill="${o.colors[k]}"/>` + txt(lx + 17, 10, nm, { base: 'middle', fill: C.text2 }); lx += 17 + textW(nm) + 18; });
    if (!items.length) return { svg: out + '</svg>', geo: null };
    const x0 = lw + 8, x1 = w - 10;
    const geo = { w, h, row, top: legendH, items: [] };
    items.forEach((it, i) => {
      const y = legendH + i * row + 2, by = y + (row - bh) / 2;
      out += txt(lw, y + row / 2, fit(it.label, lw - 4), { anchor: 'end', base: 'middle', fill: C.text });
      const tot = it.parts.reduce((a, b) => a + (b || 0), 0);
      if (!tot) { out += txt(x0, y + row / 2, 'no congestion', { base: 'middle' }); geo.items.push({ y0: y, y1: y + row, i, tip: it.tip || null, segs: [] }); return; }
      const live = it.parts.map((v, k) => [v || 0, k]).filter(p => p[0] > 0);
      const avail = (x1 - x0) - 2 * (live.length - 1);
      let x = x0;
      const segs = [];
      live.forEach(([v, k], j) => {
        const sw = Math.max(1, v / tot * avail);
        const first = j === 0, last = j === live.length - 1, r = Math.min(4, sw / 2);
        // Rounded outer ends only (a part-of-whole bar has no baseline).
        const d = `M${n2(x + (first ? r : 0))} ${n2(by)}H${n2(x + sw - (last ? r : 0))}${last ? `a${r} ${r} 0 0 1 ${r} ${r}V${n2(by + bh - r)}a${r} ${r} 0 0 1 ${-r} ${r}` : `V${n2(by + bh)}`}H${n2(x + (first ? r : 0))}${first ? `a${r} ${r} 0 0 1 ${-r} ${-r}V${n2(by + r)}a${r} ${r} 0 0 1 ${r} ${-r}` : `V${n2(by)}`}Z`;
        out += `<path d="${d}" fill="${o.colors[k]}"/>`;
        const pct = Math.round(100 * v / tot) + '%';
        if (sw > textW(pct) + 10) out += txt(x + 5, by + bh / 2 + 0.5, pct, { base: 'middle', fill: k === 0 ? '#13202D' : '#FFFFFF', size: 10.5 });
        segs.push({ x0: n2(x), x1: n2(x + sw), k, tip: it.tips ? it.tips[k] : null });
        x += sw + 2;
      });
      geo.items.push({ y0: y, y1: y + row, i, tip: it.tip || null, segs });
    });
    out += `<rect data-role="overlay" x="0" y="${legendH}" width="${w}" height="${h - legendH}" fill="transparent" tabindex="0" style="outline:none;cursor:${o.pick ? 'pointer' : 'default'}"/>`;
    return { svg: out + '</svg>', geo };
  }

  // Hover, keyboard and click layer for a chart above (browser only: the Dashboard screen and the HTML report).
  // geo: the builder's geo. A tip is a string or [value, label, …]: the value leads, in bold. Text is set with
  // textContent only. opts: { onPick(target), pickHint }. Lines get a crosshair that snaps to the nearest snapshot;
  // bars and rows are their own hit areas (the whole band, wider than the mark), with a light wash on the hovered one.
  function hover(svg, geo, opts = {}) {
    if (!svg || !geo) return null;
    const doc = svg.ownerDocument, NS = 'http://www.w3.org/2000/svg';
    const ov = svg.querySelector('[data-role="overlay"]');
    if (!ov) return null;
    let tip = doc.querySelector('.ac-tip');
    if (!tip) { tip = doc.createElement('div'); tip.className = 'ac-tip'; tip.setAttribute('role', 'status'); doc.body.appendChild(tip); }
    const cross = svg.querySelector('[data-role="cross"]'), dots = Array.from(svg.querySelectorAll('[data-role="dot"]'));
    const band = doc.createElementNS(NS, 'rect');
    band.setAttribute('fill', 'rgba(18,38,58,0.06)'); band.setAttribute('visibility', 'hidden'); band.setAttribute('pointer-events', 'none');
    ov.parentNode.insertBefore(band, ov);
    let targets = [], kind;
    if (geo.series) {
      kind = 'line';
      const s0 = geo.series[0];
      targets = geo.targets ? geo.targets.map((p, i) => ({ x: p.x, y: p.y, i, tip: p.tip })) : s0 ? s0.pts.map((p, i) => ({ x: p.x, y: p.y, i, tip: p.tip })) : [];
    } else if (geo.cells) {
      kind = 'cell';
      targets = geo.cells.map(c => ({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1, i: c.i, k: c.k, tip: c.tip }));
      band.setAttribute('fill', 'none'); band.setAttribute('stroke', '#12263A'); band.setAttribute('stroke-width', '1.5');
    } else if (geo.items && geo.items.length && geo.items[0].x0 != null) {
      kind = 'col';
      targets = geo.items.filter(it => it.tip).map(it => ({ x: (it.x0 + it.x1) / 2, x0: it.x0, x1: it.x1, i: it.i, tip: it.tip }));
    } else if (geo.items) {
      kind = 'row';
      targets = geo.items.map(it => ({ y: (it.y0 + it.y1) / 2, y0: it.y0, y1: it.y1, i: it.i, tip: it.tip, segs: it.segs }));
    }
    if (!targets.length) return null;
    let cur = -1;
    const scale = () => { const r = svg.getBoundingClientRect(); return { r, sx: r.width / geo.w, sy: r.height / geo.h }; };
    function setTip(t, seg, cx, cy) {
      const lines = [].concat(seg && seg.tip ? seg.tip : t.tip || []).filter(Boolean);
      if (opts.onPick && opts.pickHint) lines.push({ hint: opts.pickHint });
      while (tip.firstChild) tip.removeChild(tip.firstChild);
      lines.forEach((l, k) => { const e = doc.createElement(k === 0 ? 'b' : 'span'); if (l && l.hint) { e.className = 'h'; e.textContent = l.hint; } else e.textContent = String(l); tip.appendChild(e); });
      tip.style.display = 'block';
      const w = tip.offsetWidth, h = tip.offsetHeight, vw = doc.documentElement.clientWidth, vh = doc.documentElement.clientHeight;
      let x = cx + 14, y = cy + 14;
      if (x + w > vw - 6) x = cx - w - 14;
      if (y + h > vh - 6) y = cy - h - 14;
      tip.style.left = Math.max(6, x) + 'px'; tip.style.top = Math.max(6, y) + 'px';
    }
    function mark(t) {
      if (kind === 'line') {
        if (cross) { cross.setAttribute('x1', t.x); cross.setAttribute('x2', t.x); cross.setAttribute('visibility', 'visible'); }
        dots.forEach((d, si) => {
          const s = geo.series[si];
          const p = si === 0 && !geo.targets ? s.pts[t.i] : s && s.pts.reduce((a, b) => (Math.abs(b.x - t.x) < Math.abs(a.x - t.x) ? b : a), s.pts[0]);
          if (geo.targets && (!p || Math.abs(p.x - t.x) > 0.6)) { d.setAttribute('visibility', 'hidden'); return; }
          if (p) { d.setAttribute('cx', p.x); d.setAttribute('cy', p.y); d.setAttribute('visibility', 'visible'); }
        });
      } else if (kind === 'cell') {
        band.setAttribute('x', t.x0); band.setAttribute('width', t.x1 - t.x0); band.setAttribute('y', t.y0); band.setAttribute('height', t.y1 - t.y0); band.setAttribute('visibility', 'visible');
      } else if (kind === 'col') {
        band.setAttribute('x', t.x0); band.setAttribute('width', t.x1 - t.x0); band.setAttribute('y', ov.getAttribute('y')); band.setAttribute('height', ov.getAttribute('height')); band.setAttribute('visibility', 'visible');
      } else {
        band.setAttribute('x', 0); band.setAttribute('width', geo.w); band.setAttribute('y', t.y0); band.setAttribute('height', t.y1 - t.y0); band.setAttribute('visibility', 'visible');
      }
    }
    function hide() { tip.style.display = 'none'; band.setAttribute('visibility', 'hidden'); if (cross) cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); }
    function find(px, py) {
      if (kind === 'line') { let b = 0; for (let k = 1; k < targets.length; k++) if (Math.abs(targets[k].x - px) < Math.abs(targets[b].x - px)) b = k; return b; }
      if (kind === 'cell') { for (let k = 0; k < targets.length; k++) { const t = targets[k]; if (py >= t.y0 && py < t.y1 && px >= t.x0 && px < t.x1) return k; } return -1; }
      if (kind === 'col') { for (let k = 0; k < targets.length; k++) if (px >= targets[k].x0 && px < targets[k].x1) return k; return -1; }
      for (let k = 0; k < targets.length; k++) if (py >= targets[k].y0 && py < targets[k].y1) return k;
      return -1;
    }
    function segAt(t, px) { return t.segs ? t.segs.find(sg => px >= sg.x0 - 1 && px <= sg.x1 + 1) : null; }
    ov.addEventListener('pointermove', e => {
      const { r, sx, sy } = scale();
      const px = (e.clientX - r.left) / sx, py = (e.clientY - r.top) / sy;
      const k = find(px, py);
      if (k < 0 || !targets[k].tip) { cur = -1; hide(); return; }
      cur = k; mark(targets[k]); setTip(targets[k], segAt(targets[k], px), e.clientX, e.clientY);
    });
    ov.addEventListener('pointerleave', hide);
    ov.addEventListener('blur', hide);
    ov.addEventListener('click', () => { if (cur >= 0 && opts.onPick) opts.onPick(targets[cur]); });
    function focusAt(k) {
      cur = Math.max(0, Math.min(targets.length - 1, k));
      const t = targets[cur], { r, sx, sy } = scale();
      mark(t);
      setTip(t, null, r.left + (t.x != null ? t.x : geo.w * 0.5) * sx, r.top + (t.y != null ? t.y : 20) * sy);
    }
    ov.addEventListener('focus', () => focusAt(cur >= 0 ? cur : 0));
    ov.addEventListener('keydown', e => {
      const line = kind === 'cell' ? geo.nc : 1, step = { ArrowRight: 1, ArrowDown: line, ArrowLeft: -1, ArrowUp: -line }[e.key];
      if (step) { e.preventDefault(); focusAt(cur + step); } else if (e.key === 'Home') { e.preventDefault(); focusAt(0); } else if (e.key === 'End') { e.preventDefault(); focusAt(targets.length - 1); } else if ((e.key === 'Enter' || e.key === ' ') && cur >= 0 && opts.onPick) { e.preventDefault(); opts.onPick(targets[cur]); } else if (e.key === 'Escape') hide();
    });
    return { hide };
  }
  // Tooltip style (the app's stylesheet carries the same rules).
  const TIP_CSS = '.ac-tip{position:fixed;z-index:9999;display:none;pointer-events:none;background:#fff;border:1px solid #E1E6ED;border-radius:7px;box-shadow:0 6px 24px rgba(18,38,58,.16);padding:7px 10px;font:12px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:#566779;max-width:300px}.ac-tip b{display:block;color:#13202D;font-size:13px;font-weight:600}.ac-tip span{display:block}.ac-tip span.h{color:#8595A6;margin-top:3px;font-size:11px}';

  return { C, esc, tOf, dm, hm, DOW, niceMax, timeSeries, hourProfile, columns, heat, hbars, stack, fit, textW, hover, TIP_CSS };
}));
