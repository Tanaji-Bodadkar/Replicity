'use strict';
// Traffic tile providers (labels, key needs, tile URL builders). Kept apart from capture.js so that modules which only
// need the labels (export dataset, dashboard) can load without Electron, for example in the analytics worker.
// view: the source draws the traffic into its own map and has every tile at double resolution too (o.scale 2), so that a
// snapshot can be shown as the source shows it (modules/trafficmap/lib/view.js).
const PROVIDERS = {
  google: {
    label: 'Google Maps traffic layer (research use)',
    needsKey: false,
    overlay: false,
    view: true,
    traffic: (z, x, y, o) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=m,traffic&x=${x}&y=${y}&z=${z}&hl=${o.labels || 'en'}${o.scale ? '&scale=' + o.scale : ''}`,
    normal: (z, x, y, o) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}&hl=${o.labels || 'en'}${o.scale ? '&scale=' + o.scale : ''}`,
  },
  tomtom: {
    label: 'TomTom Traffic Flow (licensed, needs API key)',
    needsKey: true,
    overlay: true,
    traffic: (z, x, y, o) => `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/${z}/${x}/${y}.png?key=${encodeURIComponent(o.key || '')}&tileSize=256`,
    normal: (z, x, y, o) => `https://api.tomtom.com/map/1/tile/basic/main/${z}/${x}/${y}.png?key=${encodeURIComponent(o.key || '')}&tileSize=256`,
  },
};
// Development and automated tests only: a local tile server with synthetic traffic (test/support/mock-tiles.js).
// It is never offered unless ARGUS_MOCK_TILES is set, and its data is labelled as simulated everywhere.
if (process.env.ARGUS_MOCK_TILES) {
  const base = process.env.ARGUS_MOCK_TILES.replace(/\/+$/, '');
  PROVIDERS.mock = {
    label: 'Simulated test tiles (development only)', needsKey: false, overlay: false, simulated: true, view: true,
    traffic: (z, x, y, o) => `${base}/traffic/${z}/${x}/${y}.png?t=${encodeURIComponent(o.slotIso || '')}${o.scale ? '&scale=' + o.scale : ''}`,
    normal: (z, x, y, o) => `${base}/normal/${z}/${x}/${y}.png${o.scale ? '?scale=' + o.scale : ''}`,
  };
}

module.exports = { PROVIDERS };
