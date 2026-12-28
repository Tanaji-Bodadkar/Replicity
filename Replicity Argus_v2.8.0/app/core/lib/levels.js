'use strict';
/* Analysis settings of a project (project.analysisSettings): from which share on a road or ward counts as congested, how
   much of it must have been seen, and the weights of the colours. */
const DEFAULTS = {
  weights: { 1: 0, 2: 0.4, 3: 0.75, 4: 1 },
  linkMinCoverage: 0.5, linkCongShare: 0.3,
  wardMinCoverage: 0.5, wardCongShare: 0.1,
  roadWeights: null, // e.g. { 'Arterial (highway)': 1.5, Arterial: 1.5, 'Sub-arterial': 1.25, Collector: 1, Local: 0.75 }
  minValidObs: 3, // links with fewer valid observations are listed but not ranked
};
function settingsOf(s) {
  const o = Object.assign({}, DEFAULTS, s || {});
  o.weights = Object.assign({}, DEFAULTS.weights, (s && s.weights) || {});
  for (const k of ['linkMinCoverage', 'linkCongShare', 'wardMinCoverage', 'wardCongShare']) o[k] = Math.min(1, Math.max(0, +o[k] || 0));
  o.minValidObs = Math.max(1, Math.round(+o.minValidObs || 1));
  return o;
}

module.exports = { DEFAULTS, settingsOf };
