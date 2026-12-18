#!/usr/bin/env python3
"""Independent check of an XLSX written by Argus, using openpyxl and lxml (not the writer's own code).

Usage: python3 test/tools/validate_xlsx.py report.xlsx [--expect-sheets N] [--json]
Exit status 0 when the workbook opens cleanly; prints a summary per sheet.
"""
import json
import sys
import warnings
import zipfile

from lxml import etree
import openpyxl


def main():
    path = sys.argv[1]
    expect = None
    if '--expect-sheets' in sys.argv:
        expect = int(sys.argv[sys.argv.index('--expect-sheets') + 1])
    problems = []
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()
        if bad:
            problems.append(f'corrupt member {bad}')
        for name in z.namelist():
            if name.endswith(('.xml', '.rels')):
                try:
                    etree.fromstring(z.read(name))
                except etree.XMLSyntaxError as e:
                    problems.append(f'{name}: {e}')
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        wb = openpyxl.load_workbook(path)  # parses styles, shared strings, conditional formats, charts
    for w in caught:
        problems.append(f'openpyxl warning: {w.message}')
    summary = []
    for ws in wb.worksheets:
        cf = sum(len(r.rules) for r in ws.conditional_formatting)
        summary.append({
            'sheet': ws.title, 'dims': ws.dimensions, 'rows': ws.max_row, 'cols': ws.max_column,
            'freeze': ws.freeze_panes, 'filter': ws.auto_filter.ref, 'cond_rules': cf, 'charts': len(ws._charts),
        })
    if expect is not None and len(wb.worksheets) != expect:
        problems.append(f'expected {expect} sheets, found {len(wb.worksheets)}')
    if '--json' in sys.argv:
        print(json.dumps({'sheets': summary, 'problems': problems}, indent=1))
    else:
        for s in summary:
            print(f"{s['sheet']:<34} {s['dims']:<10} freeze={s['freeze']!s:<5} filter={s['filter']!s:<10} cf={s['cond_rules']:<2} charts={s['charts']}")
        for p in problems:
            print('PROBLEM:', p)
        print('OK' if not problems else f'{len(problems)} problem(s)')
    sys.exit(1 if problems else 0)


if __name__ == '__main__':
    main()
