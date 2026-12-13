// Facts of the pages (F1–F2, R0–R7): numeric mentions with their units, their subjects (by the
// rules of spec/facts.json), relations (worked examples and table rows a model must satisfy),
// quotes (the sentences a model transcribes), and required API member fields (R3). The extractor
// locates and classifies; it never decides whether a value is right.
'use strict';

const { proseLines } = require('./site');
const { decimal } = require('./json');
const yaml = require('js-yaml');

// A number as written: digits with optional thousands commas and decimals.
const NUM = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const value = text => decimal(text.replace(/,/g, ''));

// The unit grammar, in priority order. Each pattern has named groups `a` (and `b` for a range):
// the numbers it gives a unit. A number is one mention at most (the first pattern wins).
const UNITS = [
  ['percent', `(?<a>${NUM})\\s?(?:[–-]|to)\\s?(?<b>${NUM})\\s?(?:%|percent\\b)|(?<c>${NUM})\\s?(?:%|percent\\b)`],
  ['usd', `(?:\\bUS\\s?)?\\$\\s?(?<a>${NUM})|(?<b>${NUM})\\s?USD\\b`],
  ['robux', `(?<a>${NUM})\\s?(?:[–-]|to|and)\\s?(?<b>${NUM})\\s?(?:[Ee]arned\\s)?Robux\\b|(?<c>${NUM})\\s?(?:[Ee]arned\\s)?Robux\\b|\\bR\\$\\s?(?<d>${NUM})`],
  ['rate', `\\brate (?:of|was|is) (?<a>${NUM})|(?<b>${NUM}) per 1 (?:Earned )?Robux\\b|(?<c>${NUM}) exchange rate\\b`],
  ['age', `\\bages?\\s(?<a>${NUM})(?:\\s?[–-]\\s?(?<b>${NUM}))?|(?<c>${NUM})\\s?years?\\s(?:old|of age)\\b`],
  ['plus', `(?<![\\w.,])(?<a>\\d{1,3})\\+(?![\\w+])`],
  ['duration', `(?<a>${NUM})[\\s-](?:business\\s)?(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\\b(?!\\s?old|\\sof age)`],
].map(([unit, re]) => [unit, new RegExp(re, 'gid')]);
const UNIT_IDS = UNITS.map(u => u[0]);

const ENTITY = { ndash: '–', mdash: '—', nbsp: ' ', amp: '&', lt: ' ', gt: ' ', quot: '"' };

// A page -> its fact lines: the prose of D32 (front matter, fences, comments, MDX code regions
// blanked) without `<style>` blocks, HTML tags and link URLs; inline code is kept only when it is
// arithmetic (`0.0038`, `500 * 0.7 = 350`); `\$` is `$`, entities are decoded, and the line is
// trimmed.
function factLines(text, keepCode = false) {
  const { prose } = proseLines(text, true);
  let style = false, tag = false;
  return prose.map(l => {
    if (style) { if (/<\/style>/i.test(l)) style = false; return ''; }
    if (/<style\b/i.test(l) && !/<\/style>/i.test(l)) { style = true; return ''; }
    // A tag left open at the end of a line continues up to the next `>`.
    if (tag) { const j = l.indexOf('>'); if (j < 0) return ''; tag = false; l = l.slice(j + 1); }
    const open = /<[A-Za-z][^>]*$/.exec(l);
    if (open) { tag = true; l = l.slice(0, open.index); }
    return l
      .replace(/`([^`]*)`/g, (m, c) => (keepCode || /^[\d\s.,*=+\-x×/()%$]+$/.test(c) ? c : ' '))
      .replace(/<[^>]*>/g, ' ')
      .replace(/\]\([^)]*\)/g, ']')
      .replace(/\\\$/g, '$')
      .replace(/&(\w+);/g, (m, e) => ENTITY[e] || ' ')
      // Trimmed, so `^`/`$` in a rule anchor at a table cell's text (`<td>70% …</td>`), M10.
      .trim();
  });
}

// Mentions of one fact line: [{ col, unit, value }], by column.
function mentionsOf(line) {
  const taken = new Set(), out = [];
  for (const [unit, re] of UNITS) {
    re.lastIndex = 0;
    for (const m of line.matchAll(re)) {
      for (const g of ['a', 'b', 'c', 'd']) {
        if (m.groups[g] === undefined) continue;
        const col = m.indices.groups[g][0];
        if (taken.has(col)) continue;
        taken.add(col);
        out.push({ col, unit, value: value(m.groups[g]) });
      }
    }
  }
  return out.sort((x, y) => x.col - y.col);
}

// A rule's regex: `{n}` is a number (captured); a rule never names a value (D35).
function ruleRegex(re, where) {
  if (!re.includes('{n}')) throw new Error(`${where}: rule without {n}: ${re}`);
  return new RegExp(re.replace(/\{n\}/g, `(${NUM})`), 'gd');
}
// The columns and texts of the `{n}` captures of each match of `rx` on `line`.
function captures(rx, line) {
  const out = [];
  rx.lastIndex = 0;
  for (const m of line.matchAll(rx)) {
    const caps = [];
    for (let g = 1; g < m.length; g++) if (m[g] !== undefined && m.indices[g]) caps.push({ col: m.indices[g][0], text: m[g] });
    out.push(caps);
  }
  return out;
}
// A rule's lines: all, or with `after` (a regex) the `within` lines after the first line it matches.
function inScope(r, ls, where) {
  if (r.after === undefined) return () => true;
  const k = ls.findIndex(l => new RegExp(r.after).test(l));
  if (k < 0) throw new Error(`${where}: no line matches ${r.after}`);
  return i => i > k && i <= k + r.within;
}
const fileMatches = (pat, file) => (pat === '*' ? true : pat.endsWith('/') ? file.startsWith(pat) : pat === file);

// HTML table rows after the first line matching `after`: [{ line, cells: [value | null] }], body
// rows only (rows of `<th>` cells are headers); a cell's value is its first number.
function tableRows(raw, after, where) {
  const lines = raw.split('\n');
  const start = lines.findIndex(l => new RegExp(after).test(l));
  if (start < 0) throw new Error(`${where}: no line matches ${after}`);
  // The table the line is in, else the next one.
  let open = -1;
  for (let i = start; i >= 0; i--) {
    if (/<\/table>/i.test(lines[i]) && i < start) break;
    if (/<table\b/i.test(lines[i])) { open = i; break; }
  }
  if (open < 0) open = lines.findIndex((l, i) => i > start && /<table\b/i.test(l));
  if (open < 0) throw new Error(`${where}: no table after line ${start + 1}`);
  const rows = [];
  let row = null, cell = null;
  for (let i = open; i < lines.length; i++) {
    const l = lines[i];
    for (const tok of l.matchAll(/<(\/?)(tr|td|th|table)\b[^>]*>|[^<]+|</g)) {
      const t = tok[0];
      if (tok[2] === 'tr' && !tok[1]) row = { line: i + 1, cells: [], header: false };
      else if (tok[2] === 'tr' && tok[1]) { if (row && !row.header) rows.push(row); row = null; }
      else if ((tok[2] === 'td' || tok[2] === 'th') && !tok[1]) { cell = ''; if (tok[2] === 'th' && row) row.header = true; }
      else if ((tok[2] === 'td' || tok[2] === 'th') && tok[1]) {
        if (row) { const m = new RegExp(NUM).exec(cell.replace(/<[^>]*>/g, ' ')); row.cells.push(m ? value(m[0]) : null); }
        cell = null;
      } else if (tok[2] === 'table' && tok[1]) return rows.filter(r => r.cells.some(c => c !== null));
      else if (cell !== null) cell += t;
    }
    if (cell !== null) cell += ' ';
  }
  throw new Error(`${where}: unterminated table`);
}

// Everything for the pages `files` (paths relative to content/en-us) given their texts.
// Returns { mentions: [{file, line, col, unit, value, subject|null}], relations: [{rel, file,
// line, args: [value|null]}], quotes: [{quote, file, line (0 = absent)}], apis: [{api, key,
// fields, documented}] }.
function buildFacts(spec, pages) {
  const mentions = [], relations = [], quotes = [];
  const lines = new Map();
  for (const [file, text] of pages) if (file.endsWith('.md')) lines.set(file, factLines(text));
  for (const [file, ls] of lines) ls.forEach((l, i) => {
    for (const m of mentionsOf(l)) mentions.push({ file, line: i + 1, col: m.col, unit: m.unit, value: m.value, subject: null });
  });
  const at = new Map(mentions.map(m => [`${m.file}:${m.line}:${m.col}`, m]));
  for (const s of spec.subjects) {
    let hits = 0;
    for (const r of s.rules) {
      const rx = ruleRegex(r.re, s.id);
      for (const [file, ls] of lines) {
        if (!fileMatches(r.file, file)) continue;
        const scope = inScope(r, ls, s.id);
        ls.forEach((l, i) => {
          if (!scope(i)) return;
          for (const caps of captures(rx, l)) for (const c of caps) {
            const m = at.get(`${file}:${i + 1}:${c.col}`);
            if (!m) throw new Error(`${s.id}: ${file}:${i + 1}: "${c.text}" is not a mention`);
            if (m.subject !== null && m.subject !== s.id) throw new Error(`${file}:${i + 1}: "${c.text}" is both ${m.subject} and ${s.id}`);
            m.subject = s.id; hits++;
          }
        });
      }
    }
    if (hits === 0) throw new Error(`${s.id}: no mention matches its rules`);
    if (!mentions.some(m => m.subject === s.id && m.file === s.source)) throw new Error(`${s.id}: no mention in its source ${s.source}`);
  }
  for (const r of spec.relations) {
    let hits = 0;
    if (r.table) {
      const text = pages.get(r.file);
      if (text === undefined) throw new Error(`${r.id}: no page ${r.file}`);
      for (const row of tableRows(text, r.table, r.id)) { relations.push({ rel: r.id, file: r.file, line: row.line, args: row.cells }); hits++; }
    } else {
      const rx = ruleRegex(r.re, r.id);
      const ls = lines.get(r.file);
      if (ls === undefined) throw new Error(`${r.id}: no page ${r.file}`);
      ls.forEach((l, i) => {
        for (const caps of captures(rx, l)) { relations.push({ rel: r.id, file: r.file, line: i + 1, args: caps.map(c => value(c.text)) }); hits++; }
      });
    }
    if (hits === 0) throw new Error(`${r.id}: no match`);
  }
  // Quotes are searched with inline code kept (its text is part of the sentence).
  const flat = s => s.replace(/\s+/g, ' ').trim();
  for (const q of spec.quotes) {
    const text = pages.get(q.file);
    const ls = text === undefined ? undefined : factLines(text, true);
    if (ls === undefined) throw new Error(`${q.id}: no page ${q.file}`);
    const i = ls.findIndex(l => flat(l).includes(flat(q.text)));
    quotes.push({ quote: q.id, file: q.file, line: i + 1 });
  }
  // R3: the fields an API member's reference documents (code spans of its description).
  const API_SECTIONS = ['properties', 'methods', 'events', 'callbacks', 'functions'];
  const apis = (spec.apis || []).map(r => {
    const text = pages.get(r.file);
    if (text === undefined) throw new Error(`${r.id}: no file ${r.file}`);
    const doc = yaml.load(text);
    const mem = API_SECTIONS.flatMap(k => doc[k] || []).find(m => m.name === r.member);
    const documented = mem ? [...new Set([...String(mem.description || '').matchAll(/<code>([A-Za-z_]\w*)<\/code>|`([A-Za-z_]\w*)`/g)].map(m => m[1] || m[2]))].sort() : [];
    return { api: r.id, key: r.key, fields: r.fields, documented };
  });
  const byPos = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || (a.col || 0) - (b.col || 0));
  mentions.sort(byPos);
  relations.sort((a, b) => byPos(a, b) || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { mentions, relations, quotes, apis };
}

module.exports = { buildFacts, factLines, mentionsOf, UNIT_IDS };
