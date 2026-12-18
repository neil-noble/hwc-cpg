"""Write output/CPG source issues.xlsx: code references in the HWC CPG that point to the wrong item or nothing."""
import json, pathlib
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

ROOT = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((ROOT / 'private' / 'cpg.json').read_text(encoding='utf-8'))
names = {m['code']: m['name'] for m in d['meds']} | {g['code']: g['title'] for g in d['guides']}
by_title = {v.lower(): k for k, v in names.items()}

# collapse repeats: one row per (section, code)
rows, seen = [], set()
for where, code, said, why in d['issues']:
    if (where, code) in seen:
        continue
    seen.add((where, code))
    said_name = said.split('  ')[0]
    for cut in (' Reassurance', ' Consider', ' Consult', ' Rapid', ' Provid', ' Treatment', ' Prior', ' Monitor', ' If ', ' Closely', ' Children', ' In cardior', ' Minor', ' Advanced'):
        said_name = said_name.split(cut)[0]
    said_name = said_name.strip()
    # suggest the current code by title
    sugg = ''
    for title, c in by_title.items():
        if said_name.lower().startswith(title.split(' (')[0][:12]) or title.startswith(said_name.lower()[:12]):
            sugg = f'{c} – {names[c]}'
            break
    clinical = 'High' if code.startswith('M') and 'not in the CPG' not in why and sugg and not sugg.startswith(code) else ('Medium' if code.startswith('M') else 'Low')
    if code in ('M003', 'M013'):
        clinical = 'Low'  # spelling variant only (Amioderone / Frusemide)
    status = 'Open: Health Watch Clinics to correct the CPG'
    if why.startswith('CORRECTED ONLINE'):
        status = 'Corrected on the website 18 Dec 2026 (approved by Neil Noble). Still wrong in the CPG: Health Watch Clinics to correct'
        why = f'{code} is "{names[code]}" in the CPG' if code in names else why
    rows.append([where, code, said_name, why, sugg, clinical, status])

order = {'High': 0, 'Medium': 1, 'Low': 2}
rows.sort(key=lambda r: (order[r[5]], r[0]))

wb = Workbook()
ws = wb.active
ws.title = 'CPG reference issues'
navy, sand = '083045', 'F1DCAA'
ws['A1'] = 'Health Watch Clinics CPG 2026 – cross-reference issues found while building the online guidelines'
ws['A1'].font = Font(name='Aptos', size=14, bold=True, color=navy)
ws['A2'] = ('Each row is a place where the CPG names a medication (M) or guideline (C) code that is out of date or points to a different item. '
            'The online version shows these as plain text (no link) so medics are not sent to the wrong page. Please ask Health Watch Clinics to correct the CPG.')
ws['A2'].alignment = Alignment(wrap_text=True, vertical='top')
ws.merge_cells('A2:G2')
ws.row_dimensions[2].height = 48
hdr = ['Where in the CPG', 'Code used', 'Text after the code', 'Problem', 'Likely correct reference', 'Clinical risk', 'Status']
ws.append([])
ws.append(hdr)
thin = Side(style='thin', color='DBDBD3')
for c in ws[4]:
    c.font = Font(name='Aptos', bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor=navy)
    c.alignment = Alignment(vertical='center', wrap_text=True)
fills = {'High': 'F6D5D2', 'Medium': sand, 'Low': 'FFFFFF'}
for r in rows:
    ws.append(r)
    for c in ws[ws.max_row]:
        c.font = Font(name='Aptos', size=11)
        c.alignment = Alignment(wrap_text=True, vertical='top')
        c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
    ws.cell(ws.max_row, 6).fill = PatternFill('solid', fgColor=fills[r[5]])
    if r[6].startswith('Corrected'):
        ws.cell(ws.max_row, 7).fill = PatternFill('solid', fgColor='E5F1EA')
for col, w in zip('ABCDEFG', (34, 11, 36, 38, 36, 12, 40)):
    ws.column_dimensions[col].width = w
ws.freeze_panes = 'A5'
ws.auto_filter.ref = f'A4:G{ws.max_row}'
ws.sheet_view.view = 'normal'
ws.page_setup.orientation = 'landscape'
ws.page_setup.fitToWidth = 1
ws.sheet_properties.pageSetUpPr.fitToPage = True
ws.page_setup.fitToHeight = 0
out = ROOT / 'output' / 'CPG source issues.xlsx'
out.parent.mkdir(exist_ok=True)
wb.save(out)
print(out, len(rows), 'rows;', sum(r[5] == 'High' for r in rows), 'high')
for r in rows:
    if r[5] != 'Low':
        print(r)
