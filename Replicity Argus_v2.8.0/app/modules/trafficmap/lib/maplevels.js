'use strict';
/* Which map tiles a snapshot needs to look like the map service at every zoom. A map service draws each zoom level anew:
   its own names, road widths and traffic lines. So a picture of one level that is made smaller never looks like the map at
   that size. For the eye a snapshot therefore has all levels from the project's zoom out to the one that shows the whole
   study area, with the surroundings a window shows. The figures are always taken from the project's zoom alone.
   Used by the main process, the window (ArgusMapLevels) and the tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusMapLevels = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TILE = 256;                          // size of a tile on the screen, in CSS pixels
  const SMALL = { w: 860, h: 560 };          // map of a small window: the farthest level shows the whole study area in it
  const WIDE = { w: 1560, h: 900 };          // map of a full-HD window: every level fills it when the study area is centred
  const MOST = 500;                          // tiles of one level; a larger level is left out (the analysed picture stands in)
  const DEEP = 6;                            // levels below the project's zoom at most
  const SHARP = 2600;                        // tiles of all levels together for which best() still goes a level closer (about a minute)

  // Position on the world map, 0 to 1 from west to east and from north to south.
  const X = lon => (lon + 180) / 360, Y = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;

  // The closest whole zoom level at which a box { s, w, n, e } fits into w × h CSS pixels, with a little room around it.
  function zoomFor(box, w, h) {
    const k = 0.94 / TILE;
    return Math.floor(Math.min(Math.log2(w * k / Math.max(1e-9, X(box.e) - X(box.w))), Math.log2(h * k / Math.max(1e-9, Y(box.s) - Y(box.n)))));
  }

  // grid: the analysed tiles { z, x0, y0, nx, ny }; box: the study area; closer: levels beyond the project's zoom; most: tiles of one level.
  // → [{ z, x0, y0, nx, ny }], the closest level first
  function plan(grid, box, closer = 0, most = MOST) {
    const cx = (X(box.w) + X(box.e)) / 2, cy = (Y(box.n) + Y(box.s)) / 2, out = [];
    const low = Math.max(0, grid.z - DEEP, Math.min(grid.z, zoomFor(box, SMALL.w, SMALL.h)));
    for (let z = grid.z + closer; z >= low; z--) {
      const n = 2 ** z, g = 2 ** (z - grid.z), dx = WIDE.w / 2 / TILE, dy = WIDE.h / 2 / TILE;
      const [w, t, e, b] = z > grid.z ? [X(box.w) * n, Y(box.n) * n, X(box.e) * n, Y(box.s) * n]
        : [Math.min(grid.x0 * g, cx * n - dx), Math.min(grid.y0 * g, cy * n - dy), Math.max((grid.x0 + grid.nx) * g, cx * n + dx), Math.max((grid.y0 + grid.ny) * g, cy * n + dy)];
      const x0 = Math.max(0, Math.floor(w)), y0 = Math.max(0, Math.floor(t)), x1 = Math.min(n, Math.ceil(e)), y1 = Math.min(n, Math.ceil(b));
      if ((x1 - x0) * (y1 - y0) <= (z > grid.z ? 4 ** (z - grid.z) : 1) * most) out.push({ z, x0, y0, nx: x1 - x0, ny: y1 - y0 });
    }
    return out;
  }
  // As close as is reasonable: two levels beyond the project's zoom, for a large study area one or none.
  function best(grid, box) {
    for (const closer of [2, 1, 0]) { const l = plan(grid, box, closer, SHARP); if (l.length && l[0].z === grid.z + closer && count(l) <= SHARP) return l; }
    return plan(grid, box);
  }
  const count = levels => levels.reduce((n, l) => n + l.nx * l.ny, 0);
  // The level whose own size is nearest to a scale (CSS pixels per pixel of the analysed picture); levels: as from plan().
  function levelAt(levels, z, scale) {
    const want = z + Math.log2(scale);
    return levels.reduce((a, l) => (!a || Math.abs(l.z - want) < Math.abs(a.z - want) - 1e-9 ? l : a), null);
  }
  return { TILE, SMALL, WIDE, MOST, DEEP, SHARP, X, Y, zoomFor, plan, best, count, levelAt };
});
