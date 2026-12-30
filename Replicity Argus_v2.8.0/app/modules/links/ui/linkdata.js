'use strict';
/* A.linkData: the ward and link figures of the chosen days and times, read once and shared by the Links and Wards screens
   (and by those that compare something with links); preparing older snapshots; the analysis settings; the exports.
   Data: argus.links.analyse (analytics worker); every figure comes from observed map colours. */
(function () {
  const { el, $, clear, icon, toast } = A;
  const S = A.S, { emptyMsg } = A.kit, { apiQ } = A.filter;
  const st = { key: null, data: null, loading: null, geom: null, geomKey: null, prep: null, autoPrep: new Set() };
  // State of the Links screen (linksview.js); External links and Subpaths draw on its map.
  const K = { map: null, layer: null, lines: new Map(), sel: null, metric: 'freq', sort: ['freq', -1], search: '', ward: '', conf: '', rankedOnly: true, shown: 150, cmp: new Set(), seq: 0, fitFor: null, data: null };

  // While figures are read: earlier figures stay, dimmed; an earlier message would be wrong by now, so it goes.
  function showLoading(pre, owner) {
    const panel = $(`#${pre}Panel`);
    if (owner.data && !owner.data.none) { panel.classList.add('lv-loading'); return; }
    // Nothing of another project or selection may stay on the map or in the heading.
    owner.layer.clearLayers();
    if (owner.lines) owner.lines.clear();
    $(`#${pre}Sub`).textContent = '';
    clear($(`#${pre}Legend`)); clear($(`#${pre}Metric`));
    showArea(owner.map, owner.layer, owner);
    clear(panel).append(el('div.lv-empty', el('span.spin'), el('div', el('b', 'Reading the road network and the snapshots…'), el('div.faint', 'The first time takes longer for a large city.'))));
  }
  // A map without rows still shows the study area, not the whole country.
  function showArea(map, layer, owner) {
    const p = S.project;
    if (!p || !p.bbox) return;
    const sa = window.ArgusAoi.studyAreaOf(p);
    if (sa) L.polygon(window.ArgusAoi.toLatLngs(sa.geometry), { color: '#E8952B', weight: 2, fillOpacity: 0.04, interactive: false }).addTo(layer);
    const key = 'area:' + p.id;
    if (owner.fitFor !== key && owner.fitFor !== p.id) { map.invalidateSize(); map.fitBounds([[p.bbox.s, p.bbox.w], [p.bbox.n, p.bbox.e]], { padding: [24, 24] }); owner.fitFor = key; }
  }
  // The two large answers hold every link of the city. They arrive as one JSON text and are unpacked here: handing over
  // each small object by itself takes the window several times as long.
  const unpack = x => { if (!x || typeof x.text !== 'string') return x; const d = JSON.parse(x.text); if (d) for (const k of ['prepare', 'query']) if (k in x) d[k] = x[k]; return d; };
  async function getData(force) {
    if (!S.project) return null;
    const key = S.project.id + '|' + A.figures.ver + '|' + JSON.stringify(apiQ());
    if (!force && st.key === key && st.data) return st.data;
    if (!force && st.key === key && st.loading) return st.loading;
    st.key = key; st.data = null;
    const p = argus.links.analyse(S.project.id, apiQ()).then(unpack).then(d => { if (st.key === key) { st.data = d; st.loading = null; } return d; }, e => { if (st.key === key) st.loading = null; throw e; });
    st.loading = p;
    return p;
  }
  async function getGeom() {
    if (!S.project) return null;
    const key = S.project.id + '|' + A.figures.ver;
    if (st.geomKey === key && st.geom) return st.geom;
    const g = unpack(await argus.links.geometry(S.project.id));
    st.geomKey = key;
    st.geom = g ? { list: g.links, byId: new Map(g.links.map(l => [l.id, l])) } : null;
    return st.geom;
  }
  const drop = () => { st.data = null; st.loading = null; };
  // The figures are out of date (corrections, settings): they are read again when next asked for.
  function invalidate() { A.figures.ver++; drop(); }
  // The same, and the visible screen reads them again now.
  function changed() { drop(); A.figures.changed(); }
  for (const e of ['frames', 'wards', 'contextReady']) A.bus.on(e, drop);
  A.bus.on('contextReady', () => { st.geom = null; });
  A.bus.on('project', () => { drop(); st.geom = null; st.prep = null; K.sel = null; K.cmp.clear(); K.fitFor = null; K.data = null; });
  A.bus.on('studyArea', () => { K.fitFor = null; });
  argus.on.linksPrepare(u => {
    if (!S.project || u.projectId !== S.project.id) return;
    st.prep = u.state === 'running' ? u : null;
    renderPrep();
    if (u.state !== 'running') {
      changed();
      if (u.state === 'done' && u.total) toast(`${u.total} snapshot${u.total === 1 ? '' : 's'} prepared for ward and link analysis.`);
      if (u.state === 'failed') toast(u.error || 'Preparing snapshots failed', 'err');
    }
  });

  // Banner: snapshots without (or with outdated) observation files. Preparing runs by itself once per project.
  function renderPrep() {
    for (const box of document.querySelectorAll('.lv-prep')) {
      clear(box);
      const d = st.data;
      if (st.prep) {
        const t = st.prep.total || 0, n = st.prep.done || 0;
        box.append(el('div.notice', el('span.spin'), el('div', { style: { flex: 1 } },
          el('div', `Preparing snapshots for ward and link analysis… ${n} / ${t || '…'}`),
          el('div.lv-bar', el('i', { style: { width: (t ? Math.round(100 * n / t) : 0) + '%' } }))),
        el('button.btn.sm', { onclick: () => argus.links.cancelPrepare(S.project.id) }, 'Cancel')));
        continue;
      }
      const miss = d && d.totals ? d.totals.missingObs + d.totals.staleObs : 0;
      if (miss > 0) {
        box.append(el('div.notice', icon('info', 's16'), el('div', { style: { flex: 1 } },
          `${miss} snapshot${miss === 1 ? ' is' : 's are'} not prepared for ward and link analysis yet (taken before this version, or matched to an older road network). They are left out until prepared.`),
        el('button.btn.sm', { onclick: () => startPrep() }, 'Prepare now')));
      }
    }
  }
  async function startPrep() {
    try { const s = await argus.links.prepare(S.project.id); st.prep = Object.assign({ projectId: S.project.id, state: 'running' }, s); renderPrep(); } catch (e) { toast(e.message, 'err'); }
  }
  function maybeAutoPrep(d) {
    if (!d || !d.totals || st.prep || (d.prepare && d.prepare.running)) return;
    if (d.totals.missingObs + d.totals.staleObs > 0 && !st.autoPrep.has(S.project.id)) { st.autoPrep.add(S.project.id); startPrep(); }
  }

  // ---------------- analysis settings ----------------
  async function openSettings() {
    if (!S.project) return;
    let r;
    try { r = await argus.links.settings(S.project.id); } catch (e) { toast(e.message, 'err'); return; }
    const s = JSON.parse(JSON.stringify(r.settings)), D = r.defaults;
    const field = (label, help, get, set, o = {}) => {
      const inp = el('input.input', { type: 'number', min: o.min ?? 0, max: o.max ?? 100, step: o.step ?? 1, value: get(), style: { width: '90px' }, oninput: e => set(e.target.value) });
      return el('div.lv-set', el('div', el('div.lv-set-l.ex-labeled', el('span', label), o.info ? A.explain.icon(o.info) : null), help ? el('div.faint', help) : null), el('div.row', { style: { gap: '6px', alignItems: 'center' } }, inp, o.unit === '' ? null : el('span.faint', o.unit || '%')));
    };
    const pct = k => [() => Math.round(s[k] * 100), v => { s[k] = Math.min(1, Math.max(0, +v / 100)); }];
    const w = k => [() => s.weights[k], v => { s.weights[k] = Math.min(1, Math.max(0, +v)); }];
    const rwBox = el('div');
    const RW = { 'Arterial (highway)': 1.5, Arterial: 1.5, 'Sub-arterial': 1.25, Collector: 1, Local: 0.75 };
    const renderRw = () => {
      clear(rwBox);
      const cb = el('input', { type: 'checkbox', checked: !!s.roadWeights, onchange: e => { s.roadWeights = e.target.checked ? Object.assign({}, RW) : null; renderRw(); } });
      rwBox.append(el('label.lv-check', cb, el('span', 'Weight the ward index by road class (busier roads count more)')), A.explain.icon('param.roadWeights'));
      if (s.roadWeights) rwBox.append(el('div.lv-rw', A.filter.CLASSES.map(c => el('label', el('span', c), el('input.input', { type: 'number', min: 0, max: 5, step: 0.05, value: s.roadWeights[c] ?? 1, style: { width: '70px' }, oninput: e => { s.roadWeights[c] = Math.max(0, +e.target.value || 0); } })))));
    };
    renderRw();
    const body = el('div.lv-settings',
      el('div.sect-h', 'Links'),
      field('Valid link observation', 'Share of the link length (inside the study area) that must have traffic colour in a snapshot.', ...pct('linkMinCoverage'), { info: 'param.linkMinCoverage' }),
      field('Congested link observation', 'Share of the observed length that must be slow or worse.', ...pct('linkCongShare'), { info: 'param.linkCongShare' }),
      field('Minimum observations to rank', 'Links with fewer valid observations are listed but not ranked.', () => s.minValidObs, v => { s.minValidObs = Math.max(1, Math.round(+v || 1)); }, { min: 1, max: 1000, unit: 'snapshots', info: 'param.minValidObs' }),
      el('div.sect-h', 'Wards'),
      field('Valid ward snapshot', 'Share of the ward\'s analysed road length that must have traffic colour; other ward snapshots are left out (never counted as free flow).', ...pct('wardMinCoverage'), { info: 'param.wardMinCoverage' }),
      field('Congestion frequency threshold', 'A valid ward snapshot counts as congested when at least this share of the observed length is slow or worse.', ...pct('wardCongShare'), { info: 'param.wardCongShare' }),
      el('div.sect-h', 'Ward congestion index (WCI) weights', A.explain.icon('param.wciWeights')),
      el('div.faint', { style: { margin: '-4px 0 8px' } }, 'WCI = 100 × Σ weight × length / Σ length over the observed road length of valid ward snapshots (free flow weighs 0).'),
      field('Slow', '', ...w(2), { min: 0, max: 1, step: 0.05, unit: '' }), field('Heavy', '', ...w(3), { min: 0, max: 1, step: 0.05, unit: '' }), field('Severe / stopped', '', ...w(4), { min: 0, max: 1, step: 0.05, unit: '' }),
      rwBox,
      el('div.faint', { style: { marginTop: '10px' } }, `Defaults: valid link ${Math.round(D.linkMinCoverage * 100)}%, congested link ${Math.round(D.linkCongShare * 100)}%, valid ward snapshot ${Math.round(D.wardMinCoverage * 100)}%, frequency ${Math.round(D.wardCongShare * 100)}%, weights ${D.weights[2]} / ${D.weights[3]} / ${D.weights[4]}. Changes are recorded in the project log.`));
    const m = A.modal({
      title: 'Analysis settings', sub: 'Ward and link metrics of this project', body, cls: 'lv-setm',
      footer: [
        el('button.btn', { onclick: async () => { await argus.links.settings(S.project.id, 'defaults'); m.close(); changed(); toast('Analysis settings reset to the defaults'); } }, 'Reset to defaults'),
        el('div.spacer'),
        el('button.btn', { onclick: () => m.close() }, 'Cancel'),
        el('button.btn.primary', { onclick: async e => { await A.busy(e.currentTarget, () => argus.links.settings(S.project.id, s)); m.close(); changed(); toast('Analysis settings saved'); } }, 'Save'),
      ],
    });
  }

  // ---------------- exports ----------------
  // kind: wards-csv, links-xlsx, … (modules/links/main.js); o: { metric } for the coloured KML.
  const runExport = (anchor, kind, o) => A.busy(anchor, async () => { const r = await argus.links.export(S.project.id, kind, apiQ(), o); if (r) toast(`Saved ${r.target}`); });

  // The message shown instead of figures: no road network, no snapshots; null when there are figures.
  function common(d) {
    if (!d) return null;
    if (d.none) return A.needRoads('Ward and link analysis needs the OpenStreetMap road network.');
    if (!d.totals.snapshots) return emptyMsg('No snapshots in this selection', (S.frames || []).length ? 'Widen the days, time window or weekdays above.' : 'Start a capture on the Capture screen; ward and link metrics appear after the first snapshots.', [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')]);
    return null;
  }
  A.linkData = { st, K, getData, getGeom, invalidate, renderPrep, startPrep, maybeAutoPrep, showArea, showLoading, openSettings, common, runExport };
})();
