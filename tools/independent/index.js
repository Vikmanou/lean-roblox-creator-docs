// Independent extraction (MILESTONE.md D5). Computes the facts in `Gen/` by a different path
// than tools/extract and prints them as canonical JSON with names instead of ids; `lake exe
// roundtrip` must print the same bytes from the elaborated Gen definitions.
//
// Deliberately shares no code with tools/extract:
//   - files come from git's object database (`git ls-tree` + `git cat-file --batch`), not a
//     filesystem walk;
//   - YAML is parsed by the `yaml` package, not js-yaml;
//   - type strings, inline references and the JSON-schema walk are re-implemented here from
//     their specification, not imported. Only spec/*.json are shared *inputs*.
//
// Usage: node tools/independent/index.js [repoRoot=.]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const YAML = require('yaml');
const { site: siteFacts } = require('./site');
const { cloud: cloudFacts } = require('./cloud');
const { facts: factsOf, UNITS: F_UNITS } = require('./facts');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const git = (args, input) => execFileSync('git', ['-C', src, ...args], { input, maxBuffer: 1 << 30 });
const commit = git(['rev-parse', 'HEAD']).toString('utf8').trim();
const spec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'engine.json'), 'utf8'));

// path -> blob sha, for every file under content/ and tools/schemas/engine/.
const tree = new Map();
for (const line of git(['ls-tree', '-r', '--full-tree', 'HEAD', '--', 'content', 'tools/schemas/engine']).toString('utf8').split('\n')) {
  if (!line) continue;
  const tab = line.indexOf('\t');
  const [, type, sha] = line.slice(0, tab).split(' ');
  if (type === 'blob') tree.set(line.slice(tab + 1), sha);
}
const paths = [...tree.keys()];

const blobCache = new Map();
function readBlobs(ps) {
  const missing = [];
  for (const p of ps) {
    if (!tree.has(p)) throw new Error(`independent: missing blob in git tree: ${p}`);
    if (!blobCache.has(p)) missing.push(p);
  }
  if (missing.length > 0) {
    const out = git(['cat-file', '--batch'], missing.map(p => tree.get(p)).join('\n') + '\n');
    let pos = 0;
    for (const p of missing) {
      const nl = out.indexOf(10, pos);
      const size = Number(out.toString('utf8', pos, nl).split(' ')[2]);
      blobCache.set(p, out.toString('utf8', nl + 1, nl + 1 + size));
      pos = nl + 1 + size + 1;
    }
  }
  const res = new Map();
  for (const p of ps) res.set(p, blobCache.get(p));
  return res;
}

// ------------------------------------------------------------------ manifest counts
const under = (dir, ext) => p => p.startsWith(dir) && ext.test(p);
const eng = 'content/en-us/reference/engine/';
const categories = [
  ['cloud.specs', under('content/en-us/reference/cloud/', /\.json$/)],
  ['engine.classes', under(eng + 'classes/', /\.yaml$/)],
  ['engine.datatypes', under(eng + 'datatypes/', /\.yaml$/)],
  ['engine.enums', under(eng + 'enums/', /\.yaml$/)],
  ['engine.globals', under(eng + 'globals/', /\.yaml$/)],
  ['engine.libraries', under(eng + 'libraries/', /\.yaml$/)],
  ['nav.files', under('content/common/navigation/', /\.ya?ml$/)],
  ['pages.md', under('content/en-us/', /\.md$/)],
];
const contentPaths = paths.filter(p => p.startsWith('content/'));

// ------------------------------------------------------------------ type strings
// Character-level recursive descent over the grammar of the reference's type notation.
function typeTokens(s) {
  let i = 0;
  const names = [];
  const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const look = t => { skip(); return s.startsWith(t, i); };
  const eat = t => { if (!look(t)) throw new SyntaxError(t); i += t.length; };
  const nameAt = () => { skip(); const m = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/.exec(s.slice(i)); return m ? m[0] : null; };
  // A name followed by ':' (a parameter or table field label).
  const labelAhead = () => {
    const n = nameAt(); if (n === null) return false;
    let j = i + n.length; while (j < s.length && /\s/.test(s[j])) j++;
    return s[j] === ':';
  };
  const skipLabel = () => { const n = nameAt(); i += n.length; eat(':'); };
  function ty() { postfix(); while (look('|') || look('&')) { i++; postfix(); } }
  function postfix() { atom(); while (look('?')) i++; }
  function args(close) {
    if (look(close)) return;
    do { if (labelAhead()) skipLabel(); ty(); } while (look(',') && ++i);
  }
  function atom() {
    if (look('(')) { i++; args(')'); eat(')'); if (look('->')) { i += 2; ty(); } return; }
    if (look('{')) {
      i++;
      if (!look('}')) {
        tableField();
        while (look(',') || look(';')) { i++; if (look('}')) break; tableField(); }
      }
      eat('}'); return;
    }
    if (look('...')) { i += 3; if (nameAt() !== null || look('(') || look('{')) atom(); return; }
    if (look('"') || look("'")) {
      const q = s[i], j = s.indexOf(q, i + 1);
      if (j < 0) throw new SyntaxError('string'); i = j + 1; return;
    }
    const n = nameAt();
    if (n === null) throw new SyntaxError('atom');
    i += n.length;
    const m = /^Enum\.([A-Za-z_]\w*)$/.exec(n);
    names.push(m ? [true, m[1]] : [false, n]);
    if (look('<')) { i++; args('>'); eat('>'); }
  }
  function tableField() {
    if (look('[')) { i++; ty(); eat(']'); eat(':'); ty(); return; }
    if (labelAhead()) skipLabel();
    ty();
  }
  try {
    skip();
    if (i === s.length) throw new SyntaxError('empty');
    ty(); skip();
    if (i !== s.length) throw new SyntaxError('trailing');
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return [[false, s]];
  }
  return names;
}

// ------------------------------------------------------------------ inline references
const KIND_OF = { Class: 'class', Datatype: 'datatype', Enum: 'enum', Global: 'global', Library: 'library' };
// Code spans as CommonMark reads them: a backtick string opens, the next backtick string of the
// same length closes (none: the opener is plain text); newlines read as spaces, and a single
// space is removed from both ends when both ends are spaces and something else is inside.
function spansOf(text) {
  const runs = [];
  for (let k = 0; k < text.length;) {
    if (text[k] !== '\x60') { k++; continue; }
    let e = k;
    while (e < text.length && text[e] === '\x60') e++;
    runs.push([k, e - k]);
    k = e;
  }
  const out = [];
  let a = 0;
  while (a < runs.length) {
    const b = runs.findIndex((r, i) => i > a && r[1] === runs[a][1]);
    if (b < 0) { a++; continue; }
    let body = text.slice(runs[a][0] + runs[a][1], runs[b][0]).split('\r\n').join(' ').split('\n').join(' ');
    if (/^ [\s\S]* $/.test(body) && /[^ ]/.test(body)) body = body.slice(1, body.length - 1);
    out.push(body);
    a = b + 1;
  }
  return out;
}
function inlineRefs(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const body of spansOf(text)) {
    const dot = body.indexOf('.');
    if (dot <= 0 || !Object.prototype.hasOwnProperty.call(KIND_OF, body.slice(0, dot))) continue;
    const kind = KIND_OF[body.slice(0, dot)];
    let target = body.slice(dot + 1).split('|')[0];
    if (target.endsWith(')')) { const k = target.lastIndexOf('('); if (k >= 0 && !target.slice(k + 1, -1).includes('(')) target = target.slice(0, k); }
    const m = /^(\w+)(?:[.:](\w+))?$/.exec(target);
    out.push(m ? { kind, type: m[1], member: m[2] === undefined ? null : m[2] } : { kind, type: target, member: null });
  }
  return out;
}

// ------------------------------------------------------------------ schemas
const SCHEMA_OF = { classes: 'classes.json', datatypes: 'datatypes.json', enums: 'enums.json', globals: 'globals.json', libraries: 'libraries.json' };
const schemaBlobs = readBlobs(Object.values(SCHEMA_OF).map(f => 'tools/schemas/engine/' + f));
const schemas = new Map(Object.values(SCHEMA_OF).map(f => [f, JSON.parse(schemaBlobs.get('tools/schemas/engine/' + f))]));

const allowedByNode = new Map();
for (const [file, sch] of schemas) {
  const stack = [[sch, '#']];
  while (stack.length) {
    const [n, ptr] = stack.pop();
    if (n === null || typeof n !== 'object') continue;
    if (!Array.isArray(n) && Array.isArray(n.enum)) allowedByNode.set(file + ptr, n.enum);
    const entries = Array.isArray(n) ? n.map((v, k) => [String(k), v]) : Object.entries(n).filter(([k]) => k !== 'enum');
    for (const [k, v] of entries) stack.push([v, `${ptr}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`]);
  }
}

function ptrGet(sch, ref) {
  return ref.slice(2).split('/').reduce((o, seg) => o[seg.replace(/~1/g, '/').replace(/~0/g, '~')], sch);
}
function typeOfJson(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v === 'number' ? 'number' : typeof v;
}
// Values at enum nodes, as [path, nodeId, value].
function enumHits(file, sch, doc) {
  const out = [];
  const visit = (node, ptr, v, pth) => {
    while (node && typeof node.$ref === 'string') { ptr = node.$ref; node = ptrGet(sch, ptr); }
    if (!node || typeof node !== 'object') return;
    if (node.allOf) node.allOf.forEach((s, k) => visit(s, `${ptr}/allOf/${k}`, v, pth));
    if (node.anyOf) node.anyOf.forEach((s, k) => {
      let d = s; while (d && typeof d.$ref === 'string') d = ptrGet(sch, d.$ref);
      const t = d && d.type;
      if (t === undefined || t === typeOfJson(v) || (t === 'integer' && Number.isInteger(v))) visit(s, `${ptr}/anyOf/${k}`, v, pth);
    });
    if (node.enum && typeof v === 'string') out.push([pth, file + ptr, v]);
    if (Array.isArray(v)) { if (node.items && !Array.isArray(node.items)) v.forEach((x, k) => visit(node.items, `${ptr}/items`, x, [...pth, k])); }
    else if (v && typeof v === 'object' && node.properties) {
      for (const k of Object.keys(v)) {
        if (Object.prototype.hasOwnProperty.call(node.properties, k)) {
          const esc = k.replace(/~/g, '~0').replace(/\//g, '~1');
          visit(node.properties[k], `${ptr}/properties/${esc}`, v[k], [...pth, k]);
        }
      }
    }
  };
  visit(sch, '#', doc, []);
  return out;
}

// ------------------------------------------------------------------ engine types
const KINDS = [['classes', 'class'], ['datatypes', 'datatype'], ['enums', 'enum'], ['globals', 'global'], ['libraries', 'library']];
const MKINDS = ['properties', 'methods', 'events', 'callbacks', 'functions', 'constructors', 'constants', 'math_operations', 'items'];
const len = v => { if (typeof v !== 'string') return 0; let n = 0; for (const _ of v.trim()) n++; return n; };
const list = v => (Array.isArray(v) ? v.map(String) : []);
function collectRefs(pairs) {
  const seen = new Set(), out = [];
  for (const [field, text] of pairs) for (const r of inlineRefs(text)) {
    const id = JSON.stringify([field, r.kind, r.type, r.member]);
    if (!seen.has(id)) { seen.add(id); out.push({ field, ...r }); }
  }
  return out;
}

const types = [];
KINDS.forEach(([dir, kindKey], kind) => {
  const ps = contentPaths.filter(under(eng + dir + '/', /\.yaml$/));
  const blobs = readBlobs(ps);
  for (const p of ps) {
    const doc = YAML.parse(blobs.get(p));
    const t = {
      kind, kindKey, path: p, name: String(doc.name), file: path.posix.basename(p).replace(/\.yaml$/, ''),
      inherits: list(doc.inherits), descendants: list(doc.descendants), tags: list(doc.tags),
      depLen: len(doc.deprecation_message), summaryLen: len(doc.summary), values: [], members: [],
      refs: collectRefs([[0, doc.summary], [1, doc.description], [2, doc.deprecation_message]]),
    };
    const at = {};
    MKINDS.forEach((mk, mkind) => (doc[mk] || []).forEach((m, k) => {
      const name = String(m.name);
      let qual = null, sep = 0, short = name;
      const sp = mkind === 8 ? null : /^(.+)([.:])([^.:]+)$/.exec(name);
      if (sp) { qual = sp[1]; sep = sp[2] === '.' ? 1 : 2; short = sp[3]; }
      const tstrs = [];
      for (const f of ['type', 'type_a', 'type_b', 'return_type']) if (m[f] != null) tstrs.push(m[f]);
      for (const x of m.parameters || []) if (x.type != null) tstrs.push(x.type);
      for (const x of m.returns || []) if (x.type != null) tstrs.push(x.type);
      const mem = {
        mkind, qual, sep, short, tags: list(m.tags), depLen: len(m.deprecation_message), summaryLen: len(m.summary),
        types: tstrs.flatMap(typeTokens), values: [], value: mkind === 8 ? m.value : null,
        refs: collectRefs([[0, m.summary], [1, m.description], [2, m.deprecation_message],
          ...(m.parameters || []).map(x => [0, x.summary]), ...(m.returns || []).map(x => [0, x.summary])]),
      };
      t.members.push(mem);
      at[mk + '/' + k] = mem;
    }));
    for (const [pth, node, value] of enumHits(SCHEMA_OF[dir], schemas.get(SCHEMA_OF[dir]), doc)) {
      const owner = MKINDS.includes(pth[0]) && typeof pth[1] === 'number' ? at[pth[0] + '/' + pth[1]] : undefined;
      (owner || t).values.push([node, value]);
    }
    types.push(t);
  }
});

// Ancestor chains of classes by declared name, following the first parent.
const classByName = new Map(types.filter(t => t.kind === 0).map(t => [t.name, t]));
function ancestry(name) {
  const res = [];
  let n = name;
  while (classByName.has(n) && !res.includes(n)) { res.push(n); n = classByName.get(n).inherits[0]; }
  return res;
}
const cands = r => {
  if (r.member === null) return [r.kind + ':' + r.type];
  if (r.kind === 'class' && classByName.has(r.type)) return ancestry(r.type).map(n => `class:${classByName.get(n).file}.${r.member}`);
  return [`${r.kind}:${r.type}.${r.member}`];
};
for (const t of types) {
  t.key = `${t.kindKey}:${t.file}`;
  t.refs.forEach(r => { r.cands = cands(r); });
  for (const m of t.members) {
    m.key = `${t.kindKey}:${t.file}.${m.short}`;
    m.refs.forEach(r => { r.cands = cands(r); });
    m.overrides = t.kind === 0 ? ancestry(t.name).slice(1).map(n => `class:${classByName.get(n).file}.${m.short}`) : [];
  }
}

// ------------------------------------------------------------------ pages and code (M5)
// Re-implemented from the specification in the comments of tools/extract/lib/{pages,lua}.js.

// Lines without their line terminator.
const linesOf = text => text.split('\n').map(l => (l.endsWith('\r') ? l.slice(0, -1) : l));
// Leading run of spaces and tabs.
const indentLen = l => { let k = 0; while (k < l.length && (l[k] === ' ' || l[k] === '\t')) k++; return k; };
const tickRun = (l, k) => { let n = 0; while (l[k + n] === '`') n++; return n; };
// Code fences: [{ open, close (line indices, close = lines.length if unclosed), lang }].
function fenceBlocks(lines) {
  const res = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i], k = indentLen(l), n = tickRun(l, k);
    if (n >= 3 && !l.slice(k + n).includes('`')) {
      const info = l.slice(k + n).trim();
      const lang = (info === '' ? '' : info.split(/\s+/)[0]).toLowerCase();
      let c = i + 1;
      for (; c < lines.length; c++) {
        const lc = lines[c], kc = indentLen(lc), nc = tickRun(lc, kc);
        if (nc >= n && !/[^ \t]/.test(lc.slice(kc + nc))) break;
      }
      res.push({ open: i, close: c, lang });
      i = c + 1;
    } else i++;
  }
  return res;
}
const luaLang = lang => lang === 'lua' || lang === 'luau';

// Page references with their deprecation context.
function pageInlineRefs(text) {
  const lines = linesOf(text);
  const fenced = new Set();
  for (const f of fenceBlocks(lines)) for (let k = f.open; k <= Math.min(f.close, lines.length - 1); k++) fenced.add(k);
  // Paragraph ids: a new paragraph after every blank or fenced line; table rows stand alone.
  const parId = [];
  let cur = 0;
  for (let k = 0; k < lines.length; k++) {
    const l = lines[k];
    if (fenced.has(k) || l.trim() === '') { parId.push(null); cur++; continue; }
    const table = /^\s*\|/.test(l);
    if (table) cur++;
    parId.push(cur);
    if (table) cur++;
  }
  const deprecated = new Set();
  lines.forEach((l, k) => { if (parId[k] !== null && /deprecat|superseded|legacy/i.test(l)) deprecated.add(parId[k]); });
  const out = [];
  lines.forEach((l, k) => {
    if (parId[k] === null) return;
    let t = l.split('<code>').map((seg, s) => {
      if (s === 0) return seg;
      const e = seg.indexOf('</code>');
      return e >= 0 && !seg.slice(0, e).includes('<') ? '`' + seg.slice(0, e) + '`' + seg.slice(e + 7) : '<code>' + seg;
    }).join('');
    t = t.split('\\|').join('|');
    for (const r of inlineRefs(t)) out.push({ line: k + 1, ctx: deprecated.has(parId[k]), cands: cands(r) });
  });
  return out;
}

// Luau tokens.
const LUA_KW = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while continue'.split(' '));
const OPS = ['...', '..=', '//=', '::', '->', '==', '~=', '<=', '>=', '..', '+=', '-=', '*=', '/=', '%=', '^=', '//'];
const ESC = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '`': '`' };
function luaTokens(code, firstLine) {
  const toks = [];
  let p = 0, ln = firstLine;
  const longBracket = q => { // level of `[=*[` at q, or null
    if (code[q] !== '[') return null;
    let e = q + 1; while (code[e] === '=') e++;
    return code[e] === '[' ? e - q - 1 : null;
  };
  const closeLong = (from, level) => { // index after `]=*]`, counting lines
    const pat = ']' + '='.repeat(level) + ']';
    const at = code.indexOf(pat, from), end = at === -1 ? code.length : at + pat.length;
    ln += (code.slice(from, end).match(/\n/g) || []).length;
    return { end, bodyEnd: at === -1 ? code.length : at };
  };
  while (p < code.length) {
    const ch = code[p];
    if (ch === '\n') { ln++; p++; }
    else if (' \t\r\f\v'.includes(ch)) p++;
    else if (code.startsWith('--', p)) {
      const lv = longBracket(p + 2);
      if (lv !== null) p = closeLong(p + 4 + lv, lv).end;
      else { const e = code.indexOf('\n', p); p = e === -1 ? code.length : e; }
    } else if (ch === '"' || ch === "'" || ch === '`') {
      const at = ln;
      let q = p + 1, val = '';
      for (;;) {
        if (q >= code.length || code[q] === '\n' || code[q] === ch) break;
        if (code[q] === '\\' && q + 1 < code.length) {
          const e = code[q + 1];
          if (Object.prototype.hasOwnProperty.call(ESC, e)) { val += ESC[e]; q += 2; continue; }
          if (e === '\n') { val += '\n'; ln++; q += 2; continue; }
        }
        val += code[q]; q++;
      }
      toks.push({ k: ch === '`' ? 'interp' : 'str', v: val, ln: at });
      p = code[q] === ch ? q + 1 : q;
    } else if (longBracket(p) !== null) {
      const lv = longBracket(p), at = ln, start = p + lv + 2;
      const { end, bodyEnd } = closeLong(start, lv);
      toks.push({ k: 'str', v: code.slice(start, bodyEnd), ln: at });
      p = end;
    } else if (/[A-Za-z_]/.test(ch)) {
      const idRe = /[A-Za-z_][A-Za-z0-9_]*/y;
      idRe.lastIndex = p;
      const m = idRe.exec(code)[0];
      toks.push({ k: 'id', v: m, ln }); p += m.length;
    } else if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(code[p + 1] || ''))) {
      const m = /^[0-9A-Za-z_.]+/.exec(code.slice(p))[0];
      toks.push({ k: 'num', v: m, ln }); p += m.length;
    } else {
      let op = ch;
      for (const o of OPS) if (o.length > op.length && code.startsWith(o, p)) op = o;
      toks.push({ k: 'op', v: op, ln }); p += op.length;
    }
  }
  return toks;
}
const tk = (ts, j) => (j >= 0 && j < ts.length ? ts[j] : null);
const op = (t, v) => t !== null && t.k === 'op' && t.v === v;
const word = (t, v) => t !== null && t.k === 'id' && (v === undefined || t.v === v);
const ident = t => word(t) && !LUA_KW.has(t.v);
const callStart = t => op(t, '(') || op(t, '{') || (t !== null && t.k === 'str');
const ASSIGN_OPS = ['=', '+=', '-=', '*=', '/=', '%=', '^=', '..=', '//='];
function bindCounts(ts) {
  const c = new Map(), add = n => c.set(n, (c.get(n) || 0) + 1);
  let i = 0;
  while (i < ts.length) {
    const t = ts[i];
    if (word(t, 'local') && word(tk(ts, i + 1), 'function')) { i++; continue; }
    if (word(t, 'local') || word(t, 'for')) {
      let j = i + 1;
      while (ident(tk(ts, j))) {
        add(ts[j].v); j++;
        if (op(tk(ts, j), ':')) {
          let d = 0; j++;
          while (j < ts.length) {
            const x = ts[j];
            if (d <= 0 && (op(x, ',') || op(x, '=') || word(x, 'in') || x.ln !== ts[j - 1].ln)) break;
            if (['(', '{', '<', '['].some(b => op(x, b))) d++;
            else if ([')', '}', '>', ']'].some(b => op(x, b))) d--;
            j++;
          }
        }
        if (!op(tk(ts, j), ',')) break;
        j++;
      }
      i = j; continue;
    }
    if (word(t, 'function')) {
      let j = i + 1;
      if (ident(tk(ts, j)) && !op(tk(ts, j + 1), '.') && !op(tk(ts, j + 1), ':')) add(ts[j].v);
      while (j < ts.length && !op(ts[j], '(')) j++;
      j++;
      while (j < ts.length && !op(ts[j], ')')) {
        if (ident(ts[j]) && (op(ts[j - 1], '(') || op(ts[j - 1], ','))) add(ts[j].v);
        j++;
      }
      i = j + 1; continue;
    }
    if (ident(t) && !op(tk(ts, i - 1), '.') && !op(tk(ts, i - 1), ':')) {
      const names = [];
      let j = i;
      for (;;) {
        if (!ident(tk(ts, j))) break;
        names.push(ts[j].v); j++;
        if (!op(tk(ts, j), ',')) break;
        j++;
      }
      const a = tk(ts, j);
      if (a !== null && a.k === 'op' && ASSIGN_OPS.includes(a.v)) { names.forEach(add); i = j + 1; continue; }
    }
    i++;
  }
  return c;
}
// The globals reference: globals of class type and global functions.
const gClassOf = new Map(), gFunKeys = new Map();
for (const g of types.filter(t => t.kind === 3)) for (const m of g.members) {
  if (m.mkind === 0 && m.types.length === 1 && m.types[0][0] === false && classByName.has(m.types[0][1]) && !gClassOf.has(m.short)) gClassOf.set(m.short, m.types[0][1]);
  if (m.mkind === 4) gFunKeys.set(m.short, [...(gFunKeys.get(m.short) || []), m.key]);
}
const dtNames = new Set(types.filter(t => t.kind === 1).map(t => t.name));
const libNames = new Set(types.filter(t => t.kind === 4).map(t => t.name));
function codeUses(code, firstLine) {
  const ts = luaTokens(code, firstLine), b = bindCounts(ts), res = [];
  const isFree = j => ident(tk(ts, j)) && !b.has(ts[j].v) && !op(tk(ts, j - 1), '.') && !op(tk(ts, j - 1), ':');
  const sv = j => { const t = tk(ts, j); return t !== null && t.k === 'str' ? t.v : null; };
  const arg = j => (op(tk(ts, j), '(') ? sv(j + 1) : sv(j));
  const known = new Map();
  ts.forEach((t, i) => {
    if (!word(t, 'local') || !ident(tk(ts, i + 1)) || !op(tk(ts, i + 2), '=') || b.get(ts[i + 1].v) !== 1) return;
    const a = i + 3;
    let cls = null, last = -1;
    if (ident(tk(ts, a)) && op(tk(ts, a + 1), ':') && word(tk(ts, a + 2), 'GetService')) {
      if (op(tk(ts, a + 3), '(') && sv(a + 4) !== null && op(tk(ts, a + 5), ')')) { cls = sv(a + 4); last = a + 5; }
      else if (sv(a + 3) !== null) { cls = sv(a + 3); last = a + 3; }
    } else if (isFree(a) && gClassOf.has(ts[a].v)) { cls = gClassOf.get(ts[a].v); last = a; }
    if (cls === null) return;
    const nx = tk(ts, last + 1);
    if (nx !== null && (['.', ':', '(', '[', '{'].some(o => op(nx, o)) || nx.k === 'str')) return;
    known.set(ts[i + 1].v, cls);
  });
  const add = (line, kind, cs) => res.push({ line, kind, cands: cs });
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i];
    if (t.k !== 'id') continue;
    if ((t.v === 'GetService' || t.v === 'FindService') && op(tk(ts, i - 1), ':')) {
      const s = arg(i + 1);
      if (s !== null) add(t.ln, 0, [`class:${s}`]);
      continue;
    }
    if (!isFree(i)) continue;
    if (t.v === 'Instance' && op(tk(ts, i + 1), '.') && word(tk(ts, i + 2), 'new')) {
      const s = arg(i + 3);
      if (s !== null) add(t.ln, 1, [`class:${s}`]);
      continue;
    }
    if (t.v === 'Enum' && op(tk(ts, i + 1), '.') && word(tk(ts, i + 2))) {
      const item = op(tk(ts, i + 3), '.') && word(tk(ts, i + 4)) ? ts[i + 4].v : null;
      add(t.ln, 2, [item === null ? `enum:${ts[i + 2].v}` : `enum:${ts[i + 2].v}.${item}`]);
      continue;
    }
    const memberAccess = (op(tk(ts, i + 1), '.') || (op(tk(ts, i + 1), ':') && callStart(tk(ts, i + 3)))) && word(tk(ts, i + 2));
    if (memberAccess && dtNames.has(t.v)) { add(t.ln, 3, [`datatype:${t.v}.${ts[i + 2].v}`]); continue; }
    if (memberAccess && libNames.has(t.v)) { add(t.ln, 3, [`library:${t.v}.${ts[i + 2].v}`]); continue; }
    if (callStart(tk(ts, i + 1)) && gFunKeys.has(t.v)) add(t.ln, 4, gFunKeys.get(t.v));
  }
  for (let i = 1; i < ts.length; i++) {
    if (!op(ts[i], ':') || !word(tk(ts, i + 1))) continue;
    const r = ts[i - 1];
    let cls = null;
    if (ident(r) && !op(tk(ts, i - 2), '.') && !op(tk(ts, i - 2), ':')) {
      if (known.has(r.v)) cls = known.get(r.v);
      else if (isFree(i - 1) && gClassOf.has(r.v)) cls = gClassOf.get(r.v);
    } else {
      // `…:GetService("X")` / `…:GetService "X"` immediately before the `:`
      let s = op(r, ')') ? i - 2 : i - 1;
      if (sv(s) !== null) {
        let k = s - 1;
        if (op(tk(ts, k), '(')) k--;
        if (word(tk(ts, k), 'GetService') && op(tk(ts, k - 1), ':')) cls = sv(s);
      }
    }
    if (cls === null || !callStart(tk(ts, i + 2))) continue;
    add(ts[i + 1].ln, 3, cands({ kind: 'class', type: cls, member: ts[i + 1].v }));
  }
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  return res.sort((x, y) => x.line - y.line || x.kind - y.kind || cmp(x.cands.join('\n'), y.cands.join('\n')));
}

const sources = [];
const mdPaths = contentPaths.filter(under('content/en-us/', /\.md$/));
const mdBlobs = readBlobs(mdPaths);
for (const p of mdPaths) {
  const text = mdBlobs.get(p), lines = linesOf(text);
  sources.push({
    page: p, refs: pageInlineRefs(text),
    blocks: fenceBlocks(lines).filter(f => luaLang(f.lang))
      .map(f => ({ owner: [], uses: codeUses(lines.slice(f.open + 1, f.close).join('\n'), f.open + 2) })),
  });
}
// Engine files: the owner of a block is the member list item whose source range holds it.
const engPaths = types.map(t => t.path);
const engBlobs = readBlobs(engPaths);
for (const t of types) {
  const text = engBlobs.get(t.path), lines = linesOf(text);
  const fs_ = fenceBlocks(lines).filter(f => luaLang(f.lang));
  if (fs_.length === 0) continue;
  const doc = YAML.parseDocument(text);
  const lineStart = [0];
  for (let k = 0; k < text.length; k++) if (text[k] === '\n') lineStart.push(k + 1);
  sources.push({
    page: t.path, refs: [],
    blocks: fs_.map(f => {
      const off = lineStart[f.open];
      let owner = [t.key];
      MKINDS.forEach((mk, mkind) => {
        const seq = doc.get(mk, true);
        if (!seq || !seq.items) return;
        seq.items.forEach((it, k) => {
          if (it.range && it.range[0] <= off && off < it.range[2]) owner = [t.members.filter(m => m.mkind === mkind)[k].key, t.key];
        });
      });
      return { owner, uses: codeUses(lines.slice(f.open + 1, f.close).join('\n'), f.open + 2) };
    }),
  });
}

// ------------------------------------------------------------------ site structure (S1–S9) & cloud (O0–O7)
const siteSpec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'site.json'), 'utf8'));
const S_TYPES = siteSpec.types;
const cloudSpec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'cloud.json'), 'utf8'));
const CL = cloudFacts({ paths: contentPaths, readBlobs, cloudSpec });
const S = siteFacts({ paths: contentPaths, readBlobs, types, siteSpec, specs: CL });
// ------------------------------------------------------------------ facts and rule models (F1–F2, R0–R7)
const factsSpec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'facts.json'), 'utf8'));
const EN = 'content/en-us/';
const factPaths = contentPaths.filter(p => p.startsWith(EN) && (p.endsWith('.md') || factsSpec.apis.some(a => EN + a.file === p)));
const FX = factsOf(factsSpec, new Map([...readBlobs(factPaths)].map(([p, t]) => [p.slice(EN.length), t])));
const linksOfRec = r => [...r.links, ...r.assets, ...r.imports, ...r.prev, ...r.next];

// ------------------------------------------------------------------ name tables
const sortCU = xs => [...new Set(xs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const tbl = { apiType: [], apiMember: [], apiKey: [], schemaNode: [], schemaValue: [], page: [], target: [], anchor: [], fmKey: [], navTitle: [], cloudName: [], cloudKey: [], fact: [] };
const valueNames = v => (v[0] === 'str' ? [v[1]] : v[0] === 'arr' ? v[1].flatMap(valueNames) : v[0] === 'obj' ? v[1].flatMap(([k, x]) => [k, ...valueNames(x)]) : []);
tbl.cloudName.push(...cloudSpec.versions.values, ...cloudSpec.responseCodes.values, ...cloudSpec.successCodes.values);
for (const sp of CL) {
  tbl.target.push(sp.file, ...sp.pages);
  tbl.cloudName.push(sp.version[1], ...sp.schemes.flatMap(x => [x.name, ...x.scopes]), ...sp.tags.flatMap(t => [t.name, ...t.ordering]));
  tbl.cloudKey.push(...sp.refs.map(r => r.key), ...sp.components.map(c => c.key), ...sp.examples.map(x => x.ptr));
  for (const o of sp.ops) {
    tbl.cloudKey.push(o.key);
    tbl.cloudName.push(...(o.opId === null ? [] : [o.opId]), ...(o.name === null ? [] : [o.name]), ...o.segs, ...o.tmpl, ...o.tags,
      ...o.decl.map(d => d.name), ...o.security.flatMap(r => [r.scheme, ...r.scopes]), ...o.responses.map(r => r.code));
    tbl.anchor.push(...o.anchors);
  }
  for (const n of sp.nodes) tbl.cloudName.push(...n.enum.flatMap(valueNames), ...n.props.map(p => p[0]), ...n.required);
  for (const x of sp.examples) tbl.cloudName.push(...valueNames(x.value));
}
tbl.target.push(...contentPaths, ...S.routes);
for (const r of S.recs) {
  tbl.target.push(r.file, ...linksOfRec(r).flatMap(l => l.cands));
  tbl.anchor.push(...r.anchors, ...linksOfRec(r).flatMap(l => l.anchors));
}
tbl.fmKey.push(...S.fmKeys);
for (const n of S.navs) {
  tbl.target.push(n.file, ...[...n.paths, ...n.sources, ...n.refs].flatMap(l => l.cands));
  tbl.navTitle.push(...n.sections.flatMap(sec => sec.map(x => x.title)));
}
tbl.apiType.push(spec.rootClass.name, ...spec.primitiveTypes.map(p => p.name));
tbl.schemaValue.push(spec.tags.deprecated, spec.tags.service, spec.tags.notCreatable);
for (const [n, vs] of allowedByNode) { tbl.schemaNode.push(n); tbl.schemaValue.push(...vs); }
for (const t of types) {
  tbl.apiType.push(t.name, t.file, ...t.inherits, ...t.descendants);
  tbl.apiKey.push(t.key, ...t.refs.flatMap(r => r.cands));
  tbl.schemaValue.push(...t.tags, ...t.values.map(v => v[1]));
  for (const m of t.members) {
    if (m.qual !== null) tbl.apiType.push(m.qual);
    tbl.apiType.push(...m.types.map(x => x[1]));
    tbl.apiMember.push(m.short);
    tbl.apiKey.push(m.key, ...m.refs.flatMap(r => r.cands), ...m.overrides);
    tbl.schemaValue.push(...m.tags, ...m.values.map(v => v[1]));
  }
}
for (const so of sources) {
  tbl.page.push(so.page);
  tbl.apiKey.push(...so.refs.flatMap(r => r.cands), ...so.blocks.flatMap(b => [...b.owner, ...b.uses.flatMap(u => u.cands)]));
}
tbl.fact.push(...F_UNITS.map(u => 'unit:' + u), ...factsSpec.subjects.map(x => 'subject:' + x.id),
  ...factsSpec.relations.map(x => 'relation:' + x.id), ...factsSpec.quotes.map(x => 'quote:' + x.id),
  ...FX.apis.flatMap(a => [...a.fields, ...a.documented].map(f => 'field:' + f)));
for (const k of Object.keys(tbl)) tbl[k] = sortCU(tbl[k]);
const rank = Object.fromEntries(Object.entries(tbl).map(([k, ns]) => [k, new Map(ns.map((n, i) => [n, i]))]));

// ------------------------------------------------------------------ canonical JSON
const str = s => '"' + s.replace(/[\\"\u0000-\u001f]/g, ch =>
  ch === '\\' ? '\\\\' : ch === '"' ? '\\"' : '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')) + '"';
const arr = xs => '[' + xs.join(',') + ']';
const obj = kvs => '{' + kvs.map(([k, v]) => str(k) + ':' + v).join(',') + '}';
const strs = xs => arr(xs.map(str));
const vals = vs => arr([...vs].sort((a, b) => rank.schemaNode.get(a[0]) - rank.schemaNode.get(b[0]) ||
  rank.schemaValue.get(a[1]) - rank.schemaValue.get(b[1])).map(v => strs(v)));
const refsJ = rs => arr(rs.map(r => arr([String(r.field), strs(r.cands)])));
const memberJ = m => obj([['mkind', String(m.mkind)], ['key', str(m.key)], ['qual', m.qual === null ? 'null' : str(m.qual)],
  ['sep', String(m.sep)], ['short', str(m.short)], ['tags', strs(m.tags)], ['depLen', String(m.depLen)],
  ['summaryLen', String(m.summaryLen)], ['types', arr(m.types.map(([q, n]) => arr([String(q), str(n)])))],
  ['values', vals(m.values)], ['refs', refsJ(m.refs)], ['overrides', strs(m.overrides)],
  ['value', m.value === null ? 'null' : String(m.value)]]);
const typeJ = t => obj([['kind', String(t.kind)], ['name', str(t.name)], ['file', str(t.file)], ['key', str(t.key)],
  ['inherits', strs(t.inherits)], ['descendants', strs(t.descendants)], ['tags', strs(t.tags)],
  ['depLen', String(t.depLen)], ['summaryLen', String(t.summaryLen)], ['values', vals(t.values)],
  ['refs', refsJ(t.refs)], ['members', arr(t.members.map(memberJ))]]);
const typeOrder = types.map(t => [t.kind, rank.apiType.get(t.name), typeJ(t)])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
const inIdOrder = (names, table) => strs(sortCU(names).sort((a, b) => rank[table].get(a) - rank[table].get(b)));
const dep = tags => tags.includes(spec.tags.deprecated);
const byPath = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
const sortedBy = xs => arr(xs.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)).map(x => x[1]));
const linksJ = ls => sortedBy(ls.map(l => [l.line, arr([String(l.line), strs(l.cands), strs(l.anchors)])]));
const siteJ = r => obj([['file', str(r.file)], ['kind', String(r.kind)], ['anchors', strs(r.anchors)],
  ['links', linksJ(r.links)], ['assets', linksJ(r.assets)], ['imports', linksJ(r.imports)],
  ['fm', sortedBy(r.fm.map(e => [e.line, arr([String(e.line), str(e.key), String(S_TYPES.indexOf(e.type)), String(e.len)])]))],
  ['prev', linksJ(r.prev)], ['next', linksJ(r.next)]]);
const navJ = n => obj([['file', str(n.file)], ['paths', linksJ(n.paths)], ['sources', linksJ(n.sources)], ['refs', linksJ(n.refs)],
  ['sections', sortedBy(n.sections.map(sec => [sec[0].line, arr(sec.map(x => arr([String(x.line), str(x.title)])))]))]]);
// Open Cloud documents (M7). Gen orders them by shard name (PascalCase of the path).
const shardName = f => f.replace(/^content\/en-us\/reference\/cloud\//, '').replace(/\.json$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
const specsInShardOrder = [...CL].sort((a, b) => {
  const x = shardName(a.file), y = shardName(b.file);
  return x < y ? -1 : x > y ? 1 : 0;
});
const valJ = v => (v[0] === 'arr' ? arr([str('arr'), arr(v[1].map(valJ))]) : v[0] === 'obj' ? arr([str('obj'), arr(v[1].map(([k, x]) => arr([str(k), valJ(x)])))])
  : v[0] === 'num' ? arr([str('num'), str(v[1]), str(v[2])]) : v[0] === 'str' ? arr([str('str'), str(v[1])]) : v[0] === 'bool' ? arr([str('bool'), String(v[1])]) : arr([str('null')]));
const optJ = (v, f) => (v === null ? 'null' : f(v));
const decJ = d => arr([str(d[0]), str(d[1])]);
const nodeJ = n => obj([['types', arr(n.types.map(String))], ['nullable', String(n.nullable)], ['hasEnum', String(n.hasEnum)],
  ['enum', arr(n.enum.map(valJ))], ['props', arr(n.props.map(([k, i]) => arr([str(k), String(i)])))], ['required', strs(n.required)],
  ['closed', String(n.closed)], ['addl', optJ(n.addl, String)], ['items', optJ(n.items, String)], ['minimum', optJ(n.minimum, decJ)],
  ['maximum', optJ(n.maximum, decJ)], ['allOf', arr(n.allOf.map(String))], ['anyOf', arr(n.anyOf.map(String))], ['oneOf', arr(n.oneOf.map(String))]]);
const opJ = o => obj([['line', String(o.line)], ['key', str(o.key)], ['opId', o.opId === null ? 'null' : str(o.opId)], ['method', String(o.method)],
  ['segs', strs(o.segs)], ['tmpl', strs(o.tmpl)], ['decl', arr(o.decl.map(d => arr([String(d.line), str(d.name)])))],
  ['security', arr(o.security.map(r => arr([String(r.line), str(r.scheme), strs(r.scopes)])))],
  ['responses', arr(o.responses.map(r => arr([String(r.line), str(r.code)])))], ['tags', strs(o.tags)],
  ['name', o.name === null ? 'null' : str(o.name)], ['anchors', inIdOrder(o.anchors, 'anchor')]]);
const specJ = sp => obj([['file', str(sp.file)], ['pages', inIdOrder(sp.pages, 'target')],
  ['version', arr([String(sp.version[0]), str(sp.version[1])])],
  ['refs', sortedBy(sp.refs.map(r => [r.line, arr([String(r.line), str(r.key), String(r.want), String(r.got)])]))],
  ['components', inIdOrder(sp.components.map(c => c.key), 'cloudKey')],
  ['ops', sortedBy(sp.ops.map(o => [o.line, opJ(o)]))],
  ['schemes', arr(sp.schemes.map(x => arr([str(x.name), String(x.oauth2), strs(x.scopes)])))],
  ['tags', arr(sp.tags.map(t => arr([String(t.line), str(t.name), strs(t.ordering)])))],
  ['examples', arr(sp.examples.map(x => arr([String(x.line), str(x.ptr), String(x.node), valJ(x.value)])))],
  ['nodes', arr(sp.nodes.map(nodeJ))]]);
const navTargets = S.navs.flatMap(n => [...n.paths, ...n.sources]).map(S.target).filter(Boolean);
const siteTargets = [...contentPaths, ...S.routes];
const fmAllowedJ = k => {
  const e = siteSpec.frontMatter.find(x => x.key === k);
  const codes = e ? [...new Set([...e.types, 'null'])].map(t => S_TYPES.indexOf(t)).sort((a, b) => a - b) : [];
  return arr([str(k), arr(codes.map(String))]);
};
process.stdout.write(obj([
  ['commit', str(commit)],
  ['counts', arr(categories.map(([k, test]) => arr([str(k), String(contentPaths.filter(test).length)])))],
  ['names', obj(Object.entries(tbl).map(([k, ns]) => [k, strs(ns)]))],
  ['consts', obj([['rootClass', str(spec.rootClass.name)], ['tagDeprecated', str(spec.tags.deprecated)],
    ['tagService', str(spec.tags.service)], ['tagNotCreatable', str(spec.tags.notCreatable)]])],
  ['sets', obj([
    ['definedClass', inIdOrder(types.filter(t => t.kind === 0).map(t => t.name), 'apiType')],
    ['definedDatatype', inIdOrder(types.filter(t => t.kind === 1).map(t => t.name), 'apiType')],
    ['definedEnum', inIdOrder(types.filter(t => t.kind === 2).map(t => t.name), 'apiType')],
    ['primitiveType', inIdOrder(spec.primitiveTypes.map(p => p.name), 'apiType')],
    ['definedKey', inIdOrder(types.flatMap(t => [t.key, ...t.members.map(m => m.key)]), 'apiKey')],
    ['deprecatedKey', inIdOrder(types.flatMap(t => [...(dep(t.tags) ? [t.key] : []), ...t.members.filter(m => dep(m.tags)).map(m => m.key)]), 'apiKey')],
    ['serviceKey', inIdOrder(types.filter(t => t.kind === 0 && t.tags.includes(spec.tags.service)).map(t => t.key), 'apiKey')],
    ['notCreatableKey', inIdOrder(types.filter(t => t.kind === 0 && t.tags.includes(spec.tags.notCreatable)).map(t => t.key), 'apiKey')],
  ])],
  ['allowed', arr(tbl.schemaNode.map(n => arr([str(n), strs(sortCU(allowedByNode.get(n)).sort((a, b) => rank.schemaValue.get(a) - rank.schemaValue.get(b)))])))],
  ['types', arr(typeOrder.map(x => x[2]))],
  ['pages', arr([...sources].sort((a, b) => (a.page < b.page ? -1 : a.page > b.page ? 1 : 0)).map(so => obj([
    ['page', str(so.page)],
    ['refs', arr(so.refs.map(r => arr([String(r.line), String(r.ctx), strs(r.cands)])))],
    ['blocks', arr(so.blocks.map(bl => obj([['owner', strs(bl.owner)],
      ['uses', arr(bl.uses.map(u => arr([String(u.line), String(u.kind), strs(u.cands)])))]])))],
  ])))],
  ['siteConsts', obj([['titleKey', str(siteSpec.required[0])], ['descriptionKey', str(siteSpec.required[1])], ['typeString', String(S_TYPES.indexOf('string'))]])],
  ['siteSets', obj([
    ['definedTarget', inIdOrder(siteTargets, 'target')],
    ['sourceFile', inIdOrder(S.recs.filter(r => r.kind !== 3).map(r => r.file), 'target')],
    ['definedAnchor', inIdOrder(S.recs.flatMap(r => r.anchors), 'anchor')],
    ['navTarget', inIdOrder(navTargets, 'target')],
    ['fmKnown', inIdOrder(siteSpec.frontMatter.map(k => k.key), 'fmKey')],
  ])],
  ['fmAllowed', arr(tbl.fmKey.map(fmAllowedJ))],
  ['targets', inIdOrder(siteTargets, 'target')],
  ['site', arr([...S.recs].sort(byPath).map(siteJ))],
  ['nav', arr([...S.navs].sort(byPath).map(navJ))],
  ['cloudSets', obj([
    ['supportedVersion', inIdOrder(cloudSpec.versions.values, 'cloudName')],
    ['validCode', inIdOrder(cloudSpec.responseCodes.values, 'cloudName')],
    ['successCode', inIdOrder(cloudSpec.successCodes.values, 'cloudName')],
    ['definedComponent', inIdOrder(CL.flatMap(sp => sp.components.map(c => c.key)), 'cloudKey')],
    ['opTarget', inIdOrder(CL.flatMap(sp => [sp.file, ...sp.pages]), 'target')],
    ['opAnchor', inIdOrder(CL.flatMap(sp => sp.ops.flatMap(o => o.anchors)), 'anchor')],
  ])],
  ['cloudOps', arr(specsInShardOrder.flatMap(sp => sp.ops.filter(o => o.opId !== null)
    .map(o => arr([str(sp.file), str(o.opId), str(o.key), String(o.method), strs(o.segs)]))))],
  ['cloud', arr([...CL].sort(byPath).map(specJ))],
  ['facts', (() => {
    const dJ = d => (d === null ? 'null' : decJ(d));
    const byName = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
    const rule = r => String(Number(r.slice(1)));
    const sources = factsSpec.subjects.filter(x => !x.model).map(x => ['subject:' + x.id, EN + x.source]).sort(byName);
    return obj([
      ['mentions', arr(FX.mentions.map(m => arr([str(EN + m.file), String(m.line), str('unit:' + m.unit), decJ(m.value), m.subject === null ? 'null' : str('subject:' + m.subject)])))],
      ['relations', arr(FX.relations.map(x => arr([str('relation:' + x.rel), str(EN + x.file), String(x.line), arr(x.args.map(dJ))])))],
      ['quotes', arr(FX.quotes.map(q => arr([str('quote:' + q.quote), str(EN + q.file), String(q.line)])))],
      ['apis', arr(FX.apis.map(a => arr([str(a.key), strs(a.fields.map(f => 'field:' + f)), strs(a.documented.map(f => 'field:' + f))])))],
      ['sources', arr(sources.map(([sb, f]) => arr([str(sb), str(f)])))],
      ['references', arr(sources.map(([sb, f]) => arr([str(sb), decJ(FX.mentions.find(m => 'subject:' + m.subject === sb && EN + m.file === f).value)])))],
      ['bindings', arr(factsSpec.subjects.filter(x => x.model).map(x => ['subject:' + x.id, rule(x.rule), x.model]).sort(byName).map(([a, b, c]) => arr([str(a), b, str(c)])))],
      ['predicates', arr(factsSpec.relations.map(x => ['relation:' + x.id, rule(x.rule), x.model]).sort(byName).map(([a, b, c]) => arr([str(a), b, str(c)])))],
    ]);
  })()],
]) + '\n');
