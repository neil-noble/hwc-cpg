// Builds docs/pccm/: the Primary Clinical Care Manual page, behind the same medic password as the CPG.
//   docs/pccm/index.html   loader with the app (gzip + AES-256-GCM, PBKDF2 310k) inside
//   docs/pccm/p/<id>.bin   each page image (WebP), encrypted
//   docs/pccm/f/<id>.bin   the original PDF, encrypted
// Encryption of page images is deterministic (fixed salt in private/pccm_salt.txt, IV = HMAC(content)),
// so a rebuild only changes files whose content changed - no 70 MB of git churn per build.
// Usage: python tools/pccm_extract.py && node tools/build_pccm.js
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PRIV = path.join(ROOT, 'private'), OUT = path.join(ROOT, 'docs', 'pccm');
const PW = fs.readFileSync(path.join(PRIV, 'password.txt'), 'utf8').trim();
if (PW.length < 8) throw new Error('password too short');
const data = JSON.parse(fs.readFileSync(path.join(PRIV, 'pccm.json'), 'utf8'));

const ITER = 310000;
const saltFile = path.join(PRIV, 'pccm_salt.txt');
if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(16).toString('base64'));
const salt = Buffer.from(fs.readFileSync(saltFile, 'utf8').trim(), 'base64');
const key = crypto.pbkdf2Sync(PW, salt, ITER, 32, 'sha256');
const encDet = buf => {
  const iv = crypto.createHmac('sha256', key).update(buf).digest().subarray(0, 12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]);
};
const idOf = buf => crypto.createHmac('sha256', key).update('id').update(buf).digest('hex').slice(0, 16);

function writeSet(dir, items) {
  fs.mkdirSync(dir, { recursive: true });
  const keep = new Set();
  for (const { buf, set } of items) {
    const id = idOf(buf), f = path.join(dir, id + '.bin');
    keep.add(id + '.bin');
    if (!fs.existsSync(f)) fs.writeFileSync(f, encDet(buf));
    set(id);
  }
  for (const n of fs.readdirSync(dir)) if (!keep.has(n)) fs.unlinkSync(path.join(dir, n));
}

// 1. page images
writeSet(path.join(OUT, 'p'), data.pages.map(p => ({
  buf: fs.readFileSync(path.join(PRIV, 'pccm', 'pages', String(p.n).padStart(3, '0') + '.webp')),
  set: id => { p.img = id; },
})));
// 2. original PDF
const pdfPath = path.join(ROOT, 'source', 'PCCM', data.source);
const pdfBuf = fs.readFileSync(pdfPath);
data.pdf = { name: 'PCCM 12th edition 2025.pdf', size: pdfBuf.length };
writeSet(path.join(OUT, 'f'), [{ buf: pdfBuf, set: id => { data.pdf.id = id; } }]);
delete data.labelToPdf; delete data.source;

// 3. logo (same as the CPG nav)
data.images = { 'hw-logo.png': 'data:image/png;base64,' + fs.readFileSync(path.join(PRIV, 'img', 'hw-logo.png')).toString('base64') };
data.built = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Perth' });

// 4. app page (shared CPG styles + PCCM styles)
const css = fs.readFileSync(path.join(ROOT, 'src', 'app.css'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'src', 'pccm.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'src', 'pccm.js'), 'utf8');
const json = JSON.stringify(data).replace(/</g, '\\u003c');
const inner = `<!DOCTYPE html>
<html lang="en-AU"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>Primary Clinical Care Manual</title>
<style>${css}</style></head><body>
<script>window.PC=${json};</script>
<script>${js}</script>
</body></html>`;
fs.writeFileSync(path.join(PRIV, 'pccm_plain.html'), inner); // local preview only (gitignored)

const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(inner, 'utf8'), { level: 9 })), c.final(), c.getAuthTag()]);
const payload = { v: 1, it: ITER, s: salt.toString('base64'), i: iv.toString('base64'), d: ct.toString('base64') };
let loader = fs.readFileSync(path.join(__dirname, 'loader.html'), 'utf8');
const swap = (a, b) => { if (!loader.includes(a)) throw new Error('loader text not found: ' + a); loader = loader.replace(a, b); };
swap('<title>NMG Crown Prince Operations – Clinical Practice Guidelines</title>', '<title>NMG Crown Prince Operations – Primary Clinical Care Manual</title>');
swap('<h1>Clinical Practice Guidelines</h1>', '<h1>Primary Clinical Care Manual</h1>');
swap('<p>Health Watch Clinics guidelines, SASAs and forms for the Crown Prince site medical centre. For authorised site medics.</p>',
  '<p>Queensland Health and RFDS Primary Clinical Care Manual, 12th edition 2025, for the Crown Prince site medical centre. For authorised site medics.</p>');
swap('Open the guidelines</button>', 'Open the manual</button>');
swap("This browser can't open the guidelines.", "This browser can't open the manual.");
swap('/*PAYLOAD*/null', JSON.stringify(payload));
fs.writeFileSync(path.join(OUT, 'index.html'), loader);
fs.writeFileSync(path.join(ROOT, 'docs', '.nojekyll'), '');
console.log('plain', inner.length, 'bytes; loader', loader.length, 'bytes;', data.pages.length, 'pages;', data.topics.length, 'topics');
