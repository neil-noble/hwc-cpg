import json, pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
d = json.loads((ROOT / 'private' / 'cpg.json').read_text(encoding='utf-8'))


def blk(bs, ind=''):
    out = []
    for b in bs:
        if b['t'] == 'p':
            out.append(f"{ind}{'•'*(b.get('lvl', -1)+1)}{'**' if b.get('b') else ''}{b['text']}")
        elif b['t'] == 'table':
            out.append(ind + 'TABLE:')
            for r in b['rows']:
                out.append(ind + '  | ' + ' | '.join(' / '.join(x['text'] if x['t'] == 'p' else x['t'] for x in c) for c in r))
        else:
            out.append(ind + f"<{b['t']} {b.get('src','')}>")
    return out


what = sys.argv[1] if len(sys.argv) > 1 else 'meds'
lines = []
if what == 'meds':
    for m in d['meds']:
        lines.append(f"### {m['code']} {m['name']} {m['schedule']} alias={m['alias']}")
        for k, v in m['mono'].items():
            lines.append(f"  {k}: {' ; '.join(v)}")
        lines += blk(m['dosage'], '  D ')
elif what == 'guides':
    for g in d['guides']:
        lines.append(f"### {g['code']} {g['title']} meds={g['meds']}")
        lines += blk(g['blocks'], '  ')
elif what == 'sasa':
    for s in d['sasas']:
        lines.append(f"### {s['file']} -> {s['med']}")
        for k, v in s['fields'].items():
            lines.append(f"  {k}: {v}")
(ROOT / 'work' / f'review_{what}.txt').write_text('\n'.join(lines), encoding='utf-8')
print(len(lines))
