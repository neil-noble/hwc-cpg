// Builds docs/: password loader (index.html) with the whole app gzip + AES-256-GCM encrypted inside,
// and every downloadable file encrypted separately as docs/f/<id>.bin (same key, own IV).
// Nothing readable is published: source/, work/ and private/ are gitignored.
// Usage: python tools/parse_cpg.py && python tools/prep_media.py && node tools/build.js
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PRIV = path.join(ROOT, 'private'), DOCS = path.join(ROOT, 'docs');
const PW = fs.readFileSync(path.join(PRIV, 'password.txt'), 'utf8').trim();
if (PW.length < 8) throw new Error('password too short');
const data = JSON.parse(fs.readFileSync(path.join(PRIV, 'cpg.json'), 'utf8'));

const ITER = 310000, salt = crypto.randomBytes(16);
const key = crypto.pbkdf2Sync(PW, salt, ITER, 32, 'sha256');
const enc = buf => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); return { iv, ct: Buffer.concat([c.update(buf), c.final(), c.getAuthTag()]) }; };

// 1. files -> docs/f/<id>.bin  (id = content hash, so names reveal nothing)
fs.rmSync(path.join(DOCS, 'f'), { recursive: true, force: true });
fs.mkdirSync(path.join(DOCS, 'f'), { recursive: true });
for (const f of data.files) {
  const buf = fs.readFileSync(f.path);
  f.id = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const { iv, ct } = enc(buf);
  fs.writeFileSync(path.join(DOCS, 'f', f.id + '.bin'), Buffer.concat([iv, ct]));
  delete f.path;
}

// 2. images -> data URIs
data.images = {};
for (const n of fs.readdirSync(path.join(PRIV, 'img'))) {
  const mime = n.endsWith('.png') ? 'image/png' : 'image/jpeg';
  data.images[n] = `data:${mime};base64,` + fs.readFileSync(path.join(PRIV, 'img', n)).toString('base64');
}
data.built = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Australia/Perth' });

// 3. app page
const css = fs.readFileSync(path.join(ROOT, 'src', 'app.css'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'src', 'app.js'), 'utf8');
const json = JSON.stringify(data).replace(/</g, '\\u003c');
const inner = `<!DOCTYPE html>
<html lang="en-AU"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>Crown Prince Clinical Practice Guidelines</title>
<style>${css}</style></head><body>
<script>window.HW=${json};</script>
<script>${js}</script>
</body></html>`;
fs.writeFileSync(path.join(PRIV, 'plain.html'), inner); // local preview only (gitignored)

const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(inner, 'utf8'), { level: 9 })), c.final(), c.getAuthTag()]);
const payload = { v: 1, it: ITER, s: salt.toString('base64'), i: iv.toString('base64'), d: ct.toString('base64') };
const loader = fs.readFileSync(path.join(__dirname, 'loader.html'), 'utf8').replace('/*PAYLOAD*/null', JSON.stringify(payload));
fs.writeFileSync(path.join(DOCS, 'index.html'), loader);
fs.writeFileSync(path.join(DOCS, '.nojekyll'), '');
console.log('plain', inner.length, 'bytes; encrypted page', loader.length, 'bytes;', data.files.length, 'files');
