'use strict';
/* The in-application manual and methodology, as a structured block model. One source feeds the Manual window, the
   Methods & References screen, and the HTML / PDF / DOCX downloads, so the written documentation cannot drift from the
   app. The text is in manualtext.js, the diagrams in manualdiagrams.js; chapter 8, the reference register and the
   calculation manual are generated from the metric registry (modules/explain/lib/metrics/registry.js). Shared by the renderer
   (window.ArgusManual), the main process (require) and the tests (UMD). Pure: no I/O, no DOM.

   Block types: { t:'h2'|'h3', text, id? }, { t:'p', text }, { t:'ul'|'ol', items:[] }, { t:'note', text },
   { t:'code', text }, { t:'table', head:[], rows:[[]] }, { t:'metric', id }, { t:'more', title, blocks } (expandable),
   { t:'img', name, caption } (assets/manual/<name>.jpg), { t:'diagram', id, caption }, { t:'see', label, ids:[metric IDs] }.
   A document is { title, lead, chapters:[{ id, title, sections:[{ id, title, blocks }], blocks }] }; `blocks` holds
   the whole chapter, each section beginning with an h2 that carries the section's ID. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../explain/lib/metrics/registry'), require('./manualtext'), require('./manualdiagrams'));
  else root.ArgusManual = factory(root.ArgusMetrics, root.ArgusManualText, root.ArgusManualDiagrams);
})(typeof self !== 'undefined' ? self : this, function (M, TEXT, DIAGRAMS) {

  const h2 = text => ({ t: 'h2', text });
  const h3 = text => ({ t: 'h3', text });
  const p = text => ({ t: 'p', text });
  const ul = items => ({ t: 'ul', items });
  const ol = items => ({ t: 'ol', items });
  const note = text => ({ t: 'note', text });
  const code = text => ({ t: 'code', text });
  const table = (head, rows) => ({ t: 'table', head, rows });
  const more = (title, blocks) => ({ t: 'more', title, blocks });
  const img = (name, caption) => ({ t: 'img', name, caption });
  const diagram = (id, caption) => ({ t: 'diagram', id, caption });
  const see = (label, ids) => ({ t: 'see', label, ids });
  const BLOCKS = { h2, h3, p, ul, ol, note, code, table, more, img, diagram, see };
  const PICTURES_NOTE = 'The pictures show a sample project with simulated values, not real traffic.';

  // ---------------- User manual ----------------
  // Chapters are numbered here, in order, so adding or moving one never leaves a wrong number behind.
  function manual() {
    const S = TEXT.sections(BLOCKS);
    const made = {
      '*metrics': () => metricChapters().map(c => ({ id: c.id, title: c.title, blocks: c.blocks })),
      '*glossary': () => [{ id: 'terms-az', title: 'Terms from A to Z', blocks: glossaryChapter().blocks }],
      '*references': () => [{ id: 'references', title: 'References', blocks: referencesChapter().blocks }],
    };
    const chapters = TEXT.CHAPTERS.map(([id, title, list], i) => {
      const secs = list.flatMap(x => (made[x] ? made[x]() : [S[x]]));
      return { id, title: `${i + 1}. ${title}`, sections: secs, blocks: secs.flatMap(x => [{ t: 'h2', text: x.title, id: x.id }, ...x.blocks]) };
    });
    return {
      title: 'Replicity | Argus — User Manual',
      lead: 'For first-time users and for experienced engineers. Each chapter starts in plain language; technical details can be opened where you need them. ' + PICTURES_NOTE,
      chapters,
    };
  }

  // Where a name used elsewhere in the app leads: 'Dashboard', 'Wards and links', a section or chapter ID, or
  // 'metric:<ID>' for the entry of a figure. Returns { chapter, section, metric } or null when nothing matches.
  function locate(name, chapters) {
    const list = chapters || manual().chapters, s = String(name || '').trim().toLowerCase();
    if (!s) return null;
    const bare = x => x.title.replace(/^\d+\.\s*/, '').toLowerCase();
    if (s.startsWith('metric:')) {
      for (const c of list) for (const x of c.sections) { const b = x.blocks.find(k => k.t === 'metric' && k.id.toLowerCase() === s.slice(7)); if (b) return { chapter: c, section: x, metric: b.id }; }
      return null;
    }
    const all = list.flatMap(c => [{ chapter: c, section: null, x: c }, ...c.sections.map(x => ({ chapter: c, section: x, x }))]);
    for (const ok of [k => k.x.id === s, k => bare(k.x) === s, k => bare(k.x).startsWith(s), k => bare(k.x).includes(s)]) {
      const hit = all.find(ok);
      if (hit) return { chapter: hit.chapter, section: hit.section, metric: null };
    }
    return null;
  }
  function chapterFor(name, chapters) { const list = chapters || manual().chapters, hit = locate(name, list); return hit ? hit.chapter : list[0]; }

  // The words of some blocks, for the search.
  function textOf(blocks) {
    const out = [];
    for (const b of blocks) {
      if (b.t === 'metric') { const e = M.get(b.id); if (e) out.push(e.name, e.id, e.simple, e.tech, e.purpose, e.formula, e.example, e.unit); }
      else if (b.t === 'diagram') { const d = DIAGRAMS.get(b.id); out.push(b.caption, ...(d ? d.text : [])); }
      else if (b.t === 'see') out.push(b.label, ...b.ids.map(id => (M.get(id) || {}).name));
      else {
        out.push(b.title, b.text, b.caption, ...(b.items || []), ...(b.head || []), ...(b.rows || []).flat());
        if (b.blocks) out.push(textOf(b.blocks));
      }
    }
    return out.filter(Boolean).join(' · ');
  }
  // Searches the sections (and the single figures of chapter 8): the exact phrase first; when nothing has it, the
  // places that contain every word. Hits in a title come first. Returns [{ chapter, section, metric, title, text, at, len }].
  function search(q, chapters) {
    const ql = String(q || '').trim().toLowerCase();
    if (!ql) return [];
    const items = [];
    for (const c of chapters || manual().chapters) for (const x of c.sections) {
      const rest = x.blocks.filter(b => b.t !== 'metric');
      if (rest.length) items.push({ chapter: c, section: x, metric: null, title: x.title, text: textOf(rest) });
      for (const b of x.blocks) if (b.t === 'metric') { const e = M.get(b.id); items.push({ chapter: c, section: x, metric: b.id, title: e.name, text: textOf([b]) }); }
    }
    for (const x of items) x.low = (x.title + ' · ' + x.text).toLowerCase();
    const words = ql.split(/\s+/), inTitle = x => x.title.toLowerCase().includes(ql) || words.every(w => x.title.toLowerCase().includes(w));
    let hits = items.filter(x => x.low.includes(ql)), key = ql;
    if (!hits.length && words.length > 1) { hits = items.filter(x => words.every(w => x.low.includes(w))); key = words[0]; }
    return hits.map((x, i) => ({ x, i, r: x.metric && M.get(x.metric).supported === false ? 3 : x.title.toLowerCase() === ql ? 0 : inTitle(x) ? 1 : 2 })).sort((a, b) => a.r - b.r || a.i - b.i)
      .map(({ x }) => { const full = x.title + ' · ' + x.text; return { chapter: x.chapter, section: x.section, metric: x.metric, title: x.title, text: full, at: x.low.indexOf(key), len: key.length }; });
  }

  // ---------------- Calculation manual (generated from the registry) ----------------
  function catOrder() {
    return ['study-area', 'collection', 'congestion', 'temporal', 'corridor', 'junction', 'hotspot', 'ward', 'link', 'context', 'quality', 'validation', 'subpath', 'traveltime', 'capture', 'schedule', 'param'];
  }
  function metricChapters() {
    const cats = M.CATEGORIES, seen = new Set(catOrder());
    return catOrder().concat(Object.keys(cats).filter(c => !seen.has(c))).map(c => ({ id: 'calc-' + c, title: cats[c] || c, blocks: M.list({ cat: c }).map(e => ({ t: 'metric', id: e.id })) })).filter(c => c.blocks.length);
  }
  function calcManual() {
    const chapters = [{ id: 'calc-intro', title: 'How Argus calculates results', blocks: [
      p('This chapter documents every figure Argus calculates. For each one it gives a simple definition, what it is for, the data and formula behind it, a worked example, how to interpret it, its assumptions and limitations, and where the method comes from. A reader can reproduce any figure by hand using the same inputs.'),
      note('Methodology version ' + (M.VERSION) + '. Figures keep the methodology version they were produced with. "Custom" means a method developed for Argus; it is marked as such and not presented as an outside standard.'),
    ] }];
    chapters.push(...metricChapters());
    return { title: 'How Argus Calculates Results', lead: 'The methodology behind every figure, generated from the live metric registry.', chapters };
  }

  // The A–N fields of one metric (brief §9), from the registry. Plain strings, ready for any renderer.
  function metricRecord(id) {
    const e = M.get(id);
    if (!e) return null;
    const ref = (e.refs || []).map(r => { const x = (M.REFERENCES[r] || {}); return `${x.title || r}${x.author ? ' — ' + x.author : ''}${x.year ? ' (' + x.year + ')' : ''} [${x.status || 'pending'}]`; });
    const vars = e.formulaText || (e.inputs || []).map(i => `${i.name}: ${i.meaning}`).join('; ');
    const interp = interpretationOf(e), none = e.param ? 'Not a calculated figure.' : 'Not calculated by Argus.';
    return {
      id: e.id, name: e.name, unit: e.unit || '—', level: e.levelLabel, method: e.methodLabel, custom: isCustom(e), news: M.newsText(e),
      fields: [
        ['A. Simple definition', e.simple],
        ['B. Purpose', e.purpose],
        ['C. Required input data', (e.inputs && e.inputs.length) ? e.inputs.map(i => `${i.name} (${i.meaning})`).join('; ') : '—'],
        ['D. Source of input data', e.source],
        ['E. Mathematical formula', e.formula],
        ['F. Variables', vars || '—'],
        ['G. Units', e.unit || '—'],
        ['H. How to compute it by hand', howTo(e)],
        ['I. Worked example', e.example || (e.param ? 'Not a calculated figure.' : '—')],
        ['J. Interpretation', interp],
        ['K. Assumptions', e.assumptions.length ? e.assumptions.join(' ') : none],
        ['L. Limitations', e.limitations.length ? e.limitations.join(' ') : none],
        ['M. Reference', ref.length ? ref.join(' · ') : 'None — standard arithmetic or an Argus method.'],
        ['N. Implementation', e.supported === false ? 'Not calculated by Argus.' : `${e.method} — function ${e.fn} in ${e.file}.`],
      ],
    };
  }
  function isCustom(e) { return e.label === 'argus-derived' || e.label === 'empirical-threshold'; }
  function howTo(e) {
    if (e.supported === false) return 'Not computed by Argus.';
    const steps = ['Collect the input data listed above for the selection you are interested in.'];
    if (e.agg === 'mean' || /mean/i.test(e.formula)) steps.push('Add the values and divide by how many there are.');
    steps.push('Apply the formula in row E, substituting the actual input values.');
    if (e.rounding) steps.push('Round the result: ' + e.rounding + '.');
    return steps.join(' ');
  }
  function interpretationOf(e) {
    if (e.param) return `Default: ${e.param.def}. Range: ${e.param.range}.${e.param.up ? ' Higher: ' + e.param.up : ''}${e.param.down ? ' Lower: ' + e.param.down : ''} Effect on the results: ${e.param.effect}`;
    const base = e.level === 'observed' || e.level === 'api' ? 'This is read directly from the data, not calculated.'
      : e.level === 'estimated' ? 'This is an approximation; read it with its assumptions in mind.'
        : e.level === 'proxy' ? 'This stands in for a quantity Argus cannot observe directly.'
          : 'A higher value means more of what the figure measures.';
    return base + ' Argus does not judge the value good, bad, high or low; compare it across times, places or against your own reference.';
  }

  // ---------------- Reference register ----------------
  function references() {
    const refs = M.REFERENCES;
    const rows = Object.entries(refs).map(([id, r]) => [r.title + (r.author ? ' — ' + r.author : ''), r.year || '', r.status || 'pending', r.url || '', r.relevance || '']);
    return { title: 'Scientific & technical references', lead: 'Every source cited by a method, with its verification status. Nothing is cited as supporting a method unless it was checked on the access date.', rows };
  }

  // ---------------- Glossary ----------------
  function glossary() {
    const terms = [
      ['95th percentile', 'The value that 95 of 100 readings do not exceed.'],
      ['Access token', 'The key of your Mapbox account that Argus sends with each request. It is stored encrypted and never shown again.'],
      ['API', 'The way one program asks another for data over the internet, here Argus asking Mapbox.'],
      ['Base map', 'The normal, no-traffic map Argus fetches once per area, so it can tell traffic colours apart from the map itself.'],
      ['Buffer index', 'How much extra time to plan, as a share of the average travel time, so that 95 of 100 drives arrive on time.'],
      ['Capture', 'What you set up to be collected: a source, the subpaths or the area, and the times. It has an ID such as C0001.'],
      ['Capture interval', 'The minutes between two rounds of a session.'],
      ['Chainage bin', 'A 20 m step along a road. Each bin keeps the worst traffic colour matched to it in a snapshot.'],
      ['Completeness', 'The share of the planned snapshots of a day that were taken, averaged over the days.'],
      ['Congested road length', 'The length of road coloured slow or worse in a snapshot, after matching colours to roads.'],
      ['Congestion index (CI)', 'Average severity of the coloured road pixels on a 0–3 scale (free 0, slow 1, heavy 2, severe 3).'],
      ['Corridor', 'A named road or route made of several links, ranked by how long and how often it congests.'],
      ['Coverage', 'The share of a road, ward or route that showed any traffic colour in a snapshot (how much was observed).'],
      ['Delay', 'Travel time minus typical time. Positive: slower than usual; negative: faster.'],
      ['Derived', 'A figure calculated from observed data with a stated formula.'],
      ['Estimated', 'A figure that rests on an assumption, marked as such.'],
      ['Free flow', 'Traffic moving normally (green). Only roads that actually showed green are counted as free — not roads with no colour.'],
      ['Free-flow time', 'The travel time on an empty road. Mapbox does not give it; Argus does not show one as if it did.'],
      ['Hotspot', 'A place where congestion recurs across many snapshots.'],
      ['HSV', 'A way of describing colour by hue, saturation and value; Argus uses it to sort pixels into traffic classes.'],
      ['km-hours', 'Congested length multiplied by how long it lasted — a measure of total congestion over time.'],
      ['Link', 'A stretch of road between two junctions, with a stable identity across the study.'],
      ['Low-traffic reference time', 'The median of your own readings at night (23:00 to 05:00 by default), used as an estimate for an empty road.'],
      ['Map matching', 'Assigning each coloured pixel to the nearest road (within 22 m).'],
      ['Observed', 'A figure read directly from the map, the clock or the downloaded files — not calculated.'],
      ['Observed road length', 'The length of road that showed any traffic colour in a snapshot. Roads with no colour are missing data.'],
      ['OpenStreetMap (OSM)', 'The free, community-made map Argus uses for the road network, junctions, land use and places.'],
      ['Planning time index (PTI)', '95th percentile of the travel time ÷ low-traffic reference time. An estimate.'],
      ['Proxy', 'A stand-in for something Argus cannot measure directly — colour classes stand in for relative speed.'],
      ['Reading', 'One answer of Mapbox: the travel time of one subpath in one round.'],
      ['Recurrence / frequency', 'How often a road, ward or spot was congested out of its valid observations.'],
      ['Request', 'One question to Mapbox. A reading can need several requests when the first ones fail.'],
      ['Round', 'One collection of everything a capture covers: one snapshot, or one reading for each subpath.'],
      ['Route', 'A name shared by subpaths that belong together. Also the line Mapbox chooses for a subpath.'],
      ['Session', 'One collection period of a capture, for example Monday 08:00 to 11:00.'],
      ['Severity (slow / heavy / severe)', 'The three congested colour classes, from amber (slow) to dark red (severe or stopped).'],
      ['Simulated', 'Tiles produced by the development simulator, never real traffic.'],
      ['Snapshot / frame', 'One picture of the traffic map, taken at a scheduled time.'],
      ['Spot', 'A cluster of congested pixels detected in a single snapshot.'],
      ['Study area', 'The boundary you drew or imported; everything outside it is ignored.'],
      ['Subpath', 'A drive from a start to an end point that you define.'],
      ['Travel Time Index (TTI)', 'Average travel time ÷ low-traffic reference time. 1.30 means 30 % longer than on an empty road. An estimate in Argus.'],
      ['Typical time', 'What Mapbox expects under typical conditions, without the live traffic. It changes during the day.'],
      ['Via point', 'A point the route of a subpath must pass, set when the shortest route is not the one you mean.'],
      ['Ward', 'An administrative sub-area imported as a boundary, used for ward-level results.'],
      ['WCI (ward / area congestion index)', 'A 0–100 severity-weighted share of the observed road length (free 0, slow 0.4, heavy 0.75, severe 1).'],
    ];
    return { title: 'Glossary', lead: 'Plain-language definitions of the terms used in Argus.', terms };
  }

  // References and glossary as block chapters, so every export path handles only blocks.
  function referencesChapter() {
    const r = references();
    return { id: 'references', title: r.title, blocks: [p(r.lead), table(['Reference', 'Year', 'Status', 'Link', 'Relevance to Argus'], r.rows)] };
  }
  function glossaryChapter() {
    const g = glossary();
    return { id: 'glossary', title: g.title, blocks: [p(g.lead), table(['Term', 'Meaning'], g.terms)] };
  }

  // The document for download (HTML / PDF / DOCX): the whole manual with every figure, the glossary and the references.
  function fullDoc() {
    const man = manual();
    return { title: 'Replicity | Argus — User & Methodology Manual', lead: man.lead, chapters: man.chapters };
  }

  return { manual, locate, chapterFor, search, textOf, diagram: DIAGRAMS.get, calcManual, fullDoc, metricRecord, references, glossary, referencesChapter, glossaryChapter, catOrder, _blocks: BLOCKS };
});
