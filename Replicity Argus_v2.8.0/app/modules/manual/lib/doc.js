'use strict';
/* Renders the manual block model (modules/manual/lib/manualdoc.js) to a standalone HTML page (also used for the PDF) and to an
   editable Word document (.docx, Office Open XML in a ZIP). One block model, so the downloaded manual matches the
   in-app manual and the methodology the app actually uses. Main process only. */
const fs = require('fs');
const path = require('path');
const { ZipWriter } = require('../../../core/lib/zip');
const MAN = require('./manualdoc');
const MET = require('../../explain/lib/metrics/registry');

// Pictures of the manual (app/assets/manual). A missing one leaves its caption in the document.
function picture(name) {
  try { const b = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'assets', 'manual', name + '.jpg')); return Object.assign({ bytes: b }, jpegSize(b)); } catch { return null; }
}
function jpegSize(b) {
  for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1]; if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); }
  return { w: 1200, h: 750 };
}

function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

// Expand a block into a flat list of simple render instructions, so HTML and DOCX share the structure.
// A metric block becomes a heading + a two-column table of its A–N fields.
function* flatten(blocks) {
  for (const b of blocks) {
    if (b.t === 'metric') {
      const rec = MAN.metricRecord(b.id);
      if (!rec) continue;
      yield { t: 'h3', text: `${rec.name}  (${rec.id})`, id: 'm-' + b.id };
      yield { t: 'p', text: `Data type: ${rec.level}. Method: ${rec.method}${rec.custom ? ' (custom Argus method)' : ''}. Unit: ${rec.unit}.${rec.news ? ' ' + rec.news : ''}`, muted: true };
      yield { t: 'table', head: ['Field', 'Detail'], rows: rec.fields, keyCol: true };
    } else yield b;
  }
}

// ---------------- HTML / PDF ----------------
function toHtml(doc, opts = {}) {
  const out = [];
  out.push(`<section class="chap"><h1>${esc(doc.title)}</h1>`);
  if (doc.lead) out.push(`<p class="lead">${esc(doc.lead)}</p>`);
  out.push(`<p class="meta">Generated ${esc(new Date().toISOString().slice(0, 10))} · methodology ${esc(require('../../explain/lib/metrics/registry').VERSION)}</p>`);
  out.push('<nav class="toc"><b>Contents</b><ol>');
  for (const c of doc.chapters) out.push(`<li><a href="#c-${esc(c.id)}">${esc(c.title.replace(/^\d+\. /, ''))}</a></li>`);
  out.push('</ol></nav></section>');
  for (const c of doc.chapters) {
    out.push(`<section class="chap" id="c-${esc(c.id)}"><h1>${esc(c.title)}</h1>`);
    for (const b of flatten(c.blocks)) out.push(htmlBlock(b, opts));
    out.push('</section>');
  }
  const css = `
    :root{--ink:#13202D;--ink2:#566779;--ink3:#8595A6;--line:#E1E6ED;--plane:#F3F5F8;--navy:#12263A;--orange:#E8952B;}
    *{box-sizing:border-box} body{font:14px/1.6 Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);margin:0;background:#fff}
    .wrap{max-width:900px;margin:0 auto;padding:32px 28px 80px}
    h1{font-size:22px;color:var(--navy);margin:0 0 6px;border-bottom:2px solid var(--orange);padding-bottom:6px}
    h2{font-size:17px;color:var(--navy);margin:20px 0 6px} h3{font-size:15px;margin:16px 0 4px}
    p{margin:0 0 10px} .lead{font-size:15px;color:var(--ink2)} .meta{color:var(--ink3);font-size:12px} .muted{color:var(--ink3);font-size:12.5px}
    ul,ol{margin:0 0 10px;padding-left:22px} li{margin-bottom:4px}
    .note{border-left:3px solid var(--orange);background:#FDF1E1;padding:9px 12px;border-radius:0 6px 6px 0;margin:0 0 12px}
    code,.code{font-family:ui-monospace,Consolas,monospace;font-size:12.5px;background:var(--plane);border:1px solid var(--line);border-radius:6px;padding:7px 9px;display:block;white-space:pre-wrap;margin:0 0 10px}
    table{border-collapse:collapse;width:100%;font-size:12.5px;margin:0 0 12px}
    th,td{border:1px solid var(--line);padding:6px 9px;text-align:left;vertical-align:top} th{background:var(--plane)}
    td.k{font-weight:600;width:200px;background:#FAFBFC}
    .toc{background:var(--plane);border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:14px 0}
    .toc ol{columns:2} a{color:#1A5DAB;text-decoration:none} a:hover{text-decoration:underline}
    figure{margin:12px 0 16px;page-break-inside:avoid} figure img{max-width:100%;height:auto;border:1px solid var(--line);border-radius:6px} figure svg{width:100%;height:auto;border:1px solid var(--line);border-radius:6px} figcaption{font-size:12px;color:var(--ink3)}
    details{border:1px solid var(--line);border-radius:6px;padding:8px 12px;margin:0 0 12px} summary{font-weight:600;cursor:pointer}
    .chap{page-break-inside:auto} h1{page-break-before:always} .chap:first-child h1{page-break-before:avoid}
    @page{size:A4;margin:16mm 14mm}`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>${css}</style></head><body><div class="wrap">${out.join('\n')}</div></body></html>`;
}
function htmlBlock(b, opts = {}) {
  switch (b.t) {
    case 'more': { const inner = [...flatten(b.blocks)].map(x => htmlBlock(x, opts)).join(''); return opts.print ? `<h3>${esc(b.title)}</h3>${inner}` : `<details><summary>${esc(b.title)}</summary>${inner}</details>`; }
    case 'img': { const x = picture(b.name); return `<figure>${x ? `<img src="data:image/jpeg;base64,${x.bytes.toString('base64')}" alt="${esc(b.caption)}">` : ''}<figcaption>${esc(b.caption)}</figcaption></figure>`; }
    case 'diagram': { const d = MAN.diagram(b.id); return `<figure>${d ? d.svg : ''}<figcaption>${esc(b.caption)}</figcaption></figure>`; }
    case 'see': return `<p class="muted">${esc(b.label)}: ${b.ids.map(id => `<a href="#m-${esc(id)}">${esc(MET.get(id).name)}</a>`).join(', ')}</p>`;
    case 'h2': return `<h2${b.id ? ` id="${esc(b.id)}"` : ''}>${esc(b.text)}</h2>`;
    case 'h3': return `<h3${b.id ? ` id="${esc(b.id)}"` : ''}>${esc(b.text)}</h3>`;
    case 'p': return `<p${b.muted ? ' class="muted"' : ''}>${esc(b.text)}</p>`;
    case 'note': return `<div class="note">${esc(b.text)}</div>`;
    case 'code': return `<code class="code">${esc(b.text)}</code>`;
    case 'ul': return `<ul>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;
    case 'ol': return `<ol>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ol>`;
    case 'table': return `<table><thead><tr>${b.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${r.map((c, i) => `<td${b.keyCol && i === 0 ? ' class="k"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    default: return '';
  }
}

// ---------------- DOCX (Office Open XML) ----------------
function xml(s) { return esc(s); }
function pPr(style) { return style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''; }
function para(text, style, opts = {}) {
  const runPr = opts.mono ? '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/></w:rPr>' : opts.muted ? '<w:rPr><w:color w:val="8595A6"/><w:sz w:val="20"/></w:rPr>' : '';
  const pr = style ? pPr(style) : (opts.shade ? '<w:pPr><w:shd w:val="clear" w:fill="FDF1E1"/><w:ind w:left="120"/></w:pPr>' : '');
  return `<w:p>${pr}<w:r>${runPr}<w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
}
function cell(text, opts = {}) {
  const shd = opts.head || opts.key ? '<w:shd w:val="clear" w:fill="F3F5F8"/>' : '';
  const w = opts.w ? `<w:tcW w:w="${opts.w}" w:type="dxa"/>` : '';
  const runPr = opts.head || opts.key ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:tc><w:tcPr>${w}${shd}</w:tcPr><w:p><w:r>${runPr}<w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p></w:tc>`;
}
function tableXml(b) {
  const rows = [];
  rows.push(`<w:tr>${b.head.map(h => cell(h, { head: true })).join('')}</w:tr>`);
  for (const r of b.rows) rows.push(`<w:tr>${r.map((c, i) => cell(c, { key: b.keyCol && i === 0, w: b.keyCol && i === 0 ? 3200 : null })).join('')}</w:tr>`);
  return `<w:tbl><w:tblPr><w:tblStyle w:val="ArgTable"/><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="E1E6ED"/><w:left w:val="single" w:sz="4" w:color="E1E6ED"/><w:bottom w:val="single" w:sz="4" w:color="E1E6ED"/><w:right w:val="single" w:sz="4" w:color="E1E6ED"/><w:insideH w:val="single" w:sz="4" w:color="E1E6ED"/><w:insideV w:val="single" w:sz="4" w:color="E1E6ED"/></w:tblBorders></w:tblPr>${rows.join('')}</w:tbl>`;
}
// One picture in the text, at most 6.5 inches wide; small pictures stay small. media collects the files of the package.
function drawing(x, alt, media) {
  const n = media.length + 1, cx = Math.round(5943600 * Math.min(1, x.w / 1000)), cy = Math.round(cx * x.h / x.w); media.push(x.bytes);
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${xml(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}
function docxBlock(b, media) {
  switch (b.t) {
    case 'more': return para(b.title, 'Heading3') + [...flatten(b.blocks)].map(x => docxBlock(x, media)).join('');
    case 'img': { const x = picture(b.name); return (x ? drawing(x, b.caption, media) : '') + para(b.caption, null, { muted: true }); }
    case 'diagram': { const d = MAN.diagram(b.id); return para(b.caption, null, { muted: true }) + (d ? d.text.map(i => para('•  ' + i)).join('') : ''); }
    case 'see': return para(`${b.label}: ${b.ids.map(id => MET.get(id).name).join(', ')}`, null, { muted: true });
    case 'h2': return para(b.text, 'Heading2');
    case 'h3': return para(b.text, 'Heading3');
    case 'p': return para(b.text, null, { muted: b.muted });
    case 'note': return para(b.text, null, { shade: true });
    case 'code': return para(b.text, null, { mono: true });
    case 'ul': return b.items.map(i => para('•  ' + i)).join('');
    case 'ol': return b.items.map((i, n) => para((n + 1) + '.  ' + i)).join('');
    case 'table': return tableXml(b);
    default: return '';
  }
}
function toDocx(doc) {
  const body = [], media = [];
  body.push(para(doc.title, 'Title'));
  if (doc.lead) body.push(para(doc.lead, 'Subtitle'));
  body.push(para(`Generated ${new Date().toISOString().slice(0, 10)} · methodology ${require('../../explain/lib/metrics/registry').VERSION}`, null, { muted: true }));
  for (const c of doc.chapters) {
    body.push(para(c.title, 'Heading1'));
    for (const b of flatten(c.blocks)) body.push(docxBlock(b, media));
  }
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1021" w:bottom="1134" w:left="1021" w:header="720" w:footer="720"/></w:sectPr>';
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}${sect}</w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="12" w:color="E8952B"/></w:pBdr></w:pPr><w:rPr><w:b/><w:color w:val="12263A"/><w:sz w:val="44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:color w:val="566779"/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:pageBreakBefore/><w:spacing w:before="240" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:color="E8952B"/></w:pBdr></w:pPr><w:rPr><w:b/><w:color w:val="12263A"/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="12263A"/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`;
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="jpg" ContentType="image/jpeg"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map((_, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.jpg"/>`).join('')}</Relationships>`;
  const z = new ZipWriter();
  z.add('[Content_Types].xml', contentTypes);
  z.add('_rels/.rels', rels);
  z.add('word/document.xml', document);
  z.add('word/styles.xml', styles);
  z.add('word/_rels/document.xml.rels', docRels);
  media.forEach((m, i) => z.add(`word/media/image${i + 1}.jpg`, m));
  return z.toBuffer();
}

module.exports = { toHtml, toDocx, slug };
