'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function call(ch, ...args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
const on = (ch, fn) => { const h = (_e, p) => fn(p); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('argus', {
  info: () => call('app:info'),
  setSettings: patch => call('settings:set', patch),
  pickFolder: () => call('dialog:folder'),
  pickFile: opts => call('dialog:file', opts),
  openPath: p => call('shell:open', p),
  showItem: p => call('shell:showItem', p),
  openExternal: u => call('shell:external', u),
  openLogs: () => call('log:open'),
  projects: {
    list: () => call('projects:list'), create: s => call('projects:create', s), update: (id, p) => call('projects:update', id, p),
    get: id => call('projects:get', id), dir: id => call('projects:dir', id),
    summaries: () => call('projects:summaries'), thumb: id => call('projects:thumb', id), opened: id => call('projects:opened', id),
    rename: (id, name) => call('projects:rename', id, name), remove: id => call('projects:delete', id),
    addFolder: folder => call('projects:addFolder', folder), forget: id => call('projects:forget', id),
    importArchive: file => call('projects:importArchive', file),
  },
  wards: {
    get: id => call('wards:get', id), summary: id => call('wards:summary', id), history: id => call('wards:history', id),
    save: (id, cands, source, opts) => call('wards:save', id, cands, source, opts), fromParts: id => call('wards:fromParts', id),
  },
  frames: {
    list: id => call('frames:list', id), days: id => call('frames:days', id), get: (id, d, t) => call('frame:get', id, d, t),
    crop: (id, q) => call('frame:crop', id, q),
  },
  capture: {
    start: id => call('capture:start', id), stop: () => call('capture:stop'), now: id => call('capture:now', id),
    status: () => call('capture:status'), log: id => call('capture:log', id), estimate: s => call('capture:estimate', s),
  },
  context: {
    status: id => call('context:status', id), fetch: (id, w) => call('context:fetch', id, w), layers: id => call('context:layers', id),
    profile: (id, lat, lon, r, o) => call('context:profile', id, lat, lon, r, o),
    job: id => call('context:job', id), ensure: (id, reason) => call('context:ensure', id, reason), cancel: id => call('context:cancel', id),
  },
  analysis: {
    hotspots: (id, q) => call('analysis:hotspots', id, q), recurrence: (id, q) => call('analysis:recurrence', id, q),
    boxTimeline: (id, q, b) => call('analysis:boxTimeline', id, q, b), reanalyse: id => call('analysis:reanalyse', id),
  },
  links: {
    summary: id => call('links:summary', id), analyse: (id, q) => call('links:analyse', id, q), geometry: id => call('links:geometry', id),
    series: (id, linkId, q) => call('links:series', id, linkId, q), registry: (id, linkId) => call('links:registry', id, linkId),
    corrections: (id, linkId) => call('links:corrections', id, linkId), correct: (id, c) => call('links:correct', id, c),
    settings: (id, s) => call('links:settings', id, s), prepare: id => call('links:prepare', id), cancelPrepare: id => call('links:prepareCancel', id),
    export: (id, kind, q, o) => call('links:export', id, kind, q, o),
  },
  extlinks: {
    pick: (id, o) => call('extlinks:pick', id, o), import: (id, token, o) => call('extlinks:import', id, token, o), list: id => call('extlinks:list', id),
    get: (id, setId, q) => call('extlinks:get', id, setId, q), edit: (id, setId, e) => call('extlinks:edit', id, setId, e),
    remove: (id, setId) => call('extlinks:remove', id, setId), export: (id, setId, kind, q) => call('extlinks:export', id, setId, kind, q),
  },
  geocode: { search: (q, o) => call('geocode:search', q, o), info: () => call('geocode:info') },
  aoi: { import: o => call('aoi:import', o), merge: c => call('aoi:merge', c), simplify: (g, n) => call('aoi:simplify', g, n), dissolve: gs => call('aoi:dissolve', gs) },
  exports: { preview: (id, f) => call('export:preview', id, f), run: (id, spec) => call('export:run', id, spec) },
  dash: { data: (id, q) => call('dash:data', id, q), report: (id, q, o) => call('dash:report', id, q, o) },
  snapshots: {
    list: id => call('snapshots:list', id), qa: id => call('snapshots:qa', id), thumb: (id, key) => call('snapshots:thumb', id, key),
    detail: (id, key) => call('snapshots:detail', id, key), setState: (id, keys, state, reason) => call('snapshots:setState', id, keys, state, reason),
    reprocess: (id, keys) => call('snapshots:reprocess', id, keys), reprocessCancel: id => call('snapshots:reprocessCancel', id),
    remove: (id, keys, reason) => call('snapshots:delete', id, keys, reason), openFolder: (id, key) => call('snapshots:openFolder', id, key),
    audit: id => call('snapshots:audit', id),
  },
  validation: {
    settings: (id, s) => call('validation:settings', id, s || null), pick: (id, testFile) => call('validation:pick', id, testFile),
    preview: (id, token, meta) => call('validation:preview', id, token, meta), importRef: (id, token, meta) => call('validation:import', id, token, meta),
    refs: id => call('validation:refs', id), removeRef: (id, refId, reason) => call('validation:removeRef', id, refId, reason),
    sample: id => call('validation:sample', id), run: id => call('validation:run', id), summary: id => call('validation:summary', id),
    review: (id, entries) => call('validation:review', id, entries), history: (id, item) => call('validation:history', id, item),
    crop: (id, req) => call('validation:crop', id, req), google: (id, req) => call('validation:google', id, req), exportAs: (id, fmt) => call('validation:export', id, fmt),
  },
  exportFile: (name, data, filters) => call('export:save', name, data, filters),
  video: { info: () => call('video:info'), begin: o => call('video:begin', o), frame: (t, b) => call('video:frame', t, b), end: (t, c) => call('video:end', t, c) },
  ai: { ask: payload => call('ai:ask', payload) },
  on: {
    capture: fn => on('capture:status', fn), frames: fn => on('frames:changed', fn), context: fn => on('context:progress', fn), contextJob: fn => on('context:job', fn),
    exportProgress: fn => on('export:progress', fn), notice: fn => on('app:notice', fn), linksPrepare: fn => on('links:prepare', fn), snapshotsJob: fn => on('snapshots:job', fn),
  },
});
