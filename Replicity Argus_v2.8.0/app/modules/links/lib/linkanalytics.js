'use strict';
// Ward and link congestion metrics from per-snapshot observations (obs.bin) and the link network (links.js).
// Pure computation: no Electron, runs in the analytics worker and in unit tests.
//
// Definitions (docs/methodology-links-wards.md):
// - A bin is observed when the traffic layer coloured it (classes 1–4). Uncoloured bins are missing data, never
//   free flow. Lengths are attributed through each way's elementary intervals, so no metre counts twice.
// - Link observation in a snapshot is valid when the observed length is at least linkMinCoverage of the link's
//   observable length (inside the study area). It is congested when slow-or-worse length is at least
//   linkCongShare of the observed length. Frequency = congested valid observations / valid observations.
// - Ward analysed road length: road length observed in at least one selected snapshot. A ward snapshot is valid
//   when its observed length is at least wardMinCoverage of that analysed length; invalid ward snapshots are left
//   out (not counted as uncongested).
// - Ward congestion index (WCI, 0–100): 100 × Σ w(class) × length × roadWeight / Σ length × roadWeight over the
//   observed bins of valid ward snapshots; w = 0 free flow, 0.4 slow, 0.75 heavy, 1 severe by default.

const { LU } = require('../../../core/lib/roads');
const { DEFAULTS, settingsOf } = require('../../../core/lib/levels');
const luLabel = k => (k === 'unmapped' ? 'Not mapped' : (LU[k] && LU[k].label) || String(k || '').replace(/_/g, ' '));

const CLASSES = ['Arterial (highway)', 'Arterial', 'Sub-arterial', 'Collector', 'Local'];

const S = 16; // per ward per snapshot: obs, cong, heavy, severe, wobs, wsev, classObs[5], classCong[5]
const hourOf = hhmm => +hhmm.slice(0, 2);
const dowOf = date => new Date(date + 'T12:00:00Z').getUTCDay();
const r3 = v => Math.round(v * 1000) / 1000;
const r1 = v => Math.round(v * 10) / 10;
const km4 = m => Math.round(m * 10) / 10000; // metres to km, 0.1 m resolution

// net: links data ({ links, ways, wards }); frames: [{ date, hhmm, obs: () => decoded | null }]
// opts: { settings, excluded: Set(linkId), verified: Set(linkId), classes: [functional] | null, masked: bool,
//         wardIndex: { locate(lon, lat) -> ward index } | null, intervalMin }
function analyse(net, frames, opts = {}) {
  const t0 = Date.now();
  const st = settingsOf(opts.settings);
  const links = net.links, nL = links.length;
  const wards = net.wards || [], nW = wards.length;
  const W = st.weights;
  const excluded = opts.excluded || new Set();
  const classOk = opts.classes && opts.classes.length ? new Set(opts.classes) : null;
  const linkOn = new Uint8Array(nL);
  const linkCls = new Uint8Array(nL);
  const observable = new Float64Array(nL);
  links.forEach((l, li) => {
    linkCls[li] = Math.max(0, CLASSES.indexOf(l.functional));
    const scope = opts.masked ? l.inArea : l.length;
    linkOn[li] = !excluded.has(l.id) && (!classOk || classOk.has(l.functional)) && scope > 0 ? 1 : 0;
    observable[li] = scope;
  });
  const rw = linkCls.map(c => (st.roadWeights ? +st.roadWeights[CLASSES[c]] || 1 : 1));
  const wayIdx = new Map();
  net.ways.forEach((w, i) => wayIdx.set(w.wid, i));
  const ever = net.ways.map(w => new Uint8Array(Math.ceil(w.len / 20) + 1));

  // Link accumulators.
  const fObs = new Float64Array(nL), fCong = new Float64Array(nL), fHeavy = new Float64Array(nL), fSev = new Float64Array(nL);
  const touched = [];
  const valid = new Uint32Array(nL), cong = new Uint32Array(nL), heavyN = new Uint32Array(nL), seen = new Uint32Array(nL);
  const sumShare = new Float64Array(nL), sumSev = new Float64Array(nL), sumCov = new Float64Array(nL);
  const hValid = new Uint32Array(nL * 24), hCong = new Uint32Array(nL * 24);
  const peak = new Float64Array(nL).fill(-1), peakAt = new Int32Array(nL).fill(-1);
  const lastCong = new Int32Array(nL).fill(-1);

  const frameRows = [];
  const wardF = [];
  let missing = [], stale = [], unknownWays = 0, nSeen = 0; // nSeen: snapshots with any traffic colour on a road
  const spotsW = new Map(); // ward -> { n, junctions: Map(jid -> Set(frame)) }

  frames.forEach(fr => {
    const o = fr.obs();
    if (!o) { missing.push(fr.date + ' ' + fr.hhmm); return; }
    if (opts.net && o.header.net !== opts.net) { stale.push(fr.date + ' ' + fr.hhmm); return; }
    const fi = frameRows.length;
    if (o.ways.size) nSeen++;
    const vec = new Float32Array(nW * S);
    touched.length = 0;
    for (const [wid, bins] of o.ways) {
      const wi = wayIdx.get(wid);
      if (wi === undefined) { unknownWays++; continue; }
      const iv = net.ways[wi].iv, ev = ever[wi];
      for (let q = 0; q < iv.length; q++) {
        const a = iv[q][0], c = iv[q][1], li = iv[q][2], ward = iv[q][3];
        if (li < 0 || !linkOn[li]) continue;
        const cls = linkCls[li], w = rw[li];
        for (let j = Math.floor(a / 20); j * 20 < c && j < bins.length; j++) {
          const k = bins[j];
          if (!k) continue;
          const len = Math.min(c, (j + 1) * 20) - Math.max(a, j * 20);
          if (len <= 0) continue;
          ev[j] = 1;
          if (fObs[li] === 0) touched.push(li);
          fObs[li] += len; fSev[li] += W[k] * len;
          if (k >= 2) fCong[li] += len;
          if (k >= 3) fHeavy[li] += len;
          if (ward >= 0) {
            const b = ward * S;
            vec[b] += len; if (k >= 2) vec[b + 1] += len; if (k >= 3) vec[b + 2] += len; if (k >= 4) vec[b + 3] += len;
            vec[b + 4] += w * len; vec[b + 5] += w * W[k] * len;
            vec[b + 6 + cls] += len; if (k >= 2) vec[b + 11 + cls] += len;
          }
        }
      }
    }
    const h = hourOf(fr.hhmm);
    for (const li of touched) {
      const ob = fObs[li];
      seen[li]++;
      const need = Math.min(observable[li], Math.max(st.linkMinCoverage * observable[li], 1));
      if (ob >= need && ob > 0) {
        valid[li]++; hValid[li * 24 + h]++;
        const share = fCong[li] / ob;
        sumShare[li] += share; sumSev[li] += fSev[li] / ob; sumCov[li] += Math.min(1, ob / observable[li]);
        if (share >= st.linkCongShare && fCong[li] > 0) { cong[li]++; hCong[li * 24 + h]++; lastCong[li] = fi; }
        if (fHeavy[li] / ob >= st.linkCongShare && fHeavy[li] > 0) heavyN[li]++;
        if (share > peak[li]) { peak[li] = share; peakAt[li] = fi; }
      }
      fObs[li] = 0; fCong[li] = 0; fHeavy[li] = 0; fSev[li] = 0;
    }
    // Congestion spots by ward (positive evidence: counted in every snapshot).
    if (opts.wardIndex && o.header.spots) {
      for (const [lat, lon, , jid] of o.header.spots) {
        const wi = opts.wardIndex.locate(lon, lat);
        if (wi < 0) continue;
        let s = spotsW.get(wi); if (!s) spotsW.set(wi, s = { n: 0, junctions: new Map() });
        s.n++;
        if (jid != null) { let set = s.junctions.get(jid); if (!set) s.junctions.set(jid, set = new Set()); set.add(fi); }
      }
    }
    frameRows.push({ date: fr.date, hhmm: fr.hhmm, hour: h, dow: dowOf(fr.date) });
    wardF.push(vec);
  });
  const nF = frameRows.length;
  const I = opts.intervalMin || 15;

  // Analysed length: observed in at least one selected snapshot.
  const wardAnalysed = new Float64Array(nW), linkAnalysed = new Float64Array(nL);
  net.ways.forEach((w, wi) => {
    const ev = ever[wi];
    for (const [a, c, li, ward] of w.iv) {
      if (li < 0 || !linkOn[li]) continue;
      for (let j = Math.floor(a / 20); j * 20 < c && j < ev.length; j++) {
        if (!ev[j]) continue;
        const len = Math.min(c, (j + 1) * 20) - Math.max(a, j * 20);
        linkAnalysed[li] += len;
        if (ward >= 0) wardAnalysed[ward] += len;
      }
    }
  });

  // ---- links
  const linkRows = [];
  for (let li = 0; li < nL; li++) {
    const l = links[li];
    if (!(opts.masked ? l.inArea > 0 : true)) continue;
    const v = valid[li];
    const suff = v >= 10 ? 'high' : v >= st.minValidObs ? 'medium' : 'low';
    const verified = opts.verified && opts.verified.has(l.id);
    const lvl = { high: 2, medium: 1, low: 0 };
    const conf = excluded.has(l.id) ? 'excluded' : verified ? (suff === 'low' ? 'low' : 'verified') : ['low', 'medium', 'high'][Math.min(lvl[l.match], lvl[suff])];
    let ph = -1, pv = -1;
    for (let h = 0; h < 24; h++) { const n = hValid[li * 24 + h]; if (n >= 2) { const f = hCong[li * 24 + h] / n; if (f > pv) { pv = f; ph = h; } } }
    linkRows.push({
      id: l.id, name: l.name, ref: l.ref, hw: l.hw, functional: l.functional, length: r1(l.length), inArea: r1(l.inArea), ward: l.ward,
      dir: l.dir, match: l.match, amb: l.amb, landuse: l.landuse, ways: l.ways, excluded: excluded.has(l.id) || undefined, verified: verified || undefined,
      seen: seen[li], valid: v, cong: cong[li], freq: v ? r3(cong[li] / v) : null, heavyFreq: v ? r3(heavyN[li] / v) : null,
      meanCong: v ? r3(sumShare[li] / v) : null, index: v ? r1(100 * sumSev[li] / v) : null, coverage: v ? r3(sumCov[li] / v) : null,
      analysedM: r1(linkAnalysed[li]), congHours: r1(cong[li] * I / 60), peakHour: ph >= 0 && pv > 0 ? ph : null,
      peak: peakAt[li] >= 0 && peak[li] > 0 ? { date: frameRows[peakAt[li]].date, hhmm: frameRows[peakAt[li]].hhmm, share: r3(peak[li]) } : null,
      lastCong: lastCong[li] >= 0 ? frameRows[lastCong[li]].date + ' ' + frameRows[lastCong[li]].hhmm : null,
      sufficiency: suff, conf, ranked: v >= st.minValidObs && conf !== 'excluded',
    });
  }

  // Observed lengths added up over valid ward snapshots (km), from which index and shares can be worked out again.
  const sumsOf = (ob, cg, hv, sv, w, ws) => ({ observedKm: km4(ob), freeKm: km4(ob - cg), slowKm: km4(cg - hv), heavyKm: km4(hv - sv), severeKm: km4(sv), weightedObservedKm: km4(w), weightedSeverityKm: km4(ws), roadWeighted: !!st.roadWeights });

  // ---- wards
  const jLabel = new Map((net.junctions || []).map(j => [j[0], j]));
  const validWF = new Uint8Array(nF * nW);
  const wardRows = wards.map((w, wi) => {
    const an = wardAnalysed[wi];
    let n = 0, sObs = 0, sCong = 0, sHeavy = 0, sSev = 0, sW = 0, sWS = 0, nCong = 0, sharesSum = 0;
    const cObs = new Float64Array(5), cCong = new Float64Array(5);
    const hS = new Float64Array(24), hN = new Uint32Array(24);
    const dS = new Map(), dowS = new Float64Array(7), dowN = new Uint32Array(7);
    let peakF = -1, peakKm = -1;
    for (let fi = 0; fi < nF; fi++) {
      const v = wardF[fi], b = wi * S;
      const ob = v[b];
      if (!(an > 0) || ob < st.wardMinCoverage * an || ob <= 0) continue;
      validWF[fi * nW + wi] = 1;
      n++;
      const share = v[b + 1] / ob;
      sObs += ob; sCong += v[b + 1]; sHeavy += v[b + 2]; sSev += v[b + 3]; sW += v[b + 4]; sWS += v[b + 5];
      sharesSum += share;
      if (share >= st.wardCongShare && v[b + 1] > 0) nCong++;
      for (let c = 0; c < 5; c++) { cObs[c] += v[b + 6 + c]; cCong[c] += v[b + 11 + c]; }
      const fr = frameRows[fi];
      hS[fr.hour] += share; hN[fr.hour]++;
      const d = dS.get(fr.date) || [0, 0]; d[0] += share; d[1]++; dS.set(fr.date, d);
      dowS[fr.dow] += share; dowN[fr.dow]++;
      if (v[b + 1] > peakKm) { peakKm = v[b + 1]; peakF = fi; }
    }
    let ph = -1, pv = -1;
    for (let h = 0; h < 24; h++) if (hN[h] >= 2 || (hN[h] && n < 6)) { const m = hS[h] / hN[h]; if (m > pv) { pv = m; ph = h; } }
    const sp = spotsW.get(wi);
    return {
      ward_id: w.ward_id, name: w.name, roadKm: r3(w.roadM / 1000), inAreaKm: r3(w.inAreaM / 1000),
      analysedKm: r3(an / 1000), coverage: w.roadM ? r3(an / w.roadM) : null,
      snapshots: nF, valid: n, validShare: nF ? r3(n / nF) : null,
      meanObservedKm: n ? r3(sObs / n / 1000) : null, congestedKm: n ? r3(sCong / n / 1000) : null,
      pctCongested: n ? r3(sCong / sObs) : null, meanShare: n ? r3(sharesSum / n) : null,
      pctHeavy: n ? r3(sHeavy / sObs) : null, pctSevere: n ? r3(sSev / sObs) : null,
      wci: n && sW ? r1(100 * sWS / sW) : null, frequency: n ? r3(nCong / n) : null,
      sums: n ? Object.assign(sumsOf(sObs, sCong, sHeavy, sSev, sW, sWS), { congested: nCong }) : null,
      peakHour: ph >= 0 && pv > 0 ? ph : null, peak: peakF >= 0 && peakKm > 0 ? { date: frameRows[peakF].date, hhmm: frameRows[peakF].hhmm, congestedKm: r3(peakKm / 1000) } : null,
      hourly: Array.from({ length: 24 }, (_, h) => (hN[h] ? { h, share: r3(hS[h] / hN[h]), n: hN[h] } : null)).filter(Boolean),
      daily: [...dS.entries()].sort().map(([date, [s, c]]) => ({ date, share: r3(s / c), n: c })),
      dow: Array.from({ length: 7 }, (_, d) => (dowN[d] ? { dow: d, share: r3(dowS[d] / dowN[d]), n: dowN[d] } : null)).filter(Boolean),
      byClass: CLASSES.map((c, i) => ({ cls: c, roadKm: r3((w.byClass[c] || 0) / 1000), observedKm: n ? r3(cObs[i] / n / 1000) : 0, pctCongested: cObs[i] ? r3(cCong[i] / cObs[i]) : null, sumObservedKm: r3(cObs[i] / 1000), sumCongestedKm: r3(cCong[i] / 1000) })).filter(x => x.roadKm > 0),
      spots: sp ? sp.n : 0, spotsPerSnapshot: nSeen && sp ? r3(sp.n / nSeen) : 0,
      junctions: sp ? [...sp.junctions.entries()].map(([jid, set]) => { const j = jLabel.get(jid); return { id: jid, label: j ? j[1] : `Junction ${jid}`, lat: j ? j[2] : null, lon: j ? j[3] : null, snapshots: set.size, recurrence: nSeen ? r3(set.size / nSeen) : null }; }).sort((a, b) => b.snapshots - a.snapshots).slice(0, 10) : [],
      rank: null,
    };
  });
  // Land use, recurring links and top links per ward (from link metrics, length-weighted).
  const byWard = new Map();
  for (const r of linkRows) {
    if (!r.ward) continue;
    let a = byWard.get(r.ward); if (!a) byWard.set(r.ward, a = []); a.push(r);
  }
  for (const w of wardRows) {
    const ls = (byWard.get(w.ward_id) || []).filter(r => r.ranked);
    const lu = new Map();
    for (const r of ls) { const k = r.landuse || 'unmapped'; const a = lu.get(k) || [0, 0]; a[0] += r.meanCong * r.length; a[1] += r.length; lu.set(k, a); }
    w.byLanduse = [...lu.entries()].map(([k, [s, len]]) => ({ landuse: k, label: luLabel(k), km: r3(len / 1000), meanCong: len ? r3(s / len) : null })).sort((a, b) => b.km - a.km);
    w.recurring = ls.filter(r => r.freq >= 0.5).sort((a, b) => b.freq - a.freq || b.length - a.length).slice(0, 10).map(r => r.id);
    w.top = ls.slice().sort((a, b) => b.congHours * b.length - a.congHours * a.length || b.index - a.index).slice(0, 10).map(r => r.id);
    w.links = (byWard.get(w.ward_id) || []).length;
  }
  const ranked = wardRows.filter(w => w.wci != null).sort((a, b) => b.wci - a.wci);
  ranked.forEach((w, i) => { w.rank = i + 1; });

  // ---- totals
  let tObs = 0, tCong = 0, tHeavy = 0, tSevere = 0, tW = 0, tWS = 0, wfValid = 0;
  for (let fi = 0; fi < nF; fi++) for (let wi = 0; wi < nW; wi++) {
    if (!validWF[fi * nW + wi]) continue;
    const v = wardF[fi], b = wi * S;
    tObs += v[b]; tCong += v[b + 1]; tHeavy += v[b + 2]; tSevere += v[b + 3]; tW += v[b + 4]; tWS += v[b + 5]; wfValid++;
  }
  const lr = linkRows.filter(r => r.ranked);
  // Mapped road inside the study area, and the part of it that showed a colour in at least one snapshot.
  let areaM = 0, seenM = 0;
  for (let li = 0; li < nL; li++) if (linkOn[li]) { areaM += observable[li]; seenM += Math.min(linkAnalysed[li], observable[li]); }
  const totals = {
    snapshots: frames.length, used: nF, withColour: nSeen, missingObs: missing.length, staleObs: stale.length, unknownWays,
    wards: nW, wardSnapshotsValid: wfValid, wardSnapshots: nF * nW,
    roadKm: r3(wards.reduce((s, w) => s + w.roadM, 0) / 1000), analysedKm: r3(wardRows.reduce((s, w) => s + w.analysedKm, 0)),
    pctCongested: tObs ? r3(tCong / tObs) : null, wci: tW ? r1(100 * tWS / tW) : null,
    links: linkRows.length, linksAnalysed: linkRows.filter(r => r.valid > 0).length, linksRanked: lr.length,
    linksRecurring: lr.filter(r => r.freq >= 0.5).length,
    linkAnalysedKm: r3(linkRows.reduce((s, r) => s + r.analysedM, 0) / 1000),
    linkAreaKm: r3(areaM / 1000), linkSeenKm: r3(seenM / 1000),
    intervalMin: I,
    // The lengths behind the area WCI, added up over every valid ward snapshot (km), so the figure can be
    // worked out again from them: 100 × Σ weight × length ÷ Σ length. roadWeighted: road-class weights apply too.
    sums: sumsOf(tObs, tCong, tHeavy, tSevere, tW, tWS),
  };
  return { totals, wards: wardRows, links: linkRows, frames: frameRows, missing: missing.slice(0, 500), stale: stale.slice(0, 500), settings: st, ms: Date.now() - t0 };
}

// Per-snapshot series of one link (for the inspector).
function linkSeries(net, frames, linkId, opts = {}) {
  const st = settingsOf(opts.settings);
  const li = net.links.findIndex(l => l.id === linkId);
  if (li < 0) return null;
  const l = net.links[li];
  const scope = opts.masked ? l.inArea : l.length;
  const pieces = [];
  net.ways.forEach((w, wi) => { for (const v of w.iv) if (v[2] === li) pieces.push([w.wid, v[0], v[1]]); });
  const out = [];
  for (const fr of frames) {
    const o = fr.obs();
    if (!o) continue;
    let ob = 0, cg = 0, hv = 0, sv = 0;
    for (const [wid, a, c] of pieces) {
      const bins = o.ways.get(wid);
      if (!bins) continue;
      for (let j = Math.floor(a / 20); j * 20 < c && j < bins.length; j++) {
        const k = bins[j]; if (!k) continue;
        const len = Math.min(c, (j + 1) * 20) - Math.max(a, j * 20);
        ob += len; if (k >= 2) cg += len; if (k >= 3) hv += len; if (k >= 4) sv += len;
      }
    }
    const validObs = ob > 0 && ob >= Math.min(scope, Math.max(st.linkMinCoverage * scope, 1));
    out.push({ date: fr.date, hhmm: fr.hhmm, observedM: r1(ob), coverage: scope ? r3(Math.min(1, ob / scope)) : null, congShare: ob ? r3(cg / ob) : null, heavyShare: ob ? r3(hv / ob) : null, severeShare: ob ? r3(sv / ob) : null, valid: validObs, congested: validObs && cg / ob >= st.linkCongShare && cg > 0 });
  }
  return { id: linkId, series: out };
}

module.exports = { analyse, linkSeries, settingsOf, DEFAULTS, CLASSES };
