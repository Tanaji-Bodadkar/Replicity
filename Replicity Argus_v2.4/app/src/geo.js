'use strict';
// Web Mercator tile maths and small geometry helpers shared by main-process modules.

const TILE = 256;
const R = 6378137;

function lon2x(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
function lat2y(lat, z) {
  const r = lat * Math.PI / 180;
  return (1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * Math.pow(2, z);
}
function x2lon(x, z) { return x / Math.pow(2, z) * 360 - 180; }
function y2lat(y, z) {
  const n = Math.PI * (1 - 2 * y / Math.pow(2, z));
  return Math.atan(Math.sinh(n)) * 180 / Math.PI;
}

// Tile grid covering a bbox {s,w,n,e} at zoom z.
function gridFor(bbox, z) {
  const x0 = Math.floor(lon2x(bbox.w, z));
  const x1 = Math.floor(lon2x(bbox.e, z));
  const y0 = Math.floor(lat2y(bbox.n, z));
  const y1 = Math.floor(lat2y(bbox.s, z));
  return { z, x0, y0, nx: x1 - x0 + 1, ny: y1 - y0 + 1 };
}

// Mosaic pixel <-> lat/lon for a grid.
function pxToLatLon(grid, px, py) {
  const gx = grid.x0 + px / TILE, gy = grid.y0 + py / TILE;
  return { lat: y2lat(gy, grid.z), lon: x2lon(gx, grid.z) };
}
function latLonToPx(grid, lat, lon) {
  return { x: (lon2x(lon, grid.z) - grid.x0) * TILE, y: (lat2y(lat, grid.z) - grid.y0) * TILE };
}
function gridBounds(grid) {
  const nw = pxToLatLon(grid, 0, 0);
  const se = pxToLatLon(grid, grid.nx * TILE, grid.ny * TILE);
  return { n: nw.lat, w: nw.lon, s: se.lat, e: se.lon };
}
// Ground metres per mosaic pixel at a latitude.
function metresPerPx(lat, z) {
  return 2 * Math.PI * R * Math.cos(lat * Math.PI / 180) / (TILE * Math.pow(2, z));
}

// Local equirectangular projection to metres around a reference latitude.
function makeLocal(lat0, lon0) {
  const kx = Math.cos(lat0 * Math.PI / 180) * Math.PI * R / 180;
  const ky = Math.PI * R / 180;
  return {
    fwd: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
    inv: (x, y) => ({ lat: lat0 + y / ky, lon: lon0 + x / kx }),
  };
}

function haversine(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

module.exports = { TILE, lon2x, lat2y, x2lon, y2lat, gridFor, pxToLatLon, latLonToPx, gridBounds, metresPerPx, makeLocal, haversine };
