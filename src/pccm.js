(function () {
'use strict';
const D = window.PC;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SITE = 'NMG Crown Prince Operations – Primary Clinical Care Manual';

const topics = D.topics.slice().sort((a, b) => a.start - b.start);
const topicBy = Object.fromEntries(topics.map(t => [t.id, t]));
const chBy = Object.fromEntries(D.chapters.map(c => [c.id, c]));
const topicOfPage = {}; topics.forEach(t => { for (let n = t.start; n <= t.end; n++) if (!(n in topicOfPage)) topicOfPage[n] = t.id; });
const lab = n => D.pages[n].label;
const range = t => t.end > t.start ? `pp. ${lab(t.start)}–${lab(t.end)}` : `p. ${lab(t.start)}`;
const findTopic = re => topics.find(t => re.test(t.title));
const CHAPTERS = D.chapters.filter(c => /^\d+$/.test(c.num));
const OTHER = D.chapters.filter(c => !/^\d+$/.test(c.num));

/* ---------- encrypted page images ---------- */
const cache = new Map();
async function imgUrl(id) {
  if (cache.has(id)) return cache.get(id);
  const p = (async () => {
    const r = await fetch('p/' + id + '.bin', { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, window.__HWKEY, buf.slice(12));
    return URL.createObjectURL(new Blob([plain], { type: 'image/webp' }));
  })();
  cache.set(id, p);
  p.catch(() => cache.delete(id));
  return p;
}
function loadSheet(el) {
  if (el.dataset.loaded) return Promise.resolve();
  el.dataset.loaded = '1';
  const pg = D.pages[+el.dataset.n], img = el.querySelector('img');
  return imgUrl(pg.img).then(u => {
    img.src = u;
    return img.decode().catch(() => { }).then(() => { img.classList.add('on'); const w = el.querySelector('.wait'); if (w) w.remove(); });
  }).catch(e => { console.warn(e); delete el.dataset.loaded; const w = el.querySelector('.wait'); if (w) w.textContent = 'This page could not load. Check your connection and scroll again.'; });
}
let io;
function watchSheets() {
  if (io) io.disconnect();
  io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { loadSheet(e.target); io.unobserve(e.target); } }), { root: $('.main'), rootMargin: '1400px 0px' });
  document.querySelectorAll('.sheet').forEach(s => io.observe(s));
}

/* ---------- pieces ---------- */
const ICON_SEARCH = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.5" cy="6.5" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5 15 15" stroke="currentColor" stroke-width="1.6"/></svg>';
const BOOK = '<svg class="book" viewBox="0 0 200 200" aria-hidden="true"><path d="M30 40h60a20 20 0 0 1 20 20v110a16 16 0 0 0-16-16H30zM170 40h-60a20 20 0 0 0-20 20v110a16 16 0 0 1 16-16h64z" fill="none" stroke="#fff" stroke-width="5"/><path d="M130 80h20M140 70v20" stroke="#fff" stroke-width="5"/></svg>';
function sheet(n) {
  const p = D.pages[n];
  const hot = p.links.map(l => {
    const [x, y, w, h] = l.b;
    const st = `left:${(x * 100).toFixed(2)}%;top:${(y * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;height:${(h * 100).toFixed(2)}%`;
    if (l.u) return `<a class="hot" style="${st}" href="${esc(l.u)}" target="_blank" rel="noopener" title="${esc(l.u)} (opens a new tab)" aria-label="External link: ${esc(l.u)}"></a>`;
    if (!D.pages[l.p]) return '';
    return `<a class="hot" style="${st}" href="#/p/${l.p}${l.y ? '?y=' + l.y : ''}" title="Go to page ${esc(lab(l.p))}" aria-label="Go to page ${esc(lab(l.p))}"></a>`;
  }).join('');
  return `<div class="sheet" id="pg-${n}" data-n="${n}"><div class="pg" style="aspect-ratio:1/${p.ratio}" data-zoom="${n}">
    <img alt="Page ${esc(p.label)} of the Primary Clinical Care Manual" decoding="async"><div class="wait">Opening page ${esc(p.label)}…</div>${hot}</div>
    <div class="cap"><span>Page ${esc(p.label)}</span><span>PDF page ${n + 1} of ${D.pages.length}</span></div></div>`;
}
function crumbs(t) {
  const c = chBy[t.ch];
  const parts = ['<a href="#/">Home</a>'];
  if (c && !c.leafTopic) parts.push(`<a href="#/ch/${c.id}">${esc((c.num ? c.num + ' ' : '') + c.title)}</a>`);
  if (t.grp && t.grp !== t.title) parts.push(esc(t.grp));
  return `<div class="crumbs">${parts.join(' › ')}</div>`;
}

/* ---------- pages ---------- */
function pageHome() {
  const urgent = [
    [/^Basic life support/, 'BLS', 1], [/^Advanced life support/, 'ALS', 1], [/^Anaphylaxis$/, 'Anaphylaxis', 1], [/^Sepsis/, 'Sepsis', 1],
    [/^Acute coronary/, 'ACS'], [/^Acute asthma/, 'Asthma'], [/^Seizures/, 'Seizures'], [/^Hypoglycaemia/, 'Hypoglycaemia'],
    [/^Traumatic injuries$/, 'Trauma'], [/^Head injuries/, 'Head injury'], [/^Burns$/, 'Burns'], [/^Snake bite/, 'Snake bite'],
    [/^Hyperthermia/, 'Heat illness'], [/^Electrocution/, 'Electric shock'], [/^Acute pain/, 'Acute pain'], [/^Mental health emergency/, 'Mental health emergency']]
    .map(([re, label, red]) => { const t = findTopic(re); return t ? `<a class="${red ? 'red' : ''}" href="#/t/${t.id}">${label}</a>` : ''; }).join('');
  const crit = findTopic(/^Criteria for early notification/), ana = findTopic(/^Anaphylaxis flowchart/);
  return `<div class="hero">${BOOK}
    <span class="kicker">Queensland Health · RFDS (Queensland Section) · 12th edition 2025</span>
    <h1>Primary Clinical Care Manual</h1>
    <p>The complete PCCM, page for page, with every cross-reference clickable. A reference for the Crown Prince site medical centre.</p>
    <div class="big-search">${ICON_SEARCH}<input id="homeq" type="search" placeholder="Search the manual – a condition, medicine or procedure" aria-label="Search the manual"></div>
    <nav class="urgent" aria-label="Emergency topics">${urgent}</nav>
  </div>
  <div class="quick">
    <a href="#/ch/${CHAPTERS.find(c => c.num === '3').id}"><span class="k">${CHAPTERS.find(c => c.num === '3').count}</span><b>Emergency topics</b><span>Resuscitation, trauma, bites, burns</span></a>
    <a href="#/medicines"><span class="k">${D.meds.length}</span><b>Medicines</b><span>Every drug box, by name</span></a>
    ${ana ? `<a href="#/t/${ana.id}"><span class="k">!</span><b>Anaphylaxis flowchart</b><span>Adrenaline doses by age and weight</span></a>` : ''}
    ${crit ? `<a href="#/t/${crit.id}"><span class="k">!</span><b>Trauma notification</b><span>Criteria for interfacility transfer</span></a>` : ''}
  </div>
  <a class="xcard" href="https://www.emergencyservicesaustralia.com.au/hwccpg" target="_top"><span class="xi">CPG</span><span><b>Health Watch Clinics Clinical Practice Guidelines</b><span>The medication guidelines, SASAs and forms that apply at Crown Prince. Use these for every medicine you give.</span></span><span class="go">Open the guidelines ›</span></a>
  <h2>Chapters</h2>
  <div class="chgrid">${CHAPTERS.map(c => `<a href="#/ch/${c.id}"><span class="cn">${c.num}</span><b>${esc(c.title)}</b><span>${c.count} topic${c.count === 1 ? '' : 's'} · from p. ${esc(lab(c.start))}</span></a>`).join('')}</div>
  <div class="grid2">
    <div class="panel"><h2>Using this manual at Crown Prince</h2>
      <p class="rule">The PCCM is a Queensland Health manual. Its medicine authorities (ATSIHP, IHW, RIPRN, RN “may proceed”, extended authority) are Queensland authorities. At Crown Prince, medicines are given only under the <a href="https://www.emergencyservicesaustralia.com.au/hwccpg" target="_top">Health Watch Clinics Clinical Practice Guidelines</a> and the site SASAs.</p>
      <p class="rule">Where the manual says <b>consult MO/NP</b>, contact the Health Watch Clinics on-call doctor.</p>
    </div>
    <div class="panel"><h2>This copy</h2>
      <p class="lic">Downloaded and printed copies are uncontrolled. The controlled copy is online at <a href="https://www.health.qld.gov.au/orrh/clinical-manuals/primary-clinical-care-manual-pccm" target="_blank" rel="noopener">health.qld.gov.au</a>.</p>
      <p style="margin:12px 0 0"><button class="btn primary" data-act="pdf">Download the full PDF (${(D.pdf.size / 1048576).toFixed(1)} MB)</button></p>
      <p style="margin:10px 0 0"><a href="#/about">Copyright, licence and disclaimer</a></p>
    </div>
  </div>`;
}

function pageChapter(id) {
  const c = chBy[id];
  if (!c) return notFound();
  if (c.leafTopic) return pageTopic(c.leafTopic, new URLSearchParams());
  const first = c.groups.flatMap(g => g.topics).map(x => topicBy[x]);
  const last = first[first.length - 1];
  return `<div class="crumbs"><a href="#/">Home</a> › Chapters</div>
  <h1>${c.num ? 'Chapter ' + esc(c.num) + ': ' : ''}${esc(c.title)}</h1>
  <p class="lede">${c.count} topic${c.count === 1 ? '' : 's'}${first.length ? ' · pages ' + esc(lab(first[0].start)) + '–' + esc(lab(last.end)) : ''}</p>
  ${c.groups.map(g => `<div class="toc">${g.title && !(g.topics.length === 1 && topicBy[g.topics[0]].title === g.title) ? `<h2>${esc(g.title)}</h2>` : ''}
    ${g.topics.map(x => topicBy[x]).map(t => `<a href="#/t/${t.id}"><b>${esc(t.title)}</b><span>${range(t)}</span></a>`).join('')}</div>`).join('')}`;
}

function pageTopic(id, q) {
  const t = topicBy[id];
  if (!t) return notFound();
  const i = topics.indexOf(t), prev = topics[i - 1], next = topics[i + 1];
  const ns = []; for (let n = t.start; n <= t.end; n++) ns.push(n);
  const jump = t.id === 'index' && D.indexLetters.length
    ? `<nav class="urgent" style="margin:0 0 14px" aria-label="Index letters">${D.indexLetters.map(l => `<a href="#/p/${l.p}">${esc(l.l)}</a>`).join('')}</nav>` : '';
  return `${crumbs(t)}<div class="thead"><div class="t"><h1>${esc(t.title)}</h1>
    <p class="meta">Primary Clinical Care Manual ${range(t)} · ${ns.length} page${ns.length === 1 ? '' : 's'} · Select a page to enlarge it</p></div>
    <div class="acts toolbar" style="margin:0"><button class="btn" data-act="print">Print</button><button class="btn" data-act="copy">Copy link</button></div></div>
  ${jump}<div class="sheets">${ns.map(sheet).join('')}</div>
  <div class="pager">${prev ? `<a href="#/t/${prev.id}">‹ Previous<b>${esc(prev.title)}</b></a>` : ''}${next ? `<a class="next" href="#/t/${next.id}">Next ›<b>${esc(next.title)}</b></a>` : ''}</div>`;
}

function pageMeds(q) {
  const f = (q.get('q') || '').toLowerCase();
  const rows = D.meds.filter(m => !f || m.name.toLowerCase().includes(f));
  return `<div class="crumbs"><a href="#/">Home</a> › Medicines</div><h1>Medicines in the manual</h1>
  <p class="lede">Every medicine with a dosing box in the PCCM, and the topics where its box appears. The box sets out form, strength, route, dose and duration. These are Queensland authorities: at Crown Prince, follow the HWC CPG and SASAs.</p>
  <div class="toolbar"><input class="filter" id="medq" type="search" placeholder="Filter medicines" value="${esc(q.get('q') || '')}" aria-label="Filter medicines"><span class="count">${rows.length} of ${D.meds.length}</span></div>
  <table class="meds"><thead><tr><th>Medicine</th><th>Schedule</th><th>Dosing box in</th></tr></thead><tbody>
  ${rows.map(m => `<tr><td class="n">${esc(m.name)}</td><td><span class="tags">${m.sch.map(s => `<span class="tag ${s}">${s === 'Unscheduled' ? 'Unscheduled' : s}</span>`).join('')}</span></td>
    <td><div class="uses">${m.uses.map(u => { const t = topicBy[u.t] || topicBy[topicOfPage[u.p]]; return `<a href="#/p/${u.p}">${esc(t ? t.title : 'Page')}<i>p. ${esc(lab(u.p))}</i></a>`; }).join('')}</div></td></tr>`).join('')}
  </tbody></table>${rows.length ? '' : '<div class="empty-state" style="margin-top:12px">No medicine matches. Try part of the name, or search the whole manual above.</div>'}`;
}

function pageAbout() {
  const cp = findTopic(/^Copyright/);
  return `<div class="crumbs"><a href="#/">Home</a> › About</div><h1>About this manual</h1>
  <div class="about">
  <p class="lede">Primary Clinical Care Manual, 12th edition 2025. ISBN 978-1-876560-22-5. © 1998–2025 State of Queensland (Queensland Health) and Royal Flying Doctor Service (Queensland Section).</p>
  <div class="panel"><h2>Licence</h2>
  <p class="lic">The manual is licensed under <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener">Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0)</a>. It is reproduced here unchanged, page for page, for non-commercial clinical reference. Clickable areas and the navigation are added; the pages themselves are not altered.</p>
  <p class="lic">Suggested citation: Queensland Health, Royal Flying Doctor Service (Queensland Section). Primary Clinical Care Manual. 12th ed. Cairns (AU): Office of Rural and Remote Health, Queensland Government; 2025.</p></div>
  <div class="panel" style="margin-top:14px"><h2>Controlled copy</h2>
  <p class="lic">The online version on the Queensland Health website is the controlled copy. Downloaded and hard copies, including this one, are uncontrolled. Check the controlled copy at <a href="https://www.health.qld.gov.au/orrh/clinical-manuals/primary-clinical-care-manual-pccm" target="_blank" rel="noopener">https://www.health.qld.gov.au/orrh/clinical-manuals/primary-clinical-care-manual-pccm</a>.</p></div>
  <div class="panel" style="margin-top:14px"><h2>Disclaimer</h2>
  <p class="lic">The manual is an information source only and does not replace clinical judgement. Read the full disclaimer on the ${cp ? `<a href="#/t/${cp.id}">copyright page</a>` : 'copyright page'}.</p></div>
  <p style="margin-top:16px"><button class="btn primary" data-act="pdf">Download the full PDF (${(D.pdf.size / 1048576).toFixed(1)} MB)</button></p>
  </div>`;
}
function notFound() { return `<div class="empty-state"><h2>That page isn’t in the manual</h2><p><a href="#/">Go to the home page</a> or search above.</p></div>`; }

/* ---------- search (page text + titles + medicines) ---------- */
const norm = s => s.toLowerCase().replace(/[‐-―]/g, '-');
const PTEXT = D.pages.map(p => norm(p.text));
function search(q) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  topics.forEach(t => {
    const T = norm(t.title + ' ' + (t.grp || ''));
    let best = null;
    for (let n = t.start; n <= t.end; n++) {
      if (t.id === 'index' || t.id === 'abbreviations-and-acronyms') continue;
      const B = PTEXT[n];
      let s = 0, ok = true;
      for (const w of terms) { if (T.includes(w)) s += 12; else if (B.includes(w)) s += 1 + Math.min(4, B.split(w).length - 1) * .5; else { ok = false; break; } }
      if (ok && (!best || s > best.s)) best = { s, n };
    }
    if (!best && terms.every(w => T.includes(w))) best = { s: 12 * terms.length, n: t.start };
    if (best) {
      if (norm(t.title).startsWith(terms[0])) best.s += 25;
      out.push({ t, ...best });
    }
  });
  return out.sort((a, b) => b.s - a.s).slice(0, 50);
}
function snippet(n, q) {
  const txt = D.pages[n].text.replace(/\s+/g, ' '), w = norm(q).split(/\s+/)[0], i = norm(txt).indexOf(w);
  if (i < 0) return '';
  const s = txt.slice(Math.max(0, i - 70), i + 110);
  return (i > 70 ? '…' : '') + esc(s).replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), m => `<mark>${m}</mark>`) + '…';
}
function pageSearch(q) {
  const s = q.get('q') || '';
  const r = search(s);
  const meds = D.meds.filter(m => s && norm(m.name).includes(norm(s)));
  return `<div class="crumbs"><a href="#/">Home</a> › Search</div><h1>Results for “${esc(s)}”</h1>
  <p class="lede">${r.length} topic${r.length === 1 ? '' : 's'}${meds.length ? ` and ${meds.length} medicine${meds.length === 1 ? '' : 's'}` : ''}.</p>
  ${meds.length ? `<div class="hits" style="margin-bottom:14px">${meds.map(m => `<a class="hit" href="#/medicines?q=${encodeURIComponent(m.name)}"><span class="k">${m.sch.join(' ')}</span><b>${esc(m.name)}</b> <span class="muted">· Medicine · dosing box in ${m.uses.length} topic${m.uses.length === 1 ? '' : 's'}</span></a>`).join('')}</div>` : ''}
  ${r.length ? `<div class="hits">${r.map(({ t, n }) => `<a class="hit" href="#/p/${n}"><span class="k">p. ${esc(lab(n))}</span><b>${esc(t.title)}</b> <span class="muted">· ${esc(chBy[t.ch] ? (chBy[t.ch].num ? chBy[t.ch].num + ' ' : '') + chBy[t.ch].title : '')}</span><small>${snippet(n, s)}</small></a>`).join('')}</div>`
    : meds.length ? '' : `<div class="empty-state">Nothing matches “${esc(s)}”. Try one word, such as the condition or the medicine name, or browse the <a href="#/t/index">index</a>.</div>`}`;
}

/* ---------- router ---------- */
let scrollTo = null;
function render() {
  const h = location.hash || '#/';
  const [path, qs] = h.slice(1).split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  let html, sect = '#/' + (parts[0] || '');
  switch (parts[0]) {
    case undefined: html = pageHome(); break;
    case 'ch': html = pageChapter(parts[1]); sect = '#/ch/' + parts[1]; break;
    case 't': { const t = topicBy[parts[1]]; html = pageTopic(parts[1], q); sect = t ? (chBy[t.ch] && chBy[t.ch].leafTopic ? '#/t/' + t.id : '#/ch/' + t.ch) : ''; if (q.get('p')) scrollTo = { n: +q.get('p'), y: +(q.get('y') || 0) }; break; }
    case 'p': {
      const n = +parts[1], tid = topicOfPage[n];
      if (!tid) { html = notFound(); break; }
      // already showing that page: just scroll
      if ($('#pg-' + n)) { location.replace('#/t/' + tid + '?p=' + n + (q.get('y') ? '&y=' + q.get('y') : '')); return; }
      location.replace('#/t/' + tid + '?p=' + n + (q.get('y') ? '&y=' + q.get('y') : '')); return;
    }
    case 'medicines': html = pageMeds(q); break;
    case 'about': html = pageAbout(); break;
    case 'search': html = pageSearch(q); sect = ''; break;
    default: html = notFound();
  }
  const sameTopic = parts[0] === 't' && $('#page').dataset.route === 't/' + parts[1];
  if (!sameTopic) {
    $('#page').innerHTML = html;
    $('#page').dataset.route = parts[0] === 't' ? 't/' + parts[1] : '';
    $('.main').scrollTop = 0;
    watchSheets();
  }
  document.querySelectorAll('.nav a').forEach(a => a.getAttribute('href') === sect ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('.nav').classList.remove('open');
  const t = $('#page h1'); document.title = (t && parts[0] ? t.textContent + ' – ' : '') + SITE;
  const hq = $('#homeq'); if (hq) hq.addEventListener('keydown', e => { if (e.key === 'Enter' && hq.value.trim()) location.hash = '#/search?q=' + encodeURIComponent(hq.value.trim()); });
  const mq = $('#medq'); if (mq) { mq.addEventListener('input', () => { const v = mq.value; history.replaceState(null, '', '#/medicines' + (v ? '?q=' + encodeURIComponent(v) : '')); const pos = mq.selectionStart; render(); const m2 = $('#medq'); m2.focus(); m2.setSelectionRange(pos, pos); }); }
  if (scrollTo) { const s = scrollTo; scrollTo = null; jumpTo(s.n, s.y); }
}
function jumpTo(n, y) {
  const el = $('#pg-' + n); if (!el) return;
  const main = $('.main'), pg = el.querySelector('.pg');
  const top = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop + (y ? pg.offsetHeight * y - 24 : -8);
  const prev = main.style.scrollBehavior; main.style.scrollBehavior = 'auto'; main.scrollTop = Math.max(0, top); main.style.scrollBehavior = prev;
  loadSheet(el);
  el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
}

/* ---------- zoom ---------- */
function zoom(n) {
  const p = D.pages[n];
  const z = document.createElement('div'); z.className = 'zoom'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-modal', 'true'); z.setAttribute('aria-label', 'Page ' + p.label + ' enlarged');
  z.innerHTML = `<div class="zbar"><span>Page ${esc(p.label)}</span><button data-z="-" aria-label="Zoom out">−</button><button data-z="+" aria-label="Zoom in">+</button><button data-z="x">Close</button></div><div class="zbody"><img alt="Page ${esc(p.label)}"></div>`;
  document.body.appendChild(z);
  const img = z.querySelector('img'), body = z.querySelector('.zbody');
  let scale = 1;
  const fit = () => { const w = Math.min(body.clientWidth - 20, 1240) * scale; img.style.width = w + 'px'; };
  imgUrl(p.img).then(u => { img.src = u; fit(); });
  fit();
  const close = () => { z.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  z.addEventListener('click', e => {
    const b = e.target.closest('[data-z]');
    if (b) { if (b.dataset.z === 'x') close(); else { scale = Math.max(1, Math.min(3, scale + (b.dataset.z === '+' ? .5 : -.5))); fit(); } return; }
    if (e.target === body) close();
  });
  z.querySelector('[data-z="x"]').focus();
}

/* ---------- print / pdf ---------- */
async function printTopic() {
  const sheets = [...document.querySelectorAll('.sheet')];
  toast('Preparing ' + sheets.length + ' page' + (sheets.length === 1 ? '' : 's') + ' to print…');
  await Promise.all(sheets.map(loadSheet));
  window.print();
}
async function downloadPdf() {
  toast('Opening the manual (' + (D.pdf.size / 1048576).toFixed(1) + ' MB)…');
  try {
    const r = await fetch('f/' + D.pdf.id + '.bin', { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, window.__HWKEY, buf.slice(12));
    const url = URL.createObjectURL(new Blob([plain], { type: 'application/pdf' }));
    const a = document.createElement('a'); a.href = url; a.download = D.pdf.name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 8000);
    toast('Downloaded ' + D.pdf.name);
  } catch (e) { console.warn(e); toast('The manual could not be downloaded. Check your connection and try again.'); }
}
let tt; function toast(m) { let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = m; clearTimeout(tt); tt = setTimeout(() => el.remove(), 3500); }

/* ---------- boot ---------- */
const navOther = [[/^Criteria for early notification/, 'Trauma notification criteria'], [/^Anaphylaxis flowchart/, 'Anaphylaxis flowchart'], [/^Abbreviations/, 'Abbreviations'], [/^Index$/, 'Index A–Z']]
  .map(([re, label]) => { const t = findTopic(re); return t ? `<a href="#/t/${t.id}">${label}</a>` : ''; }).join('');
document.body.innerHTML = `<div class="shell">
  <header class="suite"><button class="waffle" aria-label="Open navigation" id="menu"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">${[0, 7, 14].map(y => [0, 7, 14].map(x => `<rect x="${x}" y="${y}" width="4" height="4" fill="currentColor"/>`).join('')).join('')}</svg></button>
    <a class="brand" href="#/"><b>NMG Crown Prince Operations</b><span>Primary Clinical Care Manual</span></a>
    <form class="search" role="search" id="sf">${ICON_SEARCH}<input id="q" type="search" placeholder="Search the manual" aria-label="Search the manual"></form>
    <a class="xsite" href="https://www.emergencyservicesaustralia.com.au/hwccpg" target="_top" title="Open the Health Watch Clinics Clinical Practice Guidelines"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h4.5A1.5 1.5 0 0 1 8 4.5V14a1.2 1.2 0 0 0-1.2-1.2H2zM14 3H9.5A1.5 1.5 0 0 0 8 4.5V14a1.2 1.2 0 0 1 1.2-1.2H14z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg><span class="l">HWC Clinical Practice Guidelines</span><span class="s">CPG</span></a>
    <button class="lock" id="lock" title="Lock the site on this device">Lock</button></header>
  <div class="scope" role="note">Reference only. Medics are only authorised to administer medications per the Health Watch Clinics Clinical Practice Guidelines and site SASAs; the Queensland medicine authorities in this manual do not apply at Crown Prince. Medics are only authorised to perform procedures for which they have received formal training, and have been assessed and deemed competent. Do not practice outside of the scope of these guidelines or clinical scope for your qualification. Certificate IV medics &amp; registered nurses are <strong>NOT</strong> authorised to insert IV/IO cannulae unless they have the accredited competency to do so.</div>
  <div class="body">
    <nav class="nav" aria-label="Site"><div class="site"><img class="hwlogo" src="${D.images['hw-logo.png']}" alt="Health Watch Clinics"><b>Primary Clinical Care Manual</b><small class="ed">Queensland Health · RFDS · 12th ed. 2025</small></div>
      <a href="#/">Home</a>
      <h6>Chapters</h6>
      ${CHAPTERS.map(c => `<a href="#/ch/${c.id}"><span class="num">${c.num}</span>${esc(c.title)}</a>`).join('')}
      <h6>Quick reference</h6>
      <a href="#/medicines">Medicines<span class="n">${D.meds.length}</span></a>${navOther}
      <h6>About</h6>${OTHER.filter(c => /^(Front matter|Introduction)$/.test(c.title)).map(c => `<a href="#/${c.leafTopic ? 't/' + c.leafTopic : 'ch/' + c.id}">${esc(c.title)}</a>`).join('')}
      <a href="#/about">Copyright and licence</a>
      <h6>Also for site medics</h6><a href="https://www.emergencyservicesaustralia.com.au/hwccpg" target="_top">HWC Clinical Practice Guidelines</a></nav>
    <main class="main" id="main"><div class="page" id="page"></div>
      <div class="page" style="padding-top:0"><p class="disclaimer">Primary Clinical Care Manual 12th edition 2025 © State of Queensland (Queensland Health) and Royal Flying Doctor Service (Queensland Section), licensed CC BY-NC-SA 4.0, reproduced unchanged. Uncontrolled copy built ${esc(D.built)}; the controlled copy is on the Queensland Health website. Does not replace clinical judgement.</p></div></main>
  </div></div>`;

document.addEventListener('click', e => {
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'print') printTopic();
    if (act.dataset.act === 'pdf') downloadPdf();
    if (act.dataset.act === 'copy') { const u = location.href; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('Link copied'), () => toast(u)); }
    return;
  }
  const hot = e.target.closest('a.hot');
  if (hot) {
    const m = hot.getAttribute('href').match(/^#\/p\/(\d+)(?:\?y=([\d.]+))?/);
    if (m && $('#pg-' + m[1])) { e.preventDefault(); history.pushState(null, '', '#/t/' + topicOfPage[+m[1]] + '?p=' + m[1]); jumpTo(+m[1], +(m[2] || 0)); }
    return;
  }
  const z = e.target.closest('[data-zoom]');
  if (z && !e.target.closest('a')) zoom(+z.dataset.zoom);
});
$('#menu').addEventListener('click', () => $('.nav').classList.toggle('open'));
$('#sf').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) location.hash = '#/search?q=' + encodeURIComponent(v); });
$('#lock').addEventListener('click', () => { try { sessionStorage.removeItem('hw-pw'); } catch (_) { } location.reload(); });
window.addEventListener('hashchange', render);
render();
})();
