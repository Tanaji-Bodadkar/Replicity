'use strict';
// The Dashboard: its figures (counted in the analytics worker) and its report.
const fs = require('fs');
const path = require('path');
const P = require('../../core/lib/projects');
const report = require('./lib/report');

const today = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD on the computer's clock, for file names

function register(ctx) {
  const { handleFrames, logger, analytics } = ctx;
  // q: the query shared by the Dashboard, Wards and Links screens { dateFrom, dateTo, from, to, dows, classes }.
  async function data(id, q) {
    q = q || {};
    P.need(id);
    const links = ctx.optional('links');
    const link = links ? links.analysisArgs(id, Object.assign({}, q, { classes: q.classes && q.classes.length ? q.classes : null })) : null;
    const filters = { dateFrom: q.dateFrom || null, dateTo: q.dateTo || null, timeFrom: q.from || null, timeTo: q.to || null, dows: q.dows || [], classes: q.classes || [] };
    const out = await analytics.call('dashboard/dashboard', { root: P.root(), external: P.external(), id, filters, q, link });
    out.prepare = links ? links.prepared(id) : { running: false };
    // The last validation run (Validation screen): capture quality, source consistency and independent accuracy.
    try { out.validation = JSON.parse(fs.readFileSync(path.join(P.dir(id), 'validation', 'summary.json'), 'utf8')); } catch { out.validation = null; }
    return out;
  }
  handleFrames('dash:data', (id, q) => data(id, q));
  // Report of the selection: o = { format: 'html' | 'pdf', compare: query B | null, labels: { a, b } }.
  handleFrames('dash:report', async (id, q, o) => {
    o = o || {};
    const kind = o.format === 'pdf' ? 'pdf' : 'html';
    const p = P.need(id);
    const target = await ctx.saveTarget(`${P.slug(p.name)}_dashboard_${today()}.${kind}`, [{ name: kind === 'pdf' ? 'PDF document' : 'Web page (HTML)', extensions: [kind] }]);
    if (!target) return null;
    const t0 = Date.now();
    const d = await data(id, q);
    const cmp = o.compare ? await data(id, o.compare) : null;
    let travel = null, travelError = null;
    try { travel = await ctx.service('traveltimes').selection(id, q, o.compare); } catch (e) { travelError = e.message; logger.warn(`Travel times for the report of ${id}: ${e.message}`); }
    const html = report.html(d, { compare: cmp, labels: o.labels || {}, print: kind === 'pdf', travel, travelError });
    if (kind === 'html') fs.writeFileSync(target, html);
    else fs.writeFileSync(target, await ctx.htmlToPdf(html));
    P.log(id, `Exported dashboard report (${kind.toUpperCase()}): ${path.basename(target)}`);
    logger.info(`Dashboard report ${kind} for ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return { target, bytes: fs.statSync(target).size };
  });
}
module.exports = { register };
