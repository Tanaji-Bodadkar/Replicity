'use strict';
/* Diagrams of the manual as SVG text, for the window and for the HTML and PDF downloads. `text` says the same in words:
   it is read by screen readers and printed in the Word document. Built from constants only, no project data. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusManualDiagrams = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const NAVY = '#12263A', INK = '#13202D', INK2 = '#566779', LINE = '#C3CCD6', PLANE = '#F3F5F8', ORANGE = '#E8952B', BLUE = '#257DE0', RED = '#D9382E', DARK = '#8E1B1B', GREEN = '#1FA971';
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const t = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 12}" font-weight="${o.bold ? 600 : 400}" fill="${o.fill || INK}" text-anchor="${o.at || 'middle'}">${esc(s)}</text>`;
  const box = (x, y, w, h, title, sub = [], o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${o.fill || '#FFFFFF'}" stroke="${o.stroke || LINE}" stroke-width="1.2"/>` + t(x + w / 2, y + (sub.length ? 21 : h / 2 + 4), title, { bold: true, fill: o.ink || NAVY }) + sub.map((s, i) => t(x + w / 2, y + 38 + i * 15, s, { size: 11, fill: o.ink || INK2 })).join('');
  const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${INK2}" stroke-width="1.4" marker-end="url(#ma)"/>`;
  const svg = (id, w, h, label, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}" font-family="Inter, 'Segoe UI', Arial, sans-serif"><defs><marker id="ma" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="${INK2}"/></marker></defs>${body}</svg>`;

  const D = {
    dataflow: {
      text: ['Traffic map tiles and answers of the Mapbox Directions API are collected by the capture runner.', 'The capture runner writes snapshots, readings and the history of the rounds to the project folder.', 'The analysis reads the project folder and works out roads, wards, links, subpaths and travel times.', 'Screens, explanations and exports show the results of the analysis.'],
      draw: () => box(10, 20, 150, 62, 'Traffic map', ['pictures with', 'colour classes']) + box(10, 118, 150, 62, 'Mapbox', ['travel time of', 'each subpath'])
        + arrow(160, 51, 198, 88) + arrow(160, 149, 198, 112) + box(200, 69, 120, 62, 'Capture runner', ['at the set times', 'in the background']) + arrow(320, 100, 353, 100)
        + box(355, 54, 130, 92, 'Project folder', ['snapshots', 'readings', 'history of rounds'], { fill: '#FDF1E1', stroke: ORANGE }) + arrow(485, 100, 518, 100)
        + box(520, 69, 90, 62, 'Analysis', ['formulas,', 'filters']) + arrow(610, 88, 645, 51) + arrow(610, 112, 645, 149)
        + box(647, 20, 118, 62, 'Screens', ['figures, charts,', 'explanations']) + box(647, 118, 118, 62, 'Exports', ['reports, tables,', 'GIS, video']),
      size: [775, 200],
    },
    schedule: {
      text: ['A recurring capture holds one session for each time window on each day, for example Monday 08:00 to 09:00 and Tuesday 08:00 to 09:00.', 'A session holds rounds, here one every 10 minutes: 08:00, 08:10 and so on to 09:00, which are 7 rounds.', 'A round holds one request for each subpath, spaced a fraction of a second apart.'],
      draw: () => {
        let b = t(12, 24, 'Capture', { at: 'start', bold: true }) + t(12, 40, 'recurring', { at: 'start', size: 11, fill: INK2 });
        ['Mon 08:00–09:00', 'Tue 08:00–09:00', 'Wed 08:00–09:00', 'Thu 08:00–09:00'].forEach((s, i) => { b += `<rect x="${130 + i * 155}" y="12" width="140" height="32" rx="6" fill="${i ? PLANE : '#E3EEFB'}" stroke="${i ? LINE : BLUE}"/>` + t(200 + i * 155, 32, s, { size: 11.5 }); });
        b += `<path d="M130 44 L130 78 M270 44 L735 78" stroke="${BLUE}" stroke-dasharray="3 3" fill="none"/>` + t(12, 104, 'Session', { at: 'start', bold: true }) + t(12, 120, 'rounds every 10 min', { at: 'start', size: 11, fill: INK2 }) + `<line x1="130" y1="100" x2="735" y2="100" stroke="${LINE}" stroke-width="2"/>`;
        ['08:00', '08:10', '08:20', '08:30', '08:40', '08:50', '09:00'].forEach((s, i) => { const x = 145 + i * 96; b += `<circle cx="${x}" cy="100" r="7" fill="${i === 1 ? ORANGE : BLUE}"/>` + t(x, 124, s, { size: 11 }); });
        b += `<path d="M234 107 L130 152 M248 107 L735 152" stroke="${ORANGE}" stroke-dasharray="3 3" fill="none"/>` + t(12, 178, 'Round 08:10', { at: 'start', bold: true }) + t(12, 194, 'one request each', { at: 'start', size: 11, fill: INK2 });
        ['subpath 1', 'subpath 2', 'subpath 3', 'subpath 4', 'subpath 5', '…'].forEach((s, i) => { b += `<rect x="${130 + i * 102}" y="162" width="92" height="28" rx="6" fill="#FDF1E1" stroke="${ORANGE}"/>` + t(176 + i * 102, 180, s, { size: 11.5 }); });
        return b;
      },
      size: [750, 206],
    },
    network: {
      text: ['Junctions divide a road into links.', 'A subpath runs from its start point to its end point and follows one or more links.', 'A route is a name for several subpaths that belong together, here subpath N1 followed by subpath N2.'],
      draw: () => {
        const xs = [60, 210, 330, 500, 690]; let b = `<line x1="30" y1="60" x2="720" y2="60" stroke="${LINE}" stroke-width="12" stroke-linecap="round"/>`;
        for (const x of xs.slice(1, 4)) b += `<line x1="${x}" y1="28" x2="${x}" y2="92" stroke="${LINE}" stroke-width="8"/><circle cx="${x}" cy="60" r="8" fill="#FFFFFF" stroke="${NAVY}" stroke-width="2"/>`;
        [['Link 1', 135], ['Link 2', 270], ['Link 3', 415], ['Link 4', 595]].forEach(([s, x]) => { b += t(x, 45, s, { size: 11, fill: INK2 }); });
        b += t(210, 20, 'junctions', { size: 11, fill: INK2 });
        const sp = (x1, x2, y, c, s) => `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${c}" stroke-width="5" stroke-linecap="round"/><circle cx="${x1}" cy="${y}" r="6" fill="#FFFFFF" stroke="${c}" stroke-width="3"/><circle cx="${x2}" cy="${y}" r="6" fill="${c}"/>` + t((x1 + x2) / 2, y + 20, s, { size: 11.5, bold: true });
        b += sp(80, 372, 118, BLUE, 'Subpath N1') + sp(392, 690, 118, ORANGE, 'Subpath N2');
        return b + `<path d="M80 158 L80 166 L690 166 L690 158" stroke="${NAVY}" fill="none" stroke-width="1.5"/>` + t(385, 184, 'Route: North road', { bold: true });
      },
      size: [750, 196],
    },
    matching: {
      text: ['The colour of every pixel is compared with the map without traffic and sorted into a class.', 'Each coloured pixel is assigned to the nearest road within 22 m.', 'The road is divided into steps of 20 m, and each step takes the worst class assigned to it.', 'Here 3 slow, 2 heavy and 1 severe step make 6 × 20 m = 120 m of congested road; 2 steps without colour are not observed.'],
      draw: () => {
        const c = [GREEN, GREEN, ORANGE, ORANGE, RED, DARK, RED, ORANGE, null, null]; let b = t(12, 34, 'Pixels', { at: 'start', bold: true }) + t(12, 106, 'Road steps', { at: 'start', bold: true }) + t(12, 122, '20 m each', { at: 'start', size: 11, fill: INK2 });
        c.forEach((k, i) => { const x = 120 + i * 60; if (k) for (let j = 0; j < 5; j++) b += `<rect x="${x + 5 + j * 10}" y="${22 + (j * 7 + i * 5) % 17}" width="8" height="8" fill="${j === 0 && i > 1 && i < 7 ? c[i - 1] : k}"/>`;
          b += `<rect x="${x}" y="90" width="57" height="20" rx="3" fill="${k || '#FFFFFF'}" stroke="${k || LINE}"${k ? '' : ' stroke-dasharray="3 3"'}/>` + t(x + 28, 126, ['free', 'free', 'slow', 'slow', 'heavy', 'severe', 'heavy', 'slow', 'no data', 'no data'][i], { size: 10.5, fill: INK2 }); });
        return b + arrow(400, 52, 400, 84) + t(410, 72, 'nearest road within 22 m', { at: 'start', size: 11, fill: INK2 }) + `<path d="M240 136 L240 143 L597 143 L597 136" stroke="${NAVY}" fill="none" stroke-width="1.5"/>` + t(418, 160, 'congested: 6 × 20 m = 120 m', { bold: true });
      },
      size: [750, 172],
    },
  };
  const get = id => (D[id] ? { text: D[id].text, svg: svg(id, D[id].size[0], D[id].size[1], D[id].text.join(' '), D[id].draw()) } : null);
  return { get, IDS: Object.keys(D) };
});
