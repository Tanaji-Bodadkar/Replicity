'use strict';
// Traffic tile providers (labels, key needs, tile URL builders). Kept apart from capture.js so that modules which only
// need the labels (export dataset, dashboard) can load without Electron, for example in the analytics worker.
const PROVIDERS = {
  google: {
    label: 'Google Maps traffic layer (research use)',
    needsKey: false,
    overlay: false,
    traffic: (z, x, y, o) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=m,traffic&x=${x}&y=${y}&z=${z}&hl=${o.labels || 'en'}`,
    normal: (z, x, y, o) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=m&x=${x}&y=${y}&z=${z}&hl=${o.labels || 'en'}`,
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
    label: 'Simulated test tiles (development only)', needsKey: false, overlay: false, simulated: true,
    traffic: (z, x, y, o) => `${base}/traffic/${z}/${x}/${y}.png?t=${encodeURIComponent(o.slotIso || '')}`,
    normal: (z, x, y) => `${base}/normal/${z}/${x}/${y}.png`,
  };
}

module.exports = { PROVIDERS };
