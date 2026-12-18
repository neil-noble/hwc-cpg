"""Raw-XML extraction of the CPG: keeps every paragraph incl. those in content controls,
text boxes and nested tables. Output: work/cpg_raw.txt"""
import sys, zipfile, pathlib
from lxml import etree

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NS = {'w': W}
src = sys.argv[1]
out = pathlib.Path(__file__).resolve().parent.parent / 'work' / 'cpg_raw.txt'
z = zipfile.ZipFile(src)
root = etree.fromstring(z.read('word/document.xml'))
styles = etree.fromstring(z.read('word/styles.xml'))
rels = etree.fromstring(z.read('word/_rels/document.xml.rels'))
RELS = {r.get('Id'): r.get('Target').split('/')[-1] for r in rels}
media = out.parent / 'media'
media.mkdir(exist_ok=True)
for n in z.namelist():
    if n.startswith('word/media/'):
        (media / n.split('/')[-1]).write_bytes(z.read(n))
sname = {s.get(f'{{{W}}}styleId'): (s.find('w:name', NS).get(f'{{{W}}}val') if s.find('w:name', NS) is not None else '')
         for s in styles.findall('w:style', NS)}


def ptext(p):
    parts = []
    for el in p.iter():
        tag = etree.QName(el).localname
        if tag == 't':
            parts.append(el.text or '')
        elif tag == 'tab':
            parts.append('\t')
        elif tag in ('br', 'cr'):
            parts.append(' / ')
        elif tag == 'blip':
            rid = el.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
            parts.append(f' [IMG:{RELS.get(rid, rid)}] ')
    return ''.join(parts).strip()


def pmeta(p):
    st = p.find('w:pPr/w:pStyle', NS)
    style = sname.get(st.get(f'{{{W}}}val'), '') if st is not None else ''
    num = p.find('w:pPr/w:numPr', NS)
    lvl = ''
    if num is not None:
        il = num.find('w:ilvl', NS)
        lvl = f"•{il.get(f'{{{W}}}val') if il is not None else 0}"
    bold = p.find('.//w:rPr/w:b', NS) is not None
    return style, lvl, bold


lines = []


def walk(el, depth=0):
    for child in el:
        tag = etree.QName(child).localname
        if tag == 'p':
            # text boxes inside paragraph
            tx = child.findall('.//w:txbxContent', NS)
            t = ptext(child) if not tx else ''.join(ptext(r) for r in child.findall('w:r', NS) if r.find('.//w:txbxContent', NS) is None)
            if t:
                style, lvl, bold = pmeta(child)
                lines.append(f"{'  '*depth}[{style}{lvl}{' B' if bold else ''}] {t}")
            for box in tx[:1]:
                lines.append(f"{'  '*depth}<<TEXTBOX>>")
                walk(box, depth + 1)
                lines.append(f"{'  '*depth}<<END TEXTBOX>>")
        elif tag == 'tbl':
            lines.append(f"{'  '*depth}<<TABLE>>")
            for ri, tr in enumerate(child.findall('w:tr', NS)):
                for ci, tc in enumerate(tr.findall('w:tc', NS)):
                    lines.append(f"{'  '*depth}  <r{ri}c{ci}>")
                    walk(tc, depth + 2)
            lines.append(f"{'  '*depth}<<END TABLE>>")
        elif tag in ('sdt',):
            c = child.find('w:sdtContent', NS)
            if c is not None:
                walk(c, depth)
        elif tag in ('sdtContent', 'customXml', 'smartTag', 'ins'):
            walk(child, depth)


walk(root.find('w:body', NS))
out.write_text('\n'.join(lines), encoding='utf-8')
print(len(lines), out)
