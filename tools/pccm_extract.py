"""PCCM 12th ed 2025 (Queensland Health + RFDS) -> private/pccm.json + private/pccm/pages/NNN.webp

The manual is reproduced UNCHANGED: every page is shown as an image of the original page (no reflowed
clinical text, so doses/tables/flowcharts can't be garbled). Extracted text is used only for search.
Licence CC BY-NC-SA 4.0 (copyright page): attribution + non-commercial + same licence.

Usage: python tools/pccm_extract.py [--no-render]
"""
import json, pathlib, re, sys, warnings
warnings.filterwarnings('ignore')
import pymupdf
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'source' / 'PCCM' / 'PCCM_full 2025.pdf'
OUT = ROOT / 'private' / 'pccm'
IMG = OUT / 'pages'
WIDTH, QUALITY = 1240, 74

doc = pymupdf.open(SRC)
N = doc.page_count
labels = [doc[i].get_label() or str(i + 1) for i in range(N)]
label_to_pdf = {}
for i, l in enumerate(labels):
    label_to_pdf.setdefault(l, i)


def clean(t):
    t = t.replace('\u00ad', '').replace('\t', ' ')
    t = re.sub(r'[\uf000-\uf8ff]', ' ', t)  # private-use glyphs (icons)
    t = re.sub(r'https:/ /', 'https://', t)
    return re.sub(r'[ \u00a0]+', ' ', t)


# ---------- pages: text, links, image ----------
pages = []
render = '--no-render' not in sys.argv
IMG.mkdir(parents=True, exist_ok=True)
for i in range(N):
    p = doc[i]
    W, H = p.rect.width, p.rect.height
    text = clean(p.get_text('text'))
    links = []
    for l in p.get_links():
        r = l['from']
        box = [round(r.x0 / W, 4), round(r.y0 / H, 4), round((r.x1 - r.x0) / W, 4), round((r.y1 - r.y0) / H, 4)]
        if box[2] <= 0 or box[3] <= 0:
            continue
        if l['kind'] in (pymupdf.LINK_GOTO, pymupdf.LINK_NAMED) and l.get('page', -1) >= 0:
            to = l.get('to')
            y = round(1 - to.y / H, 3) if to is not None and 0 < to.y <= H else 0  # PDF dest y is bottom-up
            y = 0 if y < 0.12 else y
            links.append({'b': box, 'p': l['page'], 'y': y})
        elif l['kind'] == pymupdf.LINK_URI and l.get('uri'):
            links.append({'b': box, 'u': l['uri']})
    pages.append({'n': i, 'label': labels[i], 'text': re.sub(r'\n{2,}', '\n', text).strip(), 'links': links,
                  'ratio': round(H / W, 4)})
    if render:
        z = WIDTH / W
        pix = p.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False)
        Image.frombytes('RGB', (pix.width, pix.height), pix.samples).save(IMG / f'{i:03d}.webp', 'WEBP', quality=QUALITY, method=6)
    if i % 50 == 0:
        print('page', i + 1, '/', N, flush=True)

# ---------- topics from the PDF bookmarks ----------
toc = doc.get_toc(simple=True)  # [lvl, title, page(1-based)]
SKIP_TOP = {'Contents'}
nodes = []
skip_lvl = None
for lvl, title, pg in toc:
    if skip_lvl is not None and lvl > skip_lvl:
        continue
    skip_lvl = None
    if lvl == 1 and title in SKIP_TOP:
        skip_lvl = lvl
        continue
    nodes.append({'lvl': lvl, 'title': title.strip(), 'start': pg - 1})
# Index letters are children of "Index": fold them into one Index topic (letters kept as jump points)
for k, nd in enumerate(nodes):
    nd['leaf'] = not (k + 1 < len(nodes) and nodes[k + 1]['lvl'] > nd['lvl'])


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')[:60]


used = set()
def uid(s):
    b = slug(s) or 'topic'
    u, n = b, 2
    while u in used:
        u, n = f'{b}-{n}', n + 1
    used.add(u)
    return u


chapters, chapter, group = [], None, None
topics = []
LAST_CONTENT = N - 1  # back cover excluded below
NOTES = {i for i, pg in enumerate(pages) if i > 500 and re.sub(r'[\d|\s]+|Primary Clinical Care Manual 12th edition', '', pg['text']).lower() in ('', 'notes', 'notesnotes')}
index_letters = []
in_index = False
for k, nd in enumerate(nodes):
    t, lvl = nd['title'], nd['lvl']
    if lvl == 1:
        in_index = t == 'Index'
        m = re.match(r'^(\d+)\s+(.*)$', t)
        chapter = {'id': uid(t), 'num': m.group(1) if m else '', 'title': m.group(2) if m else t, 'start': nd['start'], 'groups': []}
        chapters.append(chapter)
        group = None
        if nd['leaf'] or in_index:
            # a top-level page set with no children (front pages, abbreviations, index)
            topics.append({'id': chapter['id'], 'title': t, 'ch': chapter['id'], 'grp': '', 'start': nd['start']})
            chapter['leafTopic'] = chapter['id']
        continue
    if in_index:
        index_letters.append({'l': t, 'p': nd['start']})
        continue
    if lvl == 2 and not nd['leaf']:
        group = {'title': t, 'topics': []}
        chapter['groups'].append(group)
        # pages before the first child belong to an overview topic
        nxt = nodes[k + 1]['start']
        if nxt > nd['start']:
            tp = {'id': uid(t), 'title': t, 'ch': chapter['id'], 'grp': t, 'start': nd['start']}
            topics.append(tp); group['topics'].append(tp['id'])
        continue
    if lvl == 2:
        group = None
        g = {'title': '', 'topics': []}
        chapter['groups'].append(g)
        tp = {'id': uid(t), 'title': t, 'ch': chapter['id'], 'grp': '', 'start': nd['start']}
        topics.append(tp); g['topics'].append(tp['id'])
        continue
    # lvl 3+: a topic inside the current group
    tp = {'id': uid(t), 'title': t, 'ch': chapter['id'], 'grp': group['title'] if group else '', 'start': nd['start']}
    topics.append(tp)
    (group or chapter['groups'][-1])['topics'].append(tp['id'])

# the anaphylaxis flowchart (inside back cover) is not in the bookmarks as its own page; the bookmark
# "Anaphylaxis flowchart" points at p584 in the PDF, but the chart is on the second-last page
for tp in topics:
    if tp['title'] == 'Anaphylaxis flowchart':
        tp['start'] = N - 2
        for c in chapters:
            if c['id'] == tp['ch']: c['start'] = N - 2
# chapters keep their divider page out of topics; drop empty containers ("Front matter" keeps its children)
order = sorted(range(len(topics)), key=lambda j: (topics[j]['start'], j))
starts = sorted({tp['start'] for tp in topics} | {c['start'] for c in chapters if not c.get('leafTopic')})
BACK = {N - 1}  # back cover
for tp in topics:
    later = [s for s in starts if s > tp['start']]
    end = (later[0] - 1) if later else N - 2
    while end > tp['start'] and (end in NOTES or end in BACK):
        end -= 1
    tp['end'] = max(end, tp['start'])
for c in chapters:
    c['groups'] = [g for g in c['groups'] if g['topics']]
    c['count'] = sum(len(g['topics']) for g in c['groups']) or (1 if c.get('leafTopic') else 0)

# which topic(s) each page belongs to
page_topic = {}
for tp in topics:
    for n in range(tp['start'], tp['end'] + 1):
        page_topic.setdefault(n, tp['id'])

# ---------- medicines (drug boxes: schedule / name / authority / ... / Form Strength Route Dose) ----------
SCH = re.compile(r'^(S[2348]|Unscheduled)(\s+(MDI|NEB))?$')
AUTH = re.compile(r'^(Extended authority|Prescribing guide)')
meds = {}
for pg in pages:
    L = [x.strip() for x in pg['text'].split('\n') if x.strip()]
    for k, line in enumerate(L):
        if not SCH.match(line) or k + 1 >= len(L):
            continue
        win = L[k + 1:k + 12]
        if 'Form' not in win and 'Strength' not in win:
            continue
        j = 0
        while j < len(win) and (SCH.match(win[j]) or win[j] in ('MDI', 'NEB', 'Inhaler', 'Neb')):
            j += 1  # "S3 MDI / S4 NEB Salbutamol"
        if j >= len(win):
            continue
        name = win[j]
        if AUTH.match(name) or name in ('Form',) or len(name) > 70:
            continue
        auth = next((w for w in win if AUTH.match(w)), '')
        key = re.sub(r'\s*\(.*?\)\s*$', '', name).lower().strip()
        e = meds.setdefault(key, {'name': name, 'sch': set(), 'uses': []})
        e['sch'].update(x.split()[0] for x in [line] + win[:j] if SCH.match(x))
        if len(name) > len(e['name']):
            e['name'] = name
        if not any(u['p'] == pg['n'] for u in e['uses']):
            e['uses'].append({'p': pg['n'], 'auth': auth, 't': page_topic.get(pg['n'], '')})
med_list = sorted(({'name': v['name'], 'sch': sorted(v['sch']), 'uses': v['uses']} for v in meds.values()), key=lambda x: x['name'].lower())

data = {
    'title': 'Primary Clinical Care Manual', 'edition': '12th edition 2025', 'pages': pages, 'chapters': chapters,
    'topics': topics, 'indexLetters': index_letters, 'meds': med_list, 'labelToPdf': label_to_pdf,
    'source': SRC.name,
}
(ROOT / 'private' / 'pccm.json').write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
print(len(pages), 'pages;', len(topics), 'topics;', len(chapters), 'chapters;', len(med_list), 'medicines;',
      sum(len(p['links']) for p in pages), 'links; notes pages', sorted(NOTES))
