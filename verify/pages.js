// Independent verifier for the `pages` and `code` families (P1–P7), MILESTONE.md M10 / D23.
// Written from the specification only (MILESTONE.md §2 D28–D31, §5 M5; report/SCHEMA.md).
// Usage (from the repo root): node verify/pages.js [repoRoot=.]
'use strict';
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const root = path.resolve(process.argv[2] || '.');
const docs = path.join(root, 'vendor', 'creator-docs');
const engineDir = path.join(docs, 'content', 'en-us', 'reference', 'engine');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'engine.json'), 'utf8'));
const DEPRECATED = spec.tags.deprecated, SERVICE = spec.tags.service, NOTCREATABLE = spec.tags.notCreatable;

const rel = p => path.relative(docs, p).split(path.sep).join('/');
function walk(dir, pred, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, pred, out); else if (pred(p)) out.push(p);
  }
  return out;
}

// ---------------------------------------------------------------- API model
const KIND_DIRS = { class: 'classes', datatype: 'datatypes', enum: 'enums', global: 'globals', library: 'libraries' };
const SECTIONS = {
  class: ['properties', 'methods', 'events', 'callbacks'],
  datatype: ['constructors', 'constants', 'properties', 'methods', 'functions', 'math_operations'],
  enum: ['items'],
  global: ['properties', 'functions'],
  library: ['properties', 'functions'],
};
const PREFIX = { Class: 'class', Datatype: 'datatype', Enum: 'enum', Global: 'global', Library: 'library' };
const types = new Map(); // "kind:File" -> {kind, file, tags, inherits, members: Map short -> {tags, type, section}}
const hasTag = (o, t) => Array.isArray(o && o.tags) && o.tags.includes(t);
function shortName(kind, name) {
  if (kind === 'enum') return name;
  const i = Math.max(name.lastIndexOf('.'), name.lastIndexOf(':'));
  return i < 0 ? name : name.slice(i + 1);
}
const yamlFiles = [];
for (const [kind, dir] of Object.entries(KIND_DIRS)) {
  for (const f of fs.readdirSync(path.join(engineDir, dir)).filter(f => f.endsWith('.yaml')).sort()) {
    const full = path.join(engineDir, dir, f);
    yamlFiles.push(full);
    const doc = YAML.parse(fs.readFileSync(full, 'utf8'), { uniqueKeys: false });
    const file = f.slice(0, -5);
    const t = { kind, file, tags: doc.tags || [], inherits: doc.inherits || [], members: new Map(), doc };
    for (const s of SECTIONS[kind]) for (const m of doc[s] || []) {
      if (!m || typeof m.name !== 'string') continue;
      const sn = shortName(kind, m.name);
      if (!t.members.has(sn)) t.members.set(sn, { tags: m.tags || [], type: m.type, section: s });
      else if (hasTag(m, DEPRECATED) === false) t.members.get(sn).live = true; // an overload that is not deprecated
    }
    types.set(`${kind}:${file}`, t);
  }
}
const isDep = o => Array.isArray(o.tags) && o.tags.includes(DEPRECATED);
// Resolve a type (and optionally a member) to its defining key; null when unresolved.
function resolve(kind, file, member) {
  const t = types.get(`${kind}:${file}`);
  if (!t) return null;
  if (member === undefined) return { key: `${kind}:${file}`, dep: isDep(t) };
  const seen = new Set();
  for (let c = t; c && !seen.has(c.file); c = kind === 'class' && c.inherits[0] ? types.get(`class:${c.inherits[0]}`) : null) {
    seen.add(c.file);
    const m = c.members.get(member);
    if (m) return { key: `${kind}:${c.file}.${member}`, dep: isDep(m) };
  }
  return null;
}

// ---------------------------------------------------------------- faults
const faults = [];
const add = (code, kind, subject, target) => faults.push({ code, kind, subject, target: target || '' });

// ---------------------------------------------------------------- fences
// Returns {blocks:[{lang, open, lines:[{n, text}]}], inFence:Set(lineIdx)} for lines (0-based array).
function scanFences(lines) {
  const blocks = [], inFence = new Set();
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!cur) {
      const m = /^[ \t>]*(`{3,}|~{3,})\s*([^`\s]*)(.*)$/.exec(l);
      if (m && !(m[1][0] === '`' && m[3].includes('`'))) {
        cur = { ch: m[1][0], len: m[1].length, lang: m[2].toLowerCase(), open: i, lines: [] };
        inFence.add(i);
      }
    } else {
      inFence.add(i);
      const m = /^[ \t>]*(`{3,}|~{3,})\s*$/.exec(l);
      if (m && m[1][0] === cur.ch && m[1].length >= cur.len) { blocks.push(cur); cur = null; }
      else cur.lines.push({ n: i, text: l });
    }
  }
  if (cur) blocks.push(cur);
  return { blocks, inFence };
}

// ---------------------------------------------------------------- inline references (P1, P2)
const DEP_WORDS = /deprecat|superseded|legacy/i;
function parseRef(raw) {
  let t = raw.replace(/\\\|/g, '|');
  const bar = t.indexOf('|');
  if (bar >= 0) t = t.slice(0, bar);
  const m = /^(Class|Datatype|Enum|Global|Library)\.([\s\S]*)$/.exec(t);
  if (!m) return null;
  let body = m[2];
  const paren = body.indexOf('(');
  if (paren >= 0) body = body.slice(0, paren);
  const kind = PREFIX[m[1]];
  // D37 (M10): a target that is not `Type` or `Type<.|:>Member` is kept whole, as written.
  if (!/^\w+(?:[.:]\w+)?$/.test(body)) return { kind, file: body, member: undefined, key: `${kind}:${body}` };
  const sep = body.search(/[.:]/);
  if (sep < 0) return { kind, file: body, member: undefined, key: `${kind}:${body}` };
  const file = body.slice(0, sep), member = body.slice(sep + 1);
  return { kind, file, member, key: `${kind}:${file}.${member}` };
}
// Code spans of a text: [{start, end, content}] (CommonMark backtick runs; backslash-escaped backticks skipped).
function codeSpans(text) {
  const spans = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') { i += 2; continue; }
    if (c !== '`') { i++; continue; }
    let j = i; while (j < text.length && text[j] === '`') j++;
    const n = j - i;
    let k = j, close = -1;
    while (k < text.length) {
      if (text[k] !== '`') { k++; continue; }
      let e = k; while (e < text.length && text[e] === '`') e++;
      if (e - k === n) { close = k; break; }
      k = e;
    }
    if (close < 0) { i = j; continue; }
    spans.push({ start: i, end: close + n, content: text.slice(j, close) });
    i = close + n;
  }
  return spans;
}
function normSpan(s) {
  s = s.replace(/\n/g, ' ');
  if (s.length >= 2 && s[0] === ' ' && s[s.length - 1] === ' ' && /[^ ]/.test(s)) s = s.slice(1, -1);
  return s;
}

function scanPage(file) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\r?\n/);
  const { blocks, inFence } = scanFences(lines);
  // paragraphs: runs of non-blank lines outside fences; a table row is alone
  const paras = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const blank = inFence.has(i) || /^\s*$/.test(l);
    const row = !blank && /^\s*\|/.test(l);
    if (blank || row) { if (cur) paras.push(cur); cur = null; if (row) paras.push({ first: i, lines: [l] }); continue; }
    if (!cur) cur = { first: i, lines: [] };
    cur.lines.push(l);
  }
  if (cur) paras.push(cur);
  const relp = rel(file);
  for (const p of paras) {
    const text = p.lines.join('\n');
    const depCtx = DEP_WORDS.test(text);
    const lineOf = off => p.first + text.slice(0, off).split('\n').length; // 1-based
    const refs = [];
    const spans = codeSpans(text);
    for (const s of spans) refs.push({ off: s.start, raw: normSpan(s.content) });
    let masked = text;
    for (const s of spans) masked = masked.slice(0, s.start) + ' '.repeat(s.end - s.start) + masked.slice(s.end);
    for (const m of masked.matchAll(/<code>([\s\S]*?)<\/code>/g)) refs.push({ off: m.index, raw: m[1] });
    refs.sort((a, b) => a.off - b.off);
    for (const r of refs) {
      const ref = parseRef(r.raw);
      if (!ref) continue;
      const subject = `${relp}:${lineOf(r.off)}`;
      const res = resolve(ref.kind, ref.file, ref.member);
      if (!res) add('P1', 'pageRefUnresolved', subject, ref.key);
      else if (res.dep && !depCtx) add('P2', 'pageRefDeprecated', subject, res.key);
    }
  }
  for (const b of blocks) if (b.lang === 'lua' || b.lang === 'luau') scanCode(relp, b, null);
}

// ---------------------------------------------------------------- Luau lexer
const KEYWORDS = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' '));
function lex(lines) {
  // lines: [{n (0-based file line), text}]
  const toks = [];
  let li = 0, pos = 0;
  const L = () => lines[li] ? lines[li].text : '';
  const longBracket = () => { // at '[', returns level or -1
    const m = /^\[(=*)\[/.exec(L().slice(pos));
    return m ? m[1].length : -1;
  };
  const skipLong = level => { // skip to closing ]=*] possibly across lines
    const close = ']' + '='.repeat(level) + ']';
    while (li < lines.length) {
      const k = L().indexOf(close, pos);
      if (k >= 0) { pos = k + close.length; return; }
      li++; pos = 0;
    }
  };
  while (li < lines.length) {
    const s = L();
    if (pos >= s.length) { li++; pos = 0; continue; }
    const c = s[pos];
    const line = lines[li].n + 1;
    if (/\s/.test(c)) { pos++; continue; }
    if (s.startsWith('--', pos)) {
      pos += 2;
      const lvl = s[pos] === '[' ? longBracket() : -1;
      if (lvl >= 0) { pos += lvl + 2; skipLong(lvl); } else { li++; pos = 0; }
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(pos));
      toks.push({ t: KEYWORDS.has(m[0]) ? 'kw' : 'name', v: m[0], line });
      pos += m[0].length; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[pos + 1] || ''))) {
      const m = /^(0[xXbB][0-9A-Fa-f_]+|[0-9_]*\.?[0-9_]*([eE][+-]?[0-9_]+)?)/.exec(s.slice(pos));
      toks.push({ t: 'num', v: m[0], line }); pos += Math.max(1, m[0].length); continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let k = pos + 1, v = '';
      while (true) {
        if (k >= L().length) { // unterminated (or \z / backslash-newline continuation): continue on next line only after a backslash
          if (L().endsWith('\\') && li + 1 < lines.length) { li++; k = 0; v += '\n'; continue; }
          break;
        }
        const d = L()[k];
        if (d === '\\') { v += L()[k + 1] || ''; k += 2; continue; }
        if (d === c) { k++; break; }
        v += d; k++;
      }
      toks.push({ t: 'str', v, line }); pos = k; continue;
    }
    if (c === '[') {
      const lvl = longBracket();
      if (lvl >= 0) {
        const startLi = li; pos += lvl + 2;
        const close = ']' + '='.repeat(lvl) + ']';
        let v = '';
        while (li < lines.length) {
          const k = L().indexOf(close, pos);
          if (k >= 0) { v += L().slice(pos, k); pos = k + close.length; break; }
          v += L().slice(pos) + '\n'; li++; pos = 0;
        }
        toks.push({ t: 'str', v, line: lines[startLi].n + 1 }); continue;
      }
    }
    const ops = ['...', '..=', '//=', '::', '..', '==', '~=', '<=', '>=', '->', '+=', '-=', '*=', '/=', '%=', '^=', '//'];
    const op = ops.find(o => s.startsWith(o, pos)) || c;
    toks.push({ t: 'op', v: op, line }); pos += op.length;
  }
  return toks;
}

// Binding occurrences per name: `local a, b`, `local function f`, `function f`, parameters, `for` variables.
function bindings(toks) {
  const count = new Map();
  const bind = v => count.set(v, (count.get(v) || 0) + 1);
  const isName = k => toks[k] && toks[k].t === 'name';
  // skip a type annotation starting at k (just after ':'), stop at ',' ')' '=' or a statement boundary at depth 0
  const skipType = (k, stops) => {
    let depth = 0;
    for (; k < toks.length; k++) {
      const x = toks[k];
      if (x.t === 'op' && '([{<'.includes(x.v) && x.v.length === 1) depth++;
      else if (x.t === 'op' && ')]}>'.includes(x.v) && x.v.length === 1) { if (depth === 0) return k; depth--; }
      else if (depth === 0 && x.t === 'op' && stops.includes(x.v)) return k;
      else if (depth === 0 && x.t === 'kw') return k;
      else if (depth === 0 && x.t === 'op' && x.v === '->') continue;
    }
    return k;
  };
  const params = k => { // k at '('
    k++;
    while (k < toks.length && !(toks[k].t === 'op' && toks[k].v === ')')) {
      if (isName(k)) { bind(toks[k].v); k++; if (toks[k] && toks[k].v === ':') k = skipType(k + 1, [',', ')']); }
      else if (toks[k].v === '...') { k++; if (toks[k] && toks[k].v === ':') k = skipType(k + 1, [',', ')']); }
      else k++;
      if (toks[k] && toks[k].v === ',') k++;
    }
  };
  for (let i = 0; i < toks.length; i++) {
    const x = toks[i];
    if (x.t !== 'kw') continue;
    if (x.v === 'local') {
      if (toks[i + 1] && toks[i + 1].v === 'function') {
        if (isName(i + 2)) bind(toks[i + 2].v);
        continue;
      }
      let k = i + 1;
      while (isName(k)) {
        bind(toks[k].v); k++;
        if (toks[k] && toks[k].v === '<') { while (toks[k] && toks[k].v !== '>') k++; k++; }
        if (toks[k] && toks[k].v === ':') k = skipType(k + 1, [',', '=']);
        if (toks[k] && toks[k].v === ',') k++; else break;
      }
    } else if (x.v === 'function') {
      let k = i + 1;
      if (isName(k) && !(toks[i - 1] && toks[i - 1].v === 'local')) {
        const named = toks[k + 1] && (toks[k + 1].v === '.' || toks[k + 1].v === ':');
        if (!named) bind(toks[k].v);
      }
      while (k < toks.length && !(toks[k].t === 'op' && toks[k].v === '(')) {
        if (toks[k].v === '<') { while (toks[k] && toks[k].v !== '>') k++; }
        k++;
        if (k > i + 40) break;
      }
      if (toks[k] && toks[k].v === '(') params(k);
    } else if (x.v === 'for') {
      let k = i + 1;
      while (isName(k)) {
        bind(toks[k].v); k++;
        if (toks[k] && toks[k].v === ':') k = skipType(k + 1, [',', '=']);
        if (toks[k] && toks[k].v === ',') k++; else break;
      }
    }
  }
  return count;
}

// ---------------------------------------------------------------- code checks (P3–P7)
const globalProps = new Map(), globalFns = new Map(); // name -> key info
for (const t of types.values()) if (t.kind === 'global') {
  for (const m of t.doc.properties || []) globalProps.set(m.name, { file: t.file, type: m.type, dep: isDep(m) });
  for (const m of t.doc.functions || []) if (!globalFns.has(m.name)) globalFns.set(m.name, { file: t.file, dep: isDep(m) });
}
const datatypeNames = new Set([...types.values()].filter(t => t.kind === 'datatype').map(t => t.file));
const libraryNames = new Set([...types.values()].filter(t => t.kind === 'library').map(t => t.file));

let blockCount = 0, useCount = 0;
function scanCode(relp, block, owner) {
  blockCount++;
  const toks = lex(block.lines);
  const bound = bindings(toks);
  const unbound = v => !bound.has(v);
  const v = k => toks[k] ? toks[k].v : undefined;
  const ty = k => toks[k] ? toks[k].t : undefined;
  const at = k => `${relp}:${toks[k].line}`;
  const notMember = k => !(v(k - 1) === '.' || v(k - 1) === ':');
  const ownerSkip = key => owner && key === owner;
  const p7 = (k, res) => { if (res && res.dep && !ownerSkip(res.key)) add('P7', 'codeDeprecated', at(k), res.key); };
  // receiver types of locals bound exactly once by `local V = …:GetService("X")`
  const svcLocal = new Map();
  const serviceCall = k => { // k at ':' or '.', returns {name, end} for GetService/FindService("X") call
    if (v(k) !== ':') return null;
    if (!(v(k + 1) === 'GetService' || v(k + 1) === 'FindService')) return null;
    if (v(k + 2) === '(' && ty(k + 3) === 'str' && v(k + 4) === ')') return { fn: v(k + 1), name: v(k + 3), end: k + 4 };
    return null;
  };
  for (let i = 0; i < toks.length; i++) {
    if (v(i) === 'local' && ty(i + 1) === 'name' && v(i + 2) === '=' && bound.get(v(i + 1)) === 1) {
      // find the end of the expression: scan to the first `:GetService("X")` whose closing paren ends the statement
      let k = i + 3;
      while (k < toks.length && toks[k].line === toks[i].line && !(serviceCall(k))) {
        if (ty(k) === 'kw' && v(k) !== 'nil') break;
        k++;
      }
      const sc = toks[k] && serviceCall(k);
      if (sc) {
        const nx = v(sc.end + 1);
        if (!(nx === '.' || nx === ':' || nx === '(' || nx === '[' || nx === ',' || ty(sc.end + 1) === 'str' || nx === '{')) svcLocal.set(v(i + 1), sc.name);
      }
    }
  }
  const receiver = k => { // known receiver type at token k (a name not preceded by . or :); {kind, file} or null
    if (ty(k) !== 'name' || !notMember(k)) return null;
    const n = v(k);
    if (svcLocal.has(n)) return { kind: 'class', file: svcLocal.get(n) };
    if (!unbound(n)) return null;
    const g = globalProps.get(n);
    if (g && types.has(`class:${g.type}`)) return { kind: 'class', file: g.type };
    if (n !== 'Enum' && datatypeNames.has(n)) return { kind: 'datatype', file: n };
    if (libraryNames.has(n)) return { kind: 'library', file: n };
    return null;
  };
  for (let i = 0; i < toks.length; i++) {
    // P3: GetService/FindService("X")
    const sc = serviceCall(i);
    if (sc) {
      useCount++;
      const t = types.get(`class:${sc.name}`);
      if (!t || !hasTag(t, SERVICE)) add('P3', 'getServiceNotService', at(i + 1), `class:${sc.name}`);
      if (t) p7(i + 1, resolve('class', sc.name));
      // game:GetService("X"):M(
      if (t && v(sc.end + 1) === ':' && ty(sc.end + 2) === 'name' && v(sc.end + 3) === '(' && v(i - 1) === 'game' && notMember(i - 1)) {
        const res = resolve('class', sc.name, v(sc.end + 2));
        if (!res) add('P6', 'codeMemberUnresolved', at(sc.end + 2), `class:${sc.name}.${v(sc.end + 2)}`);
        else p7(sc.end + 2, res);
      }
    }
    // P4: Instance.new("X")
    if (v(i) === 'Instance' && notMember(i) && v(i + 1) === '.' && v(i + 2) === 'new' && v(i + 3) === '(' && ty(i + 4) === 'str') {
      useCount++;
      const n = v(i + 4);
      const t = types.get(`class:${n}`);
      if (!t || hasTag(t, NOTCREATABLE)) add('P4', 'instanceNewNotCreatable', at(i), `class:${n}`);
      if (t) p7(i, resolve('class', n));
    }
    // P5: Enum.A / Enum.A.B
    if (v(i) === 'Enum' && ty(i) === 'name' && notMember(i) && unbound('Enum') && v(i + 1) === '.' && ty(i + 2) === 'name') {
      useCount++;
      const a = v(i + 2);
      const hasB = v(i + 3) === '.' && ty(i + 4) === 'name';
      const key = hasB ? `enum:${a}.${v(i + 4)}` : `enum:${a}`;
      const res = hasB ? resolve('enum', a, v(i + 4)) : resolve('enum', a);
      if (!res) add('P5', 'enumUnresolved', at(i), key);
      else p7(i, res);
    }
    // P6: member calls on known receivers
    const r = receiver(i);
    if (r) {
      const sep = v(i + 1);
      const okSep = sep === ':' || (r.kind !== 'class' && sep === '.');
      if (okSep && ty(i + 2) === 'name' && v(i + 3) === '(') {
        if (r.kind === 'class' && serviceCall(i + 1)) { /* handled as P3 */ }
        else if (r.kind === 'datatype' && r.file === 'Instance' && v(i + 2) === 'new') { /* handled as P4 */ }
        else {
          useCount++;
          const m = v(i + 2);
          const res = resolve(r.kind, r.file, m);
          if (!res) add('P6', 'codeMemberUnresolved', at(i), `${r.kind}:${r.file}.${m}`);
          else p7(i, res);
        }
      }
    }
    // P7: global function calls
    if (ty(i) === 'name' && notMember(i) && v(i + 1) === '(' && v(i - 1) !== 'function' && unbound(v(i)) && globalFns.has(v(i))) {
      useCount++;
      const g = globalFns.get(v(i));
      p7(i, { key: `global:${g.file}.${v(i)}`, dep: g.dep });
    }
  }
}

// ---------------------------------------------------------------- engine YAML code (owners by raw structure)
function scanYaml(file) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\r?\n/);
  const { blocks } = scanFences(lines);
  const lua = blocks.filter(b => b.lang === 'lua' || b.lang === 'luau');
  if (!lua.length) return false;
  const kind = path.basename(path.dirname(file));
  const k = Object.keys(KIND_DIRS).find(x => KIND_DIRS[x] === kind);
  const fileName = path.basename(file, '.yaml');
  const t = types.get(`${k}:${fileName}`);
  const sections = new Set(SECTIONS[k]);
  for (const b of lua) {
    // owner: the n-th list item of the enclosing member section, else the type
    let section = null, item = -1;
    for (let i = 0; i <= b.open; i++) {
      const top = /^([A-Za-z_]+):/.exec(lines[i]);
      if (top) { section = sections.has(top[1]) ? top[1] : null; item = -1; continue; }
      if (section && /^  - /.test(lines[i])) item++;
    }
    let owner = `${k}:${fileName}`;
    if (section && item >= 0) {
      const m = (t.doc[section] || [])[item];
      if (m && typeof m.name === 'string') owner = `${k}:${fileName}.${shortName(k, m.name)}`;
    }
    scanCode(rel(file), b, owner);
  }
  return true;
}

const pages = walk(path.join(docs, 'content', 'en-us'), p => p.endsWith('.md')).sort();
for (const p of pages) scanPage(p);
let yamlSources = 0;
for (const f of yamlFiles) if (scanYaml(f)) yamlSources++;

const KINDS = ['pageRefUnresolved', 'pageRefDeprecated', 'getServiceNotService', 'instanceNewNotCreatable', 'enumUnresolved', 'codeMemberUnresolved', 'codeDeprecated'];
fs.mkdirSync(path.join(root, 'verify', 'out'), { recursive: true });
fs.writeFileSync(path.join(root, 'verify', 'out', 'pages.json'), JSON.stringify({ checked: KINDS, faults }, null, 1) + '\n');
const per = {}; for (const f of faults) per[f.code] = (per[f.code] || 0) + 1;
console.log(`pages ${pages.length}, yaml sources ${yamlSources}, lua blocks ${blockCount}, code uses ${useCount}`);
console.log(JSON.stringify(per));
