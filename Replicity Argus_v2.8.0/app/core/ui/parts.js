'use strict';
/* The parts (modules) of the program as the window sees them: which of them work, what stands in for one that does not, and
   the list of them (Settings → Parts of the program). A fault is written to the log with the name of its part and the
   place in the code, so that the people who look after that part find it. */
(function () {
  const { el, $, $$, clear, icon, toast, modal } = A;
  const by = new Map(), told = new Map();
  const text = e => String((e && e.message) || e || 'Unknown error').split('\n')[0].replace(/^Uncaught (\(in promise\) )?/, '');
  // "modules/hotspots/ui/hotspots.js:12" from the stack of an error.
  const placeOf = e => { const m = /\b((?:modules|core)\/[\w./-]+\.js)(?:\?[^:)]*)?:(\d+)/.exec(String((e && e.stack) || '')); return m ? `${m[1]}:${m[2]}` : ''; };
  const P = A.parts = {
    list: [],
    set(list) { P.list = list; by.clear(); for (const p of list) by.set(p.id, Object.assign(p, { faults: 0, last: null })); },
    get: id => by.get(id) || null,
    ok: id => { const p = by.get(id); return !!p && p.state === 'on'; },
    // The part a piece of code belongs to: from the address of its script. x: an error, a stack or an address.
    of(x) { const m = /\/modules\/([a-z][a-z0-9]*)\//.exec(String((x && x.stack) || x || '')); return m ? m[1] : null; },
    message(id) {
      const p = by.get(id);
      return `The part "${p ? p.name : id}" of Argus is not working, so this is not available. Everything else can be used.${p && p.error ? ` Reason: ${p.error}` : p ? '' : ' Reason: its folder is missing.'}`;
    },
    say(id) { toast(P.message(id), 'err'); },
    // Something went wrong in a part that goes on working. quiet: not shown, only logged and listed.
    fault(id, where, e, quiet) {
      const p = by.get(id), what = text(e), at = placeOf(e), key = `${id}|${where}|${what}`, now = Date.now();
      if (p) { p.faults++; p.last = { what, at, where, time: now }; }
      console.error(`[${id || 'core'}] ${where}: ${what}`, e);
      if (now - (told.get(key) || 0) < 60000) return;   // the same fault once a minute
      told.set(key, now);
      argus.partFault(id || 'core', where, `${what}${at ? ` (${at})` : ''}`).catch(() => {});
      if (!quiet) toast(p ? `${p.name}: ${what}` : what, 'err');
    },
    // Switches a part off for this session: its screens say so and everything it offers to others is replaced (contracts.js).
    off(id, where, e) {
      const p = by.get(id);
      if (!p || p.state === 'off') return;
      const at = placeOf(e);
      Object.assign(p, { state: 'off', where, error: text(e) + (at ? ` (${at})` : '') });
      console.error(`[${id}] switched off (${where})`, e);
      argus.partFault(id, where, p.error).catch(() => {});
      A.bus.drop(id);
      P.mark(p);
    },
    // What is seen of a part that is off: its screens and its places in the frame of the window.
    mark(p) {
      for (const v of p.views || []) { const s = $('#view-' + v.id); if (s) failedScreen(s, p, v.label); }
      for (const n of $$(`[data-part="${p.id}"]`)) {
        n.classList.add('part-off'); n.title = `${p.name}: not working`;
        if (n.id === 'chat') failedScreen(n, p, p.name);
        else if (n.classList.contains('cap-pill')) clear(n).append(icon('warn', 's14'), el('span', `${p.name}: not working`));
      }
      if (A.shell) A.shell.rail();
    },
    dialog, placeOf,
  };
  const reason = p => el('details.part-why', el('summary', 'Details for the people who look after this part'),
    el('pre.selectable', `Part: ${p.id} (app/modules/${p.id})\nStopped at: ${p.where || '–'}\nReason: ${p.error || '–'}`),
    el('button.btn.sm.ghost', { onclick: () => argus.openLogs() }, icon('folder', 's14'), 'Open log folder'));
  function failedScreen(box, p, label) {
    clear(box).append(el('div.part-failed', icon('warn'), el('h2', `${label} is not working`),
      el('p', `The part "${p.name}" of Argus has a fault and was switched off. Your data is not affected, and all other parts can be used.`), reason(p),
      el('button.btn', { onclick: () => dialog() }, 'Parts of the program')));
  }

  // The list of all parts with their state.
  function dialog() {
    const state = p => (p.state !== 'on' ? ['err', 'Not working'] : p.faults ? ['warn', `Working, ${p.faults} error${p.faults === 1 ? '' : 's'}`] : ['ok', 'Working']);
    // What needs attention comes first. A part that others use and that has no folder is not in the list of the program.
    const rank = p => (p.state !== 'on' ? 0 : p.faults ? 1 : 2), shown = P.list.slice().sort((a, b) => rank(a) - rank(b)), off = P.list.filter(p => p.state !== 'on').length;
    const lost = [...new Set(P.list.flatMap(p => [...(p.needs || []), ...(p.uses || [])]))].filter(id => !by.has(id)).sort();
    const m = modal({
      title: 'Parts of the program', sub: [off || lost.length ? '' : `All ${P.list.length} parts working`, off ? `${off} of ${P.list.length} parts not working` : '', lost.length ? `${lost.length} missing` : ''].filter(Boolean).join(' · '), cls: 'partsm',
      body: el('div.parts-list', lost.map(id => el('div.part', { 'data-part-row': id }, el('div.part-n', el('b', id), el('span.badge.err', 'Missing')), el('div.faint', `The folder app/modules/${id} does not exist. Other parts work without what it offers.`))), shown.map(p => {
        const [cls, label] = state(p);
        return el('div.part', { 'data-part-row': p.id }, el('div.part-n', el('b', p.name), el('span.badge.' + cls, label)), el('div.faint', p.about),
          p.state !== 'on' ? reason(p) : p.last ? el('div.part-last.selectable', `Last error: ${p.last.what}${p.last.at ? ` (${p.last.at})` : ''}`) : null);
      })),
      footer: [el('button.btn', { onclick: () => argus.openLogs() }, icon('folder', 's14'), 'Open log folder'), el('div.spacer'), el('button.btn.primary', { onclick: () => m.close() }, 'Close')],
    });
  }

  // Errors nobody caught. Those of a script that is being loaded switch its part off (loader.js).
  addEventListener('error', e => {
    if (!e.filename || /ResizeObserver loop/.test(e.message)) return;
    // A typing error has no place in its stack: the file and the line are in the event.
    const id = P.of(e.filename), err = e.error && placeOf(e.error) ? e.error : Object.assign(new Error(e.message), { stack: `${e.message}\n    at ${e.filename}:${e.lineno}` });
    if (id && A.loader && A.loader.loading(id)) P.off(id, 'ui', err);
    else P.fault(id, 'window', err);
  });
  addEventListener('unhandledrejection', e => { P.fault(P.of(e.reason), 'window', e.reason); });
})();
