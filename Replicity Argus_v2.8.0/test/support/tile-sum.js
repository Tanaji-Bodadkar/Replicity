'use strict';
// A check sum of the pixels of a tile (32 bits each, red in the lowest byte, without the opacity). The same function runs in the
// test and, as text, in the page.
function sum(px) { let h = 2166136261; for (let i = 0; i < px.length; i++) h = Math.imul(h ^ (px[i] & 0xFFFFFF), 16777619); return h >>> 0; }
module.exports = { sum };
