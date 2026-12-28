'use strict';
// The look of every Excel workbook of Argus: title, notes, headers, sections, and the colours of the severities.
const NAVY = '12263A', ORANGE = 'E8952B', INK2 = '566779', WASH = 'FDF1E1', LINE = 'D9DEE5';
const SEV_FILL = { Severe: ['8C1C1C', 'FFFFFF'], severe: ['8C1C1C', 'FFFFFF'], Heavy: ['E5483B', 'FFFFFF'], heavy: ['E5483B', 'FFFFFF'], Moderate: ['F5B731', '13202D'], slow: ['F5B731', '13202D'] };

function styles(wb) {
  const S = {
    title: wb.style({ font: { bold: true, size: 15, color: NAVY } }),
    sub: wb.style({ font: { italic: true, size: 10, color: INK2 } }),
    type: wb.style({ font: { italic: true, size: 8, color: '8595A6' }, align: { h: 'center', v: 'bottom', wrap: true } }),
    head: wb.style({ font: { bold: true, color: 'FFFFFF', size: 10 }, fill: NAVY, border: { style: 'thin', color: '2B4560' }, align: { h: 'center', v: 'center', wrap: true } }),
    section: wb.style({ font: { bold: true, color: NAVY, size: 11 }, fill: WASH, border: { bottom: { style: 'medium', color: ORANGE } } }),
    key: wb.style({ font: { bold: true, color: INK2, size: 10 }, align: { v: 'top' } }),
    val: wb.style({ align: { v: 'top', wrap: true } }),
    text: wb.style({ border: { bottom: { style: 'hair', color: LINE } } }),
    warn: wb.style({ font: { bold: true, color: 'B42318' }, align: { wrap: true, v: 'top' } }),
    fmt: new Map(),
  };
  S.num = code => {
    if (!S.fmt.has(code)) {
      const numFmt = code === 'date' ? 'yyyy-mm-dd' : code === 'time' ? 'hh:mm' : code;
      S.fmt.set(code, wb.style({ numFmt, border: { bottom: { style: 'hair', color: LINE } }, align: code === 'date' || code === 'time' ? { h: 'center' } : undefined }));
    }
    return S.fmt.get(code);
  };
  S.dxf = {};
  for (const [k, [bg, fg]] of Object.entries(SEV_FILL)) S.dxf[k] = wb.dxf({ font: { color: fg, bold: true }, fill: bg });
  return S;
}

module.exports = { styles, NAVY, ORANGE, INK2, WASH, LINE, SEV_FILL };
