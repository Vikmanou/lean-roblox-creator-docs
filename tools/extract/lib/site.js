// Site structure (M6: S1–S9). Facts only: the links, assets, imports, anchors, front matter and
// navigation entries of the source files, each with its line and its candidate targets. Whether
// a target exists, an anchor is defined or a sequence is consistent is decided in Lean (D4).
// The rules are MILESTONE.md D32; tools/independent re-implements them on its own parser path.
'use strict';
const path = require('path');
const yaml = require('js-yaml');
const { fences } = require('./pages');

const P = path.posix;
const EN = 'content/en-us';
const NAV = 'content/common/navigation';

// ---------------------------------------------------------------- prose

// JavaScript of one line -> { code (strings and comments removed), strings: [contents] }.
// `block` carries an open `/* */` comment across lines ({ open: bool }).
function jsLine(l, block) {
  let code = '';
  const strings = [];
  let i = 0;
  while (i < l.length) {
    if (block.open) {
      const j = l.indexOf('*/', i);
      if (j < 0) return { code, strings };
      block.open = false; i = j + 2; continue;
    }
    const c = l[i];
    if (c === '/' && l[i + 1] === '/') break;
    if (c === '/' && l[i + 1] === '*') { block.open = true; i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, s = '';
      while (j < l.length && l[j] !== c) { if (l[j] === '\\' && j + 1 < l.length) { s += l[j + 1]; j += 2; } else s += l[j++]; }
      strings.push(s);
      code += c + c; // keep an empty literal so `key: '…'` stays recognisable
      i = j + 1; continue;
    }
    code += c; i++;
  }
  return { code, strings };
}
const depthOf = code => { let d = 0; for (const c of code) d += '([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0; return d; };

// MDX code regions of markdown lines (outside fences and front matter): ESM blocks (a line
// starting with `import` or `export`, up to the first blank line where the brackets balance) and
// top-level expressions (a line starting with `{` that is not a `{/*` comment, up to the line
// where its brackets balance).
function codeRegions(lines, inFence, start) {
  const code = new Array(lines.length).fill(false);
  for (let i = start; i < lines.length; i++) {
    if (inFence[i]) continue;
    const block = { open: false };
    if (/^(?:import|export)\s/.test(lines[i])) {
      let d = 0, j = i;
      for (; j < lines.length && !(lines[j].trim() === '' && d <= 0); j++) { d += depthOf(jsLine(lines[j], block).code); code[j] = true; }
      i = j;
    } else if (/^\{(?!\/\*)/.test(lines[i])) {
      let d = 0, j = i;
      do { d += depthOf(jsLine(lines[j], block).code); code[j] = true; j++; } while (j < lines.length && d > 0);
      i = j - 1;
    }
  }
  return code;
}

// A markdown file -> { prose, code }: per line, the rendered prose (everything else blanked:
// front matter if `fm`, fenced code, `<!-- -->` and `{/* */}` comments, which may span lines,
// inline code spans, MDX code regions) and, for lines of MDX code regions, their JavaScript
// ({ code, strings }) or null.
function proseLines(text, fm) {
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''));
  const { inFence } = fences(text);
  const out = lines.slice();
  let start = 0;
  if (fm) {
    const end = frontMatterEnd(lines);
    for (let i = 0; i < end; i++) out[i] = '';
    start = end;
  }
  const isCode = fm ? codeRegions(lines, inFence, start) : new Array(lines.length).fill(false);
  const js = new Array(lines.length).fill(null);
  const block = { open: false };
  for (let i = start; i < lines.length; i++) if (isCode[i]) { js[i] = jsLine(lines[i], block); out[i] = ''; }
  let close = null; // the closing delimiter of an open comment
  for (let i = start; i < lines.length; i++) {
    if (inFence[i] || isCode[i]) { if (inFence[i]) out[i] = ''; continue; }
    let l = lines[i], r = '';
    while (l.length > 0) {
      if (close !== null) {
        const j = l.indexOf(close);
        if (j < 0) { l = ''; break; }
        l = l.slice(j + close.length); close = null;
        continue;
      }
      const a = l.indexOf('<!--'), b = l.indexOf('{/*');
      const j = a < 0 ? b : b < 0 ? a : Math.min(a, b);
      if (j < 0) { r += l; break; }
      r += l.slice(0, j);
      close = j === a ? '-->' : '*/}';
      l = l.slice(j + 4 - (j === a ? 0 : 1));
    }
    out[i] = r;
  }
  return { prose: out, js };
}

// Number of lines of the front matter block (0 if none): `---` on line 1 up to the next `---`.
function frontMatterEnd(lines) {
  if (lines.length === 0 || lines[0].trim() !== '---') return 0;
  for (let i = 1; i < lines.length; i++) if (lines[i].trim() === '---') return i + 1;
  return 0;
}

const LINK = /(?<!!)\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*<?((?:[^()\s>]|\([^()\s>]*\))*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const IMAGE = /!\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*<?((?:[^()\s>]|\([^()\s>]*\))*)/g;
const REFDEF = /^\s*\[[^\]]+\]:\s*<?([^\s>]+)/;
const HREF = /\bhref\s*[=:]\s*(["'])(.*?)\1/g;
const ASSET_ATTR = /\b(?:src|poster|image|media)\s*[=:]\s*(["'])(.*?)\1/g;

// A prose line without its inline code spans.
const noCode = l => l.replace(/`[^`]*`/g, '');
// The string literal of a JS line whose (emptied) quotes end at `pos`.
const stringEndingAt = (x, pos) => x.strings[(x.code.slice(0, pos - 2).match(/(["'`])\1/g) || []).length];
const JS_HREF = /\bhref\s*[=:]\s*(["'`])\1/g;
const JS_ASSET = /\b(?:src|poster|image|media)\s*[=:]\s*(["'`])\1/g;

// Links, assets and imports of a file's lines ({ prose, js } of proseLines): [{ line, url, js }].
// Prose: markdown links, images and reference definitions, `href`/`src`/`poster`/`image`/`media`
// attributes. MDX code: the same attributes and properties with a string value, markdown links
// and images inside string literals, and `import … from '…'` (`js: true`: written in code).
function references({ prose, js }) {
  const links = [], assets = [], imports = [];
  prose.forEach((raw, i) => {
    const line = i + 1;
    const l = noCode(raw);
    for (const m of l.matchAll(LINK)) links.push({ line, url: m[1], js: false });
    const d = REFDEF.exec(l);
    if (d) links.push({ line, url: d[1], js: false });
    for (const m of l.matchAll(HREF)) links.push({ line, url: m[2], js: false });
    for (const m of l.matchAll(IMAGE)) assets.push({ line, url: m[1], js: false });
    for (const m of l.matchAll(ASSET_ATTR)) assets.push({ line, url: m[2], js: false });
  });
  // A markdown link whose text runs over a line break (within a paragraph), at its first line.
  const joined = prose.map(noCode).join('\n');
  for (const m of joined.matchAll(LINK)) {
    if (!m[0].includes('\n') || /\n[ \t]*\n/.test(m[0])) continue;
    links.push({ line: joined.slice(0, m.index).split('\n').length, url: m[1], js: false });
  }
  js.forEach((x, i) => {
    if (x === null) return;
    const line = i + 1;
    for (const m of x.code.matchAll(JS_HREF)) links.push({ line, url: stringEndingAt(x, m.index + m[0].length), js: true });
    for (const m of x.code.matchAll(JS_ASSET)) assets.push({ line, url: stringEndingAt(x, m.index + m[0].length), js: true });
    for (const s of x.strings) {
      for (const m of s.matchAll(LINK)) links.push({ line, url: m[1], js: true });
      for (const m of s.matchAll(IMAGE)) assets.push({ line, url: m[1], js: true });
    }
    if (/^import\s/.test(x.code)) { const s = x.strings[x.strings.length - 1]; if (s !== undefined) imports.push({ line, url: s, js: true }); }
  });
  return { links, assets, imports };
}

// ---------------------------------------------------------------- anchors

const ENTITY = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decodeEntities = s => s.replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITY[e]);
// The rendered text of an ATX heading's content.
const headingText = h => h
  .replace(/\s+#+\s*$/, '')
  .replace(/`([^`]*)`/g, '$1')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]*>/g, '')
  .trim();
// GitHub's slug: lower case, drop every character that is not a letter, mark, number, space,
// `-` or `_`, then each space becomes `-`.
const slug = text => decodeEntities(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').replace(/ /g, '-');

// Anchors defined by prose lines: heading slugs (repeats get `-1`, `-2`, …) and `id="…"`
// attributes. `indent`: headings may be indented (YAML block scalars).
function anchorsOf({ prose, js }, indent) {
  const out = [], seen = new Map();
  const H = indent ? /^\s+#{1,6}\s+(.*)$/ : /^#{1,6}\s+(.*)$/;
  for (const l of prose) {
    const h = H.exec(l);
    if (h) {
      const s = slug(headingText(h[1]));
      const n = seen.get(s);
      if (n === undefined) { seen.set(s, 0); out.push(s); } else { seen.set(s, n + 1); out.push(`${s}-${n + 1}`); }
    }
    for (const m of noCode(l).matchAll(/\bid\s*=\s*(["'])(.*?)\1/g)) if (m[2] !== '') out.push(m[2]);
  }
  // JSX in MDX code regions: `id="…"` attributes.
  for (const x of js) {
    if (x === null) continue;
    for (const m of x.code.matchAll(/\bid\s*=\s*(["'`])\1/g)) {
      const s = stringEndingAt(x, m.index + m[0].length);
      if (s) out.push(s);
    }
  }
  return out;
}

// ---------------------------------------------------------------- targets

// A URL as written -> null (external: not checked) or { abs, path (decoded, no query or
// fragment), frag (undefined without `#`) }. Links to this site written as full URLs
// (`https://create.roblox.com/docs[/<locale>]/…`) are routes; the locale segment is dropped.
function parseUrl(url) {
  let u = url.trim();
  const self = /^https?:\/\/create\.roblox\.com\/docs(?:\/[a-z]{2}-[a-z]{2})?(?=[/?#]|$)(.*)$/i.exec(u);
  if (self) u = self[1].startsWith('/') ? self[1] : '/' + self[1];
  else if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return null;
  const h = u.indexOf('#');
  const frag = h < 0 ? undefined : u.slice(h + 1);
  let p = (h < 0 ? u : u.slice(0, h)).replace(/\?.*$/, '');
  try { p = decodeURIComponent(p); } catch { /* keep as written */ }
  return { abs: p.startsWith('/'), path: p, frag };
}

// Candidate targets of a path, in resolution order: the file `<base>`, `<base>.md`,
// `<base>/index.md`, `<base>.yaml`, then the route `route:<site path>` (for a base inside
// content/en-us). `base` is the path joined to content/en-us (absolute) or to `dir` (relative).
function candidates(p, abs, dir) {
  let base = P.normalize(abs ? P.join(EN, p) : P.join(dir, p));
  if (base.length > 1 && base.endsWith('/')) base = base.slice(0, -1);
  const out = [base, base + '.md', base + '/index.md', base + '.yaml'];
  if (base === EN) out.push('route:/');
  else if (base.startsWith(EN + '/')) out.push('route:' + base.slice(EN.length));
  return out;
}

// Truncate candidates after the first one that exists (the rest cannot matter to resolution).
function upToFirst(cands, exists) {
  const i = cands.findIndex(exists);
  return i < 0 ? cands : cands.slice(0, i + 1);
}

// ---------------------------------------------------------------- front matter

const TYPES = ['string', 'boolean', 'number', 'null', 'list<string>', 'list', 'object', 'date'];
function typeOf(v) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return v.every(x => typeof x === 'string') ? 'list<string>' : 'list';
  if (v instanceof Date) return 'date';
  if (typeof v === 'object') return 'object';
  return typeof v;
}
const lenOf = v => (typeof v === 'string' ? [...v.trim()].length : Array.isArray(v) ? v.length : 0);

// Front matter of markdown text -> { entries: [{ line, key, type, len }], value: object,
// lineOf(key), itemLines(key) } or null.
function frontMatter(text) {
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''));
  const end = frontMatterEnd(lines);
  if (end === 0) return null;
  const value = yaml.load(lines.slice(1, end - 1).join('\n')) || {};
  const keyLine = new Map();
  for (let i = 1; i < end - 1; i++) {
    const m = /^([A-Za-z_][\w-]*)\s*:/.exec(lines[i]);
    if (m && !keyLine.has(m[1])) keyLine.set(m[1], i + 1);
  }
  const entries = Object.entries(value).map(([key, v]) => {
    if (!keyLine.has(key)) throw new Error(`front matter key ${key} not found on a line`);
    return { line: keyLine.get(key), key, type: typeOf(v), len: lenOf(v) };
  });
  // Lines of the nested items of a key (list items or `  src:`), in order.
  const nested = (key, re) => {
    const out = [];
    const k = keyLine.get(key) - 1; // index of the key's line
    for (let i = k + 1; i < end - 1 && /^(?:\s|-\s)/.test(lines[i]); i++) if (re.test(lines[i])) out.push(i + 1);
    return out;
  };
  return { entries, value, line: k => keyLine.get(k), nested };
}

// ---------------------------------------------------------------- navigation

// A navigation file -> { entries: [{ key, value, line }] for path/source/navigation/include,
// sections: [[{ line, title }]] }. Lines come from the text: the n-th `key:` line holds the
// n-th value of that key in document order (checked).
function navigation(text) {
  const doc = yaml.load(text);
  const keys = ['path', 'source', 'navigation', 'include', 'title'];
  const lines = text.split('\n');
  const lineQueue = Object.fromEntries(keys.map(k => [k, []]));
  lines.forEach((l, i) => {
    const m = /^\s*(?:-\s+)*([A-Za-z]+):/.exec(l);
    if (m && keys.includes(m[1])) lineQueue[m[1]].push(i + 1);
  });
  const taken = Object.fromEntries(keys.map(k => [k, 0]));
  const lineOf = k => {
    const n = lineQueue[k][taken[k]++];
    if (n === undefined) throw new Error(`navigation: more ${k} values than ${k}: lines`);
    return n;
  };
  const entries = [], sections = [];
  const visit = v => {
    if (Array.isArray(v)) {
      const titled = [];
      for (const x of v) {
        if (x && typeof x === 'object' && !Array.isArray(x)) {
          for (const [k, y] of Object.entries(x)) {
            if (k === 'title' && typeof y === 'string') titled.push({ line: lineOf('title'), title: y });
            else if (k === 'title') lineOf('title');
            else if (keys.includes(k) && typeof y === 'string') entries.push({ key: k, value: y, line: lineOf(k) });
            else if (keys.includes(k)) lineOf(k);
            visit(y);
          }
        } else visit(x);
      }
      if (titled.length > 0) sections.push(titled);
    } else if (v && typeof v === 'object') {
      for (const [k, y] of Object.entries(v)) {
        if (k === 'title') lineOf('title');
        else if (keys.includes(k) && typeof y === 'string') entries.push({ key: k, value: y, line: lineOf(k) });
        else if (keys.includes(k)) lineOf(k);
        visit(y);
      }
    }
  };
  visit(doc);
  for (const k of keys) if (taken[k] !== lineQueue[k].length) throw new Error(`navigation: ${k}: lines and values differ`);
  return { entries, sections };
}

module.exports = {
  EN, NAV, proseLines, frontMatterEnd, references, anchorsOf, slug, parseUrl, candidates, upToFirst,
  TYPES, frontMatter, navigation,
};
