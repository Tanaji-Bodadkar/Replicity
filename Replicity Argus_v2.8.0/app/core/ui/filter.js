'use strict';
/* A.filter: the choice of days, times, weekdays and road classes that the Dashboard, Wards, Links and Data screens share.
   It is kept per project in the browser storage. apiQ() is the same choice as an argument for the commands. */
(function () {
  const { el, fmt } = A;
  const S = A.S, DOWN = A.kit.DOWN;
  const WINDOWS = [['All day', null, null], ['Morning peak', '0800', '1100'], ['Midday', '1100', '1600'], ['Evening peak', '1700', '2100']];
  const CLASSES = ['Arterial (highway)', 'Arterial', 'Sub-arterial', 'Collector', 'Local'];
  const SHORT = { 'Arterial (highway)': 'Highway', Arterial: 'Arterial', 'Sub-arterial': 'Sub-arterial', Collector: 'Collector', Local: 'Local' };
  const DOWS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  const st = { q: null };
  const blankQ = () => ({ dateFrom: null, dateTo: null, win: 0, from: null, to: null, dows: [], classes: [] });
  function q() {
    if (!S.project) return blankQ();
    if (!st.q || st.q._pid !== S.project.id) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('argus.lq.' + S.project.id) || 'null'); } catch { saved = null; }
      st.q = Object.assign(blankQ(), saved || {}, { _pid: S.project.id });
    }
    return st.q;
  }
  function saveQ() { const x = Object.assign({}, st.q); delete x._pid; try { localStorage.setItem('argus.lq.' + S.project.id, JSON.stringify(x)); } catch { /* ignore */ } }
  function apiQ() {
    const x = q();
    const w = x.win === 'custom' ? [null, x.from, x.to] : WINDOWS[x.win] || WINDOWS[0];
    return { dateFrom: x.dateFrom || null, dateTo: x.dateTo || null, from: w[1] || null, to: w[2] || null, dows: x.dows, classes: x.classes };
  }
  function describeQ() {
    const x = q(), a = apiQ();
    const parts = [x.dateFrom || x.dateTo ? `${x.dateFrom ? fmt.dmy(x.dateFrom) : 'start'} – ${x.dateTo ? fmt.dmy(x.dateTo) : 'end'}` : 'all days'];
    parts.push(a.from || a.to ? `${fmt.hhmm(a.from || '0000')}–${fmt.hhmm(a.to || '2359')}` : 'all day');
    if (x.dows.length) parts.push(x.dows.map(d => DOWN[d]).join(' '));
    if (x.classes.length) parts.push(x.classes.map(c => SHORT[c]).join(', '));
    return parts.join(' · ');
  }
  A.bus.on('project', () => { st.q = null; });

  function filterBar(onChange) {
    const x = q();
    const days = S.days || [];
    const box = el('div.filters.lv-filters');
    const ch = () => { saveQ(); onChange(); };
    // No min / max: with both in one month Chromium locks the month and year and shows "dd-12-2026" when empty.
    const avail = days.length ? ` (snapshots: ${fmt.dmy(days[0])}${days.length > 1 ? ` to ${fmt.dmy(days[days.length - 1])}` : ''})` : '';
    const dIn = k => el('input.input.lv-date', { type: 'date', value: x[k] || '', title: (k === 'dateFrom' ? 'First day' : 'Last day') + avail, 'aria-label': k === 'dateFrom' ? 'First day' : 'Last day', onchange: e => { x[k] = e.target.value || null; ch(); } });
    box.append(el('span.fgrp', el('span.lab', 'Days'), dIn('dateFrom'), el('span.faint', '–'), dIn('dateTo'),
      x.dateFrom || x.dateTo ? el('button.btn.ghost.sm', { title: 'Every day', onclick: () => { x.dateFrom = x.dateTo = null; ch(); } }, 'All days') : null));
    const seg = el('div.seg', WINDOWS.map(([l, a, b], i) => el('button' + (x.win === i ? '.on' : ''), { title: a ? `${fmt.hhmm(a)}–${fmt.hhmm(b)}` : 'All snapshots', onclick: () => { x.win = i; ch(); } }, l)),
      el('button' + (x.win === 'custom' ? '.on' : ''), { title: 'Your own time window', onclick: () => { x.win = 'custom'; x.from = x.from || '0700'; x.to = x.to || '1000'; ch(); } }, 'Custom'));
    const tIn = k => el('input.input.lv-time', { type: 'time', value: fmt.hhmm(x[k]), onchange: e => { const v = e.target.value.replace(':', ''); if (/^\d{4}$/.test(v)) { x[k] = v; ch(); } } });
    box.append(el('span.fgrp', el('span.lab', 'Time'), seg, x.win === 'custom' ? [tIn('from'), el('span.faint', '–'), tIn('to')] : null));
    box.append(el('span.fgrp', el('span.lab', 'Weekdays'), el('div.chips', DOWS.map(([d, l]) => el('button.chip' + (x.dows.includes(d) ? '.on' : ''), { onclick: () => { x.dows = x.dows.includes(d) ? x.dows.filter(y => y !== d) : x.dows.concat(d); ch(); } }, l)))));
    box.append(el('span.fgrp', el('span.lab', 'Roads'), el('div.chips', CLASSES.map(c => el('button.chip' + (x.classes.includes(c) ? '.on' : ''), { title: c + ' roads only', onclick: () => { x.classes = x.classes.includes(c) ? x.classes.filter(y => y !== c) : x.classes.concat(c); ch(); } }, SHORT[c])))));
    return box;
  }
  A.filter = { q, saveQ, apiQ, describeQ, filterBar, WINDOWS, CLASSES, SHORT, DOWS };
})();
