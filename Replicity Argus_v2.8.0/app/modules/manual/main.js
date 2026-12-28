'use strict';
// The manual (user guide, methods, references, glossary) as a file: HTML, PDF or an editable Word document. Built from the
// same blocks the window shows (lib/manualdoc.js), so the file matches the application.
const fs = require('fs');
const DOC = require('./lib/doc');
const MAN = require('./lib/manualdoc');

function register(ctx) {
  ctx.handle('docs:export', async format => {
    const kind = format === 'pdf' ? 'pdf' : format === 'docx' ? 'docx' : 'html';
    const doc = MAN.fullDoc();
    const target = await ctx.saveTarget(`Replicity Argus Manual.${kind}`, [{ name: kind === 'pdf' ? 'PDF document' : kind === 'docx' ? 'Word document' : 'Web page (HTML)', extensions: [kind] }]);
    if (!target) return null;
    if (kind === 'docx') fs.writeFileSync(target, DOC.toDocx(doc));
    else if (kind === 'html') fs.writeFileSync(target, DOC.toHtml(doc));
    else fs.writeFileSync(target, await ctx.htmlToPdf(DOC.toHtml(doc, { print: true })));
    ctx.logger.info(`Manual exported (${kind}): ${target}`);
    return { target, bytes: fs.statSync(target).size };
  });
}
module.exports = { register };
