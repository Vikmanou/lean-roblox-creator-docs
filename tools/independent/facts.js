// Independent extraction of the M8 facts (D5, D35): numeric mentions, subjects, relations,
// quotes and API requirements, re-implemented from MILESTONE.md D35 and spec/facts.json without
// the extractor's code. Prose comes from this tool's own splitter (site.js), YAML from the
// `yaml` package.
'use strict';

const YAML = require('yaml');
const { splitSource } = require('./site');

const NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;

// "1,234.50" -> [m, e] as decimal strings, m without trailing zeros (zero is ["0","0"]).
function toDec(text) {
  const t = text.split(',').join('');
  const dot = t.indexOf('.');
  let digits = dot < 0 ? t : t.slice(0, dot) + t.slice(dot + 1);
  let exp = dot < 0 ? 0 : -(t.length - dot - 1);
  digits = digits.replace(/^0+/, '');
  if (digits === '') return ['0', '0'];
  while (digits[digits.length - 1] === '0') { digits = digits.slice(0, -1); exp++; }
  return [digits, String(exp)];
}

// Units (D35), case-insensitive, first match wins per number; each entry lists the alternatives and, per
// alternative, which capture groups are numbers of that unit.
const N = `(${NUMBER})`;
const GRAMMAR = [
  ['percent', [String.raw`${N}\s?(?:[–-]|to)\s?${N}\s?(?:%|percent\b)`, String.raw`${N}\s?(?:%|percent\b)`]],
  ['usd', [String.raw`(?:\bUS\s?)?\$\s?${N}`, String.raw`${N}\s?USD\b`]],
  ['robux', [String.raw`${N}\s?(?:[–-]|to|and)\s?${N}\s?(?:[Ee]arned\s)?Robux\b`, String.raw`${N}\s?(?:[Ee]arned\s)?Robux\b`, String.raw`\bR\$\s?${N}`]],
  ['rate', [String.raw`\brate (?:of|was|is) ${N}`, String.raw`${N} per 1 (?:Earned )?Robux\b`, String.raw`${N} exchange rate\b`]],
  ['age', [String.raw`\bages?\s${N}(?:\s?[–-]\s?${N})?`, String.raw`${N}\s?years?\s(?:old|of age)\b`]],
  ['plus', [String.raw`(?<![\w.,])(\d{1,3})\+(?![\w+])`]],
  ['duration', [String.raw`${N}[\s-](?:business\s)?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\b(?!\s?old|\sof age)`]],
];
// One regex per unit with the alternatives joined; groups are numbered across alternatives.
const UNIT_RX = GRAMMAR.map(([unit, alts]) => [unit, new RegExp(alts.join('|'), 'gdi')]);
const UNITS = GRAMMAR.map(g => g[0]);

const ENTITIES = { ndash: '–', mdash: '—', nbsp: ' ', amp: '&', lt: ' ', gt: ' ', quot: '"' };
const arithmetic = c => /^[\d\s.,*=+\-x×/()%$]+$/.test(c);

// The text of the lines facts are read from (D35).
function lines(text, keepCode) {
  const { prose } = splitSource(text, true);
  const out = [];
  let inStyle = false, inTag = false;
  for (let l of prose) {
    if (inStyle) { out.push(''); if (l.search(/<\/style>/i) >= 0) inStyle = false; continue; }
    if (l.search(/<style\b/i) >= 0 && l.search(/<\/style>/i) < 0) { inStyle = true; out.push(''); continue; }
    if (inTag) {
      const close = l.indexOf('>');
      if (close < 0) { out.push(''); continue; }
      inTag = false; l = l.slice(close + 1);
    }
    const lt = l.search(/<[A-Za-z][^>]*$/);
    if (lt >= 0) { inTag = true; l = l.slice(0, lt); }
    l = l.replace(/`([^`]*)`/g, (_, c) => (keepCode || arithmetic(c) ? c : ' '));
    l = l.replace(/<[^>]*>/g, ' ').replace(/\]\([^)]*\)/g, ']').split('\\$').join('$');
    out.push(l.replace(/&(\w+);/g, (_, n) => (n in ENTITIES ? ENTITIES[n] : ' ')).trim());
  }
  return out;
}

function mentions(line) {
  const seen = new Map();
  for (const [unit, rx] of UNIT_RX) {
    rx.lastIndex = 0;
    let m;
    while ((m = rx.exec(line)) !== null) {
      for (let g = 1; g < m.length; g++) {
        if (m[g] === undefined) continue;
        const col = m.indices[g][0];
        if (!seen.has(col)) seen.set(col, { col, unit, value: toDec(m[g]) });
      }
      if (m[0] === '') rx.lastIndex++;
    }
  }
  return [...seen.values()].sort((a, b) => a.col - b.col);
}

const numberRx = re => {
  if (re.indexOf('{n}') < 0) throw new Error(`rule without {n}: ${re}`);
  return new RegExp(re.split('{n}').join(`(${NUMBER})`), 'gd');
};
function matchesOf(rx, line) {
  const res = [];
  rx.lastIndex = 0;
  let m;
  while ((m = rx.exec(line)) !== null) {
    const caps = [];
    for (let g = 1; g < m.length; g++) if (m[g] !== undefined && m.indices[g]) caps.push([m.indices[g][0], m[g]]);
    res.push(caps);
    if (m[0] === '') rx.lastIndex++;
  }
  return res;
}

// Body rows of the HTML table that contains the first line matching `after` (or follows it).
function rows(text, after) {
  const ls = text.split('\n');
  const at = ls.findIndex(l => new RegExp(after).test(l));
  if (at < 0) throw new Error(`no line matches ${after}`);
  let start = -1;
  for (let i = at; i >= 0 && start < 0; i--) {
    if (/<table\b/i.test(ls[i])) start = i;
    else if (i < at && /<\/table>/i.test(ls[i])) break;
  }
  if (start < 0) for (let i = at + 1; i < ls.length && start < 0; i++) if (/<table\b/i.test(ls[i])) start = i;
  if (start < 0) throw new Error(`no table after ${after}`);
  const out = [];
  let row = null, cell = null;
  for (let i = start; i < ls.length; i++) {
    const rx = /<(\/?)(tr|td|th|table)\b[^>]*>|[^<]+|</g;
    let t;
    while ((t = rx.exec(ls[i])) !== null) {
      const [whole, close, tag] = t;
      if (tag === 'table' && close) return out.filter(r => r.cells.some(c => c !== null));
      if (tag === 'tr') { if (close) { if (row && !row.th) out.push(row); row = null; } else row = { line: i + 1, cells: [], th: false }; continue; }
      if (tag === 'td' || tag === 'th') {
        if (!close) { cell = ''; if (tag === 'th' && row) row.th = true; continue; }
        if (row) { const n = cell.replace(/<[^>]*>/g, ' ').match(new RegExp(NUMBER)); row.cells.push(n ? toDec(n[0]) : null); }
        cell = null; continue;
      }
      if (cell !== null) cell += whole;
    }
    if (cell !== null) cell += ' ';
  }
  throw new Error(`unterminated table after ${after}`);
}

// pages: Map path-under-content/en-us -> text.
function facts(spec, pages) {
  const L = new Map();
  for (const [p, t] of pages) if (p.endsWith('.md')) L.set(p, lines(t, false));
  const all = [];
  for (const [file, ls] of L) for (let i = 0; i < ls.length; i++) for (const m of mentions(ls[i])) all.push({ file, line: i + 1, ...m, subject: null });
  const key = (f, l, c) => `${f}\u0000${l}\u0000${c}`;
  const byKey = new Map(all.map(m => [key(m.file, m.line, m.col), m]));
  for (const s of spec.subjects) {
    let hits = 0;
    for (const r of s.rules) {
      const rx = numberRx(r.re);
      for (const [file, ls] of L) {
        if (!(r.file === '*' || r.file === file || (r.file.endsWith('/') && file.startsWith(r.file)))) continue;
        let lo = 0, hi = ls.length;
        if (r.after !== undefined) {
          const k = ls.findIndex(l => new RegExp(r.after).test(l));
          if (k < 0) throw new Error(`${s.id}: no line matches ${r.after}`);
          lo = k + 1; hi = Math.min(ls.length, k + 1 + r.within);
        }
        for (let i = lo; i < hi; i++) for (const caps of matchesOf(rx, ls[i])) for (const [col, text] of caps) {
          const m = byKey.get(key(file, i + 1, col));
          if (!m) throw new Error(`${s.id}: ${file}:${i + 1}: ${text} is not a mention`);
          if (m.subject !== null && m.subject !== s.id) throw new Error(`${file}:${i + 1}: ${m.subject} vs ${s.id}`);
          m.subject = s.id; hits++;
        }
      }
    }
    if (hits === 0) throw new Error(`${s.id}: no mention matches its rules`);
    if (!all.some(m => m.subject === s.id && m.file === s.source)) throw new Error(`${s.id}: no mention in its source ${s.source}`);
  }
  const relations = [];
  for (const r of spec.relations) {
    let hits = 0;
    if (r.table) {
      const text = pages.get(r.file);
      if (text === undefined) throw new Error(`${r.id}: no page ${r.file}`);
      for (const row of rows(text, r.table)) { relations.push({ rel: r.id, file: r.file, line: row.line, args: row.cells }); hits++; }
    } else {
      const rx = numberRx(r.re);
      const ls = L.get(r.file);
      if (ls === undefined) throw new Error(`${r.id}: no page ${r.file}`);
      ls.forEach((l, i) => { for (const caps of matchesOf(rx, l)) { relations.push({ rel: r.id, file: r.file, line: i + 1, args: caps.map(c => toDec(c[1])) }); hits++; } });
    }
    if (hits === 0) throw new Error(`${r.id}: no match`);
  }
  const squash = s => s.split(/\s+/).filter(Boolean).join(' ');
  const quotes = spec.quotes.map(q => {
    const text = pages.get(q.file);
    if (text === undefined) throw new Error(`${q.id}: no page ${q.file}`);
    const ls = lines(text, true);
    return { quote: q.id, file: q.file, line: ls.findIndex(l => squash(l).includes(squash(q.text))) + 1 };
  });
  const API_SECTIONS = ['properties', 'methods', 'events', 'callbacks', 'functions'];
  const apis = spec.apis.map(a => {
    const text = pages.get(a.file);
    if (text === undefined) throw new Error(`${a.id}: no file ${a.file}`);
    const doc = YAML.parse(text);
    const members = API_SECTIONS.flatMap(k => doc[k] || []);
    const m = members.find(x => x.name === a.member);
    const desc = m ? String(m.description || '') : '';
    const names = new Set();
    for (const x of desc.matchAll(/<code>([A-Za-z_][A-Za-z0-9_]*)<\/code>/g)) names.add(x[1]);
    for (const x of desc.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)) names.add(x[1]);
    return { key: a.key, fields: a.fields, documented: [...names].sort() };
  });
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  all.sort((a, b) => cmp(a.file, b.file) || a.line - b.line || a.col - b.col);
  relations.sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.rel, b.rel));
  return { mentions: all, relations, quotes, apis, UNITS };
}

module.exports = { facts, UNITS };
