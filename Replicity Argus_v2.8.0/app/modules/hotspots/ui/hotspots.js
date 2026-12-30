'use strict';
/* Hotspots view: corridors ranked by congestion-hours, junction hotspots, corridor detail. */
(function () {
  const { el, $, clear, icon, fmt, hm, toast } = A;
  const S = A.S;
  const WINDOWS = [['All day', null, null], ['Morning peak', '0800', '1100'], ['Midday', '1100', '1600'], ['Evening peak', '1700', '2100']];
  const q = { day: 'current', win: 0 };
  let data = null, sel = null, detailChart = null;

  A.initHotspots = function () {
    const v = $('#view-hotspots');
    v.append(el('div.vhead', el('h1', 'Hotspots'), el('span#hsSub.sub', ''), el('div.spacer')));
    v.append(el('div#hsFilters.filters'));
    v.append(el('div.vbody', el('div#hsMain.scroll', { style: { flex: 1, minWidth: 0 } }), el('div.panel#hsPanel', el('div#hsDetail.panel-scroll'))));
    A.bus.on('view', vw => { if (vw === 'hotspots') load(); });
    A.bus.on('frames', () => { if (S.view === 'hotspots') load(); });
    A.bus.on('project', () => { data = null; sel = null; clear($('#hsMain')); clear($('#hsDetail')); if (S.view === 'hotspots') load(); });
    A.bus.on('contextReady', () => { if (S.view === 'hotspots') load(); });
  };

  function renderFilters() {
    const f = $('#hsFilters');
    clear(f);
    const daySel = el('select.input', { style: { width: '190px' }, onchange: e => { q.day = e.target.value; load(); } },
      el('option', { value: 'current', selected: q.day === 'current' }, `Selected day (${S.day ? fmt.dShort(S.day) : '–'})`),
      el('option', { value: 'all', selected: q.day === 'all' }, `All days (${S.days.length})`),
      S.days.map(d => el('option', { value: d, selected: q.day === d }, fmt.dateLong(d))));
    const seg = el('div.seg', WINDOWS.map(([l, a, b], i) => el('button' + (q.win === i ? '.on' : ''), { onclick: () => { q.win = i; load(); }, title: a ? `${fmt.hhmm(a)}–${fmt.hhmm(b)}` : 'All snapshots' }, l)));
    f.append(el('span.faint', { style: { fontSize: '12px' } }, 'Days'), daySel, el('span.faint', { style: { fontSize: '12px', marginLeft: '8px' } }, 'Time window', A.explain.icon('peaks.standard')), seg);
  }
  function query() {
    const [, from, to] = WINDOWS[q.win];
    const dates = q.day === 'all' ? null : [q.day === 'current' ? S.day : q.day];
    return { dates, from, to };
  }
  // What the explanations need: the ranking on the screen and the road (junction) it is written out for.
  const info = id => A.explain.icon(id, () => ({ fig: 'corridor', r: data, c: data.corridors.find(c => sel && c.name === sel.name) || data.corridors[0] }));
  const jInfo = id => A.explain.icon(id, () => ({ fig: 'junction', r: data, j: data.junctions[0] }));
  let seq = 0;
  async function load() {
    renderFilters();
    if (!S.project) return;
    const my = ++seq;
    $('#hsMain').style.opacity = data ? 0.55 : 1;
    try {
      data = await argus.analysis.hotspots(S.project.id, query());
    } catch (e) { toast(e.message, 'err'); return; }
    if (my !== seq) return;
    $('#hsMain').style.opacity = 1;
    render();
  }
  async function render() {
    const main = $('#hsMain');
    clear(main);
    const n = data.frames.length, out = n - data.used;
    $('#hsSub').textContent = `${data.used} snapshot${data.used === 1 ? '' : 's'} · every ${Math.round(data.intervalMin)} min${out ? ` · ${out} left out (no traffic data, or not matched to roads yet)` : ''}`;
    // Without a ranked corridor there is nothing to detail: the side panel of an earlier selection must not stay.
    $('#hsPanel').classList.toggle('hidden', !data.corridors.length);
    if (!data.corridors.length) { sel = null; clear($('#hsDetail')); }
    if (!n) {
      const none = !(S.frames || []).length;
      main.append(A.kit.emptyMsg(none ? 'No snapshots yet' : 'No snapshots in this selection',
        none ? 'Hotspots are ranked from the snapshots of this project. Start a capture on the Capture screen.' : 'Choose another day or time window above.',
        none ? [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')] : null));
      return;
    }
    if (!data.corridors.length) {
      const my = seq;
      const js = await argus.context.job(S.project.id).catch(() => null);
      if (my !== seq || !S.project) return;
      const have = !!(js && js.cache && js.cache.osm && js.cache.osm.present);
      main.append(have ? A.kit.emptyMsg('No congested road in this selection', 'No mapped road showed slow, heavy or severe traffic in these snapshots.')
        : A.needRoads('Hotspots are ranked along named roads, so they need the OpenStreetMap road network.'));
      if (!have) return;
    }
    const maxK = Math.max(1e-6, ...data.corridors.map(c => c.kmh));
    const tbl = el('table.tbl', el('thead', el('tr', el('th', '#'), el('th', 'Corridor'), el('th.cls', 'Road class'), el('th', { style: { textAlign: 'right' }, title: 'Congested length × time: kilometre-hours of slow, heavy or severe traffic' }, 'Congestion (km·h)', info('corridor.kmh')),
      el('th', { style: { textAlign: 'right' }, title: 'Share of snapshots with at least 100 m congested' }, 'Recurrence', info('corridor.recurrence')), el('th', 'Peak', info('corridor.peak')), el('th', { title: 'Congested metres in each snapshot, darker = longer' }, 'Through the selection', info('corridor.series')))));
    const tb = el('tbody');
    data.corridors.slice(0, 120).forEach((c, i) => {
      const tr = el('tr.r' + (sel && sel.name === c.name ? '.on' : ''), { onclick: () => select(c, tr) },
        el('td.rk', String(i + 1)), el('td.nm', { title: c.name }, c.name), el('td.cls', { style: { color: 'var(--ink-2)', whiteSpace: 'nowrap' } }, c.classLabel),
        el('td.n', el('div.inbar', el('i', { style: { width: Math.max(2, 70 * c.kmh / maxK) + 'px' } }), c.kmh.toFixed(2))),
        el('td.n', fmt.pct(c.recurrence)),
        el('td', { style: { whiteSpace: 'nowrap' } }, c.peak ? `${fmt.hhmm(c.peak.hhmm)} · ${fmt.m(c.peak.congM)}` : '–'),
        el('td', miniHeat(c.series)));
      tb.append(tr);
    });
    tbl.append(tb);
    if (data.corridors.length) main.append(el('div', { style: { padding: '6px 8px 0' } }, tbl));
    if (data.junctions.length) {
      const jt = el('table.tbl', el('thead', el('tr', el('th', '#'), el('th', 'Junction'), el('th', 'Type'), el('th', 'Control'), el('th', { style: { textAlign: 'right' } }, 'Snapshots congested', jInfo('junction.recurrence')), el('th', 'Worst', jInfo('junction.weight')))));
      const jb = el('tbody');
      data.junctions.slice(0, 40).forEach((j, i) => jb.append(el('tr.r', { onclick: () => { A.setView('map'); A.focusPoint(j.lat, j.lon, 300); } },
        el('td.rk', String(i + 1)), el('td.nm', j.label), el('td', { style: { color: 'var(--ink-2)' } }, j.shape), el('td', { style: { color: 'var(--ink-2)' } }, j.control),
        el('td.n', `${j.frames} · ${fmt.pct(j.recurrence)}`), el('td', j.peak ? fmt.hhmm(j.peak.hhmm) : '–'))));
      jt.append(jb);
      main.append(el('div', { style: { padding: '18px 8px 24px' } }, el('div.sect-h', { style: { padding: '0 10px' } }, icon('junction', 's14'), 'Junction hotspots', jInfo('junction.frames'), el('span.r.faint', 'junctions within 150 m of a congested spot')), jt));
    }
    if (!sel && data.corridors[0]) select(data.corridors[0]); else if (sel) { const c = data.corridors.find(x => x.name === sel.name); if (c) select(c); }
  }
  function miniHeat(series) {
    const max = Math.max(1, ...series.map(v => v || 0));
    const box = el('div.mini-heat');
    const step = Math.max(1, Math.ceil(series.length / 75));
    for (let i = 0; i < series.length; i += step) {
      const vs = series.slice(i, i + step).filter(v => v != null);
      box.append(vs.length ? el('i', { style: { background: A.rampColor(Math.max(...vs) / max) } }) : el('i.nd', { title: 'No traffic data' }));
    }
    return box;
  }
  async function select(c, tr) {
    sel = c;
    document.querySelectorAll('#hsMain tr.r').forEach(r => r.classList.remove('on'));
    if (tr) tr.classList.add('on');
    const d = $('#hsDetail');
    clear(d);
    const { pts, opts, many: multiDay } = A.daySeries(data.frames, (f, i) => (c.series[i] == null ? null : c.series[i] / 1000));
    d.append(el('div.sect', el('div.big-name', c.name), el('div.tags', [c.classLabel, c.functional, `${c.kmh.toFixed(2)} km·h congested`, `recurrence ${fmt.pct(c.recurrence)}`, c.peak ? `peak ${fmt.hhmm(c.peak.hhmm)}${multiDay ? ' ' + fmt.dShort(c.peak.date) : ''}` : null].filter(Boolean).map(t => el('span.tagc', t)))));
    const cv = el('canvas', { style: { width: '100%', height: '150px', display: 'block' } });
    d.append(el('div.sect', el('div.sect-h', icon('chart', 's14'), 'Congested length (km)', info('corridor.series'), multiDay ? el('span.r.faint', 'days one after another') : null), cv, A.explain.chartNote(ArgusFigures.note('corridor', { r: data, c }))));
    requestAnimationFrame(() => {
      detailChart = A.lineChart(cv, pts, Object.assign({
        pad: { l: 34, r: 8, t: 8, b: 18 }, color: '#257DE0',
        tipFmt: p => el('span', el('b', p.y == null ? (p.f.noData ? 'No traffic data' : 'Not matched to roads yet') : `${p.y.toFixed(2)} km`), el('span.t2', `  ${fmt.dShort(p.f.date)} ${fmt.hhmm(p.f.hhmm)}`)),
        onPick: p => A.goTo(p.f.date, p.f.hhmm),
      }, opts));
    });
    d.append(el('div.sect', el('div.row', { style: { gap: '8px' } },
      el('button.btn.sm', { onclick: () => { if (c.peak) A.goTo(c.peak.date, c.peak.hhmm).then(() => { A.setView('map'); A.focusRoad(c.name); }); } }, icon('map', 's14'), 'Show peak on map'),
      el('button.btn.sm', { onclick: () => { if (c.peak) A.goTo(c.peak.date, c.peak.hhmm).then(() => A.setView('network')); } }, icon('network', 's14'), 'Peak snapshot'))));
    // Context at the corridor's worst stretch (peak frame).
    if (c.peak) {
      const holder = el('div', el('div.sect', el('div.faint', 'Reading corridor context…')));
      d.append(holder);
      try {
        const fr = await A.getFrame(c.peak.date, c.peak.hhmm);
        const l = (fr.links || []).filter(x => (x.name || x.ref || '') === c.name || c.rids.includes(x.rid)).sort((a, b) => b.congM - a.congM)[0];
        if (!l || !l.stretches.length) { clear(holder); return; }
        const s = l.stretches.slice().sort((a, b) => (b.b - b.a) - (a.b - a.a))[0];
        const g = s.g || s.geom;
        const mid = g[Math.floor(g.length / 2)];
        const prof = await argus.context.profile(S.project.id, mid[0], mid[1], 300, { rid: l.rid, hhmm: c.peak.hhmm, date: c.peak.date });
        if (sel !== c) return;
        clear(holder);
        holder.append(A.renderContext(prof, { header: el('div.sect', { style: { paddingBottom: '0', borderBottom: 0 } }, el('div.sect-h', { style: { margin: 0 } }, icon('target', 's14'), `Context at the worst stretch (${fmt.hhmm(c.peak.hhmm)})`)) }));
      } catch (e) { clear(holder); }
    }
  }
  A.exports.section({
    place: 40, icon: 'flame', title: 'Hotspots', view: 'hotspots',
    items: anchor => [
      { label: 'Corridor ranking (CSV)', sub: 'For the day and time window chosen on Hotspots', icon: 'table', onClick: () => A.busy(anchor, exportCsv) },
      { label: 'Excel report, GeoJSON and more…', sub: 'The export window, set to this day and time window', icon: 'download', onClick: () => A.openExport('xlsx', { dateMode: q.day === 'all' ? 'all' : 'day', window: ['all', 'am', 'mid', 'pm'][q.win] }) },
    ],
  });
  async function exportCsv() {
    const data = await argus.analysis.hotspots(S.project.id, query());   // the screen may not be loaded, or show an older selection
    if (!data.corridors.length) { toast('No ranked corridors for the day and time window chosen on Hotspots.', 'err'); return; }
    const rows = [['rank', 'corridor', 'road_class', 'functional_class', 'congestion_km_h', 'heavy_km_h', 'recurrence_share', 'peak_date', 'peak_time', 'peak_congested_m'].join(',')];
    data.corridors.forEach((c, i) => rows.push([i + 1, csv(c.name), csv(c.classLabel), csv(c.functional), c.kmh, c.heavyKmh, c.recurrence, c.peak ? c.peak.date : '', c.peak ? fmt.hhmm(c.peak.hhmm) : '', c.peak ? c.peak.congM : ''].join(',')));
    const p = await argus.exportFile(`${S.project.id}_hotspots.csv`, rows.join('\r\n'), [{ name: 'CSV', extensions: ['csv'] }]);
    if (p) toast('Saved ' + p);
  }
  const csv = s => /[",\n]/.test(String(s)) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
})();
