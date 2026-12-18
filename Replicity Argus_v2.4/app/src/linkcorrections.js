'use strict';
// Manual link-matching corrections with an audit trail: <project>/links/corrections.json.
// Entries are only ever appended; undoing a correction appends the opposite action. The current state
// (excluded / verified links, notes) is replayed from the entries.
//   exclude   – the link's traffic matching is wrong (e.g. a service road picking up the colour of the main road
//               beside it): it is left out of link and ward metrics. Its length is not counted as uncongested.
//   include   – undo exclude.
//   verify    – the matching was checked against the imagery and is right (confidence "verified").
//   unverify  – undo verify.
//   note      – free text kept with the link.
const fs = require('fs');
const path = require('path');

const ACTIONS = ['exclude', 'include', 'verify', 'unverify', 'note'];
const ID_RE = /^LK\d{6,}$/;
const file = pdir => path.join(pdir, 'links', 'corrections.json');

function read(pdir) {
  try {
    const d = JSON.parse(fs.readFileSync(file(pdir), 'utf8'));
    if (d && Array.isArray(d.entries)) return d;
  } catch { /* none yet */ }
  return { version: 1, entries: [] };
}
function state(pdir, doc) {
  const d = doc || read(pdir);
  const excluded = new Set(), verified = new Set(), notes = new Map();
  for (const e of d.entries) for (const id of e.ids) {
    if (e.action === 'exclude') excluded.add(id);
    else if (e.action === 'include') excluded.delete(id);
    else if (e.action === 'verify') verified.add(id);
    else if (e.action === 'unverify') verified.delete(id);
    else if (e.action === 'note') notes.set(id, e.reason || '');
  }
  return { excluded, verified, notes };
}
// c: { action, ids: [linkId], reason, by }
function apply(pdir, c, meta = {}) {
  if (!c || !ACTIONS.includes(c.action)) throw new Error('Unknown correction');
  const ids = [...new Set((c.ids || []).filter(id => ID_RE.test(String(id))))];
  if (!ids.length) throw new Error('No valid link IDs');
  if (ids.length > 5000) throw new Error('Too many links in one correction');
  const reason = String(c.reason || '').slice(0, 1000);
  if ((c.action === 'exclude' || c.action === 'note') && !reason.trim()) throw new Error('A reason is required');
  const d = read(pdir);
  const before = state(pdir, d);
  const entry = {
    seq: (d.entries.length ? d.entries[d.entries.length - 1].seq : 0) + 1, at: new Date().toISOString(), action: c.action, ids, reason,
    by: String(c.by || meta.by || '').slice(0, 80) || undefined, generation: meta.generation || undefined, app: meta.app || undefined,
    before: ids.map(id => ({ id, excluded: before.excluded.has(id), verified: before.verified.has(id) })),
  };
  d.entries.push(entry);
  fs.mkdirSync(path.dirname(file(pdir)), { recursive: true });
  const tmp = file(pdir) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1));
  fs.renameSync(tmp, file(pdir));
  return entry;
}
function list(pdir, linkId) {
  const d = read(pdir);
  const st = state(pdir, d);
  const entries = linkId ? d.entries.filter(e => e.ids.includes(linkId)) : d.entries.slice(-500);
  return { entries, excluded: [...st.excluded], verified: [...st.verified], notes: Object.fromEntries(st.notes) };
}

module.exports = { read, state, apply, list, ACTIONS };
