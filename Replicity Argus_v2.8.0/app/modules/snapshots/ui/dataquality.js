'use strict';
/* Data screen: how complete the data behind the results is (snapshots per hour, missing tiles, roads without colour). */
(function () {
  const { el, $, clear, icon, fmt } = A;
  const IN = window.ArgusInterpret;

  const DQ = { key: null, seq: 0 };
  function initDataQuality() {
    const again = () => { DQ.key = null; if (A.S.view === 'dataquality') loadDQ(); };
    A.bus.on('view', v => { if (v === 'dataquality') loadDQ(); });
    for (const e of ['project', 'frames', 'contextReady', 'wards', 'studyArea']) A.bus.on(e, again);
    argus.on.linksPrepare(u => { if (A.S.project && u.projectId === A.S.project.id && u.state !== 'running') again(); });
  }
  A.initDataQuality = initDataQuality;

  // d: what the Data screen shows, for the present values and the calculation of the explanation.
  function dqTile(d, cls, label, metricId, value, sub) {
    return el('div.dq-tile' + (cls ? '.' + cls : ''),
      el('div.l', el('span', label), metricId ? A.explain.icon(metricId, () => d) : null),
      el('div.v', value),
      sub ? el('div.s', sub) : null);
  }

  async function loadDQ() {
    const root = $('#view-dataquality');
    const S = A.S;
    if (!S.project) { clear(root); root.append(el('div.doc-page', el('div.doc-empty', 'Open a project to see the quality of its data.'))); return; }
    const q = A.filter.apiQ();
    const key = S.project.id + '|' + JSON.stringify(q);
    if (DQ.key === key) return;
    DQ.key = key;
    const my = ++DQ.seq;
    if (!root.firstChild) root.append(el('div.doc-page', el('div.doc-empty', 'Reading the snapshots…')));
    let d;
    try { d = await argus.dash.data(S.project.id, q); }
    catch (e) { if (my === DQ.seq) { DQ.key = null; clear(root); root.append(el('div.doc-page', el('div.doc-empty', 'Could not load data quality: ' + e.message))); } return; }
    if (my !== DQ.seq) return; // a newer load started
    renderDQ(root, d);
  }

  // Snapshots per hour and day: where the record has gaps. Shading compares a cell with the captures one full hour holds.
  function coverageGrid(d) {
    const iv = d.quality && d.quality.intervalMin;
    const perHour = iv ? 60 / iv : null;
    const days = [...new Set(d.frames.map(f => f.date))].sort();
    const n = new Map();
    let lo = 23, hi = 0;
    for (const f of d.frames) { const h = +f.hhmm.slice(0, 2), k = f.date + h; n.set(k, (n.get(k) || 0) + 1); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    const top = perHour || Math.max(...n.values());
    const shade = v => { const t = Math.min(1, v / top); return t >= 0.999 ? ['#1B3450', '#fff'] : t >= 0.5 ? ['#7FA3C7', '#0B1B2B'] : ['#CFDDEA', '#0B1B2B']; };
    const hours = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
    const t = el('table.cov', el('thead', el('tr', el('th', ''), hours.map(h => el('th', String(h).padStart(2, '0'))))),
      el('tbody', days.map(day => el('tr', el('th', `${fmt.dow(day)} ${fmt.dmy(day)}`), hours.map(h => {
        const v = n.get(day + h) || 0, at = `${fmt.dmy(day)}, ${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`;
        if (!v) return el('td.none', { title: `${at}: no snapshot` }, '');
        const [bg, ink] = shade(v);
        return el('td', { title: `${at}: ${v} snapshot${v === 1 ? '' : 's'}${perHour >= 1 ? ` of up to ${Math.round(perHour)}` : ''}`, style: { background: bg, color: ink } }, String(v));
      })))));
    const key = (c, text) => el('span', el('i' + (c ? '' : '.none'), c ? { style: { background: c } } : {}), text);
    return el('div.doc-sec', el('h2', 'Snapshots by day and hour', A.explain.icon('col.snapshots', () => d)),
      el('p', 'The number of snapshots taken in each hour. A striped cell has no snapshot: nothing is known about traffic then, and it is not read as clear.'),
      el('div.cov-wrap', t), el('div.cov-leg', key('#1B3450', perHour ? 'Every capture of the hour' : 'Most snapshots'), key('#7FA3C7', 'Half or more'), key('#CFDDEA', 'Less than half'), key(null, 'None')));
  }

  function renderDQ(root, d) {
    clear(root);
    const q = d.quality || {};
    const page = el('div.doc-page');
    page.append(el('div.doc-head',
      el('div', el('h1.doc-h1', 'Data quality & coverage'),
        el('p.doc-lead', `How complete the data behind your results is. Selection: ${A.filter.describeQ()}.`)),
      el('div.doc-actions', el('button.btn', { title: 'The days and times are chosen in the filter bar of the Dashboard', onclick: () => A.setView('dashboard') }, icon('sliders', 's16'), 'Change the selection'))));

    if (!d.frames.length) {
      if (!(A.S.frames || []).length) page.append(A.readiness(el('div.ready-mid')));
      else page.append(el('div.doc-empty', 'No snapshots in this selection. Change the days or the time window on the Dashboard.'));
      clear(root); root.append(page); return;
    }

    // Tiles.
    const tiles = el('div.dq-tiles');
    const coveredVals = d.frames.map(f => f.coveredKm).filter(v => v != null && Number.isFinite(v));
    const meanCov = coveredVals.length ? coveredVals.reduce((a, b) => a + b, 0) / coveredVals.length : null;
    const comp = q.completeness, done = (d.daily || []).reduce((a, x) => ({ planned: a.planned + (x.planned || 0), onPlan: a.onPlan + (x.onPlan || 0) }), { planned: 0, onPlan: 0 });
    tiles.append(dqTile(d, '', 'Snapshots analysed', 'col.snapshots', String(d.frames.length - (q.noData || 0)), `${q.days || '–'} day${q.days === 1 ? '' : 's'} · every ${q.intervalMin || '–'} min`));
    // No colour for completeness: Argus has no sourced threshold for how much is enough.
    tiles.append(dqTile(d, '', 'Collection completeness', 'dq.completeness', comp == null ? '–' : fmt.pct(comp), comp == null ? 'no snapshot was planned in this selection' : `${done.onPlan.toLocaleString('en-IN')} of ${done.planned.toLocaleString('en-IN')} planned snapshots, on days with snapshots`));
    if (!d.links) tiles.append(dqTile(d, 'warn', 'Road network', null, 'Not downloaded', 'needed for road lengths, wards and links'));
    if (d.links) {
      const t = d.links.totals;
      if (t.linkAreaKm > 0) {
        tiles.append(dqTile(d, '', 'Road matching coverage', 'dq.matchCoverage', fmt.pct(t.linkSeenKm / t.linkAreaKm), `${fmt.km(t.linkSeenKm)} of ${fmt.km(t.linkAreaKm)} km of mapped road showed a colour at least once`));
        tiles.append(dqTile(d, '', 'Unobserved road length', 'dq.unobservedKm', fmt.km(Math.max(0, t.linkAreaKm - t.linkSeenKm)) + ' km', 'never showed a colour: no data, not clear road'));
      }
      tiles.append(dqTile(d, '', 'Observed road length', 'coveredKm', meanCov != null ? fmt.km(meanCov) + ' km' : '–', 'mean length showing a colour, per snapshot'));
    }
    const unmatched = q.missingObs == null ? null : q.missingObs + (q.staleObs || 0);
    if (unmatched != null) tiles.append(dqTile(d, unmatched > 0 ? 'warn' : 'ok', 'Snapshots without road data', 'dq.obsMissing', String(unmatched), unmatched > 0 ? (q.staleObs ? 'not matched to the present road network yet' : 'not matched to the network yet') : 'all matched'));
    tiles.append(dqTile(d, q.framesWithMissingTiles > 0 ? 'warn' : 'ok', 'Snapshots with missing tiles', 'col.missingTiles', String(q.framesWithMissingTiles || 0), `${(q.missingTiles || 0).toLocaleString('en-IN')} tile${q.missingTiles === 1 ? '' : 's'} missing in total`));
    const blankN = d.frames.filter(f => f.trafficPx === 0).length;
    if (blankN) tiles.append(dqTile(d, 'warn', 'Snapshots without traffic colour', 'dq.noData', String(blankN), 'missing data: left out of every figure'));
    if (q.simulated) tiles.append(dqTile(d, 'bad', 'Simulated snapshots', null, String(q.simulated), 'from the development simulator, not real traffic'));
    page.append(tiles);
    page.append(coverageGrid(d));

    // Plain-language reading of the data quality: the limitation findings from the interpreter.
    const lims = IN.summary(d).filter(x => x.kind === 'limitation');
    const uyr = el('div.uyr');
    uyr.append(el('div.uyr-h', icon('shield', 's16'), 'What this means for your results'));
    const list = el('div.uyr-list');
    list.append(el('div.uyr-item', el('span.dot'), el('div', 'The more complete the record, and the more road that showed a colour, the more of the city and of the period your results describe.')));
    for (const x of lims) list.append(el('div.uyr-item.limitation', el('span.dot'), el('div', x.text, x.evidence ? el('span.ev', '  ' + x.evidence) : null)));
    uyr.append(list);
    page.append(uyr);

    page.append(el('div.doc-note', 'Argus never fills missing data with free flow. A road with no traffic colour is left out of the figures, not counted as clear. The ⓘ on each tile explains how it is worked out.'));
    clear(root); root.append(page);
  }
})();
