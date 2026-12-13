// Independent verifier (M10, D23), families facts/models: page prose and numeric mentions.
// Written from MILESTONE.md D32/D35 and report/SCHEMA.md only.
'use strict';

// ---------- prose lines ----------
// Returns an array indexed by 0-based line: the normalised prose text of that line, or null when
// the line is not prose (front matter, fenced code, comments, MDX code regions, <style> blocks).
// Raw HTML lines (tables) are kept: tags become spaces, so cells stay prose.

const ENT = { ndash: '–', mdash: '—', nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', times: '×', minus: '−', larr: '←', rarr: '→' };
function decodeEntities(s) {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return Object.prototype.hasOwnProperty.call(ENT, e) ? ENT[e] : m;
  });
}

// arithmetic inline code: digits with operators only, e.g. `0.0038`, `500 * 0.7 = 350`
const ARITH = /^[\s\d.,*+\-=/×x%$()]*\d[\s\d.,*+\-=/×x%$()]*$/;

const CODE_OPEN = String.fromCharCode(3), CODE_CLOSE = String.fromCharCode(4);
function normaliseLine(raw) {
  let s = raw;
  s = s.replace(/<!--.*?-->/g, ' ').replace(/\{\/\*.*?\*\/\}/g, ' ');
  // inline code: arithmetic code stays as text; other code keeps its text, marked by CODE_OPEN …
  // CODE_CLOSE so that its numbers are not mentions (D35)
  s = s.replace(/(`+)(.*?)\1/g, (m, t, body) => (ARITH.test(body) && !/[a-wyzA-Z]/.test(body) ? body.trim() : CODE_OPEN + body + CODE_CLOSE));
  // images and links: keep the text, drop the URL
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '![$1]');
  s = s.replace(/\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g, ']');
  // HTML/JSX tags become spaces
  s = s.replace(/<\/?[A-Za-z][^<>]*\/?>/g, ' ');
  s = decodeEntities(s);
  // markdown backslash escapes
  s = s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
  return s.trim();
}
// code spans of a normalised line, and the line without markers
function splitCode(s) {
  const code = [];
  let out = '';
  for (let i = 0, open = -1; i < s.length; i++) {
    if (s[i] === CODE_OPEN) open = out.length; else if (s[i] === CODE_CLOSE) { code.push([open, out.length]); open = -1; } else out += s[i];
  }
  return { text: out, code };
}

function proseLines(text) {
  const lines = text.split(/\r?\n/);
  const out = new Array(lines.length).fill(null);
  const codes = new Array(lines.length).fill(null);
  let i = 0;
  // front matter
  if (lines[0].trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
  }
  let fence = null, inComment = false, inJsxComment = false, inStyle = false, esm = false, expr = 0;
  const tag = { open: false, depth: 0, quote: null };
  for (; i < lines.length; i++) {
    let l = lines[i];
    if (fence) { if (new RegExp('^\\s*' + fence.ch + '{' + fence.n + ',}\\s*$').test(l)) fence = null; continue; }
    if (inComment) { if (l.includes('-->')) { inComment = false; l = l.slice(l.indexOf('-->') + 3); } else continue; }
    if (inJsxComment) { if (l.includes('*/}')) { inJsxComment = false; l = l.slice(l.indexOf('*/}') + 3); } else continue; }
    if (inStyle) { if (/<\/style>/i.test(l)) inStyle = false; continue; }
    if (esm) { if (l.trim() === '') esm = false; continue; }
    if (expr > 0) { expr += bracketDelta(l); if (expr < 0) expr = 0; continue; }
    const fm = /^\s*(`{3,}|~{3,})/.exec(l);
    if (fm) { fence = { ch: fm[1][0] === '`' ? '`' : '~', n: fm[1].length }; continue; }
    if (/^(import|export)\s/.test(l)) { esm = true; continue; }
    if (/^\s*<style[\s>]/i.test(l)) { if (!/<\/style>/i.test(l)) inStyle = true; continue; }
    if (/^\{/.test(l) && !/^\{\/\*/.test(l)) { expr = bracketDelta(l); if (expr < 0) expr = 0; continue; }
    // comments opening on this line and not closing
    if (/<!--/.test(l.replace(/<!--.*?-->/g, ''))) { inComment = true; l = l.replace(/<!--.*?-->/g, ''); l = l.slice(0, l.indexOf('<!--')); }
    if (/\{\/\*/.test(l.replace(/\{\/\*.*?\*\/\}/g, ''))) { inJsxComment = true; l = l.replace(/\{\/\*.*?\*\/\}/g, ''); l = l.slice(0, l.indexOf('{/*')); }
    const wasOpen = tag.open;
    l = stripTags(l, tag);
    if (wasOpen && !l.trim()) continue;
    const sc = splitCode(normaliseLine(l));
    out[i] = sc.text; codes[i] = sc.code;
  }
  return { raw: lines, prose: out, codes };
}
// HTML/JSX tags (possibly spanning lines, with {…} attribute expressions) become one space.
// Inline code spans outside tags are copied verbatim.
function stripTags(l, st) {
  let out = '';
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (!st.open) {
      if (c === '`') { const j = l.indexOf('`', i + 1); if (j > i) { out += l.slice(i, j + 1); i = j; continue; } }
      if (c === '<' && /[A-Za-z/]/.test(l[i + 1] || '') && !(l[i + 1] === '/' && !/[A-Za-z]/.test(l[i + 2] || ''))) { st.open = true; st.depth = 0; st.quote = null; out += ' '; continue; }
      out += c;
    } else {
      if (st.quote) { if (c === st.quote) st.quote = null; continue; }
      if ((c === '"' || c === "'") && st.depth === 0) { st.quote = c; continue; }
      if (c === '{') st.depth++; else if (c === '}') st.depth = Math.max(0, st.depth - 1);
      else if (c === '>' && st.depth === 0) st.open = false;
    }
  }
  return out;
}
function bracketDelta(l) {
  let d = 0;
  for (const c of l.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '')) {
    if (c === '{' || c === '(' || c === '[') d++; else if (c === '}' || c === ')' || c === ']') d--;
  }
  return d;
}

// ---------- numbers and mentions ----------
const NUM_SRC = '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const NUM_RE = new RegExp('(?<![\\w.,])' + NUM_SRC + '(?![\\d]|,\\d{3}|\\.\\d)', 'g');

// exact decimal {m, e}: value = m * 10^e
function dec(text) {
  const t = text.replace(/,/g, '');
  const [a, b = ''] = t.split('.');
  return { m: BigInt(a + b), e: -b.length, text: t };
}
function align(x, y) { const e = Math.min(x.e, y.e); return [x.m * 10n ** BigInt(x.e - e), y.m * 10n ** BigInt(y.e - e)]; }
function eqv(x, y) { const [a, b] = align(x, y); return a === b; }
function le(x, y) { const [a, b] = align(x, y); return a <= b; }
function mul(x, y) { return { m: x.m * y.m, e: x.e + y.e }; }
function ofNat(n) { return { m: BigInt(n), e: 0 }; }
function pctOf(p, x) { return { m: x.m * p.m, e: x.e + p.e - 2 }; }
function toInt(x) {
  if (x.e >= 0) return x.m * 10n ** BigInt(x.e);
  const d = 10n ** BigInt(-x.e);
  return x.m % d === 0n ? x.m / d : null;
}

const R = s => new RegExp(s.replace(/NUM/g, NUM_SRC), 'i');
const UNIT = [
  // [unit, test(before, after)]
  ['plus', (b, a) => /^\+/.test(a)],
  ['percent', (b, a) => R('^\\s?%').test(a) || R('^\\s?(?:[–-]|to)\\s?NUM\\s?%').test(a)],
  ['usd', (b, a) => /\$\s?$/.test(b) || /^\s?USD\b/.test(a)],
  ['age', (b, a) => /\bages?\s$/i.test(b) || R('\\bages?\\s+NUM\\s?(?:[–-]|to|and)\\s?$').test(b) || /^\s?years?(?:\s|-)(?:old|of age)/i.test(a) || R('^\\s?(?:[–-]|to|and)\\s?NUM\\s?years?(?:\\s|-)old').test(a)],
  ['robux', (b, a) => /^(?:\*\*)?\s?(?:earned\s)?robux\b/i.test(a) || R('^\\s?(?:and|to|[–-])\\s?NUM\\s?(?:earned\\s)?robux\\b').test(a)],
  ['rate', (b, a) => /\brate\s(?:of|was|is)\s$/i.test(b) || /^\s?per 1 Earned Robux/i.test(a) || /^\s?exchange rate/i.test(a)],
  ['duration', (b, a) => /^(?:\s|-)(?:days?|hours?|minutes?|seconds?|weeks?|months?|years?)\b/i.test(a) || R('^\\s?(?:[–-]|to|and|or)\\s?NUM(?:\\s|-)(?:days?|hours?|minutes?|seconds?|weeks?|months?|years?)\\b').test(a)],
];

// mentions of one prose line: [{start, end, text, unit, value}]
function mentions(line, code = []) {
  const out = [];
  NUM_RE.lastIndex = 0;
  let m;
  while ((m = NUM_RE.exec(line))) {
    if (code.some(([a, z]) => m.index >= a && m.index < z)) continue;
    const b = line.slice(0, m.index), a = line.slice(m.index + m[0].length);
    for (const [unit, t] of UNIT) if (t(b, a)) { out.push({ start: m.index, end: m.index + m[0].length, text: m[0], unit, value: dec(m[0]) }); break; }
  }
  return out;
}

module.exports = { proseLines, normaliseLine, mentions, dec, eqv, le, mul, ofNat, pctOf, toInt, NUM_SRC };
