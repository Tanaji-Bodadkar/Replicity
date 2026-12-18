'use strict';
// PNG integrity check for stored snapshots: the signature, every chunk's length and CRC, the IHDR header, the IEND
// marker, and a zlib stream in the IDAT chunks that decompresses completely to the size the header implies. It does
// not interpret pixels. Pure Node, so it runs in the analytics worker (Electron's nativeImage is not available there).
const zlib = require('zlib');
const { crc32 } = require('./zip');

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };   // by colour type

// Returns { ok, width, height, bitDepth, colorType, errors: [plain-language reasons] }.
function inspect(buf) {
  const out = { ok: false, width: null, height: null, bitDepth: null, colorType: null, errors: [] };
  if (!buf || buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) { out.errors.push('not a PNG file'); return out; }
  const idat = [];
  let p = 8, ended = false, interlace = 0, header = false;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (p + 12 + len > buf.length) { out.errors.push(`the file is cut off inside the ${type} chunk`); p = buf.length; break; }
    if (crc32(buf.subarray(p + 4, p + 8 + len)) !== buf.readUInt32BE(p + 8 + len)) {
      if (out.errors.length < 3) out.errors.push(`the ${type} chunk is damaged (checksum mismatch)`);
    }
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR' && len === 13) {
      header = true;
      out.width = data.readUInt32BE(0); out.height = data.readUInt32BE(4);
      out.bitDepth = data[8]; out.colorType = data[9]; interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') { ended = true; p += 12 + len; break; }
    p += 12 + len;
  }
  if (!header) out.errors.push('the image header (IHDR) is missing');
  if (!ended && !out.errors.some(e => /cut off/.test(e))) out.errors.push('the end marker (IEND) is missing: the file is incomplete');
  if (!idat.length) out.errors.push('there is no image data (IDAT)');
  else if (header) {
    const ch = CHANNELS[out.colorType];
    // Non-interlaced: one filter byte per row plus the packed pixels.
    const expected = !interlace && ch ? out.height * (1 + Math.ceil(out.width * ch * out.bitDepth / 8)) : null;
    try {
      const raw = zlib.inflateSync(Buffer.concat(idat));
      if (expected != null && raw.length !== expected) out.errors.push(`the image data holds ${raw.length} bytes instead of ${expected}`);
    } catch (e) {
      out.errors.push(`the image data cannot be decompressed (${String(e.code || e.message).toLowerCase()})`);
    }
  }
  out.ok = !out.errors.length;
  return out;
}

module.exports = { inspect };
