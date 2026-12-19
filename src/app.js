(function () {
'use strict';
const D = window.HW;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const medBy = Object.fromEntries(D.meds.map(m => [m.code, m]));
const cgBy = Object.fromEntries(D.guides.map(g => [g.code, g]));
const sasaBy = {}; D.sasas.forEach((s, i) => { s.i = i; (sasaBy[s.med] = sasaBy[s.med] || []).push(s); });
const sortedMeds = D.meds.slice().sort((a, b) => a.name.localeCompare(b.name));

const CATS = [
  ['C0', 'General'], ['C1', 'Cardiovascular'], ['C2', 'Neurological'], ['C3', 'Medical'], ['C4', 'Respiratory'],
  ['C5', 'Trauma'], ['C6', 'Obstetrics'], ['C7', 'Environment'], ['C8', 'Resuscitation'], ['C9', 'Toxicology'], ['R0', 'References']];
const catOf = code => (CATS.find(c => code.startsWith(c[0])) || ['', 'Other'])[1];
const DOSE_KEYS = /^(Initial Dose|Initial|Repeat Dose|Repeat dose|Repeat|Maximum Dose|Maximum dose|Max Dose|Toxic Dose|Consult)\s*:\s*(.+)$/i;

/* ---------- authority rules (quoted from the CPG, Section 2 - Medications) ---------- */
const RULE_S8 = 'No SASA exists for Schedule 8 drugs. These are strictly only to be administered following a doctor’s order.';
const RULE_ALL = 'None of these drugs may be administered without the prior order of the on-call Health Watch Clinics doctor, unless a pre-arranged SASA exists for a particular drug, specific to the site.';

/* ---------- cross-reference linking: only when the code AND the name match ---------- */
function firstWord(s) { return (s.match(/[A-Za-z]{4,}/) || [''])[0].toLowerCase(); }
function linkify(html) {
  return html.replace(/\b([MCR]\d{3})\b/g, (code, _c, off, str) => {
    const m = medBy[code], g = cgBy[code];
    const t = m ? m.name : g ? g.title : null;
    if (!t) return code;
    // look at the words after the code (up to the next code) without consuming them
    const after = str.slice(off + code.length, off + code.length + 45).split(/\b[MCR]\d{3}\b/)[0];
    const sep = /^\s*[-–]\s*\S/.test(after);
    const w = firstWord(t);
    if (sep && w && !after.toLowerCase().includes(w)) return code; // code and name disagree in the source: leave as text
    return `<a class="xref" href="${m ? '#/med/' + code : '#/cg/' + code}">${code}</a>`;
  });
}
const txt = s => linkify(esc(s));

/* ---------- generic block renderer (guidelines, admin) ---------- */
function isLayout(tbl) {
  return tbl.rows.some(r => r.some(c => c.length >= 3 || c.some(b => b.t !== 'p')));
}
function blocks(bs) {
  let h = '', list = null;
  const close = () => { if (list !== null) { h += '</ul>'.repeat(list + 1); list = null; } };
  for (const b of bs) {
    if (b.t === 'p' && b.lvl !== undefined) {
      if (list === null) { h += '<ul>'; list = 0; }
      while (list < b.lvl) { h += '<ul>'; list++; }
      while (list > b.lvl) { h += '</ul>'; list--; }
      h += `<li${b.fixed ? ' class="fixed"' : ''}>${b.b ? '<strong>' + txt(b.text) + '</strong>' : txt(b.text)}${b.fixed ? '<sup class="fixmark" title="Corrected from the source CPG – see note at the end of this page">*</sup>' : ''}</li>`;
      continue;
    }
    close();
    if (b.t === 'p') {
      if (b.h) h += `<h3>${txt(b.text)}</h3>`;
      else if (b.b && b.text.length < 110) h += `<h4>${txt(b.text)}</h4>`;
      else h += `<p>${b.b ? '<strong>' + txt(b.text) + '</strong>' : txt(b.text)}</p>`;
    } else if (b.t === 'img') {
      h += `<figure><img src="${D.images[b.src] || ''}" alt="Chart from the Health Watch Clinics CPG" loading="lazy"></figure>`;
    } else if (b.t === 'warn') {
      h += '<span class="warnico" title="Caution" aria-label="Caution">!</span>';
    } else if (b.t === 'table') {
      if (isLayout(b)) {
        const cells = [];
        b.rows.forEach(r => r.forEach(c => { if (c.length) cells.push(c); }));
        h += '<div class="cols">' + cells.map(c => '<div>' + blocks(c) + '</div>').join('') + '</div>';
      } else {
        const rows = b.rows.filter(r => r.some(c => c.length));
        h += '<table class="data">' + rows.map(r => '<tr>' + r.map(c => `<td>${c.map(x => x.t === 'p' ? txt(x.text) : '').join('<br>')}</td>`).join('') + '</tr>').join('') + '</table>';
      }
    }
  }
  close();
  return h;
}

/* ---------- medication helpers ---------- */
function onlyConsult(m) {
  const t = m.dosage.filter(b => b.t === 'p').map(b => b.text);
  return t.length > 0 && t.every(x => /^(Dosage and Admin|Dosage and Author|Consult$|Consult with HWC required)/i.test(x));
}
function scheduleTags(m) {
  const s = m.schedule.length ? m.schedule : [];
  return s.map(x => `<span class="tag ${x}" title="${x === 'US' ? 'Unscheduled' : 'Schedule ' + x.slice(1)}">${x === 'US' ? 'Unscheduled' : x}</span>`).join('')
    + (m.sasa.length ? '<span class="tag sasa" title="A SASA exists on site">SASA</span>' : '')
    + (onlyConsult(m) ? '<span class="tag consult" title="Dosage: consult with HWC required">Consult HWC</span>' : '');
}
function authority(m) {
  if (m.schedule.includes('S8'))
    return `<div class="band S8"><span class="ico">S8</span><div><b>Doctor’s order before every dose</b>${esc(RULE_S8)}</div></div>`;
  if (m.sasa.length) {
    const s = sasaBy[m.code][0];
    return `<div class="band sasa"><span class="ico">✓</span><div><b>SASA on site · ${esc(s.fields['Ref No'] || '')}</b>SASA dose: ${esc((s.fields['Authorised Medicine'] || '').replace(/[.\s]+$/, ''))}. Only for: ${esc((s.fields['Approved Circumstances'] || '').replace(/[.\s]+$/, ''))}. Follow the SASA’s special instructions below. Any other use needs a doctor’s order.</div></div>`;
  }
  return `<div class="band S4"><span class="ico">Rx</span><div><b>Doctor’s order required</b>${esc(RULE_ALL)}</div></div>`;
}
function doseBody(m) {
  if (!m.dosage.length) return `<div class="consult">No dosage is listed in the CPG for this medication. Consult with HWC before use.<a href="#/contacts">On-call numbers</a></div>`;
  let h = '', dl = false, list = false;
  const endDl = () => { if (dl) { h += '</dl>'; dl = false; } };
  const endList = () => { if (list) { h += '</ul>'; list = false; } };
  let first = true;
  for (const b of m.dosage) {
    if (b.t === 'table') {
      endDl(); endList();
      h += '<table>' + b.rows.map(r => {
        const hdr = r.every(c => c.every(x => x.b));
        return `<tr class="${hdr ? 'hdr' : ''}">` + r.map(c => `<td>${c.map(x => esc(x.text)).join('<br>')}</td>`).join('') + '</tr>';
      }).join('') + '</table>';
      continue;
    }
    if (b.t !== 'p') continue;
    const t = b.text;
    if (/^Dosage and (Authori[sz]ation|Administration)|^Dosage$/i.test(t)) {
      const extra = t.replace(/^Dosage( and (Authori[sz]ation|Administration))?\s*[-–]?\s*/i, '');
      if (extra) h += `<div class="note"><strong>${esc(extra.replace(/^[-–]\s*/, ''))}</strong></div>`;
      continue;
    }
    if (/^Consult with HWC required$/i.test(t)) { endDl(); endList(); h += '<div class="consult">Consult with HWC required<a href="#/contacts">On-call numbers</a></div>'; continue; }
    const kv = t.match(DOSE_KEYS);
    if (kv) {
      endList();
      if (!dl) { h += '<dl>'; dl = true; }
      const k = kv[1].replace(/ dose$/i, '').replace(/^Max$/i, 'Maximum');
      h += `<dt>${esc(k.charAt(0).toUpperCase() + k.slice(1).toLowerCase())}</dt><dd class="${/max|toxic/i.test(k) ? 'max' : ''}">${txt(kv[2])}</dd>`;
      continue;
    }
    if (b.lvl !== undefined) { endDl(); if (!list) { h += '<ul>'; list = true; } h += `<li>${txt(t)}</li>`; continue; }
    endDl(); endList();
    if (b.b && t.length < 140) {
      // bold short lines are the indication / route / preparation sub-headings
      const isRoute = /^(IM|IV|IN|IO|PO|Intranasal|Intravenous|Tablet|Metered Dose Spray|Nebulized|Inhalation|Adult|Children)/.test(t) && t.length < 40;
      h += isRoute ? `<h5>${txt(t)}</h5>` : `<h4>${txt(t)}</h4>`;
    } else if (!b.b && t.length < 40 && /^(IM|IV|IN|IO|PO|Adult|Children|Nebulized|Inhalation)/.test(t)) {
      h += `<h5>${txt(t)}</h5>`;
    } else h += `<p>${txt(t)}</p>`;
    first = false;
  }
  endDl(); endList();
  return h;
}
function monoSection(label, items, cls = '') {
  const v = (items || []).filter(Boolean);
  const body = v.length ? `<ul class="${v.length < 4 || v.some(x => x.length > 70) ? 'one' : ''}">${v.map(x => `<li>${txt(x)}</li>`).join('')}</ul>` : '<p class="empty">Not stated in the CPG.</p>';
  return `<section class="${cls}"><h3>${esc(label)}</h3>${body}</section>`;
}
function sasaCard(s, withLink = true) {
  const f = s.fields;
  const row = (k, v) => v ? `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>` : '';
  return `<div class="sasacard"><h3>${esc(f['SASA Details'] || s.key)}</h3><dl>
    ${row('Reference', f['Ref No'])}${row('Authorised medicine', f['Authorised Medicine'])}${row('Approved for', f['Approved Circumstances'])}
    ${row('Medical condition', f['Medical Condition'])}${row('Patient exclusion', f['Patient exclusion'])}${row('Special instructions', f['Special Instructions'])}
    ${row('Issued', f.issued)}${row('Expires', f.expires)}${row('Clinical guideline', f['Clinical guidelines'])}</dl>
    <button class="btn" data-file="${esc(fileIdFor(s.file))}">Download signed SASA (PDF)</button>
    ${withLink ? ` <a class="btn" href="#/med/${s.med}">Open ${esc(medBy[s.med].name)}</a>` : ''}</div>`;
}
function fileIdFor(name) { const f = D.files.find(x => x.name === name); return f ? f.id : ''; }

/* ---------- pages ---------- */
const ICON_SEARCH = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.5" cy="6.5" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5 15 15" stroke="currentColor" stroke-width="1.6"/></svg>';
const AMPOULE = '<svg class="ampoule" viewBox="0 0 100 200" aria-hidden="true"><path d="M40 10h20v30l10 18v120a12 12 0 0 1-12 12H42a12 12 0 0 1-12-12V58l10-18z" fill="none" stroke="#fff" stroke-width="4"/><path d="M30 120h40M30 140h40" stroke="#fff" stroke-width="4"/></svg>';

function oncallList() {
  const a = D.admin.find(x => /AUTHORITY TO ADMINISTER/i.test(x.title));
  const lines = [];
  if (a) {
    const walk = bs => bs.forEach(b => {
      if (b.t === 'p') { const m = b.text.match(/^(.*?)\s*(0\d[\d ]{7,})\s*(\(.*\))?$/); if (m) lines.push([m[1], m[2].trim(), m[3] || '']); }
      else if (b.t === 'table') b.rows.forEach(r => r.forEach(walk));
    });
    walk(a.blocks);
  }
  return lines;
}
function telHref(n) { return 'tel:' + n.replace(/[^\d]/g, ''); }

function pageHome() {
  const letters = [...new Set(sortedMeds.map(m => m.name[0].toUpperCase()))];
  const oc = oncallList().slice(0, 3);
  const nS8 = D.meds.filter(m => m.schedule.includes('S8')).length;
  return `<div class="hero">${AMPOULE}
    <h1>Clinical Practice Guidelines</h1>
    <p>Health Watch Clinics medication guidelines, SASAs and forms for the Crown Prince site medical centre. Poison Permit #28657.</p>
    <div class="big-search">${ICON_SEARCH}<input id="homeq" type="search" placeholder="Search a medication, condition or form" aria-label="Search the guidelines"></div>
    <nav class="az" aria-label="Medications A to Z">${letters.map(l => `<a href="#/medications?l=${l}">${l}</a>`).join('')}</nav>
  </div>
  <div class="quick">
    <a href="#/medications"><span class="k">${D.meds.length}</span><b>Medications</b><span>One guideline per medication</span></a>
    <a href="#/sasa"><span class="k">${D.sasas.length}</span><b>SASAs on site</b><span>Standing orders, 2026–27</span></a>
    <a href="#/guidelines"><span class="k">${D.guides.length}</span><b>Clinical guidelines</b><span>Conditions and procedures</span></a>
    <a href="#/documents"><span class="k">${D.files.filter(f => f.group === 'Forms and templates').length}</span><b>Forms and templates</b><span>Notification, stocktake, orders</span></a>
  </div>
  <a class="xcard" href="https://www.emergencyservicesaustralia.com.au/rfdspccm" target="_top"><span class="xi">PCCM</span><span><b>Primary Clinical Care Manual</b><span>Queensland Health and RFDS, 12th edition 2025. Every condition and procedure, page for page, searchable.</span></span><span class="go">Open the manual ›</span></a>
  <div class="grid2">
    <div class="panel"><h2>Before you give a medication</h2>
      <p class="rule"><b>S8:</b> ${esc(RULE_S8)}</p>
      <p class="rule"><b>All listed medications:</b> ${esc(RULE_ALL)}</p>
      <p class="rule"><b>S2 and S3:</b> Medics have discretion to administer S2 and S3 medications following a clinical assessment, including a recorded patient encounter form.</p>
      <p class="muted" style="font-size:13px;margin:8px 0 0">Quoted from the CPG, Section 2. ${nS8} medications in this guide are S8.</p>
    </div>
    <div class="panel"><h2>HWC 24-hour clinical consultation</h2>
      <ul class="oncall">${oc.map(l => `<li><span>${esc(l[0])} <span class="muted">${esc(l[2])}</span></span><a href="${telHref(l[1])}">${esc(l[1])}</a></li>`).join('')}</ul>
      <p style="margin:10px 0 0"><a href="#/contacts">All contacts and handover rules</a></p>
    </div>
  </div>`;
}

function pageMeds(q) {
  const f = q.get('f') || 'all', l = q.get('l') || '';
  const filters = [['all', 'All'], ['sasa', 'SASA on site'], ['S8', 'S8'], ['S4', 'S4'], ['S3', 'S2 / S3'], ['US', 'Unscheduled'], ['consult', 'Consult HWC']];
  const pass = m => (f === 'all' || (f === 'sasa' && m.sasa.length) || (f === 'consult' && onlyConsult(m)) || (f === 'S3' && (m.schedule.includes('S3') || m.schedule.includes('S2'))) || m.schedule.includes(f))
    && (!l || m.name.toUpperCase().startsWith(l));
  const rows = sortedMeds.filter(pass);
  return `<div class="crumbs"><a href="#/">Home</a> › Medications</div>
  <h1>Medications</h1><p class="lede">Each medication has its own guideline page: indications, contraindications, dosage and who must authorise it.</p>
  <div class="toolbar" role="group" aria-label="Filter medications">${filters.map(([k, v]) => `<button class="chip" aria-pressed="${f === k}" data-go="#/medications?f=${k}">${v}</button>`).join('')}
  ${l ? `<button class="chip" aria-pressed="true" data-go="#/medications?f=${f}">Starts with ${esc(l)} ✕</button>` : ''}
  <span class="count">${rows.length} of ${D.meds.length}</span></div>
  ${rows.length ? `<table class="lib"><thead><tr><th>Code</th><th>Medication</th><th>Schedule</th><th class="hide-s">Route</th><th class="hide-s">Form</th></tr></thead><tbody>
  ${rows.map(m => `<tr data-go="#/med/${m.code}"><td class="code">${m.code}</td><td class="name"><a href="#/med/${m.code}">${esc(m.name)}</a>${m.alias ? `<small>${esc(m.alias)}</small>` : ''}</td>
    <td><div class="tags">${scheduleTags(m)}</div></td><td class="muted hide-s">${esc((m.mono.Route || []).join(', '))}</td><td class="muted hide-s">${esc((m.mono.Form || [])[0] || '')}${(m.mono.Form || []).length > 1 ? ` +${m.mono.Form.length - 1}` : ''}</td></tr>`).join('')}
  </tbody></table>` : '<div class="empty-state">No medication matches this filter. Choose All to see every medication.</div>'}`;
}

function pageMed(code) {
  const m = medBy[code];
  if (!m) return notFound();
  const mo = m.mono;
  const sas = sasaBy[code] || [];
  const rel = m.guidelines.map(c => cgBy[c]).filter(Boolean);
  const routes = (mo.Route || []);
  return `<div class="crumbs"><a href="#/">Home</a> › <a href="#/medications">Medications</a> › ${esc(m.name)}</div>
  <div class="medhead"><div class="mcode">${m.code}</div>
    <div><h1>${esc(m.name)}</h1>${m.alias ? `<div class="alias">Also known as ${esc(m.alias)}</div>` : ''}<div class="tags" style="margin-top:6px">${scheduleTags(m)}</div></div>
    <div class="acts"><button class="btn" data-act="print">Print</button><button class="btn" data-act="copy">Copy link</button></div></div>
  <div class="medgrid">
    <div>
      <div class="mono">
        ${mo.Pharmacology && mo.Pharmacology.length ? `<section><h3>Pharmacology</h3>${mo.Pharmacology.map(x => `<p style="margin:2px 0">${txt(x)}</p>`).join('')}</section>` : ''}
        ${monoSection('Indications', mo.Indications)}
        ${monoSection('Contraindications', mo.Contraindications, 'contra')}
        ${monoSection('Precautions', mo.Precautions)}
        ${monoSection('Side effects', mo['Side Effects'])}
        ${mo.Notes && mo.Notes.length ? monoSection('Notes', mo.Notes) : ''}
      </div>
      ${sas.length ? '<h2>Structured Administration and Supply Arrangement</h2>' + sas.map(s => sasaCard(s, false)).join('') : ''}
      <p class="src">Source: Health Watch Clinics Clinical Practice Guidelines 2026 (New Murchison Gold), Section 2, ${m.code}. Reference copy only. If anything here differs from the signed CPG or SASA, the signed document applies. If in doubt, phone the on-call doctor.</p>
    </div>
    <aside class="side">
      <div class="dose">${authority(m)}
        <div class="hd"><h2>Dosage and authorisation</h2></div>
        <div class="bd">${doseBody(m)}</div></div>
      <div class="facts"><h3>Form</h3><ul>${(mo.Form || ['Not stated']).map(x => `<li>${esc(x)}</li>`).join('')}</ul>
        <h3>Route</h3><div class="routes">${routes.length ? routes.map(r => `<span>${esc(r)}</span>`).join('') : '<span>Not stated</span>'}</div></div>
      ${rel.length ? `<div class="facts"><h3>Used in these clinical guidelines</h3><div class="related">${rel.map(g => `<a href="#/cg/${g.code}"><b>${g.code}</b>${esc(g.title)}</a>`).join('')}</div></div>` : ''}
    </aside>
  </div>`;
}

function pageGuides() {
  const groups = {};
  D.guides.forEach(g => (groups[catOf(g.code)] = groups[catOf(g.code)] || []).push(g));
  return `<div class="crumbs"><a href="#/">Home</a> › Clinical guidelines</div>
  <h1>Clinical guidelines</h1><p class="lede">Assessment and treatment guidelines from CPG Sections 3 and 4. Medication codes in each guideline link to that medication’s page.</p>
  <div class="catlist">${CATS.map(([, name]) => groups[name] ? `<div class="cat"><h2>${name}</h2>${groups[name].map(g => `<a href="#/cg/${g.code}"><b>${g.code}</b>${esc(g.title)}</a>`).join('')}</div>` : '').join('')}</div>`;
}

function pageGuide(code) {
  const g = cgBy[code];
  if (!g) return notFound();
  const i = D.guides.indexOf(g), prev = D.guides[i - 1], next = D.guides[i + 1];
  return `<div class="crumbs"><a href="#/">Home</a> › <a href="#/guidelines">Clinical guidelines</a> › ${esc(catOf(code))}</div>
  <div class="medhead"><div class="mcode">${g.code}</div><div><h1>${esc(g.title)}</h1>
  ${g.meds.length ? `<div class="tags" style="margin-top:6px">${g.meds.map(c => `<a class="tag S4" style="text-decoration:none" href="#/med/${c}">${c} ${esc(medBy[c].name)}</a>`).join('')}</div>` : ''}</div>
  <div class="acts"><button class="btn" data-act="print">Print</button></div></div>
  <article class="doc">${blocks(g.blocks)}
  ${(g.corrections || []).map(c => `<p class="fixnote">* Corrected reference: the source CPG reads “${esc(c.old)}”, but ${esc(c.old.split(' ')[0])} is ${esc((medBy[c.old.split(' ')[0]] || {}).name || 'a different item')} in the CPG. Shown here as “${txt(c.new)}” (approved by ${esc(c.who.replace(/ \d{4}-\d\d-\d\d$/, ''))}, ${esc(c.who.match(/\d{4}-\d\d-\d\d/)[0])}). The source CPG still needs correcting by Health Watch Clinics.</p>`).join('')}</article>
  <div class="toolbar no-print" style="margin-top:16px">${prev ? `<a class="btn" href="#/cg/${prev.code}">‹ ${prev.code} ${esc(prev.title)}</a>` : ''}<span style="flex:1"></span>${next ? `<a class="btn" href="#/cg/${next.code}">${next.code} ${esc(next.title)} ›</a>` : ''}</div>
  <p class="src">Source: Health Watch Clinics Clinical Practice Guidelines 2026, ${g.code}. Codes shown as plain text are references the CPG itself has not updated; search for the condition by name.</p>`;
}

function pageSasa() {
  const rows = D.sasas.slice().sort((a, b) => (+((a.fields['Ref No'] || '').match(/\d+$/) || [0])[0]) - (+((b.fields['Ref No'] || '').match(/\d+$/) || [0])[0]));
  return `<div class="crumbs"><a href="#/">Home</a> › SASAs</div>
  <h1>Structured Administration and Supply Arrangements</h1>
  <p class="lede">Standing orders issued by Dr Kent Morison for this site. A SASA lets a medic give the medicine in the approved circumstances only. There are no SASAs for S8 medications.</p>
  <table class="lib"><thead><tr><th>Ref</th><th>SASA</th><th>Approved for</th><th class="hide-s">Issued</th><th>Expires</th><th></th></tr></thead><tbody>
  ${rows.map(s => `<tr data-go="#/med/${s.med}"><td class="code">${esc((s.fields['Ref No'] || '').replace(/^SASA:HWC:\s*/, 'HWC '))}</td><td class="name"><a href="#/med/${s.med}">${esc(s.fields['SASA Details'] || s.key)}</a><small>${esc(medBy[s.med].code + ' ' + medBy[s.med].name)}</small></td>
  <td>${esc(s.fields['Approved Circumstances'] || '')}</td><td class="muted hide-s">${esc(s.fields.issued || '')}</td><td><b>${esc(s.fields.expires || '')}</b></td>
  <td><button class="btn" data-file="${esc(fileIdFor(s.file))}" title="Download signed PDF">PDF</button></td></tr>`).join('')}
  </tbody></table>`;
}

function pageDocs() {
  const groups = [...new Set(D.files.map(f => f.group))];
  return `<div class="crumbs"><a href="#/">Home</a> › Documents</div>
  <h1>Documents</h1><p class="lede">Original Health Watch Clinics documents and blank site forms. Select a row to download the file.</p>
  ${groups.map(g => `<h2>${esc(g)}</h2><table class="lib"><thead><tr><th class="ficon"></th><th>Name</th><th class="hide-s">What it is for</th><th class="hide-s">Size</th></tr></thead><tbody>
  ${D.files.filter(f => f.group === g).map(f => `<tr data-file="${f.id}"><td class="ficon"><i class="${f.ext}">${f.ext.toUpperCase()}</i></td><td class="name"><a href="#" data-file="${f.id}">${esc(f.title)}</a><small>${esc(f.name)}</small></td><td class="muted hide-s">${esc(f.desc || '')}</td><td class="muted hide-s">${(f.size / 1024).toFixed(0)} KB</td></tr>`).join('')}
  </tbody></table>`).join('')}`;
}

function pageGovern() {
  const keep = D.admin.filter(a => !/^(GLOSSARY|MEDICATIONS)/i.test(a.title));
  return `<div class="crumbs"><a href="#/">Home</a> › Authority and procedures</div>
  <h1>Authority and procedures</h1><p class="lede">How medics are authorised, how medicines are stored and given, and who is responsible for the patient.</p>
  <article class="doc"><h3>Standard Operating Procedures for Remote Mine Site Medical Treatment Permit</h3>${blocks(D.sop)}</article>
  ${keep.map(a => `<h2>${esc(a.title.charAt(0) + a.title.slice(1).toLowerCase())}</h2><article class="doc">${blocks(a.blocks)}</article>`).join('')}`;
}
function pageContacts() {
  const a = D.admin.find(x => /AUTHORITY TO ADMINISTER/i.test(x.title));
  return `<div class="crumbs"><a href="#/">Home</a> › Contacts</div>
  <h1>Contacts and consultations</h1><p class="lede">Phone the on-call doctor before any S8 medication, before any medication without a SASA, and whenever you are unsure.</p>
  <div class="panel" style="max-width:640px"><h2>HWC 24-hour clinical consultation</h2><ul class="oncall">${oncallList().map(l => `<li><span>${esc(l[0])} <span class="muted">${esc(l[2])}</span></span><a href="${telHref(l[1])}">${esc(l[1])}</a></li>`).join('')}</ul></div>
  ${a ? `<h2>Consultation and handover</h2><article class="doc">${blocks(a.blocks)}</article>` : ''}`;
}
function pageGloss() {
  return `<div class="crumbs"><a href="#/">Home</a> › Glossary</div><h1>Glossary of terms</h1><p class="lede">Abbreviations used throughout the guidelines.</p>
  <dl class="gloss">${D.glossary.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}
function notFound() { return `<div class="empty-state"><h2>That page isn’t in the guidelines</h2><p>It may have been renamed. <a href="#/">Go to the home page</a> or search above.</p></div>`; }

/* ---------- search ---------- */
function flat(bs) { const o = []; (function w(b) { b.forEach(x => { if (x.t === 'p') o.push(x.text); else if (x.t === 'table') x.rows.forEach(r => r.forEach(w)); }); })(bs); return o.join(' '); }
const INDEX = [
  ...D.meds.map(m => ({ k: m.code, t: m.name + (m.alias ? ' (' + m.alias + ')' : ''), href: '#/med/' + m.code, kind: 'Medication', w: 3, body: Object.values(m.mono).flat().join(' ') + ' ' + flat(m.dosage) })),
  ...D.guides.map(g => ({ k: g.code, t: g.title, href: '#/cg/' + g.code, kind: 'Clinical guideline', w: 2, body: flat(g.blocks) })),
  ...D.sasas.map(s => ({ k: 'SASA', t: s.fields['SASA Details'] || s.key, href: '#/med/' + s.med, kind: 'SASA', w: 2, body: Object.values(s.fields).join(' ') })),
  ...D.files.map(f => ({ k: f.ext.toUpperCase(), t: f.title, href: '#/documents', kind: 'Document', w: 1, body: f.desc || '' })),
];
function search(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return INDEX.map(it => {
    const T = (it.k + ' ' + it.t).toLowerCase(), B = it.body.toLowerCase();
    let s = 0;
    for (const t of terms) { if (T.includes(t)) s += 10 * it.w; else if (B.includes(t)) s += it.w; else return null; }
    if (T.startsWith(terms[0]) || it.t.toLowerCase().startsWith(terms[0])) s += 20;
    return { it, s };
  }).filter(Boolean).sort((a, b) => b.s - a.s).slice(0, 40);
}
function snippet(body, q) {
  const t = q.toLowerCase().split(/\s+/)[0], i = body.toLowerCase().indexOf(t);
  if (i < 0) return '';
  const s = body.slice(Math.max(0, i - 60), i + 90);
  return (i > 60 ? '…' : '') + esc(s).replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), m => `<mark>${m}</mark>`) + '…';
}
function pageSearch(q) {
  const s = q.get('q') || '';
  const r = search(s);
  return `<div class="crumbs"><a href="#/">Home</a> › Search</div><h1>Results for “${esc(s)}”</h1>
  <p class="lede">${r.length} result${r.length === 1 ? '' : 's'} across medications, guidelines, SASAs and documents.</p>
  ${r.length ? `<div class="hits">${r.map(({ it }) => `<a class="hit" href="${it.href}"><span class="k">${esc(it.k)}</span><b>${esc(it.t)}</b> <span class="muted">· ${it.kind}</span><small>${snippet(it.body, s)}</small></a>`).join('')}</div>`
    : `<div class="empty-state">Nothing matches “${esc(s)}”. Try a single word, such as the medication name or the condition.</div>`}`;
}

/* ---------- router ---------- */
const NAV = [
  ['#/', 'Home'], ['#/medications', 'Medications', D.meds.length], ['#/sasa', 'SASAs', D.sasas.length], ['#/guidelines', 'Clinical guidelines', D.guides.length],
  ['#/documents', 'Documents', D.files.length], ['#/authority', 'Authority and procedures'], ['#/contacts', 'Contacts'], ['#/glossary', 'Glossary']];
function render() {
  const h = location.hash || '#/';
  const [path, qs] = h.slice(1).split('?');
  const q = new URLSearchParams(qs || '');
  const parts = path.split('/').filter(Boolean);
  let html, sect = '#/' + (parts[0] || '');
  switch (parts[0]) {
    case undefined: html = pageHome(); break;
    case 'medications': html = pageMeds(q); break;
    case 'med': html = pageMed(parts[1]); sect = '#/medications'; break;
    case 'guidelines': html = pageGuides(); break;
    case 'cg': html = pageGuide(parts[1]); sect = '#/guidelines'; break;
    case 'sasa': html = pageSasa(); break;
    case 'documents': html = pageDocs(); break;
    case 'authority': html = pageGovern(); break;
    case 'contacts': html = pageContacts(); break;
    case 'glossary': html = pageGloss(); break;
    case 'search': html = pageSearch(q); sect = ''; break;
    default: html = notFound();
  }
  $('#page').innerHTML = html;
  document.querySelectorAll('.nav a').forEach(a => a.getAttribute('href') === sect ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('.nav').classList.remove('open');
  $('.main').scrollTop = 0;
  const t = $('#page h1'); document.title = (t ? t.textContent + ' – ' : '') + 'NMG Crown Prince Operations – Clinical Practice Guidelines';
  const hq = $('#homeq'); if (hq) hq.addEventListener('keydown', e => { if (e.key === 'Enter' && hq.value.trim()) location.hash = '#/search?q=' + encodeURIComponent(hq.value.trim()); });
}

/* ---------- encrypted file download ---------- */
async function download(id) {
  const f = D.files.find(x => x.id === id);
  if (!f) return;
  toast('Opening ' + f.title + '…');
  try {
    const r = await fetch('f/' + id + '.bin', { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = new Uint8Array(await r.arrayBuffer());
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, window.__HWKEY, buf.slice(12));
    const type = f.ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const url = URL.createObjectURL(new Blob([plain], { type }));
    const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 8000);
    toast('Downloaded ' + f.name);
  } catch (e) { console.warn(e); toast('The file could not be downloaded. Check your connection and try again.'); }
}
let tt; function toast(m) { let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = m; clearTimeout(tt); tt = setTimeout(() => el.remove(), 3500); }

/* ---------- boot ---------- */
document.body.innerHTML = `<div class="shell">
  <header class="suite"><button class="waffle" aria-label="Open navigation" id="menu"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">${[0, 7, 14].map(y => [0, 7, 14].map(x => `<rect x="${x}" y="${y}" width="4" height="4" fill="currentColor"/>`).join('')).join('')}</svg></button>
    <a class="brand" href="#/"><b>NMG Crown Prince Operations</b><span>Clinical Practice Guidelines</span></a>
    <form class="search" role="search" id="sf">${ICON_SEARCH}<input id="q" type="search" placeholder="Search this site" aria-label="Search this site"></form>
    <a class="xsite" href="https://www.emergencyservicesaustralia.com.au/rfdspccm" target="_top" title="Open the Primary Clinical Care Manual"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h4.5A1.5 1.5 0 0 1 8 4.5V14a1.2 1.2 0 0 0-1.2-1.2H2zM14 3H9.5A1.5 1.5 0 0 0 8 4.5V14a1.2 1.2 0 0 1 1.2-1.2H14z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg><span class="l">Primary Clinical Care Manual</span><span class="s">PCCM</span></a>
    <button class="lock" id="lock" title="Lock the site on this device">Lock</button></header>
  <div class="scope" role="note">Medics are only authorised to administer medications per these guidelines. Medics are only authorised to perform procedures for which they have received formal training, and have been assessed and deemed competent. Do not practice outside of the scope of these guidelines or clinical scope for your qualification. Certificate IV medics &amp; registered nurses are <strong>NOT</strong> authorised to insert IV/IO cannulae unless they have the accredited competency to do so.</div>
  <div class="body">
    <nav class="nav" aria-label="Site"><div class="site"><img class="hwlogo" src="${D.images['hw-logo.png']}" alt="Health Watch Clinics"><b>Clinical Practice Guidelines</b><small>Crown Prince · Poison Permit #28657</small></div>
      ${NAV.map(([h, t, n]) => `<a href="${h}">${t}${n ? `<span class="n">${n}</span>` : ''}</a>`).join('')}
      <h6>Source documents</h6><a href="#/documents">CPG 2026 · SASAs 2026–27</a>
      <h6>Also for site medics</h6><a href="https://www.emergencyservicesaustralia.com.au/rfdspccm" target="_top">Primary Clinical Care Manual</a></nav>
    <main class="main" id="main"><div class="page" id="page"></div>
      <div class="page" style="padding-top:0"><p class="disclaimer">Reference copy built ${esc(D.built)} from the Health Watch Clinics CPG 2026, SASAs 2026–27 and SOP (30 August 2026). For authorised site medics only. The signed documents held by Health Watch Clinics apply.</p></div></main>
  </div></div>`;

document.addEventListener('click', e => {
  const fb = e.target.closest('[data-file]');
  if (fb) { e.preventDefault(); e.stopPropagation(); download(fb.dataset.file); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    if (act.dataset.act === 'print') window.print();
    if (act.dataset.act === 'copy') { const u = location.href; (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => toast('Link copied'), () => toast(u)); }
    return;
  }
  const go = e.target.closest('[data-go]');
  if (go && !e.target.closest('a')) { location.hash = go.dataset.go; }
});
$('#menu').addEventListener('click', () => $('.nav').classList.toggle('open'));
$('#sf').addEventListener('submit', e => { e.preventDefault(); const v = $('#q').value.trim(); if (v) location.hash = '#/search?q=' + encodeURIComponent(v); });
$('#lock').addEventListener('click', () => { try { sessionStorage.removeItem('hw-pw'); } catch (_) { } location.reload(); });
window.addEventListener('hashchange', render);
render();
})();
