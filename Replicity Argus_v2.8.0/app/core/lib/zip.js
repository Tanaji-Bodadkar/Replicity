'use strict';
// Minimal ZIP writer and readers: deflate/store, UTF-8 names, CRC-32, ZIP64 (APPNOTE 6.3.x §4.3.14–4.5.3).
// Used for XLSX workbooks, project archives and KMZ import. Writes either into memory or straight to a
// file (large raw files are streamed in chunks, so memory stays flat). ZIP64 records are written only when an
// archive needs them (more than 65 535 entries, or sizes / offsets at or above 4 GiB), so small archives stay
// plain PKZIP 2.0. readZip() reads an archive held in memory; ZipFile reads entries from disk one at a time.
const fs = require('fs');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(buf, prev = 0) {
  let c = ~prev;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return ~c >>> 0;
}
function dosTime(d) {
  const t = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const dt = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { t, dt };
}
const LIMIT = 0xFFFFFFFF;

class ZipWriter {
  // target: a file path (written incrementally) or null to build the archive in memory (toBuffer()).
  constructor(target = null) {
    this.entries = [];
    this.offset = 0;
    this.names = new Set();
    this.fd = target ? fs.openSync(target, 'w') : null;
    this.chunks = target ? null : [];
    this.path = target;
  }
  _write(buf) {
    if (this.fd == null && this.offset + buf.length > 1.5 * 1024 ** 3) throw new Error('Archive too large to build in memory: write it to a file');
    if (this.fd != null) this._writeAt(buf, this.offset); else this.chunks.push(buf);
    this.offset += buf.length;
  }
  _writeAt(buf, pos) { for (let n = 0; n < buf.length;) n += fs.writeSync(this.fd, buf, n, buf.length - n, pos + n); }
  _header(name, method, crc, csize, usize, when) {
    const nameBuf = Buffer.from(name, 'utf8');
    const { t, dt } = dosTime(when || new Date());
    const big = csize >= LIMIT || usize >= LIMIT;
    const extra = big ? Buffer.alloc(20) : Buffer.alloc(0);
    if (big) { extra.writeUInt16LE(0x0001, 0); extra.writeUInt16LE(16, 2); extra.writeBigUInt64LE(BigInt(usize), 4); extra.writeBigUInt64LE(BigInt(csize), 12); }
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(big ? 45 : 20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(method, 8);
    h.writeUInt16LE(t, 10); h.writeUInt16LE(dt, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(big ? LIMIT : csize, 18); h.writeUInt32LE(big ? LIMIT : usize, 22);
    h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(extra.length, 28);
    return { h, nameBuf, extra, t, dt };
  }
  _addEntry(name, method, crc, csize, usize, when, writeData) {
    name = String(name).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name || this.names.has(name)) throw new Error('Duplicate or empty ZIP entry name: ' + name);
    this.names.add(name);
    const off = this.offset;
    const { h, nameBuf, extra, t, dt } = this._header(name, method, crc, csize, usize, when);
    this._write(h); this._write(nameBuf); if (extra.length) this._write(extra); writeData();
    this.entries.push({ nameBuf, method, crc, csize, usize, t, dt, off });
  }
  // Adds bytes (Buffer or string). Small and compressible data is deflated; already-compressed data
  // (images, nested archives) is stored.
  add(name, data, opts = {}) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const crc = crc32(buf);
    let method = 0, body = buf;
    if (opts.compress !== false && buf.length > 64) {
      const d = zlib.deflateRawSync(buf, { level: opts.level || 6 });
      if (d.length < buf.length) { method = 8; body = d; }
    }
    this._addEntry(name, method, crc, body.length, buf.length, opts.date, () => this._write(body));
    return this;
  }
  // Adds an entry from texts or buffers that come one after the other (a list or a generator), so that a large table never
  // has to be in memory as a whole. Each part is compressed by itself; together they are one deflate stream. The header is
  // completed at the end, when the sizes are known.
  addParts(name, parts, opts = {}) {
    if (this.fd == null) return this.add(name, Buffer.concat(Array.from(parts, p => (Buffer.isBuffer(p) ? p : Buffer.from(String(p), 'utf8')))), opts);
    const off = this.offset, when = opts.date || new Date(); let crc = 0, usize = 0, csize = 0;
    this._addEntry(name, 8, 0, 0, 0, when, () => {
      const put = b => { this._write(b); csize += b.length; };
      for (const p of parts) {
        const b = Buffer.isBuffer(p) ? p : Buffer.from(String(p), 'utf8');
        if (!b.length) continue;
        crc = crc32(b, crc); usize += b.length;
        put(zlib.deflateRawSync(b, { level: opts.level || 6, finishFlush: zlib.constants.Z_SYNC_FLUSH }));
      }
      put(Buffer.from([3, 0])); // an empty last block ends the stream
      if (usize >= LIMIT || csize >= LIMIT) throw new Error(`${name} is larger than 4 GB. Choose fewer days or subpaths.`);
    });
    Object.assign(this.entries[this.entries.length - 1], { crc, csize, usize });
    this._writeAt(this._header(name, 8, crc, csize, usize, when).h, off);
    return this;
  }
  // Adds a file from disk. Files above 32 MiB, or with compress: false, are streamed and stored.
  addFile(name, srcPath, opts = {}) {
    const st = fs.statSync(srcPath);
    if (st.size <= 32 * 1024 * 1024 && opts.compress !== false) return this.add(name, fs.readFileSync(srcPath), Object.assign({ date: st.mtime }, opts));
    if (this.fd == null) return this.add(name, fs.readFileSync(srcPath), { compress: false, date: st.mtime });
    // Streamed store: CRC first (one pass), then copy (second pass).
    const fd = fs.openSync(srcPath, 'r');
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    let crc = 0, n;
    try {
      let pos = 0;
      while ((n = fs.readSync(fd, chunk, 0, chunk.length, pos)) > 0) { crc = crc32(chunk.subarray(0, n), crc); pos += n; }
      this._addEntry(name, 0, crc, st.size, st.size, st.mtime, () => {
        let p = 0;
        while ((n = fs.readSync(fd, chunk, 0, chunk.length, p)) > 0) { this._write(chunk.subarray(0, n)); p += n; }
      });
    } finally { fs.closeSync(fd); }
    return this;
  }
  finish() {
    const cdStart = this.offset;
    for (const e of this.entries) {
      // ZIP64 extra field: the values that overflow 32 bits, in the order usize, csize, offset.
      const x64 = [];
      if (e.usize >= LIMIT) x64.push(e.usize);
      if (e.csize >= LIMIT) x64.push(e.csize);
      if (e.off >= LIMIT) x64.push(e.off);
      const extra = Buffer.alloc(x64.length ? 4 + 8 * x64.length : 0);
      if (x64.length) { extra.writeUInt16LE(0x0001, 0); extra.writeUInt16LE(8 * x64.length, 2); x64.forEach((v, i) => extra.writeBigUInt64LE(BigInt(v), 4 + 8 * i)); }
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(x64.length ? 0x032D : 0x031E, 4); c.writeUInt16LE(x64.length ? 45 : 20, 6); c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(e.method, 10); c.writeUInt16LE(e.t, 12); c.writeUInt16LE(e.dt, 14); c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.csize >= LIMIT ? LIMIT : e.csize, 20); c.writeUInt32LE(e.usize >= LIMIT ? LIMIT : e.usize, 24); c.writeUInt16LE(e.nameBuf.length, 28);
      c.writeUInt16LE(extra.length, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36);
      c.writeUInt32LE((0o100644 << 16) >>> 0, 38); c.writeUInt32LE(e.off >= LIMIT ? LIMIT : e.off, 42);
      this._write(c); this._write(e.nameBuf); if (extra.length) this._write(extra);
    }
    const cdSize = this.offset - cdStart;
    const n = this.entries.length;
    const z64 = n >= 0xFFFF || cdStart >= LIMIT || cdSize >= LIMIT;
    if (z64) {
      const z64Start = this.offset;
      const r = Buffer.alloc(56);
      r.writeUInt32LE(0x06064b50, 0); r.writeBigUInt64LE(44n, 4); r.writeUInt16LE(45, 12); r.writeUInt16LE(45, 14);
      r.writeUInt32LE(0, 16); r.writeUInt32LE(0, 20); r.writeBigUInt64LE(BigInt(n), 24); r.writeBigUInt64LE(BigInt(n), 32);
      r.writeBigUInt64LE(BigInt(cdSize), 40); r.writeBigUInt64LE(BigInt(cdStart), 48);
      this._write(r);
      const loc = Buffer.alloc(20);
      loc.writeUInt32LE(0x07064b50, 0); loc.writeUInt32LE(0, 4); loc.writeBigUInt64LE(BigInt(z64Start), 8); loc.writeUInt32LE(1, 16);
      this._write(loc);
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
    end.writeUInt16LE(Math.min(n, 0xFFFF), 8); end.writeUInt16LE(Math.min(n, 0xFFFF), 10);
    end.writeUInt32LE(cdSize >= LIMIT ? LIMIT : cdSize, 12); end.writeUInt32LE(cdStart >= LIMIT ? LIMIT : cdStart, 16); end.writeUInt16LE(0, 20);
    this._write(end);
    if (this.fd != null) { fs.closeSync(this.fd); this.fd = null; return this.path; }
    return Buffer.concat(this.chunks);
  }
  toBuffer() { return this.finish(); }
  // Abandons a file being written (the caller deletes it).
  abort() { if (this.fd != null) { try { fs.closeSync(this.fd); } catch { /* ignore */ } this.fd = null; } }
}

// ---------- central directory parsing (shared by both readers) ----------
function zip64Extra(extra, e) {
  for (let q = 0; q + 4 <= extra.length;) {
    const id = extra.readUInt16LE(q), len = extra.readUInt16LE(q + 2);
    if (id === 0x0001) {
      let k = q + 4;
      if (e.usize === LIMIT && k + 8 <= q + 4 + len) { e.usize = Number(extra.readBigUInt64LE(k)); k += 8; }
      if (e.csize === LIMIT && k + 8 <= q + 4 + len) { e.csize = Number(extra.readBigUInt64LE(k)); k += 8; }
      if (e.off === LIMIT && k + 8 <= q + 4 + len) { e.off = Number(extra.readBigUInt64LE(k)); k += 8; }
    }
    q += 4 + len;
  }
}
// tail: the last bytes of the archive; tailStart: their offset in the archive; read(off, len) -> Buffer.
function centralDirectory(tail, tailStart, read) {
  let eocd = -1;
  for (let i = tail.length - 22; i >= Math.max(0, tail.length - 65557); i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a ZIP archive');
  let count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOff = tail.readUInt32LE(eocd + 16);
  if (eocd >= 20 && tail.readUInt32LE(eocd - 20) === 0x07064b50) {
    const z64Off = Number(tail.readBigUInt64LE(eocd - 20 + 8));
    const r = read(z64Off, 56);
    if (r.readUInt32LE(0) !== 0x06064b50) throw new Error('Corrupt ZIP64 end record');
    count = Number(r.readBigUInt64LE(32)); cdSize = Number(r.readBigUInt64LE(40)); cdOff = Number(r.readBigUInt64LE(48));
  }
  const cd = read(cdOff, cdSize);
  const entries = [];
  let p = 0;
  for (let k = 0; k < count; k++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt ZIP central directory');
    const nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
    const e = { method: cd.readUInt16LE(p + 10), crc: cd.readUInt32LE(p + 16), csize: cd.readUInt32LE(p + 20), usize: cd.readUInt32LE(p + 24), off: cd.readUInt32LE(p + 42), name: cd.subarray(p + 46, p + 46 + nl).toString('utf8') };
    zip64Extra(cd.subarray(p + 46 + nl, p + 46 + nl + xl), e);
    entries.push(e);
    p += 46 + nl + xl + cl;
  }
  return entries;
}
// Entry names that would escape the destination folder are refused ("zip slip").
function safeName(name) {
  const n = String(name).replace(/\\/g, '/');
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n.split('/').some(s => s === '..')) return null;
  return n;
}

// Reads an archive on disk entry by entry (archives of any size, ZIP64 included).
class ZipFile {
  constructor(file) {
    this.file = file;
    this.fd = fs.openSync(file, 'r');
    this.size = fs.fstatSync(this.fd).size;
    const tl = Math.min(this.size, 65557 + 20);
    const tail = this.read(this.size - tl, tl);
    this.entries = centralDirectory(tail, this.size - tl, (o, l) => this.read(o, l)).filter(e => !e.name.endsWith('/'));
  }
  read(off, len) {
    const b = Buffer.alloc(len);
    let got = 0;
    while (got < len) { const n = fs.readSync(this.fd, b, got, len - got, off + got); if (!n) throw new Error('Unexpected end of ZIP archive'); got += n; }
    return b;
  }
  dataStart(e) {
    const h = this.read(e.off, 30);
    if (h.readUInt32LE(0) !== 0x04034b50) throw new Error('Corrupt ZIP entry ' + e.name);
    return e.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  }
  // Whole entry in memory (small files: JSON, KML).
  readEntry(e, maxBytes = 256 * 1024 * 1024) {
    if (e.usize > maxBytes) throw new Error(`${e.name} is too large to read in memory`);
    const raw = this.read(this.dataStart(e), e.csize);
    const data = e.method === 0 ? raw : e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, e.usize) }) : null;
    if (!data) throw new Error(`Unsupported compression method ${e.method} in ${e.name}`);
    if (crc32(data) !== e.crc) throw new Error(`CRC mismatch in ${e.name}`);
    return data;
  }
  // Streams an entry to a file, checking the CRC; a corrupt entry leaves no file behind.
  extractTo(e, dest) {
    fs.mkdirSync(require('path').dirname(dest), { recursive: true });
    const start = this.dataStart(e);
    const out = fs.openSync(dest, 'w');
    let crc = 0, written = 0;
    try {
      const chunk = Buffer.alloc(4 * 1024 * 1024);
      if (e.method === 0) {
        for (let pos = 0; pos < e.csize;) {
          const n = fs.readSync(this.fd, chunk, 0, Math.min(chunk.length, e.csize - pos), start + pos);
          if (!n) throw new Error('Unexpected end of ZIP archive');
          const part = chunk.subarray(0, n);
          crc = crc32(part, crc); fs.writeSync(out, part); pos += n; written += n;
        }
      } else if (e.method === 8) {
        if (e.csize <= 64 * 1024 * 1024) {
          const data = zlib.inflateRawSync(this.read(start, e.csize), { maxOutputLength: Math.max(1, e.usize) });
          crc = crc32(data); fs.writeSync(out, data); written = data.length;
        } else throw new Error(`${e.name}: deflated entries above 64 MiB are not supported`);
      } else throw new Error(`Unsupported compression method ${e.method} in ${e.name}`);
      if (written !== e.usize || crc !== e.crc) throw new Error(`CRC mismatch in ${e.name}`);
    } catch (err) { fs.closeSync(out); try { fs.unlinkSync(dest); } catch { /* ignore */ } throw err; }
    fs.closeSync(out);
    return written;
  }
  close() { if (this.fd != null) { fs.closeSync(this.fd); this.fd = null; } }
}

// Reads every entry of an archive held in memory: Map(name -> Buffer).
function readZip(buf, opts = {}) {
  const maxTotal = opts.maxBytes || 512 * 1024 * 1024;
  const entries = centralDirectory(buf, 0, (o, l) => buf.subarray(o, o + l));
  const out = new Map();
  let total = 0;
  for (const { method, crc, csize, usize, off, name } of entries) {
    if (name.endsWith('/')) continue;
    total += usize;
    if (total > maxTotal) throw new Error('Archive expands to more than the allowed size');
    const lnl = buf.readUInt16LE(off + 26), lxl = buf.readUInt16LE(off + 28);
    const raw = buf.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(usize, 1) });
    else throw new Error(`Unsupported compression method ${method} in ${name}`);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch in ${name}`);
    out.set(name, data);
  }
  return out;
}

module.exports = { ZipWriter, ZipFile, readZip, crc32, safeName };
