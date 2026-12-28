'use strict';
/* Validation screen (key 9). Three questions, never mixed in one figure:
   - Capture quality: are the snapshots complete and correctly placed? (automatic checks, Snapshots screen)
   - Source consistency: does Argus read its own source correctly? (a reviewer compares Argus's result with the
     authorised original on a stratified sample of road stretches; same-provider references; manual Google Maps checks
     on Google-captured projects)
   - Independent accuracy: does Argus agree with independent, authorised reference data?
   The review queue shows the original and processed snapshot side by side with the road stretch, the reference value
   and the reason for any failed or unverifiable comparison; reviewers record their reading, corrections and notes
   (append-only history). Data: modules/validation/main.js, engine modules/validation/lib/validation.js. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const VA = { data: null, tab: 'overview', sel: null, seq: 0, f: { src: 'all', status: 'all', from: '', to: '', tFrom: '', tTo: '', ward: '', link: '', snap: '' }, limit: 300, block: null, imgSeq: 0 };
  A.validation = VA;
  VA.importDialog = f => importDialog(f);

  const CLASSES = ['No colour', 'Free', 'Slow', 'Heavy', 'Severe'];
  const CLS_CSS = ['none', 'free', 'slow', 'heavy', 'severe'];
  const STATUS = { pending: 'Pending', matched: 'Matched', mismatch: 'Mismatch', invalid: 'Invalid', not_verifiable: 'Not Verifiable' };
  const ISSUES = { false_detection: 'False detection', missing_segment: 'Missing segment', wrong_road: 'Wrong road', wrong_carriageway: 'Wrong carriageway', misaligned: 'Misaligned' };
  const KINDS = { field: 'Field survey', feed: 'Licensed traffic feed', probe: 'Measured speeds / travel times', other: 'Other authorised data' };
  const VALUE_KINDS = { class: 'Congestion class (labels)', speed_ratio: 'Speed ratio (speed ÷ free-flow)', speed: 'Speed', travel_time: 'Travel time' };
  const OUTCOME = { pass: ['Meets the criterion', 'ok'], fail: ['Below the criterion', 'bad'], insufficient: ['Insufficient sample', 'warn'], none: ['Not assessed', 'na'] };
  const pct = v => (v == null ? '–' : `${Math.round(v * 1000) / 10}%`);
  const keyText = k => (k ? `${fmt.dmy(k.slice(0, 10))} ${fmt.hhmm(k.slice(11))}` : '–');
  const dtText = m => (m == null ? '–' : `${m > 0 ? '+' : m < 0 ? '−' : ''}${Math.abs(m) >= 10 ? Math.round(Math.abs(m)) : Math.abs(m)} min`);
  const clsChip = c => (c == null ? el('span.va-cls.na', '–') : el('span.va-cls.' + CLS_CSS[c], CLASSES[c]));
  const badge = v => { const o = OUTCOME[v.outcome] || OUTCOME.none; return el('span.va-badge.' + o[1], o[0]); };
  const stDot = s => el('span.va-dot.' + s, { title: STATUS[s] });
  const gmText = g => [`${g.checks} manual check${g.checks === 1 ? '' : 's'}`, g.traffic.n ? `traffic ${pct(g.traffic.agreement)} agreement on ${g.traffic.n}` : 'no traffic comparison (snapshots too old when checked)', g.geometry.n ? `road placement correct ${g.geometry.correct} of ${g.geometry.n}` : null].filter(Boolean).join(' · ');
  const add = (n, ...kids) => n.append(...kids.filter(k => k != null && k !== false)); // Element.append writes "null"
  const svgEl = (tag, attrs) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

  A.initValidation = function () {
    const v = $('#view-validation');
    v.append(el('div.vhead', el('h1', 'Validation'), el('span#vaSub.sub', ''), el('div.spacer'),
      el('button.btn', { title: 'Import independently collected, authorised reference data (CSV or GeoJSON)', onclick: () => importDialog() }, icon('upload', 's16'), 'Import reference data'),
      el('button#vaSampleBtn.btn', { title: 'Draw a new stratified sample of road stretches to review against the original snapshots', onclick: e => newSample(e.currentTarget) }, icon('refresh', 's16'), 'New review sample'),
      el('button.btn', { title: 'Export the validation summary and discrepancy report', onclick: e => exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn.ghost.icon', { title: 'Validation settings (time difference, tolerances, acceptance criteria)', onclick: () => settingsDialog() }, icon('sliders')),
      el('button.btn.ghost.icon', { title: 'Run the comparisons again', onclick: () => VA.load() }, icon('refresh'))));
    v.append(el('div#vaTabs.va-tabs'), el('div#vaBody.va-body'));
    A.bus.on('view', vw => { if (vw === 'validation') VA.load(); });
    A.bus.on('project', () => { VA.data = null; VA.sel = null; VA.block = null; VA.f = { src: 'all', status: 'all', from: '', to: '', tFrom: '', tTo: '', ward: '', link: '', snap: '' }; if (S.view === 'validation') VA.load(); });
    A.bus.on('frames', () => { if (S.view === 'validation' && !document.querySelector('.overlay')) VA.load(true); });
    document.addEventListener('keydown', onKey);
  };
  // From other screens: open the review queue filtered to a snapshot, a link or a ward.
  A.openValidation = function (o = {}) {
    VA.f = { src: 'all', status: 'all', from: '', to: '', tFrom: '', tTo: '', ward: o.ward || '', link: o.link || '', snap: o.snapshot || '' };
    VA.tab = 'review'; VA.sel = null;
    if (S.view === 'validation') VA.load(); else A.setView('validation');
  };

  VA.load = async function (quiet) {
    if (!S.project) return;
    const seq = ++VA.seq;
    const body = $('#vaBody');
    if (!VA.data && !quiet) { clear(body); body.append(el('div.va-wait', el('span.spin'), 'Running the comparisons…')); }
    else body.classList.add('lv-loading');
    let d;
    try { d = await argus.validation.run(S.project.id); } catch (e) { if (seq === VA.seq) { clear(body); body.append(A.kit.emptyMsg('Validation could not run', e.message)); } return; } finally { if (seq === VA.seq) body.classList.remove('lv-loading'); }
    if (seq !== VA.seq) return;
    VA.data = d;
    if (VA.sel && !d.items.some(x => x.id === VA.sel)) VA.sel = null;
    render();
  };

  function render() {
    const d = VA.data;
    const o = d.overview;
    $('#vaSub').textContent = `${o.provider.label}${o.provider.simulated && !/simulated/i.test(o.provider.label) ? ' (simulated)' : ''} · checked ${fmt.hm24(o.at)}`;
    const tabs = $('#vaTabs');
    clear(tabs);
    const seg = el('div.seg', ...[['overview', 'Overview'], ['review', `Review queue ${fmt.n(d.items.length)}`], ['refs', `Reference data ${fmt.n(d.refs.length)}`]].map(([k, l]) => el('button' + (VA.tab === k ? '.on' : ''), { onclick: () => { VA.tab = k; render(); } }, l)));
    add(tabs, seg, el('div.spacer'), o.notes.length ? el('span.va-note', icon('warn', 's14'), o.notes.join(' ')) : null);
    const body = $('#vaBody');
    clear(body);
    body.classList.toggle('rev', VA.tab === 'review');
    if (VA.tab === 'overview') overview(body, d);
    else if (VA.tab === 'review') review(body, d);
    else refsTab(body, d);
  }

  // ---------------- overview ----------------
  function overview(body, d) {
    const o = d.overview;
    const c = o.capture, s = o.consistency.sample, ind = o.independent;
    const card = (cls, ic, title, sub, ...kids) => el('section.va-card.' + cls, el('div.va-ch', el('span.va-ci', icon(ic, 's18')), el('div', el('h3', title), el('div.faint', sub))), ...kids);
    const kv = (k, v, ic) => el('div.va-kv', el('span', k, ic || null), el('b', v));
    const vi = (id, m, more) => A.explain.icon(id, () => Object.assign({ fig: 'validation', m, st: o.settings }, more));
    // 1. Capture quality
    const usable = c.total - c.problem, qi = () => A.explain.icon('dq.status', () => ({ fig: 'quality', c }));
    const cap = card('cap', 'image', 'Capture quality', 'Is each snapshot complete and correctly placed?',
      el('div.va-big', el('b', `${fmt.n(c.ok)}`), el('span', ` of ${fmt.n(c.total)} snapshots without issues`), qi()),
      el('div.va-row', kv('Warnings', fmt.n(c.warning), qi()), kv('Problems', fmt.n(c.problem), qi()), kv('Marked invalid', fmt.n(c.excluded))),
      el('p.faint.va-p', `These checks say whether a snapshot is usable (${fmt.n(usable)} usable), not whether its traffic is right.`),
      el('div.va-acts', el('button.btn.sm', { onclick: () => A.setView('gallery') }, icon('image', 's14'), 'Open Snapshots')));
    // 2. Source consistency
    const sm = s.metrics;
    const cons = card('cons', 'columns', 'Source consistency', 'Does Argus read its own source correctly?',
      el('div.va-sub', el('b', 'Image review'), s.meta ? el('span.ex-labeled', badge(sm.verdict), vi('val.verdict', sm)) : el('span.va-badge.na', 'No sample yet')),
      s.meta ? el('div', el('div.va-big', el('b', pct(sm.agreement)), el('span', ` class agreement on ${fmt.n(sm.n)} reviewed stretches`), vi('val.agreement', sm)),
        el('div.va-row', kv('Sampled', fmt.n(s.meta.items), A.explain.icon('param.valSample')), kv('Pending', fmt.n(s.pending)), kv('Road / carriageway errors', s.assign.n ? `${s.assign.wrong} of ${s.assign.n}` : '–', vi('val.assign', sm, { a: s.assign, issues: s.issues }))),
        Object.keys(s.issues).length ? el('div.faint.va-p', 'Issues: ' + Object.entries(s.issues).map(([k, n]) => `${ISSUES[k] || k} ${n}`).join(', ')) : null,
        el('p.faint.va-p', sm.verdict.text + '.'))
        : el('p.faint.va-p', 'Draw a review sample: road stretches across road classes, peak and off-peak, and the class Argus found, to compare with the original snapshots.'),
      ...o.consistency.refs.map(r => el('div.va-sub', el('b', r.meta.label), el('span.ex-labeled', badge(r.metrics.verdict), vi('val.verdict', r.metrics)), el('span.faint', `${pct(r.metrics.agreement)} on ${r.metrics.n}`, vi('val.agreement', r.metrics), ' · Source Consistency Check'))),
      o.consistency.google ? el('div.va-sub', el('b', 'Google Maps (manual)'), el('span.faint', gmText(o.consistency.google))) : null,
      el('p.faint.va-p', 'Agreement here shows that Argus reads its source faithfully. It does not show that the source is right.'),
      el('div.va-acts', s.meta ? el('button.btn.sm', { onclick: () => { VA.f.src = 'sample'; VA.f.status = s.pending ? 'pending' : 'all'; VA.tab = 'review'; render(); } }, icon('check', 's14'), s.pending ? `Review ${s.pending} pending` : 'Open the sample') : null,
        el('button.btn.sm', { onclick: e => newSample(e.currentTarget) }, icon('refresh', 's14'), s.meta ? 'New sample' : 'Draw a sample')));
    // 3. Independent accuracy
    const indep = card('ind', 'shield', 'Independent accuracy', 'Does Argus agree with independent, authorised data?',
      ind.refs.length ? null : el('div.va-none', el('b', 'No independent reference data: accuracy not assessed.'), el('div.faint', 'Import field surveys, licensed traffic feeds or measured speeds / travel times with their licence. Nothing is filled in without them.')),
      ...ind.refs.map(r => el('div.va-sub', el('b', r.meta.label), el('span.ex-labeled', badge(r.metrics.verdict), vi('val.verdict', r.metrics)), r.metrics.n ? el('span.faint', `${pct(r.metrics.agreement)} on ${r.metrics.n}`, vi('val.agreement', r.metrics), ` · kappa ${r.metrics.kappa == null ? '–' : r.metrics.kappa}`, vi('val.kappa', r.metrics)) : el('span.faint', `${r.metrics.total} records, none comparable`))),
      ind.combined && ind.refs.length > 1 ? el('div.va-sub', el('b', 'All references'), el('span.ex-labeled', badge(ind.combined.verdict), vi('val.verdict', ind.combined)), el('span.faint', `${pct(ind.combined.agreement)} on ${ind.combined.n}`, vi('val.agreement', ind.combined))) : null,
      ind.google ? el('div.va-sub', el('b', 'Google Maps (manual, another provider’s estimate)'), el('span.faint', gmText(ind.google))) : null,
      el('div.va-acts', el('button.btn.sm' + (ind.refs.length ? '' : '.primary'), { onclick: () => importDialog() }, icon('upload', 's14'), 'Import reference data')));
    body.append(el('div.va-cards', cap, cons, indep));
    // Metric detail
    const blocks = [];
    if (s.meta) blocks.push({ id: 'sample', label: 'Image review (reviewer vs Argus)', m: sm, cat: 'Source consistency' });
    for (const r of o.consistency.refs) blocks.push({ id: r.meta.id, label: `${r.meta.label} (same source)`, m: r.metrics, cat: 'Source consistency' });
    for (const r of ind.refs) blocks.push({ id: r.meta.id, label: r.meta.label, m: r.metrics, cat: 'Independent accuracy' });
    if (ind.combined && ind.refs.length > 1) blocks.push({ id: 'combined', label: 'All independent references', m: ind.combined, cat: 'Independent accuracy' });
    if (!blocks.length) { body.append(el('div.va-sec', el('p.faint', 'Metrics appear here once a sample is reviewed or reference data is imported.'))); return; }
    if (!VA.block || !blocks.some(b => b.id === VA.block)) VA.block = blocks[0].id;
    const b = blocks.find(x => x.id === VA.block);
    const sel = el('select', { onchange: e => { VA.block = e.target.value; render(); } }, ...blocks.map(x => el('option', { value: x.id, selected: x.id === VA.block }, `${x.cat}: ${x.label}`)));
    body.append(el('div.va-sec', el('div.va-sech', el('h3', 'Metrics'), sel, el('span.ex-labeled', badge(b.m.verdict), vi('val.verdict', b.m))), metricDetail(b.m, b.id === 'sample', o.settings)));
  }
  const more = (n, what) => (n > 0 ? el('div.faint', `and ${n} more ${what}${n === 1 ? '' : 's'}, see the Excel export`) : null);
  function metricDetail(m, isSample, st) {
    const box = el('div.va-met'), I = id => A.explain.icon(id, () => ({ fig: 'validation', m, st }));
    const rowLab = isSample ? 'Reviewer' : 'Reference';
    const tbl = el('table.va-cm', el('thead', el('tr', el('th', `${rowLab} ↓ · Argus →`), ...m.labels.map(l => el('th', l)), el('th', 'Recall', I('val.f1')), el('th', 'n'))),
      el('tbody', ...m.confusion.map((r, i) => el('tr', el('th', m.labels[i]), ...r.map((v, j) => el('td' + (i === j ? '.d' : v ? '.x' : ''), String(v))), el('td', m.perClass[i].recall == null ? '–' : m.perClass[i].recall.toFixed(2)), el('td', String(m.perClass[i].support)))),
        el('tr.va-pr', el('th', 'Precision', I('val.f1')), ...m.perClass.map(c => el('td', c.precision == null ? '–' : c.precision.toFixed(2))), el('td'), el('td')),
        el('tr.va-pr', el('th', 'F1', I('val.f1')), ...m.perClass.map(c => el('td', c.f1 == null ? '–' : c.f1.toFixed(2))), el('td'), el('td'))));
    const facts = [
      ['Comparisons', `${fmt.n(m.n)} of ${fmt.n(m.total)} items`], ['Class agreement', pct(m.agreement), I('val.agreement')], ['Cohen’s kappa', m.kappa == null ? '–' : m.kappa.toFixed(2), I('val.kappa')], ['Macro F1', m.macroF1 == null ? '–' : m.macroF1.toFixed(2), I('val.f1')],
      m.congested ? ['Congested vs free', `precision ${m.congested.precision == null ? '–' : m.congested.precision}, recall ${m.congested.recall == null ? '–' : m.congested.recall}, F1 ${m.congested.f1 == null ? '–' : m.congested.f1}`, I('val.f1')] : null,
      ['Links compared', fmt.n(m.links)], ['Unmatched (no road)', fmt.n(m.unmatched)], ['Direction unresolved', `${fmt.n(m.dirUnresolved)} (two-way roads carry one colour)`, A.explain.icon('link.dir')],
      m.spatial ? ['Distance to the road', `median ${m.spatial.median} m · 95% ${m.spatial.p95} m · max ${m.spatial.max} m`, A.explain.icon('param.valPointTol')] : null,
      m.dt ? ['Time difference', `median ${m.dt.median} min · max ${m.dt.max} min`, A.explain.icon('param.valDt')] : null,
      ['Speed / travel-time error', 'not computed: map colours are classes, not speeds', A.explain.icon('link.speed')],
    ].filter(Boolean);
    box.append(el('div.va-met-a', m.n ? tbl : el('p.faint', 'No comparable items yet.'), el('div.va-status', ...Object.entries(m.byStatus).filter(([, n]) => n).map(([k, n]) => el('span.va-st', stDot(k), `${STATUS[k]} ${fmt.n(n)}`)))),
      el('div.va-met-b', el('table.va-facts', el('tbody', ...facts.map(([k, v, ic]) => el('tr', el('th', k, ic || null), el('td', v))))),
        m.reasons.length ? el('div.va-reasons', el('h4', 'Why not compared'), el('ul', ...m.reasons.slice(0, 6).map(r => el('li', `${r.reason} `, el('b', String(r.count))))), more(m.reasons.length - 6, 'reason')) : null));
    const dims = { ward: 'Ward', functional: 'Road class', dir: 'Direction', period: 'Period', level: isSample ? 'Reviewer class' : 'Reference class', spacing: 'Road spacing' };
    const strata = el('div.va-strata', ...Object.entries(dims).map(([k, lab]) => {
      const g = m.strata[k] || [];
      return el('div.va-stratum', el('h4', lab), g.length ? el('table', el('tbody', ...g.slice(0, 12).map(x => el('tr' + (x.thin ? '.thin' : ''), el('td', x.key), el('td', String(x.n)), el('td', pct(x.agreement)), el('td', x.thin ? 'thin' : ''))))) : el('div.faint', '–'), more(g.length - 12, 'group'));
    }));
    box.append(el('div.va-sth', el('h4', 'Class agreement by group', I('val.agreement')), el('span.faint', `“thin”: fewer than ${st.minPerStratum} comparisons`, A.explain.icon('param.valThin'))), strata);
    return box;
  }

  // ---------------- review queue ----------------
  function filtered(d) {
    const f = VA.f;
    const t0 = f.tFrom.replace(':', ''), t1 = f.tTo.replace(':', '');
    const lk = f.link.trim().toLowerCase();
    return d.items.filter(x => (f.src === 'all' || (f.src === 'sample' ? x.kind === 'sample' : x.src === f.src))
      && (f.status === 'all' || x.status === f.status)
      && (!f.snap || x.key === f.snap)
      && (!f.from || (x.key && x.key.slice(0, 10) >= f.from)) && (!f.to || (x.key && x.key.slice(0, 10) <= f.to))
      && (!t0 || (x.key && x.key.slice(11) >= t0)) && (!t1 || (x.key && x.key.slice(11) <= t1))
      && (!f.ward || x.ward === f.ward)
      && (!lk || (x.linkId || '').toLowerCase() === lk || (x.linkName || '').toLowerCase().includes(lk)));
  }
  function review(body, d) {
    const f = VA.f;
    const wards = [...new Set(d.items.map(x => x.ward).filter(Boolean).concat(f.ward ? [f.ward] : []))].sort();
    const srcOpts = [['all', 'All sources'], ['sample', 'Image review sample'], ...d.refs.map(r => [r.id, `${r.label}${r.sameSource ? ' (same source)' : ''}`])];
    const counts = {}; for (const x of d.items) counts[x.status] = (counts[x.status] || 0) + 1;
    const upd = () => { VA.limit = 300; render(); };
    const bar = el('div.va-bar',
      el('select', { title: 'Source', onchange: e => { f.src = e.target.value; upd(); } }, ...srcOpts.map(([k, l]) => el('option', { value: k, selected: f.src === k }, l))),
      el('select', { title: 'Review status', onchange: e => { f.status = e.target.value; upd(); } }, el('option', { value: 'all' }, 'Every status'), ...Object.entries(STATUS).map(([k, l]) => el('option', { value: k, selected: f.status === k }, `${l} (${counts[k] || 0})`))),
      el('div.gl-f', el('span.lab', 'Days'), el('input', { type: 'date', value: f.from, onchange: e => { f.from = e.target.value; upd(); } }), '–', el('input', { type: 'date', value: f.to, onchange: e => { f.to = e.target.value; upd(); } })),
      el('div.gl-f', el('span.lab', 'Time'), el('input', { type: 'time', value: f.tFrom, onchange: e => { f.tFrom = e.target.value; upd(); } }), '–', el('input', { type: 'time', value: f.tTo, onchange: e => { f.tTo = e.target.value; upd(); } })),
      wards.length ? el('select', { title: 'Ward', onchange: e => { f.ward = e.target.value; upd(); } }, el('option', { value: '' }, 'Every ward'), ...wards.map(w => el('option', { value: w, selected: f.ward === w }, w))) : null,
      el('input.va-link', { type: 'search', placeholder: 'Link ID or road', value: f.link, onchange: e => { f.link = e.target.value; upd(); } }),
      f.snap ? el('button.va-chip', { title: 'Show every snapshot', onclick: () => { f.snap = ''; upd(); } }, `Snapshot ${keyText(f.snap)}`, icon('close', 's14')) : null);
    const list = filtered(d);
    const lst = el('div.va-list', { tabindex: '0' });
    if (!d.items.length) lst.append(A.kit.emptyMsg('Nothing to review yet', 'Draw a review sample or import reference data.', [el('button.btn.primary', { onclick: e => newSample(e.currentTarget) }, 'Draw a review sample'), el('button.btn', { onclick: () => importDialog() }, 'Import reference data')]));
    else if (!list.length) lst.append(A.kit.emptyMsg('No items match these filters', 'Change the source, status, days, time, ward or link.'));
    for (const x of list.slice(0, VA.limit)) {
      lst.append(el('button.va-item' + (x.id === VA.sel ? '.on' : ''), { 'data-id': x.id, onclick: () => { VA.sel = x.id; render(); } },
        stDot(x.status),
        el('div.va-it-m', el('div', el('b', x.linkName || x.linkId || (x.lat != null ? `${x.lat.toFixed(4)}, ${x.lon.toFixed(4)}` : '–')), el('span.faint', ` ${x.kind === 'sample' ? 'review' : x.srcLabel}`)),
          el('div.faint', `${x.key ? keyText(x.key) : 'no snapshot'}${x.dtMin != null && x.kind === 'ref' ? ` · Δt ${dtText(x.dtMin)}` : ''} · ${STATUS[x.status]}${x.reason ? ': ' + x.reason : ''}`)),
        el('div.va-it-c', x.kind === 'sample' ? (x.seen != null ? clsChip(x.seen) : null) : clsChip(x.refCls), clsChip(x.argusCls))));
    }
    if (list.length > VA.limit) lst.append(el('button.btn.sm.va-more', { onclick: () => { VA.limit += 300; render(); } }, `Show more (${fmt.n(list.length - VA.limit)} left)`));
    const det = el('div.va-det');
    const cur = VA.sel ? d.items.find(x => x.id === VA.sel) : list[0];
    if (cur) { VA.sel = cur.id; detail(det, cur, d); } else det.append(el('div.faint.va-p', 'Select an item.'));
    body.append(bar, el('div.va-q', el('div.va-qh.faint', `${fmt.n(list.length)} item${list.length === 1 ? '' : 's'} · left: reference or reviewer class, right: Argus`), lst), det);
    requestAnimationFrame(() => { const on = lst.querySelector('.va-item.on'); if (on) on.scrollIntoView({ block: 'nearest' }); });
  }
  function onKey(e) {
    if (S.view !== 'validation' || VA.tab !== 'review' || !VA.data || document.querySelector('.overlay') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const l = filtered(VA.data).slice(0, VA.limit);
    const i = l.findIndex(x => x.id === VA.sel);
    const j = Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    if (l[j]) { VA.sel = l[j].id; render(); }
  }

  function detail(det, x, d) {
    const st = d.overview.settings;
    det.append(el('div.va-dh', stDot(x.status), el('div', { style: { minWidth: 0 } }, el('h3', `${STATUS[x.status]}${x.reviewed ? ' (set by reviewer)' : ''}`), el('div.faint', x.reason || (x.status === 'matched' ? 'Argus and the reference agree.' : ''))), el('div.spacer'), el('span.faint.va-id', x.id)));
    // Images side by side
    const imgs = el('div.va-imgs');
    det.append(imgs);
    if (x.key && (x.geom || x.lat != null)) {
      const req = { key: x.key, geom: x.geom || null, point: x.lat != null ? [x.lat, x.lon] : null, outW: 520 };
      const pane = (mode, label) => {
        const holder = el('figure.va-fig', el('div.va-img.loading'), el('figcaption', label));
        imgs.append(holder);
        const seq = VA.imgSeq;
        argus.validation.crop(S.project.id, { ...req, mode }).then(r => {
          if (seq !== VA.imgSeq) return;
          const box = holder.querySelector('.va-img');
          box.classList.remove('loading');
          // The compared stretch as a translucent band (the colour underneath stays readable), its ends, and the
          // reference point as a ring.
          const svg = svgEl('svg', { viewBox: `0 0 ${r.w} ${r.h}`, class: 'va-ov' });
          if (r.line.length > 1) {
            svg.append(svgEl('polyline', { points: r.line.map(p => p.join(',')).join(' '), class: 'va-corr' }));
            for (const p of [r.line[0], r.line[r.line.length - 1]]) svg.append(svgEl('circle', { cx: p[0], cy: p[1], r: 6, class: 'va-end' }));
          }
          if (r.pt) svg.append(svgEl('circle', { cx: r.pt[0], cy: r.pt[1], r: 9, class: 'va-pt' }));
          box.append(el('img', { src: r.src, alt: label, width: r.w, height: r.h }), svg);
          box.style.aspectRatio = `${r.w} / ${r.h}`;
        }).catch(e => { const box = holder.querySelector('.va-img'); box.classList.remove('loading'); box.classList.add('err'); box.textContent = e.message; });
      };
      VA.imgSeq++;
      pane('traffic', 'Original snapshot (as captured)');
      pane('marked', 'Processed: congestion Argus detected');
    } else imgs.append(el('div.faint.va-p', x.key ? 'No road stretch to show: the item has no matched road.' : 'No snapshot was matched to this item.'));
    if (x.key) imgs.append(el('div.va-imgacts', el('button.btn.sm.ghost', { onclick: () => A.openSnapshot && A.openSnapshot(x.key) }, icon('expand', 's14'), 'Full snapshot'), el('span.faint', 'The shaded band marks the road stretch compared; its colour underneath is what Argus read.')));
    // Facts
    const facts = [
      ['Snapshot', x.key ? `${fmt.dow(x.key.slice(0, 10))} ${keyText(x.key)}${fmt.inZone(x.takenAt) ? ` (taken ${fmt.inZone(x.takenAt).hm})` : ''}` : 'none matched'],
      x.kind === 'ref' ? ['Reference', `${x.srcLabel}${x.sameSource ? ' · same source as the capture (Source Consistency Check)' : ' · independent'}`] : ['Sample', `${x.id.split('-')[0]} · stretch ${Math.round(x.s1 - x.s0)} m`],
      x.kind === 'ref' && x.ms ? ['Reference time', `${fmt.dmyhm(x.ms)} · Δt ${dtText(x.dtMin)} (snapshot ${x.dtMin > 0 ? 'after' : x.dtMin < 0 ? 'before' : 'at'} the observation; limit ±${st.maxDtMin} min)`, 'param.valDt'] : null,
      ['Road', x.linkId ? `${x.linkName || 'unnamed'} (${x.linkId}) · ${x.functional || '–'} · ${x.dir || '–'}${x.ward ? ' · ' + x.ward : ''}` : 'not matched'],
      x.dist != null ? ['Distance to the road', `${x.dist} m (${x.method === 'nearest' ? 'nearest link' : x.method === 'line' ? 'line overlap' : x.method === 'corrected' ? 'corrected by a reviewer' : 'by link ID'})`, 'param.valPointTol'] : null,
      x.nextRoad ? ['Road alongside', `${x.nextRoad.name || x.nextRoad.id}, ${x.nextRoad.m} m away. At zoom ${x.nextRoad.zoom} the two traffic lines share pixels, so the colour read here may be that road's.`] : null,
      x.kind === 'ref' ? ['Reference value', el('span', clsChip(x.refCls), ` ${x.raw || ''}`)] : ['Reviewer reading', x.seen != null ? clsChip(x.seen) : 'not reviewed'],
      ['Argus', el('span', clsChip(x.argusCls), x.obsShare != null ? ` observed ${pct(x.obsShare)} of the stretch` : ''), 'param.valMinObsShare'],
      x.dirUnresolved ? ['Direction', 'unresolved: a two-way road carries one colour for both directions'] : null,
      x.period ? ['Period', x.period] : null,
      x.note ? ['Note', x.note] : null,
    ].filter(Boolean);
    det.append(el('table.va-facts.va-dfacts', el('tbody', ...facts.map(([k, v, id]) => el('tr', el('th', k, id ? A.explain.icon(id) : null), el('td', v))))));
    add(det, x.kind === 'sample' ? sampleForm(x) : refForm(x, d), googleBox(x, d));
    const hist = el('div.va-hist');
    det.append(el('div.va-sec2', el('h4', 'History'), hist));
    argus.validation.history(S.project.id, x.id).then(a => {
      if (!a.length) { hist.append(el('div.faint', 'No reviews yet.')); return; }
      hist.append(el('ul', ...a.slice().reverse().map(e => el('li', el('b', `#${e.seq}`), ` ${fmt.dmyhm(e.at)} ${e.by || ''} · ${histText(e)}`))));
    }).catch(() => {});
  }
  function histText(e) {
    const p = [];
    if (e.action === 'reset') return 'reset to the automatic result';
    if (e.action === 'reprocess') p.push('snapshot reprocessed');
    if (e.status) p.push(`status ${STATUS[e.status]}`);
    if (e.seen != null) p.push(`reading ${CLASSES[e.seen]}`);
    if (e.refCls != null) p.push(`reference class corrected to ${CLASSES[e.refCls]}`);
    if (e.linkId) p.push(`link corrected to ${e.linkId}`);
    if (e.issues && e.issues.length) p.push(`issues: ${e.issues.map(k => ISSUES[k]).join(', ')}`);
    if (e.gmCls != null) p.push(`Google Maps traffic: ${CLASSES[e.gmCls]} (Δt ${dtText(e.gmDtMin)})`);
    if (e.gmGeom != null) p.push(`Google Maps road placement ${e.gmGeom ? 'correct' : 'wrong'}`);
    if (e.from) p.push(`was ${Object.entries(e.from).map(([k, v]) => `${k} ${k === 'seen' || k === 'refCls' ? CLASSES[v] : Array.isArray(v) ? v.join(',') || 'none' : v}`).join(', ')}`);
    if (e.note) p.push(`“${e.note}”`);
    return p.join('; ') || e.action;
  }
  async function save(entries, msg) {
    try { await argus.validation.review(S.project.id, entries); toast(msg || 'Review saved', 'ok'); await VA.load(true); } catch (e) { toast(e.message, 'err'); }
  }
  function sampleForm(x) {
    let seen = x.seen;
    const issues = new Set(x.issues || []);
    const cls = el('div.va-clsbtns', ...CLASSES.map((l, i) => el('button.va-cb.' + CLS_CSS[i] + (seen === i ? '.on' : ''), { title: `${l} (${i})`, onclick: e => { seen = i; cls.querySelectorAll('.va-cb').forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, l)));
    const iss = el('div.va-issues', ...Object.entries(ISSUES).map(([k, l]) => el('label', el('input', { type: 'checkbox', checked: issues.has(k), onchange: e => { if (e.target.checked) issues.add(k); else issues.delete(k); } }), l)));
    const note = el('textarea', { rows: 2, placeholder: 'Note (optional)', maxlength: 1000 }, x.note || '');
    return el('div.va-form', el('h4', 'What does the original snapshot show on this stretch?'), cls,
      el('div.faint', 'Read the colour on the original at the shaded band; compare with the processed image for detections that are not on the original.'), iss, note,
      el('div.va-acts',
        el('button.btn.primary.sm', { onclick: () => { if (seen == null) { toast('Choose the class you see on the original'); return; } save([{ item: x.id, action: 'review', seen, issues: [...issues], note: note.value.trim() }]); } }, icon('check', 's14'), 'Save review'),
        el('button.btn.sm', { title: 'The colour on the original cannot be read here', onclick: () => save([{ item: x.id, action: 'status', status: 'not_verifiable', note: note.value.trim() || 'the reviewer could not tell' }]) }, 'Can’t tell'),
        el('button.btn.sm', { title: 'The original image is not usable here (blank, damaged, wrong place)', onclick: () => save([{ item: x.id, action: 'status', status: 'invalid', note: note.value.trim() || 'the original is not usable here' }]) }, 'Original unusable'),
        x.history ? el('button.btn.sm.ghost', { onclick: () => save([{ item: x.id, action: 'reset' }], 'Back to pending') }, icon('undo', 's14'), 'Reset') : null,
        el('div.spacer'), reprocessBtn(x)));
  }
  function refForm(x, d) {
    const stSel = el('select', el('option', { value: '' }, 'Automatic result'), ...Object.entries(STATUS).filter(([k]) => k !== 'pending').map(([k, l]) => el('option', { value: k, selected: x.reviewed && x.status === k }, l)));
    const link = el('input', { type: 'text', placeholder: 'Link ID, e.g. L0123', value: x.method === 'corrected' ? x.linkId : '', maxlength: 40 });
    const rc = el('select', el('option', { value: '' }, 'as imported'), ...[1, 2, 3, 4].map(k => el('option', { value: k }, CLASSES[k])));
    const note = el('textarea', { rows: 2, placeholder: 'Note (optional; it goes into the report)', maxlength: 1000 }, x.note || '');
    return el('div.va-form', el('h4', 'Review this comparison'),
      el('div.va-fgrid',
        el('label', 'Status', stSel), el('label', 'Correct the road link', link), el('label', 'Correct the reference class', rc)),
      note,
      el('div.va-acts',
        el('button.btn.primary.sm', { onclick: () => {
          const e = { item: x.id, action: 'review', note: note.value.trim() };
          if (stSel.value) e.status = stSel.value;
          if (link.value.trim()) e.linkId = link.value.trim();
          if (rc.value) e.refCls = +rc.value;
          if (!e.status && !e.linkId && !e.refCls && !e.note) { toast('Nothing to save'); return; }
          save([e]);
        } }, icon('check', 's14'), 'Save'),
        x.history ? el('button.btn.sm.ghost', { onclick: () => save([{ item: x.id, action: 'reset' }], 'Back to the automatic result') }, icon('undo', 's14'), 'Reset') : null,
        el('div.spacer'), reprocessBtn(x)));
  }
  function reprocessBtn(x) {
    if (!x.key) return null;
    return el('button.btn.sm', { title: 'Analyse the snapshot again from its original image (recorded in the history)', onclick: e => A.busy(e.currentTarget, async () => {
      const r = await argus.snapshots.reprocess(S.project.id, [x.key]);
      if (!r.done.length) throw new Error((r.failed[0] || r.skipped[0] || { reason: 'not reprocessed' }).reason);
      await argus.validation.review(S.project.id, [{ item: x.id, action: 'reprocess', note: `snapshot ${keyText(x.key)} reprocessed` }]);
      toast('Snapshot reprocessed', 'ok');
      await VA.load(true);
    }, 'Reprocessing…') }, icon('refresh', 's14'), 'Reprocess snapshot');
  }
  // The manual Google Maps check. Google Maps shows current traffic: a traffic reading is only meaningful for a
  // snapshot taken within the time limit; otherwise only the road placement can be checked.
  function googleBox(x, d) {
    const st = d.overview.settings;
    const geom = x.geom && x.geom.length ? x.geom : x.lat != null ? [[x.lat, x.lon]] : null;
    if (!geom) return null;
    const mid = geom[Math.floor(geom.length / 2)];
    const ageMin = x.takenAt ? (Date.now() - Date.parse(x.takenAt)) / 60000 : null;
    const live = ageMin != null && ageMin <= st.maxDtMin;
    const same = d.overview.provider.id === 'google';
    const box = el('div.va-gm');
    box.append(el('div.va-gmh', el('b', 'Check in Google Maps'), el('span.faint', same ? ' · same source as the capture: a source consistency check' : ' · another provider’s estimate, not ground truth')),
      el('div.va-acts', el('button.btn.sm', { onclick: () => argus.validation.google(S.project.id, { lat: mid[0], lon: mid[1], zoom: 17 }).catch(e => toast(e.message, 'err')) }, icon('external', 's14'), 'Open in Google Maps'),
        el('span.faint', 'Opens in your browser with the traffic layer. Argus stores only your verdict, nothing from Google Maps.')));
    if (live) {
      box.append(el('div.va-gmq', `This snapshot is ${Math.max(0, Math.round(ageMin))} min old: you may compare the current traffic. What does Google Maps show on the stretch?`),
        el('div.va-clsbtns', ...[1, 2, 3, 4].map(k => el('button.va-cb.' + CLS_CSS[k], { onclick: () => save([{ item: x.id, action: 'google', gmCls: k, gmDtMin: Math.round(((Date.now() - Date.parse(x.takenAt)) / 60000) * 10) / 10 }], 'Google Maps check saved') }, CLASSES[k]))));
    } else {
      box.append(el('div.va-gmq', `${ageMin == null ? 'The snapshot time is unknown' : `This snapshot is from ${ageMin >= 120 ? `${Math.round(ageMin / 60)} h` : `${Math.round(ageMin)} min`} ago`}: Google Maps shows current traffic, so the traffic cannot be compared (Not Verifiable). You can check that the stretch is on the right road and carriageway.`),
        el('div.va-acts', el('button.btn.sm', { onclick: () => save([{ item: x.id, action: 'google', gmGeom: true }], 'Saved: road placement correct') }, icon('check', 's14'), 'Right road'),
          el('button.btn.sm', { onclick: () => save([{ item: x.id, action: 'google', gmGeom: false, note: 'Google Maps check: the stretch is not on the right road or carriageway' }], 'Saved: wrong road') }, icon('warn', 's14'), 'Wrong road or carriageway')));
    }
    if (x.gmCls != null || x.gmGeom != null) box.append(el('div.faint', `Recorded: ${x.gmCls != null ? `traffic ${CLASSES[x.gmCls]} (Δt ${dtText(x.gmDtMin)})` : ''}${x.gmGeom != null ? `road placement ${x.gmGeom ? 'correct' : 'wrong'}` : ''}`));
    return box;
  }

  // ---------------- reference data ----------------
  function refsTab(body, d) {
    const wrap = el('div.va-refs');
    wrap.append(el('div.va-refh', el('div', el('h3', 'Reference data'), el('div.faint', 'Independently collected, authorised observations: field surveys, licensed feeds, measured speeds or travel times. Each dataset keeps its source, licence and time zone; data from the capture provider is labelled Source Consistency Check.')), el('div.spacer'), el('button.btn.primary', { onclick: () => importDialog() }, icon('upload', 's16'), 'Import reference data')));
    if (!d.refs.length) wrap.append(A.kit.emptyMsg('No reference data', 'Without reference data, independent accuracy is not assessed. Accepted: CSV or GeoJSON with a time, a location (coordinates, a line or an Argus link ID) and a congestion class, speed ratio, speed or travel time.'));
    const metr = new Map([...d.overview.consistency.refs, ...d.overview.independent.refs].map(r => [r.meta.id, r.metrics]));
    for (const r of d.refs) {
      const m = metr.get(r.id), vi = id => A.explain.icon(id, () => ({ fig: 'validation', m, st: VA.data.overview.settings }));
      wrap.append(el('section.va-ref',
        el('div.va-refh2', el('h4', `${r.label}`), el('span.faint', r.id), r.sameSource ? el('span.va-tag.same', 'Same source: Source Consistency Check') : el('span.va-tag.ind', 'Independent'), m ? el('span.ex-labeled', badge(m.verdict), vi('val.verdict')) : null, el('div.spacer'),
          el('button.btn.sm', { onclick: () => { VA.f = { ...VA.f, src: r.id, status: 'all', snap: '' }; VA.tab = 'review'; VA.sel = null; render(); } }, 'Review comparisons'),
          el('button.btn.sm.ghost', { onclick: () => removeRef(r) }, icon('trash', 's14'), 'Remove…')),
        el('table.va-facts', el('tbody', ...[
          ['Source', `${r.source} · ${KINDS[r.kind] || r.kind}`], ['Licence', r.licence], r.googleLicence ? ['Google licence', r.googleLicence] : null,
          ['Use', `validation ${r.permits.analysis ? 'permitted' : 'not permitted'} · redistribution ${r.permits.redistribution ? 'permitted' : 'not declared (values left out of exports)'}`],
          ['Values', `${VALUE_KINDS[r.valueKind] || r.valueKind}${r.units ? ` (${r.units})` : ''}`], ['Time zone', r.timezone],
          ['Records', `${fmt.n(r.counts.records)} read · ${fmt.n(r.counts.usable)} usable · ${fmt.n(r.counts.classified)} with a class · ${fmt.n(r.counts.skipped)} skipped`],
          r.timeRange ? ['Period', `${fmt.dmyhm(r.timeRange[0])} – ${fmt.dmyhm(r.timeRange[1])}`] : null,
          m ? ['Comparisons', `${fmt.n(m.n)} compared · ${Object.entries(m.byStatus).filter(([, n]) => n).map(([k, n]) => `${STATUS[k]} ${n}`).join(' · ')}`, vi('val.agreement')] : null,
          ['Imported', `${fmt.dmyhm(r.importedAt)}${r.importedBy ? ' by ' + r.importedBy : ''} · ${r.file.name} (SHA-1 ${r.file.sha1.slice(0, 12)})`],
          r.notes ? ['Notes', r.notes] : null].filter(Boolean).map(([k, v, ic]) => el('tr', el('th', k, ic || null), el('td', v)))))));
    }
    body.append(wrap);
  }
  async function removeRef(r) {
    const ok = await A.confirmBox(`Remove ${r.label}?`, `The dataset (${r.id}) leaves the comparisons. Its files are kept in the project's validation/references/.removed folder, and the removal is recorded in the history.`, 'Remove');
    if (!ok) return;
    try { await argus.validation.removeRef(S.project.id, r.id, ''); toast(`${r.label} removed`, 'ok'); VA.load(); } catch (e) { toast(e.message, 'err'); }
  }

  // ---------------- import ----------------
  // testFile: used by the automated tests only (the main process ignores it outside test mode).
  async function importDialog(testFile) {
    if (!S.project) return;
    let f;
    try { f = await argus.validation.pick(S.project.id, typeof testFile === 'string' ? testFile : undefined); } catch (e) { toast(e.message, 'err'); return; }
    if (!f) return;
    const opt = (cols, v, empty = '—') => [el('option', { value: '' }, empty), ...cols.map(c => el('option', { value: c, selected: c === v }, c))];
    const cols = f.columns;
    const g = f.guess;
    const F = {
      label: el('input#vaiLabel', { type: 'text', value: f.name.replace(/\.[^.]+$/, ''), maxlength: 120 }),
      source: el('input#vaiSource', { type: 'text', placeholder: 'Who collected or supplied the data', maxlength: 200 }),
      kind: el('select', ...Object.entries(KINDS).map(([k, l]) => el('option', { value: k }, l))),
      licence: el('textarea#vaiLicence', { rows: 2, placeholder: 'e.g. Own survey for this study; or the feed licence and the clause allowing this use', maxlength: 400 }),
      analysis: el('input#vaiAnalysis', { type: 'checkbox' }), redistribution: el('input#vaiRedist', { type: 'checkbox' }), same: el('input#vaiSame', { type: 'checkbox' }),
      googleLicence: el('input', { type: 'text', placeholder: 'Agreement and clause that expressly permit storing and analysing this data', maxlength: 400 }),
      time: el('select', ...opt(cols, g.time)), date: el('select', ...opt(cols, '', 'in the time column')),
      tz: el('input', { type: 'text', value: f.timezone, list: 'vaTzList', maxlength: 60 }),
      lat: el('select', ...opt(cols, g.lat)), lon: el('select', ...opt(cols, g.lon)), linkId: el('select', ...opt(cols, g.linkId)), heading: el('select', ...opt(cols, g.heading)),
      value: el('select', ...opt(cols, g.value)),
      vkind: el('select', ...Object.entries(VALUE_KINDS).map(([k, l]) => el('option', { value: k }, l))),
      units: el('select'), freeflow: el('select', ...opt(cols, g.freeflow, 'constant below')), ffConst: el('input', { type: 'number', min: 5, max: 150, step: 1, placeholder: 'km/h' }),
      length: el('select', ...opt(cols, g.length)),
      th: [0.75, 0.5, 0.25].map(v => el('input', { type: 'number', min: 0.05, max: 1.2, step: 0.05, value: v })),
      notes: el('input', { type: 'text', maxlength: 1000, placeholder: 'Optional' }),
    };
    const classMap = {};
    let userSame = false;
    F.same.addEventListener('change', () => { if (!F.same.disabled) userSame = F.same.checked; });
    const mapBox = el('div.va-map');
    const units = () => { const k = F.vkind.value; clear(F.units); for (const u of k === 'speed' ? ['km/h', 'mph', 'm/s'] : k === 'travel_time' ? ['s', 'min'] : ['']) F.units.append(el('option', { value: u }, u || '—')); };
    units();
    const check = el('div.va-check');
    const gRow = el('div.field.va-glic', el('label', 'Google licence or agreement'), F.googleLicence, el('div.faint', 'Google Maps data may only be imported when a Google licence or written agreement expressly permits storing and analysing it. Without one, use the manual Google Maps check on the Review screen.'));
    const field = (label, ctl, hint) => el('div.field', el('label', label), ctl, hint ? el('div.faint', hint) : null);
    const show = (n, on) => { n.style.display = on ? '' : 'none'; };
    const kindRows = { ff: field('Free-flow speed', el('div.row', F.freeflow, F.ffConst), 'A speed needs a free-flow speed to become a congestion class; none is assumed.'), len: field('Segment length (m)', F.length, 'Travel times need the length of the segment.'), th: field(['Speed ratio class limits', A.explain.icon('param.valRatio')], el('div.row', ...F.th), 'At or above: free, slow, heavy; below the last: severe.'), map: el('div.field', el('label', 'Class mapping'), mapBox) };
    const meta = () => ({
      label: F.label.value, source: F.source.value, kind: F.kind.value, licence: F.licence.value,
      permits: { analysis: F.analysis.checked, redistribution: F.redistribution.checked }, sameSource: userSame, googleLicence: F.googleLicence.value,
      timezone: F.tz.value.trim(), valueKind: F.vkind.value, units: F.units.value, thresholds: F.th.map(i => +i.value), classMap, freeflowKmh: F.ffConst.value ? +F.ffConst.value : null, notes: F.notes.value,
      map: { time: F.time.value, date: F.date.value, lat: F.lat.value, lon: F.lon.value, linkId: F.linkId.value, heading: F.heading.value, value: F.value.value, freeflow: F.freeflow.value, length: F.length.value },
    });
    let pv = null, t = null, okBtn = null, asked = 0, mapOf = null;
    const refresh = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const k = F.vkind.value;
        show(kindRows.ff, k === 'speed' || k === 'travel_time'); show(kindRows.len, k === 'travel_time'); show(kindRows.th, k !== 'class'); show(kindRows.map, k === 'class');
        show(gRow, /google|waze/i.test(`${F.source.value} ${F.label.value} ${F.licence.value}`));
        // Only the newest question counts: the answer for an earlier choice can arrive after it.
        const my = ++asked, col = F.value.value;
        let r; try { r = await argus.validation.preview(S.project.id, f.token, meta()); } catch (e) { if (my === asked) { clear(check); check.append(el('div.va-err', e.message)); } return; }
        if (my !== asked) return;
        pv = r;
        if (k === 'class' && mapOf !== col) { buildMap(); mapOf = col; }
        clear(check);
        for (const er of pv.check.errors) check.append(el('div.va-err', icon('warn', 's14'), er));
        for (const n of pv.check.notes) check.append(el('div.va-warn', icon('info', 's14'), n));
        // Named after the capture provider: always a source consistency check (the box cannot be cleared).
        const auto = pv.check.sameSource && !userSame;
        F.same.checked = auto || userSame; F.same.disabled = auto;
        add(check, el('div.va-counts', `${fmt.n(pv.records)} rows · ${fmt.n(pv.usable)} usable (time and place) · ${fmt.n(pv.classified)} with a congestion class · ${fmt.n(pv.skipped)} skipped`),
          pv.timeRange ? el('div.faint', `Period: ${fmt.dmyhm(pv.timeRange[0])} – ${fmt.dmyhm(pv.timeRange[1])} (shown in this computer's time). Read as: ${Object.entries(pv.hows).map(([h, n]) => `${n} ${h === 'offset' ? 'with a UTC offset' : h === 'local' ? `local time in ${F.tz.value}` : 'Unix time'}`).join(', ')}.`) : null,
          pv.firstSkipped.length ? el('div.faint', 'Skipped: ' + pv.firstSkipped.slice(0, 4).map(s => `row ${s.row} (${s.reason})`).join('; ')) : null,
          pv.unclassified.length ? el('div.faint', 'Without a class: ' + pv.unclassified.join('; ')) : null);
        if (okBtn) okBtn.disabled = !(pv.check.ok && pv.usable > 0);
      }, 180);
    };
    const buildMap = () => {
      clear(mapBox);
      for (const v of pv.values) {
        const lv = String(v).trim().toLowerCase(), def = pv.classes[v];   // the class this label gets at the import
        mapBox.append(el('label.va-mapr', el('span', v), el('select', { onchange: e => { classMap[lv] = +e.target.value || 0; refresh(); } }, el('option', { value: 0, selected: !def }, 'not a class'), ...[1, 2, 3, 4].map(k => el('option', { value: k, selected: def === k }, CLASSES[k])))));
      }
      if (!mapBox.childElementCount) mapBox.append(el('div.faint', 'Choose the value column to map its labels.'));
    };
    for (const n of [F.label, F.source, F.licence, F.tz, F.googleLicence, F.notes, F.ffConst, ...F.th]) n.addEventListener('input', refresh);
    for (const n of [F.kind, F.analysis, F.redistribution, F.same, F.time, F.date, F.lat, F.lon, F.linkId, F.heading, F.freeflow, F.length, F.units]) n.addEventListener('change', refresh);
    F.value.addEventListener('change', () => { clear(mapBox); mapOf = null; for (const k of Object.keys(classMap)) delete classMap[k]; refresh(); });
    F.vkind.addEventListener('change', () => { units(); refresh(); });
    const tzl = el('datalist#vaTzList', ...['Asia/Kolkata', 'UTC', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'Asia/Dubai', 'Asia/Singapore', 'Australia/Sydney', f.timezone].filter((v, i, a) => a.indexOf(v) === i).map(z => el('option', { value: z })));
    const preview = el('div.va-pv', el('table', el('thead', el('tr', ...cols.slice(0, 8).map(c => el('th', c)))), el('tbody', ...f.preview.slice(0, 4).map(r => el('tr', ...cols.slice(0, 8).map(c => el('td', String(r[c] == null ? '' : r[c]).slice(0, 32))))))));
    const body = el('div.va-imp',
      el('div.va-impf', el('b', f.name), el('span.faint', ` · ${f.kind.toUpperCase()} · ${fmt.n(f.rows)} rows · ${(f.size / 1024).toFixed(0)} KB${f.geometry ? ' · with geometry' : ''}`)), preview, tzl,
      el('h4', 'Source and permission'),
      el('div.va-g2', field('Name', F.label), field('Source', F.source), field('Kind of data', F.kind), field('Notes', F.notes)),
      field('Licence or permission', F.licence),
      el('label.va-ck', F.analysis, 'The licence or permission allows using this data to validate Argus (required)'),
      el('label.va-ck', F.redistribution, 'It also allows redistributing the values (otherwise exports leave them out)'),
      el('label.va-ck', F.same, 'The data comes from the same provider as the snapshots (Source Consistency Check, not independent accuracy)'),
      gRow,
      el('h4', 'Columns'),
      el('div.va-g3', field('Time', F.time), field('Separate date', F.date), field('Time zone of local times', F.tz, 'Used when a time has no UTC offset.'),
        f.geometry ? null : field('Latitude', F.lat), f.geometry ? null : field('Longitude', F.lon), field('Argus link ID', F.linkId), field('Heading (degrees)', F.heading, 'Direction of travel; checks one-way roads.'),
        field('Value', F.value), field('The value is', F.vkind), field('Units', F.units)),
      kindRows.ff, kindRows.len, kindRows.th, kindRows.map,
      el('h4', 'Check'), check);
    const m = A.modal({ title: 'Import reference data', sub: 'Only data you are authorised to store and analyse. Its source, licence and time zone are kept with it.', body, cls: 'va-impm',
      footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), okBtn = el('button#vaiOk.btn.primary', { disabled: true, onclick: async e => {
        await A.busy(e.currentTarget, async () => {
          const r = await argus.validation.importRef(S.project.id, f.token, meta());
          m.close();
          toast(`${r.label} imported: ${r.counts.usable} usable records`, 'ok');
          VA.tab = 'refs'; VA.load();
        }, 'Importing…');
      } }, 'Import')] });
    refresh();
  }

  // ---------------- sample, settings, export ----------------
  async function newSample(btn) {
    const d = VA.data;
    if (d && d.sample && d.overview.consistency.sample.metrics.n) {
      const ok = await A.confirmBox('Draw a new review sample?', `The current sample (${d.sample.id}) has ${d.overview.consistency.sample.metrics.n} reviewed stretches. Its reviews stay in the history but no longer count; the new sample starts with every stretch pending.`, 'Draw a new sample');
      if (!ok) return;
    }
    await A.busy(btn, async () => {
      const r = await argus.validation.sample(S.project.id);
      toast(`Sample ${r.id}: ${r.items} road stretches to review`, 'ok');
      VA.f = { ...VA.f, src: 'sample', status: 'pending', snap: '' }; VA.tab = 'review'; VA.sel = null;
      await VA.load(true);
    }, 'Sampling…');
  }
  async function settingsDialog() {
    let s;
    try { s = await argus.validation.settings(S.project.id); } catch (e) { toast(e.message, 'err'); return; }
    const num = (k, step) => el('input', { type: 'number', value: s[k], step: step || 1 });
    const F = { maxDtMin: num('maxDtMin'), pointTolM: num('pointTolM'), lineTolM: num('lineTolM'), radiusM: num('radiusM'), minObsShare: num('minObsShare', 0.05), minSample: num('minSample'), minAgreement: num('minAgreement', 0.05), minPerStratum: num('minPerStratum'), sampleSize: num('sampleSize'), windowM: num('windowM', 10), peaks: el('input', { type: 'text', value: s.peaks }) };
    const ABOUT = { maxDtMin: 'param.valDt', pointTolM: 'param.valPointTol', lineTolM: 'param.valLineTol', radiusM: 'param.valRadius', minObsShare: 'param.valMinObsShare', minSample: 'param.valMinSample', minAgreement: 'param.valMinAgreement', minPerStratum: 'param.valThin', sampleSize: 'param.valSample', windowM: 'param.valWindow', peaks: 'param.valPeaks' };
    const row = (k, label, hint) => el('div.field', el('label', label, A.explain.icon(ABOUT[k])), F[k], el('div.faint', hint));
    const m = A.modal({ title: 'Validation settings', sub: 'Applied to every comparison of this project and printed in the reports.', cls: 'va-setm',
      body: el('div.va-set',
        el('h4', 'Matching'), row('maxDtMin', 'Largest time difference (minutes)', 'A reference observation is compared only with a snapshot within this time. 1–120.'),
        row('pointTolM', 'Distance tolerance for points (m)', 'Largest distance from a reference point to the road. 5–100.'), row('lineTolM', 'Corridor for lines (m)', '5–60.'),
        row('radiusM', 'Stretch read around a point (± m)', 'Argus’s class is the dominant observed class within this distance along the road. 10–200.'),
        row('minObsShare', 'Minimum observed share', 'Share of that stretch Argus must have observed; below it the comparison is Not Verifiable. 0.05–1.'),
        el('h4', 'Acceptance'), row('minSample', 'Minimum comparisons', 'Fewer give “insufficient sample”, never a pass.'), row('minAgreement', 'Required class agreement', '0.3–1 (0.8 = 80%).'), row('minPerStratum', 'Thin stratum below', 'Wards, road classes, directions, periods or classes with fewer comparisons are flagged.'),
        el('h4', 'Review sample'), row('sampleSize', 'Sample size', '10–400 road stretches.'), row('windowM', 'Stretch length (m)', '60–1000.'), row('peaks', 'Peak periods (local time)', 'e.g. 08:00-11:00, 17:00-20:00')),
      footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: async () => {
        const v = {}; for (const [k, n] of Object.entries(F)) v[k] = k === 'peaks' ? n.value : +n.value;
        try { await argus.validation.settings(S.project.id, v); m.close(); toast('Settings saved', 'ok'); VA.load(); } catch (e) { toast(e.message, 'err'); }
      } }, 'Save')] });
  }
  function exportMenu(anchor) {
    const go = fmtKey => A.busy(anchor, async () => { const r = await argus.validation.exportAs(S.project.id, fmtKey); if (r) toast(`Saved ${r.path.split(/[\\/]/).pop()}`, 'ok'); }, 'Exporting…');
    A.menu(anchor, [
      { label: 'Excel workbook', icon: 'table', sub: 'Summary, every comparison, metrics, references, history', onClick: () => go('xlsx') },
      { label: 'PDF report', icon: 'file', sub: 'Summary, metrics and discrepancies', onClick: () => go('pdf') },
      { label: 'HTML report', icon: 'file', onClick: () => go('html') },
      { label: 'GeoJSON', icon: 'map', sub: 'Compared road stretches with their results', onClick: () => go('geojson') },
      '-',
      { label: 'No imagery, no Google Maps readings; reference values only where their licence allows', disabled: true },
    ]);
  }
})();
