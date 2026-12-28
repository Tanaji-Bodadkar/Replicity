'use strict';
// Per-snapshot road observations: frames/<date>/<HHMM>/obs.bin (gzip).
// For every OSM way with traffic colour in the snapshot, the class seen on each 20 m chainage bin:
// 0 = no colour (not observed), 1 = free flow, 2 = slow, 3 = heavy, 4 = severe / stopped.
// A bin without colour is "not observed" and is never counted as free-flowing. Classes come from the map
// colours only: they are not speeds, volumes or travel times.
//
// Layout: "AOB1", uint32 header length, header JSON (UTF-8), then per way: float64 OSM way ID, uint32 bin count,
// one byte per bin.

const fs = require('fs');
const path = require('path');

const BIN = 20; // metres of road per value
const zlib = require('zlib');

const MAGIC = 'AOB1';
const FILE = 'obs.bin';

// header: { net, bin, bbox: [s, w, n, e], takenAt, spots: [[lat, lon, weight, junctionId]] }; ways: Map(wid -> Uint8Array)
function encode(header, ways) {
  const h = Buffer.from(JSON.stringify(Object.assign({ v: 1 }, header, { n: ways.size })), 'utf8');
  let size = 8 + h.length;
  for (const b of ways.values()) size += 12 + b.length;
  const buf = Buffer.alloc(size);
  buf.write(MAGIC, 0, 'latin1');
  buf.writeUInt32LE(h.length, 4);
  h.copy(buf, 8);
  let o = 8 + h.length;
  for (const [wid, b] of ways) {
    buf.writeDoubleLE(wid, o); buf.writeUInt32LE(b.length, o + 8);
    buf.set(b, o + 12);
    o += 12 + b.length;
  }
  return zlib.gzipSync(buf, { level: 6 });
}

function decode(gz) {
  const buf = zlib.gunzipSync(gz);
  if (buf.toString('latin1', 0, 4) !== MAGIC) throw new Error('Not an observation file');
  const hl = buf.readUInt32LE(4);
  const header = JSON.parse(buf.toString('utf8', 8, 8 + hl));
  const ways = new Map();
  let o = 8 + hl;
  while (o + 12 <= buf.length) {
    const wid = buf.readDoubleLE(o), n = buf.readUInt32LE(o + 8);
    if (o + 12 + n > buf.length) throw new Error('Truncated observation file');
    ways.set(wid, new Uint8Array(buf.buffer, buf.byteOffset + o + 12, n));
    o += 12 + n;
  }
  return { header, ways };
}

function write(fdir, header, ways) {
  const f = path.join(fdir, FILE);
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, encode(header, ways));
  fs.renameSync(tmp, f);
}
function read(fdir) {
  let gz;
  try { gz = fs.readFileSync(path.join(fdir, FILE)); } catch { return null; }
  try { return decode(gz); } catch { return null; }
}
// Header only (for staleness checks without decoding the bins).
function header(fdir) {
  const r = read(fdir);
  return r ? r.header : null;
}

module.exports = { BIN, encode, decode, write, read, header, FILE };
