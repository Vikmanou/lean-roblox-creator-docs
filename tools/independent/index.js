// Independent extraction (MILESTONE.md D5). Computes the facts in `Gen/` by a different path
// than tools/extract and prints them as canonical JSON with names instead of ids; `lake exe
// roundtrip` must print the same bytes from the elaborated Gen definitions.
//
// Deliberately shares no code with tools/extract:
//   - files come from git's object database (`git ls-tree` + `git cat-file --batch`), not a
//     filesystem walk;
//   - YAML is parsed by the `yaml` package, not js-yaml;
//   - type strings, inline references and the JSON-schema walk are re-implemented here from
//     their specification (the comments of tools/extract/lib/{types,refs,schema}.js and
//     MILESTONE.md D6, D28, D29), not imported. Only spec/engine.json is a shared *input*.
//
// Usage: node tools/independent/index.js [repoRoot=.]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const YAML = require('yaml');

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

function readBlobs(ps) {
  const out = git(['cat-file', '--batch'], ps.map(p => tree.get(p)).join('\n') + '\n');
  const res = new Map();
  let pos = 0;
  for (const p of ps) {
    const nl = out.indexOf(10, pos);
    const size = Number(out.toString('utf8', pos, nl).split(' ')[2]);
    res.set(p, out.toString('utf8', nl + 1, nl + 1 + size));
    pos = nl + 1 + size + 1;
  }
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
function inlineRefs(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  let from = 0;
  for (;;) {
    const open = text.indexOf('`', from);
    if (open < 0) break;
    const close = text.indexOf('`', open + 1);
    if (close < 0) break;
    const body = text.slice(open + 1, close);
    const dot = body.indexOf('.');
    const kind = dot > 0 ? KIND_OF[body.slice(0, dot)] : undefined;
    if (kind === undefined || !Object.prototype.hasOwnProperty.call(KIND_OF, body.slice(0, dot))) { from = open + 1; continue; }
    let target = body.slice(dot + 1).split('|')[0];
    if (target.endsWith(')')) { const k = target.lastIndexOf('('); if (k >= 0 && !target.slice(k + 1, -1).includes('(')) target = target.slice(0, k); }
    const m = /^(\w+)(?:[.:](\w+))?$/.exec(target);
    out.push(m ? { kind, type: m[1], member: m[2] === undefined ? null : m[2] } : { kind, type: target, member: null });
    from = close + 1;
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
      for (const k of Object.keys(v)) if (Object.prototype.hasOwnProperty.call(node.properties, k)) visit(node.properties[k], `${ptr}/properties/${k}`, v[k], [...pth, k]);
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
      kind, kindKey, name: String(doc.name), file: path.posix.basename(p).replace(/\.yaml$/, ''),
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

// ------------------------------------------------------------------ name tables
const sortCU = xs => [...new Set(xs)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
const tbl = { apiType: [], apiMember: [], apiKey: [], schemaNode: [], schemaValue: [] };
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
  ])],
  ['allowed', arr(tbl.schemaNode.map(n => arr([str(n), strs(sortCU(allowedByNode.get(n)).sort((a, b) => rank.schemaValue.get(a) - rank.schemaValue.get(b)))])))],
  ['types', arr(typeOrder.map(x => x[2]))],
]) + '\n');
