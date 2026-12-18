"""Extract text from all source docs into work/text/*.txt for review."""
import sys, pathlib, re
from docx import Document

SRC = pathlib.Path(sys.argv[1])
OUT = pathlib.Path(__file__).resolve().parent.parent / "work" / "text"
OUT.mkdir(parents=True, exist_ok=True)


def docx_text(p):
    d = Document(p)
    lines = []
    body = d.element.body
    for child in body.iterchildren():
        tag = child.tag.split('}')[1]
        if tag == 'p':
            from docx.text.paragraph import Paragraph
            para = Paragraph(child, d)
            t = para.text.strip()
            if t:
                style = para.style.name if para.style is not None else ''
                lines.append(f"[{style}] {t}")
        elif tag == 'tbl':
            from docx.table import Table
            tbl = Table(child, d)
            lines.append("<<TABLE>>")
            for row in tbl.rows:
                cells = []
                prev = None
                for c in row.cells:
                    if c._tc is prev:
                        continue
                    prev = c._tc
                    cells.append(c.text.strip().replace('\n', ' / '))
                lines.append(" | ".join(cells))
            lines.append("<<END TABLE>>")
    return "\n".join(lines)


def pdf_text(p):
    import pypdf
    r = pypdf.PdfReader(str(p))
    return "\n\n".join((pg.extract_text() or '') for pg in r.pages)


for f in sorted(SRC.rglob('*')):
    if not f.is_file():
        continue
    rel = f.relative_to(SRC)
    name = re.sub(r'[^A-Za-z0-9._-]+', '_', str(rel)) + '.txt'
    try:
        if f.suffix.lower() == '.docx':
            txt = docx_text(f)
        elif f.suffix.lower() == '.pdf':
            txt = pdf_text(f)
        else:
            continue
    except Exception as e:
        txt = f"ERROR {e}"
    (OUT / name).write_text(txt, encoding='utf-8')
    print(f"{len(txt):>8}  {name}")
