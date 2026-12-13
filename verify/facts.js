// Independent verifier (MILESTONE.md M10, D23) for the `facts` and `models` families:
// F2 factDisagree, R0 quoteMissing, R1-R7. Written from the spec (D35, report/SCHEMA.md,
// spec/facts.json); model constants from CreatorDocs/Models/*.lean (recorded exception).
//
// Usage: node verify/facts.js [repoRoot=.] [--mutate <name>] [--stats] [--relations]
'use strict';
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { proseLines, mentions, dec, eqv, NUM_SRC } = require('./facts-prose');
const models = require('./facts-models');

const args = process.argv.slice(2);
const ROOT = path.resolve(args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--mutate')) || '.');
const DOCS = path.join(ROOT, 'vendor', 'creator-docs');
const CONTENT = 'content/en-us';
const mutate = args.includes('--mutate') ? args[args.indexOf('--mutate') + 1] : null;
const stats = args.includes('--stats');
const showRel = args.includes('--relations');

const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'spec', 'facts.json'), 'utf8'));

// ---------- in-memory mutants (to show every check has teeth) ----------
if (mutate === 'R1const') models.M['Marketplace.uploadFeeStandard'] = 81;
if (mutate === 'R2const') models.M['DevEx.minimumRobux'] = 30001;
if (mutate === 'R3const') models.M['PaidRandom.oddsTotalPct'] = 99;
if (mutate === 'R5const') models.M['Access.transferMax'] = 501;
if (mutate === 'R7const') models.M['Age.kidsMax'] = 9;
if (mutate === 'R1pred') models.M['Marketplace.robloxPct'] = 31; // also shifts the advance table
if (mutate === 'R2pred') models.M['DevEx.walletRobuxPrice'] = { m: 39n, e: -4 };
if (mutate === 'R3pred') { const p = models.predicate('PaidRandom.directPriceExample'); spec.relations.find(r => r.id === 'paidRandom.directPrice').model = 'X'; models.__p = p; }
if (mutate === 'R4') models.AGE.selectMax = 16; // Select would then reach 16, so Moderate adds nothing at 16
if (mutate === 'R6') models.CATALOG.push(['partialHair', 'mustNot', ['face']]);
if (mutate === 'R7gate') models.GATE.voiceChat = 16;
if (mutate === 'R0') spec.quotes[0].text += ' (tampered)';
if (mutate === 'R3api') spec.apis[0].fields.push('IsNotAField');
if (mutate === 'F2') { /* tamper one mention value of a model-less subject: see below */ }

// ---------- pages ----------
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}
const pages = walk(path.join(DOCS, CONTENT)).map(p => path.relative(path.join(DOCS, CONTENT), p).split(path.sep).join('/')).sort();
const pageData = new Map();
for (const rel of pages) pageData.set(rel, proseLines(fs.readFileSync(path.join(DOCS, CONTENT, rel), 'utf8')));
const loc = (rel, line) => `${CONTENT}/${rel}:${line}`;

// ---------- numeric mentions ----------
const allMentions = []; // {page, line (1-based), start, end, unit, value, text}
const mentionAt = new Map(); // `${page}:${line}:${start}` -> mention
for (const rel of pages) {
  const { prose, codes } = pageData.get(rel);
  prose.forEach((t, i) => {
    if (t === null) return;
    for (const m of mentions(t, codes[i])) {
      const r = { page: rel, line: i + 1, ...m };
      allMentions.push(r);
      mentionAt.set(`${rel}:${i + 1}:${m.start}`, r);
    }
  });
}

// ---------- subject classification ----------
const problems = []; // would stop the project's extractor (non-mention capture, double claim)
const nRe = (src, flags = 'g') => {
  let k = 0;
  return new RegExp(src.replace(/\{n\}/g, () => `(?<n${k++}>${NUM_SRC})`), flags + 'd');
};
function eligibleLines(rel, rule) {
  const { prose } = pageData.get(rel);
  if (!rule.after) return null;
  const a = new RegExp(rule.after);
  const ok = new Set();
  prose.forEach((t, i) => {
    if (t !== null && a.test(t)) for (let k = 1; k <= rule.within; k++) ok.add(i + 1 + k);
  });
  return ok;
}
const classified = new Map(); // mention -> subject
for (const s of spec.subjects) {
  for (const rule of s.rules) {
    const files = rule.file === '*' ? pages
      : rule.file.endsWith('/') ? pages.filter(p => p.startsWith(rule.file))
      : pages.includes(rule.file) ? [rule.file] : (problems.push(`rule file missing ${rule.file}`), []);
    for (const rel of files) {
      const { prose } = pageData.get(rel);
      const elig = eligibleLines(rel, rule);
      prose.forEach((t, i) => {
        if (t === null || (elig && !elig.has(i + 1))) return;
        const re = nRe(rule.re);
        let m;
        while ((m = re.exec(t))) {
          for (const g of Object.keys(m.groups)) {
            const [st] = m.indices.groups[g];
            const men = mentionAt.get(`${rel}:${i + 1}:${st}`);
            if (!men) { problems.push(`non-mention capture ${loc(rel, i + 1)} ${s.id} '${m.groups[g]}' in: ${t.slice(Math.max(0, st - 40), st + 40)}`); continue; }
            const prev = classified.get(men);
            if (prev && prev !== s.id) problems.push(`double claim ${loc(rel, i + 1)} ${prev} / ${s.id}`);
            classified.set(men, s.id);
          }
          if (m[0] === '') re.lastIndex++;
        }
      });
    }
  }
}

// mutant F2: change the value of the second mention of a model-less subject
if (mutate === 'F2') {
  const s = spec.subjects.find(s => !s.model && [...classified.values()].filter(x => x === s.id).length > 1);
  const ms = [...classified].filter(([, id]) => id === s.id).map(([m]) => m);
  ms[1].value = dec('31'); ms[1].text = '31';
}

const faults = [];
const add = (code, kind, subject, target) => faults.push({ code, kind, subject, target });
const KIND = { R1: 'marketplace', R2: 'devex', R3: 'paidRandom', R5: 'access', R7: 'age' };

// F2 and R*Value
const ordered = [...classified].map(([m, id]) => ({ m, id })).sort((a, b) => a.m.page < b.m.page ? -1 : a.m.page > b.m.page ? 1 : a.m.line - b.m.line || a.m.start - b.m.start);
for (const s of spec.subjects) {
  const ms = ordered.filter(x => x.id === s.id).map(x => x.m);
  if (!ms.length) problems.push(`subject without mentions ${s.id}`);
  if (s.model) {
    const v = models.constant(s.model);
    for (const m of ms) if (!eqv(m.value, v)) add(s.rule, KIND[s.rule] + 'Value', loc(m.page, m.line), `subject:${s.id} = ${m.value.text}`);
  } else {
    const ref = ms.find(m => m.page === s.source);
    if (!ref) { problems.push(`no reference mention in source page for ${s.id}`); continue; }
    for (const m of ms) if (!eqv(m.value, ref.value)) add('F2', 'factDisagree', loc(m.page, m.line), `subject:${s.id} = ${m.value.text}`);
  }
}

// ---------- relations ----------
let relationInstances = 0;
function cellValue(text) {
  const m = new RegExp('(?<![\\w.,])' + NUM_SRC + '(?![\\d]|,\\d{3}|\\.\\d)').exec(text);
  return m ? dec(m[0]) : null;
}
// rows of the HTML (or pipe) table that contains, or follows, line `from` (0-based): body rows only
function tableRows(raw, from) {
  let start = -1;
  for (let i = from; i >= 0; i--) { if (/<table\b/i.test(raw[i])) { start = i; break; } if (/<\/table>/i.test(raw[i]) && i < from) break; }
  if (start < 0) for (let i = from; i < raw.length; i++) { if (/<table\b/i.test(raw[i])) { start = i; break; } if (/^\s*\|.*\|\s*$/.test(raw[i])) return pipeRows(raw, i); }
  if (start < 0) return [];
  let end = start; while (end < raw.length && !/<\/table>/i.test(raw[end])) end++;
  const text = raw.slice(start, end + 1).map((l, k) => l + `\u0001${start + k + 1}\u0002`).join('\n');
  const rows = [];
  const bodies = [...text.matchAll(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/gi)].map(m => m[1]);
  for (const b of bodies) for (const tr of b.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const lm = /\u0001(\d+)\u0002/.exec(text.slice(text.indexOf(b) + tr.index));
    const lineOfTr = lm ? Number(lm[1]) : null;
    const cells = [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => cellValue(c[1].replace(/\u0001\d+\u0002/g, '').replace(/<[^>]*>/g, ' ')));
    if (!cells.length) continue;
    rows.push({ line: lineOfTr, cells });
  }
  return rows;
}
function pipeRows(raw, i) {
  const rows = [];
  let k = i + 1;
  if (k < raw.length && /^\s*\|?\s*:?-{3,}/.test(raw[k])) k++;
  for (; k < raw.length && /^\s*\|/.test(raw[k]); k++) {
    const cells = raw[k].trim().replace(/^\||\|$/g, '').split('|').map(c => cellValue(c));
    rows.push({ line: k + 1, cells });
  }
  return rows;
}
for (const r of spec.relations) {
  const { raw, prose } = pageData.get(r.file);
  const pred = r.model === 'X' ? (l => !models.__p(l)) : models.predicate(r.model);
  const kind = KIND[r.rule] + 'Example';
  if (r.table) {
    const a = new RegExp(r.table);
    const at = prose.findIndex(t => t !== null && a.test(t));
    if (at < 0) { problems.push(`table anchor not found ${r.id}`); continue; }
    for (const row of tableRows(raw, at)) {
      relationInstances++;
      if (showRel) console.log('table', r.id, row.line, JSON.stringify(row.cells.map(c => c && c.text)), pred(row.cells));
      if (!pred(row.cells)) add(r.rule, kind, loc(r.file, row.line), `relation:${r.id}`);
    }
  } else {
    let n = 0;
    prose.forEach((t, i) => {
      if (t === null) return;
      const re = nRe(r.re);
      let m;
      while ((m = re.exec(t))) {
        n++; relationInstances++;
        const vals = Object.keys(m.groups).sort((x, y) => Number(x.slice(1)) - Number(y.slice(1))).map(g => dec(m.groups[g]));
        if (showRel) console.log('re', r.id, i + 1, JSON.stringify(vals.map(v => v.text)), pred(vals));
        if (!pred(vals)) add(r.rule, kind, loc(r.file, i + 1), `relation:${r.id}`);
        if (m[0] === '') re.lastIndex++;
      }
    });
    if (!n) problems.push(`relation without instances ${r.id}`);
  }
}

// ---------- R0 quotes ----------
for (const q of spec.quotes) {
  const { prose } = pageData.get(q.file);
  if (!prose.some(t => t !== null && t.includes(q.text))) add('R0', 'quoteMissing', `${CONTENT}/${q.file}:0`, `quote:${q.id}`);
}

// ---------- R3 API ----------
for (const a of spec.apis) {
  const y = YAML.parse(fs.readFileSync(path.join(DOCS, CONTENT, a.file), 'utf8'));
  const members = ['properties', 'methods', 'events', 'callbacks', 'functions'].flatMap(k => y[k] || []);
  const mem = members.find(m => m.name === a.member);
  if (!mem) { add(a.rule, 'paidRandomApi', a.key, 'undefined'); continue; }
  if ((mem.tags || []).includes('Deprecated') || (mem.deprecation_message || '').trim()) add(a.rule, 'paidRandomApi', a.key, 'deprecated');
  const docText = [mem.summary, mem.description, ...(mem.returns || []).map(r => r.summary)].filter(Boolean).join('\n');
  for (const f of a.fields) if (!new RegExp(`\\b${f}\\b`).test(docText)) add(a.rule, 'paidRandomApi', a.key, `undocumented field:${f}`);
}

// ---------- R4, R6, R7 conjectures and catalog ----------
const r4 = models.maturityAudience();
for (const [lo, hi, age] of r4.faults) add('R4', 'maturityAudience', lo, `${hi}, ${age}`);
const r6 = models.policyConflicts();
for (const [item, cat] of r6.faults) add('R6', 'policyConflict', item, cat);
const r7 = models.ageGateOffBracket();
for (const [g, a] of r7.faults) add('R7', 'ageGateOffBracket', g, String(a));

// ---------- output ----------
const checked = ['factDisagree', 'quoteMissing', 'marketplaceValue', 'marketplaceExample', 'devexValue', 'devexExample',
  'paidRandomValue', 'paidRandomExample', 'paidRandomApi', 'maturityAudience', 'accessValue', 'accessExample',
  'policyConflict', 'ageValue', 'ageGateOffBracket'];
const out = { checked, faults };
if (!mutate) {
  fs.mkdirSync(path.join(ROOT, 'verify', 'out'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'verify', 'out', 'facts.json'), JSON.stringify(out, null, 1) + '\n');
}
const byUnit = {};
for (const m of allMentions) byUnit[m.unit] = (byUnit[m.unit] || 0) + 1;
const classifiedPages = new Set([...classified.keys()].map(m => m.page));
console.log(`facts: ${pages.length} pages, ${allMentions.length} mentions ${JSON.stringify(byUnit)}, ${classified.size} classified on ${classifiedPages.size} pages, ${relationInstances} relation instances, ${spec.quotes.length} quotes`);
console.log(`faults ${faults.length}: ` + Object.entries(faults.reduce((a, f) => (a[f.kind] = (a[f.kind] || 0) + 1, a), {})).map(([k, v]) => `${k} ${v}`).join(', '));
if (mutate) for (const f of faults) console.log(`  ${f.code} ${f.kind} ${f.subject} | ${f.target}`);
for (const p of problems) console.log('PROBLEM ' + p);
if (stats) {
  const per = {};
  for (const [m, id] of classified) (per[id] = per[id] || []).push(`${m.page}:${m.line}=${m.text}`);
  for (const s of spec.subjects) console.log(s.id.padEnd(40), (per[s.id] || []).length, (per[s.id] || []).join(' '));
}
if (problems.length) process.exit(1);
