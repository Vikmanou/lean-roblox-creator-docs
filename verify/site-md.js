// Independent verifier, site family: markdown/MDX scanner (MILESTONE.md D32).
// Written from the specification only. Input: an array of {text, line} source lines.
// Output: links, assets, imports, headings and id attributes with their 1-based lines.
'use strict';

const ATTR_KINDS = { href: 'link', src: 'asset', poster: 'asset', image: 'asset', media: 'asset' };

// Replace inline code spans by spaces (same length), so positions and other text survive.
function blankInlineCode(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '\\' && i + 1 < s.length) { out += s[i] + s[i + 1]; i += 2; continue; }
    if (s[i] === '`') {
      let j = i; while (j < s.length && s[j] === '`') j++;
      const run = j - i;
      // find a closing run of exactly the same length
      let k = j, close = -1;
      while (k < s.length) {
        if (s[k] === '`') {
          let m = k; while (m < s.length && s[m] === '`') m++;
          if (m - k === run) { close = k; break; }
          k = m;
        } else k++;
      }
      if (close < 0) { out += s.slice(i, j); i = j; continue; }
      out += ' '.repeat(close + run - i);
      i = close + run;
      continue;
    }
    out += s[i]; i++;
  }
  return out;
}

// Parse a link destination starting at s[i] (just after "(").
function parseDest(s, i) {
  while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  if (s[i] === '<') {
    const j = s.indexOf('>', i);
    if (j < 0) return null;
    return s.slice(i + 1, j);
  }
  let depth = 0, j = i;
  while (j < s.length) {
    const c = s[j];
    if (c === '\\' && j + 1 < s.length) { j += 2; continue; }
    if (c === ' ' || c === '\t') break;
    if (c === '(') depth++;
    else if (c === ')') { if (depth === 0) break; depth--; }
    j++;
  }
  if (j >= s.length && depth >= 0 && s[j] !== ')') {
    // unterminated on this line: still a destination if non-empty
  }
  return s.slice(i, j);
}

// Is the "]" at index b closing a "[" preceded by "!"? Search backwards with nesting.
function isImageAt(s, b) {
  let depth = 0;
  for (let k = b - 1; k >= 0; k--) {
    const c = s[k];
    if (k > 0 && s[k - 1] === '\\') continue;
    if (c === ']') depth++;
    else if (c === '[') {
      if (depth === 0) return { found: true, image: k > 0 && s[k - 1] === '!' };
      depth--;
    }
  }
  return { found: false, image: false };
}

function scanLinksInText(s, line, push, ctx) {
  // markdown links and images: every unescaped "](" occurrence
  let from = 0;
  for (;;) {
    const p = s.indexOf('](', from);
    if (p < 0) break;
    from = p + 2;
    if (p > 0 && s[p - 1] === '\\') continue;
    const dest = parseDest(s, p + 2);
    if (dest === null) continue;
    let im = isImageAt(s, p);
    if (!im.found && ctx && ctx.prev) {
      const joined = ctx.prev + '\n' + s.slice(0, p);
      const r = isImageAt(joined, joined.length);
      im = r;
    }
    push(im.image ? 'asset' : 'link', dest.trim(), line);
  }
}

function scanAttrs(s, line, push, code) {
  const re = code
    ? /(?<![\w$.-])(href|src|poster|image|media)\s*[:=]\s*(?:\{\s*)?(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g
    : /(?<![\w$.-])(href|src|poster|image|media)\s*=\s*(?:\{\s*)?(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
  let m;
  while ((m = re.exec(s))) {
    const v = m[2] ?? m[3] ?? m[4];
    if (m[4] !== undefined && v.includes('${')) continue;
    push(ATTR_KINDS[m[1]], v.trim(), line);
  }
}

function scanIds(s, line, out) {
  const re = /(?<![\w$.-])id\s*=\s*(?:\{\s*)?(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
  let m;
  while ((m = re.exec(s))) {
    const v = m[1] ?? m[2] ?? m[3];
    if (m[3] !== undefined && v.includes('${')) continue;
    out.push({ line, id: v });
  }
}

// A minimal JS lexer for MDX code regions: string literals ('…', "…", `…`), regex literals and
// line comments. Returns string literal values and the bracket balance outside literals.
function lexCode(s) {
  const strings = [];
  let d = 0, i = 0, prev = '';
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') break;
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, v = '';
      while (j < s.length && s[j] !== c) { if (s[j] === '\\') { v += s[j + 1] || ''; j += 2; continue; } v += s[j]; j++; }
      strings.push(v);
      i = j + 1; prev = c; continue;
    }
    if (c === '/' && s[i + 1] !== '*' && (prev === '' || '(,=:[!&|?{};'.includes(prev))) {
      // regex literal: up to the closing unescaped "/" outside a character class
      let j = i + 1, cls = false;
      while (j < s.length) {
        if (s[j] === '\\') { j += 2; continue; }
        if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false;
        else if (s[j] === '/' && !cls) break;
        j++;
      }
      if (j < s.length) { i = j + 1; prev = '/'; continue; }
    }
    if (c === '(' || c === '[' || c === '{') d++;
    else if (c === ')' || c === ']' || c === '}') d--;
    if (c !== ' ' && c !== '\t') prev = c;
    i++;
  }
  return { strings, d };
}
const stringLiterals = s => lexCode(s).strings;
const bracketDelta = s => lexCode(s).d;

// Main scanner. opts.mdx: ESM blocks and top-level expressions are code regions.
function scan(lines, opts = {}) {
  const res = { links: [], assets: [], imports: [], headings: [], ids: [] };
  const push = (kind, url, line, code) => {
    if (kind === 'link') res.links.push({ url, line, code: !!code });
    else res.assets.push({ url, line, code: !!code });
  };
  let fence = null;          // {ch, len}
  let comment = null;        // 'html' | 'mdx'
  let code = null;           // {depth, esm}
  let prevProse = '';
  for (let idx = 0; idx < lines.length; idx++) {
    const { text, line } = lines[idx];
    // fenced code
    if (fence) {
      const m = /^\s*(`{3,}|~{3,})\s*$/.exec(text);
      if (m && m[1][0] === fence.ch && m[1].length >= fence.len) fence = null;
      continue;
    }
    if (!comment && !code) {
      const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(text);
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) { fence = { ch: m[1][0], len: m[1].length }; prevProse = ''; continue; }
    }
    // code regions (MDX)
    if (code) {
      scanCodeLine(text, line, push, res);
      code.depth += bracketDelta(text);
      if (code.esm) { if (code.depth <= 0 && (idx + 1 >= lines.length || lines[idx + 1].text.trim() === '')) code = null; }
      else if (code.depth <= 0) code = null;
      continue;
    }
    if (opts.mdx && !comment) {
      if (/^(import|export)\s/.test(text)) {
        const im = /^import\s+(?:[\w${},\s*]+?\s+from\s+)?['"]([^'"]+)['"]/.exec(text);
        if (im) res.imports.push({ line, spec: im[1] });
        const d = bracketDelta(text);
        scanCodeLine(text, line, push, res);
        const nextBlank = idx + 1 >= lines.length || lines[idx + 1].text.trim() === '';
        if (!(d <= 0 && nextBlank)) code = { depth: d, esm: true };
        prevProse = '';
        continue;
      }
      if (/^\{/.test(text) && !/^\{\/\*/.test(text)) {
        const d = bracketDelta(text);
        scanCodeLine(text, line, push, res);
        if (d > 0) code = { depth: d, esm: false };
        prevProse = '';
        continue;
      }
    }
    // comments
    let s = text;
    let out = '';
    let i = 0;
    while (i < s.length) {
      if (comment === 'html') {
        const j = s.indexOf('-->', i);
        if (j < 0) { out += ' '.repeat(s.length - i); i = s.length; break; }
        out += ' '.repeat(j + 3 - i); i = j + 3; comment = null; continue;
      }
      if (comment === 'mdx') {
        const j = s.indexOf('*/}', i);
        if (j < 0) { out += ' '.repeat(s.length - i); i = s.length; break; }
        out += ' '.repeat(j + 3 - i); i = j + 3; comment = null; continue;
      }
      const a = s.indexOf('<!--', i);
      const b = opts.mdx || true ? s.indexOf('{/*', i) : -1;
      let k = -1, kind = null;
      if (a >= 0 && (b < 0 || a < b)) { k = a; kind = 'html'; } else if (b >= 0) { k = b; kind = 'mdx'; }
      if (k < 0) { out += s.slice(i); break; }
      out += s.slice(i, k); i = k + 4 - (kind === 'mdx' ? 1 : 0); out += ' '.repeat(kind === 'mdx' ? 3 : 4); comment = kind;
    }
    const raw = out;
    if (raw.trim() === '') { prevProse = ''; continue; }
    // headings (ATX)
    const h = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/.exec(raw);
    if (h) res.headings.push({ line, text: (h[2] || '').trim() });
    const t = blankInlineCode(raw);
    // reference definitions
    const rd = /^ {0,3}\[([^\]]+)\]:\s*<?([^\s>]+)>?/.exec(t);
    if (rd) push('link', rd[2], line);
    scanLinksInText(t, line, push, { prev: prevProse });
    scanAttrs(t, line, push, false);
    scanIds(t, line, res.ids);
    prevProse = t;
  }
  return res;
}

function scanCodeLine(text, line, push, res) {
  scanAttrs(text, line, (k, u, l) => push(k, u, l, true), true);
  scanIds(text, line, res.ids);
  for (const lit of stringLiterals(text)) scanLinksInText(lit, line, (k, u, l) => push(k, u, l, true), null);
}

// GitHub heading slugs (github-slugger): lowercase, drop punctuation and symbols except "-" and "_",
// spaces become "-"; repeats get "-1", "-2", ….
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', times: '×' };
function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    const v = ENT[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}
function headingText(md) {
  let s = md;
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/`/g, '');
  s = decodeEntities(s);
  return s;
}
function slug(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
}
function slugs(headings) {
  const seen = new Map();
  const out = [];
  for (const h of headings) {
    const base = slug(headingText(h.text));
    let s = base;
    if (seen.has(base)) {
      let n = seen.get(base);
      do { n++; s = base + '-' + n; } while (seen.has(s));
      seen.set(base, n);
    }
    seen.set(s, seen.get(s) || 0);
    out.push(s);
  }
  return out;
}

module.exports = { scan, slugs, slug, headingText, decodeEntities, blankInlineCode };
