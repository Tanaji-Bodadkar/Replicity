'use strict';
/* Two documentation screens and the shared document renderer (ARG-018 / ARG-020).
   - Methods: "How Argus calculates results" — every figure's methodology (from the registry), the reference
     register and the glossary, searchable, with HTML / PDF / Word download.
   - Data quality: how complete and how well-matched the data behind the current selection is, in plain language.
   Global: A.doc (block renderer), A.initMethods, A.initDataQuality. */
(function () {
  const { el, $, clear, icon, fmt, toast, busy, menu } = A;
  const MAN = window.ArgusManual;
  const MET = window.ArgusMetrics;
  const IN = window.ArgusInterpret;

  // ---------------- shared block renderer ----------------
  function block(b) {
    switch (b.t) {
      case 'h2': return el('h2', b.id ? { id: 'mn-' + b.id } : {}, b.text);
      case 'h3': return el('h3', b.text);
      case 'p': return el('p', b.text);
      case 'note': return el('div.doc-note', b.text);
      case 'code': return el('code.doc-code', b.text);
      case 'ul': return el('ul', b.items.map(i => el('li', i)));
      case 'ol': return el('ol', b.items.map(i => el('li', i)));
      case 'table': return el('table.doc-table', el('thead', el('tr', b.head.map(h => el('th', h)))), el('tbody', b.rows.map(r => el('tr', r.map((c, i) => b.link && i === b.link && c ? el('td', el('a.ex-link', { href: '#', onclick: ev => { ev.preventDefault(); argus.openExternal(c); } }, c)) : el('td', c))))));
      case 'metric': return metricCard(b.id);
      case 'more': return el('details.doc-more', el('summary', b.title), renderBlocks(b.blocks));
      case 'img': return el('figure.doc-fig', el('img', { src: `assets/manual/${b.name}.jpg`, alt: b.caption, loading: 'lazy' }), el('figcaption', b.caption));
      case 'diagram': return diagram(b);
      case 'see': return el('div.doc-see', el('span', b.label + ':'), b.ids.map(id => el('button.doc-chip', { type: 'button', 'data-metric': id, onclick: () => A.openManual('metric:' + id) }, (MET.get(id) || { name: id }).name)));
      default: return el('div');
    }
  }
  function renderBlocks(blocks) { const box = el('div'); for (const b of blocks) box.append(block(b)); return box; }

  // The drawing comes from modules/manual/lib/manualdiagrams.js (constants only) and is parsed as an SVG document, not as HTML.
  function diagram(b) {
    const d = MAN.diagram(b.id), svg = d && new DOMParser().parseFromString(d.svg, 'image/svg+xml').documentElement;
    return el('figure.doc-fig.doc-dia', svg ? document.importNode(svg, true) : null, el('figcaption', b.caption));
  }
  // The same entry folded: the name and the plain definition, the full record when it is opened.
  function metricEntry(id) {
    const e = MET.get(id), det = el('details.doc-entry', { id: 'mm-' + id, 'data-metric': id }, el('summary', el('b', e.name), e.unit ? el('span.doc-unit', e.unit) : null, el('span.doc-def', e.simple)));
    det.addEventListener('toggle', () => { if (det.open && det.children.length === 1) det.append(metricCard(id)); });
    return det;
  }

  // A full A–N methodology card for one metric, with its own info icon.
  function metricCard(id) {
    const rec = MAN.metricRecord(id); const e = MET.get(id);
    if (!rec || !e) return el('div');
    const card = el('div.doc-metric', { id: 'm-' + id, 'data-search': (rec.name + ' ' + id + ' ' + e.simple + ' ' + e.tech).toLowerCase() });
    card.append(el('h3', el('span', rec.name), A.explain.icon(id), el('span.doc-mc-id', rec.id)));
    card.append(el('div', { style: { marginBottom: '8px' } }, A.explain.levelBadge(e), ' ', el('span.ex-sub', { style: { display: 'inline' } }, rec.method + (rec.custom ? ' · custom Argus method' : ''))), rec.news ? el('p.ex-sub', rec.news) : '');
    card.append(el('table.doc-table', el('tbody', rec.fields.map(([k, v]) => el('tr', el('th', { style: { width: '180px' } }, k), el('td', v))))));
    return card;
  }
  A.doc = { renderBlocks, block, metricCard, metricEntry };

  function downloadMenu(anchor) {
    menu(anchor, [
      { label: 'Web page (HTML)', icon: 'globe', sub: 'Opens in any browser', onClick: () => dl('html') },
      { label: 'PDF document', icon: 'file', sub: 'For printing or sharing', onClick: () => dl('pdf') },
      { label: 'Word document (DOCX)', icon: 'edit', sub: 'Editable', onClick: () => dl('docx') },
    ]);
  }
  async function dl(format) {
    try { const r = await argus.docs.export(format); if (r) toast(`Saved ${r.target}`); }
    catch (e) { toast(e.message, 'err'); }
  }
  A.downloadManual = downloadMenu;

  // ---------------- Methods & References screen ----------------
  let methodsBuilt = false;
  function initMethods() {
    A.bus.on('view', v => { if (v === 'methods' && !methodsBuilt) buildMethods(); });
  }
  function buildMethods() {
    methodsBuilt = true;
    const root = $('#view-methods'); clear(root);
    const page = el('div.doc-page');

    const search = el('input', { type: 'search', placeholder: 'Search metrics and terms (e.g. congestion index, WCI, coverage)…', 'aria-label': 'Search', oninput: e => runSearch(e.target.value) });
    const hits = el('div.doc-hits');
    page.append(el('div.doc-head',
      el('div', el('h1.doc-h1', 'How Argus calculates results'),
        el('p.doc-lead', 'Every figure Argus produces, with its formula, inputs, a worked example, where the method comes from, and its limitations. Plus a reference register and a glossary.')),
      el('div.doc-actions', el('button.btn', { onclick: e => downloadMenu(e.currentTarget) }, icon('download', 's16'), 'Download manual', icon('down', 's14')))));
    page.append(el('div.doc-search', icon('search', 's16'), search));
    page.append(hits);

    // Table of contents (categories).
    const calc = MAN.calcManual();
    const toc = el('div.doc-toc');
    const sections = [];
    for (const chap of calc.chapters) {
      if (chap.id === 'calc-intro') { page.append(el('div.doc-sec', { id: chap.id }, renderBlocks(chap.blocks))); continue; }
      toc.append(el('a', { onclick: () => { const n = $('#' + chap.id); if (n) n.scrollIntoView({ behavior: 'smooth' }); } }, chap.title));
      const sec = el('div.doc-sec', { id: chap.id }, el('h2', chap.title), renderBlocks(chap.blocks));
      sections.push(sec);
    }
    // References and glossary.
    const refCh = MAN.referencesChapter(), glCh = MAN.glossaryChapter();
    refCh.blocks[1].link = 3; // make the URL column clickable
    toc.append(el('a', { onclick: () => $('#references').scrollIntoView({ behavior: 'smooth' }) }, 'References'));
    toc.append(el('a', { onclick: () => $('#glossary').scrollIntoView({ behavior: 'smooth' }) }, 'Glossary'));
    const refSec = el('div.doc-sec', { id: 'references' }, el('h2', refCh.title), renderBlocks(refCh.blocks));
    const glSec = el('div.doc-sec', { id: 'glossary' }, el('h2', glCh.title), renderBlocks(glCh.blocks));
    page.insertBefore(toc, hits.nextSibling);
    for (const s of sections) page.append(s);
    page.append(refSec, glSec);
    root.append(page);

    function runSearch(qRaw) {
      const q = (qRaw || '').trim().toLowerCase();
      let n = 0;
      for (const sec of sections) {
        let any = false;
        sec.querySelectorAll('.doc-metric').forEach(card => {
          const match = !q || (card.getAttribute('data-search') || '').includes(q);
          card.style.display = match ? '' : 'none';
          if (match) { any = true; n++; }
        });
        sec.style.display = any || !q ? '' : 'none';
      }
      // Glossary rows.
      glSec.querySelectorAll('tbody tr').forEach(tr => { const t = tr.textContent.toLowerCase(); const m = !q || t.includes(q); tr.style.display = m ? '' : 'none'; });
      refSec.querySelectorAll('tbody tr').forEach(tr => { const t = tr.textContent.toLowerCase(); tr.style.display = !q || t.includes(q) ? '' : 'none'; });
      hits.textContent = q ? `${n} metric${n === 1 ? '' : 's'} match “${qRaw}”.` : '';
    }
  }
  A.initMethods = initMethods;

})();
