'use strict';
// Exports of the Wards and Links screens (CSV, XLSX, GeoJSON, KML), built from the same column definitions
// as the main export (tables.js), so a column means the same thing in every format.
const T = require('./tables');
const csvReport = require('./csv-report');
const geoReport = require('./geojson-report');
const xlsxReport = require('./xlsx-report');
const aoi = require('../../../core/lib/aoi');

const xml = s => String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
// Five classes of a metric (0–1 shares or 0–100 index), from light to dark; grey for no data.
const RAMP = ['FDE7C8', 'F8B878', 'EE8A47', 'D2562C', '8C1C1C'];
const kmlColor = (hex, alpha) => (alpha + hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2)).toLowerCase(); // KML is aabbggrr
function classOf(v, max) { if (v == null) return -1; return Math.min(4, Math.max(0, Math.floor(v / max * 5))); }

// Attributes go in a KML Schema declared once (field names and display names), and each placemark carries only
// SimpleData values: a links file is about a third of the size it would be with a <Data><displayName> per value.
function schema(table, meta) {
  return `<Schema name="${table}" id="${table}">` + T.TABLES[table].cols.map(c =>
    `<SimpleField type="string" name="${xml(c.csv)}"><displayName>${xml(T.header(c, meta))}</displayName></SimpleField>`).join('') + '</Schema>';
}
function extended(table, row, meta) {
  return `<ExtendedData><SchemaData schemaUrl="#${table}">` + T.TABLES[table].cols.map(c => {
    const v = T.value(c, row, meta);
    return v == null || v === '' ? '' : `<SimpleData name="${xml(c.csv)}">${xml(typeof v === 'boolean' ? (v ? 'yes' : 'no') : v)}</SimpleData>`;
  }).join('') + '</SchemaData></ExtendedData>';
}
function ringsKml(poly) {
  const ring = r => `<coordinates>${r.map(p => `${p[0]},${p[1]}`).join(' ')}</coordinates>`;
  return `<Polygon><outerBoundaryIs><LinearRing>${ring(poly[0])}</LinearRing></outerBoundaryIs>${poly.slice(1).map(h => `<innerBoundaryIs><LinearRing>${ring(h)}</LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
}
// what: 'wards' | 'links'; d: { meta, wards, links, wardFeatures, linkGeometry }; metric: key of the row
function kml(d, what, metric) {
  const m = d.meta;
  const styles = [];
  const fill = what === 'wards';
  RAMP.forEach((c, i) => styles.push(`<Style id="c${i}"><LineStyle><color>${kmlColor(c, 'ff')}</color><width>${fill ? 1.5 : 3}</width></LineStyle><PolyStyle><color>${kmlColor(c, 'b3')}</color></PolyStyle></Style>`));
  styles.push(`<Style id="nodata"><LineStyle><color>ff9aa6b2</color><width>${fill ? 1 : 1.5}</width></LineStyle><PolyStyle><color>40d9dee5</color></PolyStyle></Style>`);
  const out = [];
  if (what === 'wards') {
    const max = metric === 'wci' ? 100 : 1;
    const byId = new Map((d.wards || []).map(w => [w.ward_id, w]));
    for (const f of d.wardFeatures || []) {
      const w = byId.get(f.id);
      if (!w) continue;
      const k = classOf(w[metric], max);
      const polys = aoi.polygonsOf(aoi.orient(f.geometry));
      const geom = polys.length === 1 ? ringsKml(polys[0]) : `<MultiGeometry>${polys.map(ringsKml).join('')}</MultiGeometry>`;
      out.push(`<Placemark><name>${xml(w.name)}</name><description>${xml(`${w.ward_id} · WCI ${w.wci ?? 'no data'}`)}</description><styleUrl>#${k < 0 ? 'nodata' : 'c' + k}</styleUrl>${extended('wards', w, m)}${geom}</Placemark>`);
    }
  } else {
    const byId = new Map((d.links || []).map(l => [l.id, l]));
    for (const g of d.linkGeometry || []) {
      const l = byId.get(g.id);
      if (!l) continue;
      const k = classOf(l.ranked ? l[metric] : null, metric === 'index' ? 100 : 1);
      const coords = [];
      for (let i = 0; i < g.g.length; i += 2) coords.push(`${g.g[i + 1]},${g.g[i]}`);
      out.push(`<Placemark><name>${xml(l.name || l.ref || l.id)}</name><description>${xml(`${l.id} · ${l.functional}`)}</description><styleUrl>#${k < 0 ? 'nodata' : 'c' + k}</styleUrl>${extended('links', l, m)}<LineString><tessellate>1</tessellate><coordinates>${coords.join(' ')}</coordinates></LineString></Placemark>`);
    }
  }
  const title = `${m.project.name} – ${what === 'wards' ? 'wards' : 'links'} (${metric})`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(title)}</name><description>${xml(`${m.filterText}. Colour: ${metric}, five equal classes from light (low) to dark (high); grey = no valid data. Source: Replicity Argus ${m.appVersion || ''}; roads © OpenStreetMap contributors (ODbL).`)}</description>${schema(what === 'wards' ? 'wards' : 'links', m)}${styles.join('')}<Folder><name>${what === 'wards' ? 'Wards' : 'Links'}</name>${out.join('')}</Folder></Document></kml>\n`;
}

// kind: wards-csv | wards-xlsx | wards-geojson | wards-kml | links-csv | links-xlsx | links-geojson | links-kml
function build(kind, d, opts = {}) {
  const [what, fmt] = kind.split('-');
  if (fmt === 'csv') return { ext: 'csv', data: csvReport.tableCsv(d, what === 'wards' ? 'wards' : 'links', { bom: true }) };
  if (fmt === 'xlsx') return { ext: 'xlsx', data: xlsxReport.linkWorkbook(d, { charts: true }) };
  if (fmt === 'geojson') {
    const r = geoReport.build(d, { layers: [what === 'wards' ? 'ward' : 'link'], mode: 'single', baseName: `${what}` });
    return { ext: 'geojson', data: Object.values(r.files)[0] || JSON.stringify({ type: 'FeatureCollection', features: [] }) };
  }
  if (fmt === 'kml') return { ext: 'kml', data: kml(d, what, opts.metric || (what === 'wards' ? 'wci' : 'freq')) };
  throw new Error('Unknown export ' + kind);
}

module.exports = { build, kml };
