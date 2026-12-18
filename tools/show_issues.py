import json, pathlib
d = json.loads((pathlib.Path(__file__).resolve().parent.parent / 'private' / 'cpg.json').read_text(encoding='utf-8'))
for i in d['issues']:
    print(' | '.join(i))
for code in ('M004', 'M005'):
    m = next(x for x in d['meds'] if x['code'] == code)
    print(code, m['guidelines'])
