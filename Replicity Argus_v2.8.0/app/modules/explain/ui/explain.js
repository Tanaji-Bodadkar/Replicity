'use strict';
/* Explainability UI (ARG-015 / ARG-016). The information icon (ⓘ) beside every figure, its explanation panel with
   a Simple and a Technical level, and the "How was this calculated?" breakdown with the actual values for the
   current selection. All text comes from the metric registry (modules/explain/lib/metrics/registry.js → window.ArgusMetrics); the
   breakdown comes from the dashboard payload the backend produced (window.ArgusExplain). Global: A.explain. */
(function () {
  const { el, icon, fmt } = A;
  const M = window.ArgusMetrics;
  const EX = window.ArgusExplain;
  // Which module works a figure out again. Travel times bring { r, item, trip, series }; the Dashboard and Data screens
  // bring their payload; every other screen brings { fig, … } (modules/explain/lib/figures.js).
  const by = (id, d) => (id.startsWith('tt.') ? window.ArgusTravel : d && d.fig ? window.ArgusFigures : EX);

  // Plain-language gloss of each methodology label, so a reader knows where a method comes from.
  const METHOD_GLOSS = {
    'verified-external': 'Follows a published method or standard; the reference below was checked.',
    'standard-math': 'A standard mathematical calculation (a mean, a share, a length), not specific to Argus.',
    'argus-derived': 'A method developed for Argus from standard arithmetic. It is not taken from an outside standard.',
    'empirical-threshold': 'Uses a cut-off value chosen for Argus (configurable). The threshold is a setting, not a measured fact.',
    'estimated': 'An approximation with stated assumptions, not a direct measurement.',
    'experimental': 'An experimental method that may change.',
    'pending-reference': 'An outside reference is cited but has not been verified yet.',
    'setting': 'A value you can change. The default was chosen for Argus and is not a standard.',
  };
  const CONF = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

  function levelBadge(e) {
    const L = (M.LEVELS[e.level] || {});
    return el('span.ex-level.lvl-' + e.level, { title: L.meaning || '' }, L.label || e.level);
  }

  // ---------- popover ----------
  let openPop = null;
  function closePop() { if (openPop) { grown.unobserve(openPop); openPop.remove(); openPop = null; document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', closePop); } }
  function outside(e) { if (openPop && !openPop.contains(e.target) && !e.target.closest('.ex-ico')) closePop(); }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } }
  function place(pop, anchor) {
    const r = anchor.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    let left = Math.min(r.left, innerWidth - pr.width - 10);
    left = Math.max(10, left);
    let top = r.bottom + 8;
    if (top + pr.height > innerHeight - 10) top = Math.max(10, r.top - pr.height - 8);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  // An explanation grows when its calculation or the Technical tab is opened: it moves up, so that its end stays in the window.
  const fit = p => { const r = p && p.getBoundingClientRect(); if (r && r.height && r.bottom > innerHeight - 10) p.style.top = Math.max(10, innerHeight - 10 - r.height) + 'px'; };
  const grown = new ResizeObserver(l => l.forEach(x => fit(x.target)));

  // Build the explanation body for a metric. getData(): current dashboard payload, or null.
  function body(e, getData) {
    const d = typeof getData === 'function' ? getData() : null;
    const wrap = el('div.ex-body');

    // Simple / Technical tabs.
    const simple = simpleTab(e, d);
    const tech = techTab(e);
    simple.classList.add('on');
    const tabs = el('div.ex-tabs',
      el('button.ex-tab.on', { onclick: ev => switchTab(ev.currentTarget, simple) }, 'Simple'),
      el('button.ex-tab', { onclick: ev => switchTab(ev.currentTarget, tech) }, 'Technical'),
      e.news ? el('span.ex-news', { title: M.newsText(e) }, `${e.news.kind === 'new' ? 'New' : 'Changed'} in ${e.news.app}`) : null);
    function switchTab(btn, panel) {
      wrap.querySelectorAll('.ex-tab').forEach(b => b.classList.toggle('on', b === btn));
      [simple, tech].forEach(p => p.classList.toggle('on', p === panel));
    }
    wrap.append(tabs, simple, tech);

    // d.wait: the values behind the figure are held by another screen; they are read now, for the sentence and the calculation.
    if (d && d.wait) {
      const now = el('div.ex-now', 'Reading the present values…');
      simple.querySelector('.ex-lead').after(now);
      d.ready = d.load(d).then(() => { d.wait = false; d.load = null; const s = by(e.id, d).valueSentence(e.id, d); if (s) now.replaceChildren(el('b', 'Right now: '), s); else now.remove(); }, () => now.remove());
    }

    // How was this calculated?
    if (EX && e.cat !== 'param' && !e.id.startsWith('cap.')) {
      const calc = calcSection(e, d && d.wait ? () => d : getData);
      if (calc) wrap.append(calc);
    }
    wrap.append(el('div.ex-more', el('button.ex-man', { type: 'button', onclick: () => { closePop(); A.openManual('metric:' + e.id); } }, icon('book', 's14'), 'In the manual')));
    return wrap;
  }

  function row(label, value) { return value == null || value === '' ? null : el('div.ex-row', el('div.ex-k', label), el('div.ex-v', value)); }
  function para(label, text) { return !text ? null : el('div.ex-p', el('b', label), ' ', text); }

  // What the present value says, in one sentence. A chart of the Dashboard is read by the sentence under it.
  function meaning(e, d) {
    if (!EX || !d || d.wait) return null;
    const chart = !d.fig ? Object.keys(EX.CHART_METRIC).find(k => EX.CHART_METRIC[k] === e.id) : null;
    return by(e.id, d).valueSentence(e.id, d) || (chart && d.frames && window.ArgusInterpret ? window.ArgusInterpret.chartNote(chart, d) : null);
  }
  // Where the numbers come from: the entry names the stored files; figures read from the traffic map also name the map.
  function sourceOf(e) {
    const map = /frames\/|links\/|traffic map|road observations/i.test(e.source) && A.S.project && ((A.S.info && A.S.info.providers) || {})[A.S.project.provider];
    return el('div', e.source, map ? el('div.ex-sub', `Traffic map of this project: ${map.label}`) : null);
  }

  function simpleTab(e, d) {
    const p = el('div.ex-panel');
    p.append(el('p.ex-lead', e.simple));
    const vs = meaning(e, d);
    if (vs) p.append(el('div.ex-now', el('b', 'Right now: '), vs));
    if (e.param) {
      const x = e.param;
      p.append(el('div.ex-grid', row('Default', x.def), row('Range', x.range), row('Higher', x.up), row('Lower', x.down), row('Effect on the results', x.effect)));
    }
    if (e.purpose) p.append(para('Why it is useful:', e.purpose));
    if (e.example) p.append(para('For example:', e.example));
    if (e.supported === false) p.append(el('div.ex-warn', icon('warn', 's14'), el('span', 'Argus does not measure this directly.')));
    return p;
  }

  function techTab(e) {
    const p = el('div.ex-panel');
    p.append(el('p', e.tech));
    const meta = el('div.ex-grid');
    meta.append(...[
      row('Data type', levelBadge(e)),
      row('Method', el('span', e.methodLabel || e.label, el('div.ex-sub', METHOD_GLOSS[e.label] || ''))),
      e.formula ? row('Formula', el('div', el('code.ex-formula', e.formula), e.formulaText ? el('div.ex-sub', e.formulaText) : null)) : null,
      (e.inputs && e.inputs.length) ? row('Inputs', el('ul.ex-ul', e.inputs.map(i => el('li', el('b', i.name), i.meaning ? ' — ' + i.meaning : '', i.source ? el('div.ex-sub', 'from: ' + i.source) : null)))) : null,
      row('Data source', e.source),
      e.unit ? row('Unit', e.unit) : null,
      e.news ? row('Version', M.newsText(e)) : null,
      e.thresholds ? row('Thresholds / settings', e.thresholds) : null,
      e.rounding ? row('Rounding', e.rounding) : null,
      row('Confidence', CONF[e.confidence] || e.confidence),
    ].filter(Boolean));   // append() itself would print an absent row as “null”
    p.append(meta);
    if (e.assumptions && e.assumptions.length) p.append(el('div.ex-list', el('b', 'Assumptions'), el('ul.ex-ul', e.assumptions.map(x => el('li', x)))));
    if (e.limitations && e.limitations.length) p.append(el('div.ex-list', el('b', 'Limitations'), el('ul.ex-ul', e.limitations.map(x => el('li', x)))));
    p.append(refsBlock(e));
    p.append(el('div.ex-foot', `Methodology version ${e.since || M.VERSION} · verified ${fmt.dmy(e.verified)} · ${e.file}`));
    return p;
  }

  function refsBlock(e) {
    const box = el('div.ex-list');
    box.append(el('b', 'Where the method comes from'));
    box.append(el('div.ex-sub', METHOD_GLOSS[e.label] || ''));
    if (e.refs && e.refs.length) {
      box.append(el('ul.ex-ul', e.refs.map(id => {
        const r = M.REFERENCES[id] || {};
        return el('li',
          el('span.ex-refstatus.rs-' + (r.status || 'pending'), r.status || 'pending'), ' ',
          el('b', r.title || id), r.author ? ` — ${r.author}` : '', r.year ? ` (${r.year})` : '',
          r.url ? el('a.ex-link', { href: '#', onclick: ev => { ev.preventDefault(); argus.openExternal(r.url); } }, ' open') : null,
          r.relevance ? el('div.ex-sub', r.relevance) : null);
      })));
    } else {
      box.append(el('div.ex-sub', 'No external reference: this is a standard calculation or a method developed for Argus (see "Method" above).'));
    }
    return box;
  }

  function calcSection(e, getData) {
    const det = el('details.ex-calc');
    const sum = el('summary', icon('sliders', 's14'), 'How was this calculated?');
    det.append(sum);
    const inner = el('div.ex-calc-b');
    det.append(inner);
    let built = false;
    det.addEventListener('toggle', () => {
      if (!det.open || built) return;
      built = true;
      renderCalc(inner, e, typeof getData === 'function' ? getData() : null).then(() => fit(openPop));
    });
    return det;
  }

  // d.load(): reads the values behind the figure first, for figures whose screen does not hold them already.
  async function renderCalc(box, e, d) {
    box.replaceChildren();
    if (d && d.ready) { box.append(el('div.ex-sub', 'Reading the values behind this figure…')); await d.ready; box.replaceChildren(); }
    if (d && d.load) {
      box.append(el('div.ex-sub', 'Reading the values behind this figure…'));
      try { await d.load(d); } catch (err) { box.replaceChildren(el('div.ex-sub', `The values behind this figure could not be read: ${err.message}`)); return; }
      box.replaceChildren();
    }
    const b = EX && d ? by(e.id, d).breakdown(e.id, d) : null;
    if (!b || !b.available) {
      box.append(el('div.ex-sub', b && b.note ? b.note : e.noCalc || (e.supported === false && 'Argus does not calculate this figure, because the data it collects do not contain it.') || 'A step-by-step calculation with live values is not available for this figure in the current view. The formula and inputs are shown in the Technical tab above.'));
      if (e.formula) box.append(el('code.ex-formula', e.formula));
      return;
    }
    box.append(el('div.ex-step', el('div.ex-step-h', 'Input data'),
      el('ul.ex-ul', b.inputs.map(i => el('li', el('b', i.label + ': '), i.value)))));
    box.append(el('div.ex-step', el('div.ex-step-h', 'Data source'), sourceOf(e)));
    box.append(el('div.ex-step', el('div.ex-step-h', 'Formula'), el('code.ex-formula', b.formula)));
    if (b.steps && b.steps.length) box.append(el('div.ex-step', el('div.ex-step-h', 'Steps'), el('ol.ex-ul', b.steps.map(s => el('li', s)))));
    box.append(el('div.ex-step', el('div.ex-step-h', 'Calculation'), el('code.ex-formula', b.substitution)));
    const says = meaning(e, d);
    box.append(el('div.ex-step', el('div.ex-step-h', 'Result'), el('div.ex-result', b.result)));
    if (says) box.append(el('div.ex-step', el('div.ex-step-h', 'What it means'), el('div', says)));
    if (b.scope) box.append(el('div.ex-sub', 'Computed over: ' + b.scope + '.'));
    if (b.check) {
      box.append(el('div.ex-check' + (b.check.match ? '.ok' : '.bad'), icon(b.check.match ? 'check' : 'warn', 's14'),
        b.check.match ? el('span', `This matches the figure Argus shows (${b.check.stored}).`) : el('span', `Note: the figure Argus stores is ${b.check.stored}; recomputed here as ${b.check.computed}.`)));
    }
    if (b.note) box.append(el('div.ex-sub', b.note));
    if (e.news && e.news.text) box.append(el('div.ex-sub', M.newsText(e)));
  }

  // ---------- public: the info icon ----------
  // A.explain.icon(metricId, getData?) → a button that opens the explanation popover. getData() returns the current
  // dashboard payload so the Simple tab and the breakdown can use the real current values; omit for registry-only.
  function infoIcon(metricId, getData, opts = {}) {
    const e = M && M.get(metricId);
    const btn = el('button.ex-ico', { type: 'button', 'aria-label': 'Explain ' + (e ? e.name : metricId), title: e ? 'What is “' + e.name + '”?' : 'Explain', tabindex: 0 }, icon('info', 's14'));
    if (!e) { btn.disabled = true; btn.style.visibility = 'hidden'; return btn; }
    btn.addEventListener('click', ev => {
      ev.stopPropagation(); ev.preventDefault();
      if (openPop && openPop._btn === btn) { closePop(); return; }   // the same icon again; another icon of the same figure opens its own
      closePop();
      const pop = el('div.ex-pop', { role: 'dialog', 'aria-label': e.name },
        el('div.ex-h', el('div.ex-title', e.name), levelBadge(e), el('button.ex-x', { 'aria-label': 'Close', onclick: closePop }, icon('close', 's14'))),
        body(e, getData));
      pop._metric = metricId; pop._btn = btn;
      document.body.append(pop);
      openPop = pop;
      place(pop, btn); grown.observe(pop);
      document.addEventListener('mousedown', outside, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', closePop);
    });
    return btn;
  }

  // A heading with its info icon: el, metricId, getData. Returns a wrapper span to drop into a title.
  function label(text, metricId, getData) {
    return el('span.ex-labeled', el('span', text), infoIcon(metricId, getData));
  }

  // The dynamic plain-language reading of a value (brief §4), for inline use under a figure.
  function nowLine(metricId, d) {
    const s = EX && d ? by(metricId, d).valueSentence(metricId, d) : null;
    return s ? el('div.ex-now-inline', s) : null;
  }

  // "Understanding your results": findings { kind, text, metric, evidence } with the evidence behind each statement and an
  // info icon. The first ones stay in view; the others, with the notes on the data, open on request (state.uyrOpen).
  function findings(items, o) {
    if (!items.length) return el('div');
    const { state, info, id } = o, SHOWN = 3, main = items.filter(x => x.kind !== 'limitation'), lims = items.filter(x => x.kind === 'limitation');
    const box = el('div.uyr'), list = el('div.uyr-list'), rest = Math.max(0, main.length - SHOWN);
    const what = [rest ? `${rest} more finding${rest === 1 ? '' : 's'}` : null, lims.length ? `${lims.length} note${lims.length === 1 ? '' : 's'} on the data` : null].filter(Boolean).join(' and ');
    const toggle = what ? el('button.btn.sm.ghost', { id, 'aria-expanded': String(!!state.uyrOpen), onclick: () => { state.uyrOpen = !state.uyrOpen; const n = findings(items, o); box.replaceWith(n); const b = n.querySelector('#' + id); if (b) b.focus(); } }, state.uyrOpen ? 'Show less' : `Show ${what}`) : null;
    box.append(el('div.uyr-h', icon('spark', 's16'), 'Understanding your results', el('div.spacer'), toggle));
    for (const x of state.uyrOpen ? main : main.slice(0, SHOWN)) list.append(el('div.uyr-item.' + x.kind, el('span.dot'), el('div', el('span', x.text), x.metric ? info(x.metric) : null, x.evidence && state.uyrOpen ? el('div.ev', x.evidence) : null)));
    box.append(list);
    if (lims.length && state.uyrOpen) box.append(el('div.uyr-lims', el('div.ex-k', { style: { marginBottom: '6px' } }, 'About the data behind these results'), lims.map(x => el('div.uyr-item.limitation', el('span.dot'), el('div', el('span', x.text), x.evidence ? el('span.ev', '  ' + x.evidence) : null)))));
    return box;
  }
  // The sentence under a chart, written from the values it shows.
  const chartNote = text => (text ? el('div.chart-note', icon('info', 's14'), el('span', el('b', 'What this chart tells you: '), text)) : null);

  A.explain = { icon: infoIcon, label, nowLine, levelBadge, findings, chartNote, close: closePop, METHOD_GLOSS };
})();
