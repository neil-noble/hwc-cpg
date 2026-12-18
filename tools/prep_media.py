"""Compress CPG images (work/media) to private/img/*.jpg|png for inlining in the encrypted page."""
import pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
src, dst = ROOT / 'work' / 'media', ROOT / 'private' / 'img'
dst.mkdir(parents=True, exist_ok=True)
total = 0
for f in sorted(src.iterdir()):
    im = Image.open(f)
    if im.width > 1400:
        im = im.resize((1400, round(im.height * 1400 / im.width)), Image.LANCZOS)
    out = dst / f.name
    if f.suffix.lower() == '.png':
        im.save(out, optimize=True)
    else:
        im.convert('RGB').save(out, quality=82, optimize=True, progressive=True)
    total += out.stat().st_size
    print(f.name, im.size, out.stat().st_size)
print('total', total)
