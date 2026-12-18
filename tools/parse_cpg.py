"""Parse work/cpg_raw.txt (from extract_raw.py) + SASA PDFs into private/cpg.json.

Content comes ONLY from the Healthwatch source documents: nothing is added or reworded,
apart from obvious structural cleanup (headings, lists, tables). Every medication keeps its
original M-code; every clinical guideline keeps its C/R-code.
"""
import json, re, pathlib, sys
import pypdf

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / 'work' / 'cpg_raw.txt'
SRC = ROOT / 'source'
OUT = ROOT / 'private' / 'cpg.json'
OUT.parent.mkdir(exist_ok=True)

LINE = re.compile(r'^(?P<ind> *)(?:\[(?P<style>[^\]•]*?)(?:•(?P<lvl>\d))?(?P<b> B)?\] (?P<text>.*)|(?P<mark><<TABLE>>|<<END TABLE>>|<<TEXTBOX>>|<<END TEXTBOX>>|<r(?P<r>\d+)c(?P<c>\d+)>))$')


def norm(t):
    t = t.replace('\u2013', '–').replace('\t', ' ')
    t = re.sub(r'\s+', ' ', t).strip()
    return t


def parse_blocks(lines):
    """lines -> list of blocks. block = {'t':'p','text','b','lvl','style'} | {'t':'table','rows':[[blocks]]}"""
    root = []
    stack = [('root', root)]  # (kind, container)
    tables = []  # stack of table dicts
    for raw in lines:
        m = LINE.match(raw)
        if not m:
            continue
        mark = m.group('mark')
        if mark == '<<TABLE>>':
            tbl = {'t': 'table', 'rows': []}
            stack[-1][1].append(tbl)
            tables.append(tbl)
            stack.append(('table', None))
        elif mark == '<<END TABLE>>':
            # pop until table
            while stack and stack[-1][0] != 'table':
                stack.pop()
            stack.pop()
            tables.pop()
        elif mark and mark.startswith('<r'):
            r, c = int(m.group('r')), int(m.group('c'))
            while stack[-1][0] != 'table':
                stack.pop()
            tbl = tables[-1]
            while len(tbl['rows']) <= r:
                tbl['rows'].append([])
            cell = []
            tbl['rows'][r].append(cell)
            stack.append(('cell', cell))
        elif mark in ('<<TEXTBOX>>', '<<END TEXTBOX>>'):
            continue
        else:
            text = norm(m.group('text'))
            if not text:
                continue
            blk = {'t': 'p', 'text': text}
            if m.group('b'):
                blk['b'] = 1
            if m.group('lvl') is not None:
                blk['lvl'] = int(m.group('lvl'))
            st = (m.group('style') or '').strip().lower()
            if st.startswith('heading'):
                blk['h'] = int(st.split()[-1]) if st.split()[-1].isdigit() else 2
            stack[-1][1].append(blk)
    return root


def split_images(blocks):
    """Turn '[IMG:x]' paragraphs into image blocks."""
    out = []
    for b in blocks:
        if b['t'] == 'table':
            b['rows'] = [[split_images(c) for c in row] for row in b['rows']]
            out.append(b)
            continue
        imgs = re.findall(r'\[IMG:([^\]]+)\]', b['text'])
        rest = norm(re.sub(r'\[IMG:[^\]]+\]', '', b['text']))
        for i in imgs:
            out.append({'t': 'warn'} if i == 'image5.jpg' else {'t': 'img', 'src': i})
        if rest:
            b['text'] = rest
            out.append(b)
    return out


def cell_text(cell):
    """flatten cell blocks to list of strings (bullets) - nested 2-col tables flattened."""
    items = []
    for b in cell:
        if b['t'] == 'p':
            items.append(b['text'])
        elif b['t'] == 'table':
            # nested layout tables: read column by column
            ncol = max(len(r) for r in b['rows'])
            for c in range(ncol):
                for r in b['rows']:
                    if c < len(r):
                        items.extend(cell_text(r[c]))
    return items


raw_lines = RAW.read_text(encoding='utf-8').split('\n')
# locate heading-1 boundaries
h1 = [(i, LINE.match(l).group('text')) for i, l in enumerate(raw_lines)
      if l.startswith('[heading 1] ')]

sections = []
for k, (i, title) in enumerate(h1):
    j = h1[k + 1][0] if k + 1 < len(h1) else len(raw_lines)
    sections.append((norm(title), raw_lines[i + 1:j]))

CODE = re.compile(r'^([MCR]\d{3})\s*[-–]\s*(.+)$')

meds, guides, admin = [], [], []
seen_c = set()
for title, body in sections:
    m = CODE.match(title)
    blocks = split_images(parse_blocks(body))
    if m and m.group(1).startswith('M'):
        code, name = m.group(1), m.group(2).strip()
        mono = {}
        rest = blocks
        if blocks and blocks[0]['t'] == 'table':
            for row in blocks[0]['rows']:
                if len(row) >= 2:
                    label = ' '.join(cell_text(row[0])).strip()
                    mono[label] = cell_text(row[1])
            rest = blocks[1:]
        # alias line ("ASPIRIN") before table
        alias = None
        if blocks and blocks[0]['t'] == 'p' and len(blocks) > 1 and blocks[1]['t'] == 'table':
            alias = blocks[0]['text'].strip('“”"')
            for row in blocks[1]['rows']:
                if len(row) >= 2:
                    mono[' '.join(cell_text(row[0])).strip()] = cell_text(row[1])
            rest = blocks[2:]
        # drop the repeated drug-name line in the dosage area
        rest = [b for b in rest if not (b['t'] == 'p' and norm(b['text']).replace('–', '-') == f'{code} - {name}'.replace('–', '-'))]
        # cleanup: stray single characters, a 'Notes' heading that sits inside the Route cell
        for k in list(mono):
            mono[k] = [x for x in mono[k] if len(x.strip()) > 1]
        if 'Notes' in mono.get('Route', []):
            i = mono['Route'].index('Notes')
            mono['Notes'] = mono.get('Notes', []) + mono['Route'][i + 1:]
            mono['Route'] = mono['Route'][:i]
        # warning icons inside dosage are decorative (the S8 banner carries the message)
        rest = [b for b in rest if b['t'] != 'warn']
        # section labels from the next part of the document leaking in at the end
        while rest and rest[-1]['t'] == 'p' and re.match(r'^(CLINICAL GUIDELINES|SECTION|REFERENCES)', rest[-1]['text']):
            rest.pop()
        meds.append({'code': code, 'name': name, 'alias': alias, 'mono': mono, 'dosage': rest})
    elif m:
        code, name = m.group(1), m.group(2).strip()
        if code in seen_c:  # duplicated heading (C602 appears twice) -> append to previous
            guides[-1]['blocks'].extend(blocks)
            continue
        seen_c.add(code)
        while blocks and blocks[-1]['t'] == 'p' and re.match(r'^(CLINICAL GUIDELINES|SECTION|REFERENCES|[A-Z]{5,})( / \w+)?$', blocks[-1]['text']):
            blocks.pop()
        guides.append({'code': code, 'title': name, 'blocks': blocks})
    else:
        admin.append({'title': title, 'blocks': blocks})

# drop TOC / cover sections from admin
admin = [a for a in admin if a['title'] not in ('TABLE OF CONTENTS',)]

# ---- corrections to the source CPG, each approved by Neil (the ONLY permitted content changes)
# (guideline code, wrong text, corrected text, approved)
CORRECTIONS = [
    ('C100', 'M004 – Acetylsalicylic Acid', 'M005 – Acetylsalicylic Acid', 'Neil Noble 2026-12-18'),
]
applied = []


def _fix(blocks, old, new):
    n = 0
    for b in blocks:
        if b['t'] == 'p' and old in b['text']:
            b['text'] = b['text'].replace(old, new)
            b['fixed'] = 1
            n += 1
        elif b['t'] == 'table':
            for row in b['rows']:
                for c in row:
                    n += _fix(c, old, new)
    return n


for code, old, new, who in CORRECTIONS:
    g = next(x for x in guides if x['code'] == code)
    n = _fix(g['blocks'], old, new)
    if n == 0:
        raise SystemExit(f'correction not found in {code}: {old!r}')  # source changed: re-check before publishing
    g.setdefault('corrections', []).append({'old': old, 'new': new, 'who': who})
    applied.append((f"{code} {g['title']}", old.split()[0], ' '.join(old.split()[2:]), f"CORRECTED ONLINE to {new} ({who}); still wrong in the source CPG"))
print('corrections applied', len(applied))

# ---- schedules from Form text
for md in meds:
    forms = ' '.join(md['mono'].get('Form', []))
    sch = sorted(set(re.findall(r'\((S\d|US)\)', forms)))
    md['schedule'] = sch

# ---- cross references: which guidelines mention each med code
def all_text(blocks):
    s = []
    for b in blocks:
        if b['t'] == 'p':
            s.append(b['text'])
        elif b['t'] == 'table':
            for row in b['rows']:
                for c in row:
                    s.append(all_text(c))
    return ' '.join(s)

from collections import Counter
_first = Counter(m['name'].split()[0].lower() for m in meds)


def fw(s):
    m = re.search(r'[A-Za-z]{4,}', s)
    return m.group(0).lower() if m else ''


def code_ok(code, title, text):
    """True if `code` appears in text and is not followed by a different name (source errors)."""
    for mm in re.finditer(rf'\b{code}\b', text):
        after = re.split(r'\b[MCR]\d{3}\b', text[mm.end():mm.end() + 45])[0]
        if not re.match(r'^\s*[-–]\s*\S', after) or fw(title) in after.lower():
            return True
    return False


def mentions(md, text):
    if code_ok(md['code'], md['name'], text):
        return True
    w = md['name'].split()[0]
    # unique, distinctive first word (Morphine, Fentanyl, Ketamine...) also counts
    return _first[w.lower()] == 1 and len(w) >= 6 and re.search(rf'\b{re.escape(w)}\b', text, re.I) is not None


for md in meds:
    md['guidelines'] = [g['code'] for g in guides if mentions(md, all_text(g['blocks']))]
for g in guides:
    t = all_text(g['blocks'])
    g['meds'] = [m['code'] for m in meds if mentions(m, t)]

# ---- source issues: code references whose name doesn't match, or that point nowhere
names = {m['code']: m['name'] for m in meds} | {g['code']: g['title'] for g in guides}
issues = []
for where, text in [(m['code'] + ' ' + m['name'], ' '.join(sum(m['mono'].values(), [])) + ' ' + all_text(m['dosage'])) for m in meds] + \
                   [(g['code'] + ' ' + g['title'], all_text(g['blocks'])) for g in guides]:
    for mm in re.finditer(r'\b([MC]\d{3})\s*[-–]\s*([A-Za-z][^/;,]{2,40})', text):
        code, said = mm.group(1), mm.group(2).strip()
        said = re.split(r'\s+(?:or|and|for|per|if|in|to|following|is|are|as)\s+|\.', said)[0].strip()
        real = names.get(code)
        if real is None:
            issues.append((where, code, said, 'Code not in the CPG'))
        elif fw(real) not in said.lower() and fw(said) not in real.lower():
            issues.append((where, code, said, f'{code} is "{real}" in the CPG'))
issues = sorted(set(issues)) + applied
print('source issues', len(issues))

# ---- SASAs
SASA_DIR = SRC / 'SASA' / 'SASA 2026-27'
SASA_MAP = {'Adrenaline': 'M001', 'GTN': 'M017', 'Methoxyflurane': 'M022', 'Midazolam': 'M024',
            'Ondansetron': 'M029', 'Paracetamol-Codeine': 'M031', 'Diazepam': 'M011',
            'Glucagon': 'M014', 'Salbutamol': 'M035'}


def sasa_fields(txt):
    # pypdf puts a space before ligature glyphs ("noti ﬁed", "Methoxy ﬂurane"): glue, then expand
    t = re.sub(r' ?([ﬁﬂﬀ])', r'\1', txt).replace('ﬁ', 'fi').replace('ﬂ', 'fl').replace('ﬀ', 'ff').replace('\u00a0', ' ')
    t = re.sub(r'[ \t]+', ' ', t)
    labels = ['SASA Details :', 'Ref No', 'Issuing Medical Practitioner', 'Practice', 'Contact', 'Authorised Persons',
              'Authorised Medicine', 'Approved Circumstances', 'Place', 'Patient exclusion', 'Patient', 'Medical Condition',
              'Clinical and other information', 'Special Instructions', 'Clinical guidelines', 'Approval',
              'Signatures']
    # find positions at line starts
    pos = []
    for lab in labels:
        for mm in re.finditer(r'(?m)^\s*' + re.escape(lab), t):
            pos.append((mm.start(), lab, mm.end()))
            break
    pos.sort()
    out = {}
    for k, (s, lab, e) in enumerate(pos):
        end = pos[k + 1][0] if k + 1 < len(pos) else len(t)
        val = re.sub(r'\s+', ' ', t[e:end]).strip(' :')
        out[lab.rstrip(' :')] = val
    issue = re.search(r'Date of issue\s+(.+?)\s+Date of expiry\s+(.+?)\s+Approved', out.get('Approval', ''))
    if issue:
        out['issued'], out['expires'] = issue.group(1).strip(), issue.group(2).strip()
    return out


sasas = []
for pdf in sorted(SASA_DIR.glob('*.pdf')):
    txt = '\n'.join((p.extract_text() or '') for p in pypdf.PdfReader(str(pdf)).pages)
    key = next(k for k in SASA_MAP if k.lower() in pdf.name.lower())
    f = sasa_fields(txt)
    sasas.append({'file': pdf.name, 'med': SASA_MAP[key], 'key': key, 'fields': f})

for md in meds:
    md['sasa'] = [s['file'] for s in sasas if s['med'] == md['code']]

# ---- glossary table(s) -> pairs
gloss = []
for a in admin:
    if a['title'].startswith('GLOSSARY'):
        for b in a['blocks']:
            if b['t'] == 'table':
                for row in b['rows']:
                    cells = [' '.join(cell_text(c)) for c in row]
                    for k in range(0, len(cells) - 1, 2):
                        if cells[k].strip():
                            gloss.append([cells[k].strip(), cells[k + 1].strip()])

# ---- SOP (Word) -> blocks
from docx import Document
sop = []
for p in Document(str(SRC / 'SOP - Remote Mine Site .docx')).paragraphs:
    t = norm(p.text)
    if not t:
        continue
    st = (p.style.name or '').lower()
    b = {'t': 'p', 'text': t}
    if st.startswith('heading'):
        if t.startswith('Standard Operating Procedures'):
            continue  # shown as the article title
        b['h'] = 2
    elif st.startswith('list') or t.startswith('-'):
        b['lvl'] = 0
        b['text'] = t.lstrip('- ').strip()
    sop.append(b)

# ---- document library manifest (files are encrypted one by one by build.js)
DESC = {
    '1. Application to Authorise Site Medic': 'Adds a medic to the Poison Permit Medic Register. Send it with your CV, qualifications, police clearance and photo ID.',
    '2. AUTHORITY TO PRACTICE': 'Certificate confirming a medic is authorised under Poison Permit #28657.',
    '3. S4 & S8 Medication Notification Form (NF)': 'Notification to HWC for each S4 or S8 medication given.',
    '4. Site Monthly Poison Permit Report (EOM)': 'Monthly report to the Poisons Certificate Holder, sent with the usage forms.',
    'Drug Order Form': 'Order medication stock under Poison Permit #28657.',
    'Expired Stock Disposal Report': 'Lists expired stock for destruction.',
    'S2 & S3 Monthly Usage Report': 'Each S2 or S3 medication given in the month: patient, medication, condition, date.',
    'S2 & S3 Stocktake Report': 'S2 and S3 stock count with expiry dates, signed by two medics.',
    'S4 & S8 Stocktake Report': 'S4 and S8 stock count with expiry dates, signed by two medics.',
    'S4 Medication ONLY Notification Form': 'Notification to HWC for each S4 medication given.',
    'S4 Stocktake Report': 'S4 stock count with expiry dates, signed by two medics.',
    'Site Visit Report': 'HWC site Poison Permit compliance check.',
}
files = []


def add(path, group, title, desc):
    files.append({'path': str(path), 'name': path.name, 'group': group, 'title': title, 'desc': desc,
                  'ext': path.suffix.lower().lstrip('.'), 'size': path.stat().st_size})


add(SRC / 'SASA' / 'HWC_CPG_2026_New Murchison Gold.docx', 'Clinical Practice Guidelines', 'HWC Clinical Practice Guidelines 2026 (full Word document)',
    'The complete CPG this site is built from: medications, clinical guidelines and references.')
add(SRC / 'SASA' / 'SOP - Remote Mine Site .pdf', 'Clinical Practice Guidelines', 'Standard Operating Procedures – Remote Mine Site Medical Treatment Permit',
    'Signed SOP, 30 August 2026: medic authorisation, S2–S8 administration, storage and audit.')
for s in sasas:
    add(SASA_DIR / s['file'], 'SASAs 2026–27', s['fields'].get('SASA Details') or s['key'], f"{s['fields'].get('Ref No', '')}. Expires {s['fields'].get('expires', '')}.")
for f in sorted((SRC / 'Original documents only').glob('*.docx')):
    if f.name.startswith('~$'):
        continue
    add(f, 'Forms and templates', re.sub(r'^\d+\.\s*', '', f.stem).replace('AUTHORITY TO PRACTICE', 'Authority to Practice'), DESC.get(f.stem, ''))

data = {'issues': issues, 'meds': meds, 'guides': guides, 'admin': admin, 'sasas': sasas, 'glossary': gloss, 'sop': sop, 'files': files}
OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
print('meds', len(meds), 'guides', len(guides), 'admin', [a['title'] for a in admin], 'sasas', len(sasas), 'gloss', len(gloss))
for md in meds:
    print(md['code'], md['name'], md['schedule'], 'fields', sorted(md['mono']), 'dosage', len(md['dosage']), 'sasa', md['sasa'], 'cg', md['guidelines'])
