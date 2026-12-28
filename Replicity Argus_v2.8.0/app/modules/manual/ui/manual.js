'use strict';
/* Manual (F1): the chapters of modules/manual/lib/manualdoc.js with navigation, search and folded details. The figures of chapter 8
   come from the metric registry, so the texts are the same as behind the information icons.
   A.openManual(name): a chapter, a section ('Dashboard', 'Wards and links') or 'metric:<ID>'. When the manual is open
   already, it turns to that place. Downloads: HTML, PDF, editable Word. */
(function () {
  const { el, clear, icon, modal } = A;
  const MAN = window.ArgusManual;
  let open = null;   // { show(name), root } of the open window

  // The words around a match, cut at word boundaries, in the manual's own spelling.
  function excerpt(text, at, len) {
    let a = Math.max(0, at - 60), b = Math.min(text.length, at + len + 110);
    if (a > 0) a = text.indexOf(' ', a) + 1;
    if (a > at) a = at;
    if (b < text.length) b = Math.max(at + len, text.lastIndexOf(' ', b));
    return [a > 0 ? '… ' : '', text.slice(a, at), el('b', text.slice(at, at + len)), text.slice(at + len, b), b < text.length ? ' …' : ''];
  }
  // Marks the searched words in the open text and opens the folded parts that hold them.
  function mark(root, q) {
    if (!q) return null;
    const ql = q.toLowerCase(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('svg, button') && walk.currentNode.data.toLowerCase().includes(ql)) nodes.push(walk.currentNode);
    let first = null;
    for (const n of nodes.slice(0, 200)) {
      const i = n.data.toLowerCase().indexOf(ql), hit = n.splitText(i); hit.splitText(q.length);
      const m = el('mark', hit.data); hit.replaceWith(m); first = first || m;
      const d = m.closest('details'); if (d && !m.closest('summary')) d.open = true;
    }
    return first;
  }

  A.openManual = function (name) {
    if (open && open.root.isConnected) { open.show(name); return; }
    const chapters = MAN.manual().chapters, nav = el('nav', { 'aria-label': 'Chapters' }), art = el('article', { tabindex: -1 });
    let cur = null, last = '';
    const search = el('input', { type: 'search', placeholder: 'Search the manual…', 'aria-label': 'Search the manual', oninput: () => { const v = search.value.trim(); if (v) results(v); else page(cur || chapters[0]); } });
    const list = el('div');
    nav.append(el('div.doc-search', { style: { margin: '0 0 8px', position: 'static' } }, icon('search', 's16'), search), list);

    function drawNav() {
      clear(list);
      for (const c of chapters) {
        const on = c === cur;
        list.append(el('button' + (on ? '.on' : ''), { type: 'button', 'data-id': c.id, 'aria-current': on ? 'page' : null, onclick: () => { search.value = ''; page(c); } }, c.title));
        if (on && c.sections.length > 1) list.append(el('div.secs', c.sections.map(x => el('button', { type: 'button', 'data-sec': x.id, onclick: () => to(x.id) }, x.title))));
      }
    }
    // Figures are folded; everything else is rendered as it stands.
    function render(c) {
      const box = el('div');
      for (const b of c.blocks) box.append(b.t === 'metric' ? A.doc.metricEntry(b.id) : A.doc.block(b));
      return box;
    }
    const to = id => { const n = document.getElementById('mn-' + id); if (n) n.scrollIntoView({ block: 'start' }); };
    function page(c, o = {}) {
      cur = c; drawNav();
      const i = chapters.indexOf(c), body = render(c), step = (x, before) => (x ? el('button.btn.sm', { type: 'button', onclick: () => page(x) }, before ? '← ' : '', x.title, before ? '' : ' →') : el('span'));
      art.replaceChildren(el('h1.doc-h1', { style: { fontSize: '21px', marginBottom: '14px' } }, c.title), body, el('div.mn-next', step(chapters[i - 1], true), step(chapters[i + 1], false)));
      art.scrollTop = 0;
      const entry = o.metric && document.getElementById('mm-' + o.metric);
      if (entry) { entry.open = true; entry.scrollIntoView({ block: 'start' }); return; }
      const sec = o.section && document.getElementById('mn-' + o.section.id);
      if (o.q) { const m = mark(sec ? within(sec) : body, o.q); if (m) { m.scrollIntoView({ block: 'center' }); return; } }
      if (sec && o.section !== c.sections[0]) to(o.section.id);
    }
    // The blocks between one section heading and the next, taken into one element for the search marks.
    function within(h) { const box = el('div'); let n = h.nextSibling; h.after(box); while (n && n.tagName !== 'H2') { const x = n.nextSibling; box.append(n); n = x; } return box; }
    function results(q) {
      last = q;
      const hits = MAN.search(q, chapters);
      art.replaceChildren(el('h1.doc-h1', { style: { fontSize: '17px', marginBottom: '10px' } }, `${hits.length} place${hits.length === 1 ? '' : 's'} mention “${q}”`));
      if (!hits.length) art.append(el('div.doc-empty', 'Nothing found. Try a simpler word, or look in the glossary (chapter 13).'));
      for (const h of hits.slice(0, 60)) art.append(el('button.mn-hit', { type: 'button', onclick: () => { search.value = ''; page(h.chapter, { section: h.section, metric: h.metric, q: h.text.slice(h.at, h.at + h.len) }); } },
        el('b', h.title), el('div.w', h.metric ? `${h.chapter.title} › ${h.section.title}` : h.chapter.title), el('div.x', excerpt(h.text, h.at, h.len))));
      if (hits.length > 60) art.append(el('div.doc-empty', `${hits.length - 60} more. Add a word to narrow the search.`));
      art.scrollTop = 0;
    }
    function show(n) { const h = MAN.locate(n, chapters); search.value = ''; page(h ? h.chapter : chapters[0], h || {}); }

    // Methods is a screen of the open project, so the link is offered only when there is one.
    const methods = A.S.project && !(A.homeVisible && A.homeVisible())
      ? el('button.btn.sm', { title: 'Every figure with its formula, a worked example and its source', onclick: () => { m.close(); A.setView('methods'); } }, icon('edu', 's14'), 'Methods and references') : null;
    const m = modal({
      title: 'User manual', sub: `Replicity Argus ${A.S.settings ? A.S.settings.version : ''}`, cls: 'manual', body: [nav, art],
      header: el('div.row', { style: { gap: '8px', marginRight: '8px' } }, methods, el('button.btn.sm', { onclick: e => A.downloadManual(e.currentTarget) }, icon('download', 's14'), 'Download', icon('down', 's14'))),
    });
    open = { show, root: art };
    show(name);
  };
})();
