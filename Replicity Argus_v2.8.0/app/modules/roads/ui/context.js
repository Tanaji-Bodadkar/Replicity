'use strict';
/* A.renderContext: what is around a place (road, junctions, land use, land cover, places), from argus.context.profile. */
(function () {
  const { el, icon, fmt } = A;

  const POI_ICON = { education: 'edu', health: 'health', religious: 'worship', market: 'shop', food: 'food', leisure: 'leisure', tourism: 'tourism', transit: 'transit', busstop: 'bus', parking: 'parking', civic: 'civic', finance: 'bank', office: 'office', events: 'events', industry: 'industry' };
  const POI_LABEL = { education: 'Education', health: 'Health', religious: 'Religious', market: 'Markets & shops', food: 'Food & hotels', leisure: 'Leisure', tourism: 'Tourism & heritage', transit: 'Transit hubs', busstop: 'Bus stops', parking: 'Parking & fuel', civic: 'Civic & govt', finance: 'Banks', office: 'Offices & IT', events: 'Event venues', industry: 'Industry' };
  A.POI_ICON = POI_ICON; A.POI_LABEL = POI_LABEL;
  const jnIcon = j => /Signal/.test(j.control) ? 'signal' : /Roundabout/.test(j.control) ? 'roundabout' : 'junction';

  // ---------- context panel ----------
  A.renderContext = function (p, opts = {}) {
    const box = el('div');
    if (!p) return box;
    if (!p.road && !p.landcover.length && !(p.junctions || []).length) {
      box.append(el('div.sect', el('div.notice', icon('info', 's16'), el('div', 'No OSM or land-cover context for this project yet. Open Capture → Context data and fetch it; every stored snapshot is then matched to roads.'))));
      return box;
    }
    if (opts.header) box.append(opts.header);
    const info = id => A.explain.icon(id, () => ({ fig: 'place', p, names: POI_LABEL }));
    // Road
    if (p.road) {
      const r = p.road;
      const tags = [r.classLabel, r.functional, r.highwayType, r.ref && !r.name ? null : r.ref, r.lanes ? `${r.lanes} lane${r.lanes > 1 ? 's' : ''}` : 'Lanes not mapped',
        r.divided ? 'Divided carriageway' : r.oneway ? 'One-way' : 'Undivided, two-way', r.maxspeed ? `Limit ${r.maxspeed}` : null, r.bridge ? 'Bridge / flyover' : null, r.surface ? `Surface: ${r.surface}` : null].filter(Boolean);
      box.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Road'),
        el('div.big-name.selectable', r.name || r.ref || `Unnamed ${r.classLabel.toLowerCase()}`),
        el('div.tags', tags.map(t => el('span.tagc', t)))));
    }
    // Junctions
    const js = (p.junctions || []).slice(0, 4);
    if (js.length) {
      const s = el('div.sect', el('div.sect-h', icon('junction', 's14'), 'Junctions nearby', info('ctx.junctions')));
      for (const j of js) s.append(el('div.jn', el('div.ic', icon(jnIcon(j), 's16')), el('div', el('div.t1', j.label), el('div.t2', `${j.shape} · ${j.control} · ${fmt.dist(j.dist)}${j.flyover ? ' · flyover above' : ''}`), j.hierarchy ? el('div.t2', j.hierarchy) : null)));
      box.append(s);
    }
    // Land use
    if ((p.landuse || []).length) {
      const un = (p.landuse.find(x => x.cls === 'unmapped') || {}).pct || 0;
      const s = el('div.sect', el('div.sect-h', icon('landuse', 's14'), `Land use within ${p.radius} m`, info('ctx.landuse'), el('span.r.faint', 'OpenStreetMap')));
      s.append(A.segBar(p.landuse.map(x => ({ label: x.label, color: x.color, pct: x.pct }))));
      if (un >= 70) s.append(el('div.note', `${Math.round(un)}% of this buffer has no land-use polygon in OSM; read it together with land cover and the places below.`));
      box.append(s);
    }
    // Land cover
    if ((p.landcover || []).length) {
      const s = el('div.sect', el('div.sect-h', icon('leaf', 's14'), `Land cover within ${p.radius} m`, info('ctx.landcover'), el('span.r.faint', 'ESA WorldCover 10 m')));
      s.append(A.segBar(p.landcover.map(x => ({ label: x.label, color: x.color, pct: x.pct }))));
      box.append(s);
    }
    // Places
    const counts = Object.entries((p.pois || {}).counts || {}).sort((a, b) => b[1] - a[1]);
    {
      const s = el('div.sect', el('div.sect-h', icon('pin', 's14'), `Places within ${p.radius} m`, info('ctx.places'), el('span.r.faint', `${(p.pois && p.pois.total) || 0} in OSM`)));
      if (counts.length) {
        s.append(A.barList(counts.slice(0, 8).map(([k, v]) => ({ label: POI_LABEL[k] || k, value: v, icon: POI_ICON[k], tip: `${POI_LABEL[k] || k} within ${p.radius} m` }))));
        const pl = el('div.places');
        for (const x of (p.pois.nearest || []).slice(0, 10)) pl.append(el('div.place', el('span.ic', icon(POI_ICON[x.cat] || 'pin', 's14')), el('span.nm', { title: `${x.name} (${x.sub})` }, x.name, el('small', x.sub)), el('span.d', fmt.dist(x.dist))));
        s.append(pl);
      } else s.append(el('div.faint', { style: { fontSize: '12px' } }, 'No mapped places in this buffer.'));
      box.append(s);
    }
    // Signals
    if ((p.signals || []).length) {
      const s = el('div.sect', el('div.sect-h', icon('spark', 's14'), 'Context signals', info('ctx.signals'), el('span.r.faint', 'preliminary')));
      for (const g of p.signals.slice(0, 6)) s.append(el('div.sig', el('div.t1', g.title, el('span.str.' + g.strength, g.strength)), el('div.t2', g.detail)));
      s.append(el('div.note', 'Signals combine the road, junctions and nearby land uses with the time of day. They are leads for site checks, not established causes.'));
      box.append(s);
    }
    return box;
  };
})();
