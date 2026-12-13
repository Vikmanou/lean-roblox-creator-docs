// Independent verifier for the `api` family (A1–A14), MILESTONE.md M10 / D23.
// Written from MILESTONE.md §2 (D22, D27–D30, D36), §5 M4 and report/SCHEMA.md only.
// Reads vendor/creator-docs/content/en-us/reference/engine/** and tools/schemas/engine/*.json,
// spec/engine.json; writes verify/out/api.json.
//
// Usage: node verify/api.js [repoRoot=.] [--per-occurrence] [--stats]
'use strict';
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const ROOT = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || '.');
const VENDOR = path.join(ROOT, 'vendor', 'creator-docs');
const ENGINE = path.join(VENDOR, 'content', 'en-us', 'reference', 'engine');
const SCHEMAS = path.join(VENDOR, 'tools', 'schemas', 'engine');
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, 'spec', 'engine.json'), 'utf8'));

const TAG_DEP = spec.tags.deprecated, TAG_SVC = spec.tags.service, TAG_NC = spec.tags.notCreatable;
const ROOT_CLASS = spec.rootClass.name;
const PRIMS = new Set(spec.primitiveTypes.map(p => p.name));

// ---------- load ----------
const DIRS = { classes: 'class', datatypes: 'datatype', enums: 'enum', globals: 'global', libraries: 'library' };
// member sections per directory: [section, separator or '' for unprefixed, callable]
const SECTIONS = {
  classes: [['properties', '.', false], ['methods', ':', true], ['events', '.', false], ['callbacks', '.', true]],
  datatypes: [['constructors', '.', true], ['constants', '.', false], ['properties', '.', false], ['methods', ':', true], ['functions', '.', true], ['math_operations', '', true]],
  enums: [['items', '', false]],
  globals: [['properties', '', false], ['functions', '', true]],
  libraries: [['properties', '.', false], ['functions', '.', true]],
};

const types = []; // {kind, dir, file, name, raw, members, key}
const byKind = { class: new Map(), datatype: new Map(), enum: new Map(), global: new Map(), library: new Map() };
for (const dir of Object.keys(DIRS)) {
  const d = path.join(ENGINE, dir);
  for (const f of fs.readdirSync(d).filter(f => f.endsWith('.yaml')).sort()) {
    const raw = YAML.parse(fs.readFileSync(path.join(d, f), 'utf8'));
    const file = f.slice(0, -5);
    const kind = DIRS[dir];
    const t = { kind, dir, file, name: raw.name, raw, key: `${kind}:${file}`, members: [] };
    for (const [sec, sep, callable] of SECTIONS[dir]) {
      for (const m of raw[sec] || []) {
        const name = String(m.name);
        let short = name;
        if (sep) { const i = Math.max(name.lastIndexOf('.'), name.lastIndexOf(':')); short = i >= 0 ? name.slice(i + 1) : name; }
        t.members.push({ sec, sep, callable, name, short, raw: m, key: `${kind}:${file}.${short}`, owner: t });
      }
    }
    types.push(t);
    byKind[kind].set(file, t);
  }
}
const classes = [...byKind.class.values()];

const faults = [];
const add = (code, kind, subject, target = '') => faults.push({ code, kind, subject, target });
const tags = x => (Array.isArray(x.tags) ? x.tags : []);
const isDep = x => tags(x).includes(TAG_DEP);
const msg = x => (typeof x.deprecation_message === 'string' ? x.deprecation_message : '');
const nonEmpty = s => typeof s === 'string' && s.trim().length > 0;

// ---------- A1–A3 inheritance ----------
const parentsOf = c => (Array.isArray(c.raw.inherits) ? c.raw.inherits.map(String) : []);
for (const c of classes) {
  const ps = parentsOf(c);
  for (const p of ps) if (!byKind.class.has(p)) add('A1', 'inheritsMissing', c.file, p);
  if (ps.length > 1) add('A2', 'multiParent', c.file);
  if (ps.length === 0 && c.file !== ROOT_CLASS) add('A2', 'extraRoot', c.file);
}
// A2 rankViolation: an edge class -> parent lying on a cycle (parent reaches class again)
{
  const reaches = (from, to) => {
    const seen = new Set(); const st = [from];
    while (st.length) { const x = st.pop(); if (x === to) return true; if (seen.has(x)) continue; seen.add(x); const c = byKind.class.get(x); if (c) st.push(...parentsOf(c)); }
    return false;
  };
  for (const c of classes) for (const p of parentsOf(c)) if (byKind.class.has(p) && reaches(p, c.file)) add('A2', 'rankViolation', c.file, p);
}
// A3
const childrenOf = new Map();
for (const c of classes) for (const p of parentsOf(c)) { if (!childrenOf.has(p)) childrenOf.set(p, []); childrenOf.get(p).push(c.file); }
for (const c of classes) {
  const listed = Array.isArray(c.raw.descendants) ? c.raw.descendants.map(String) : [];
  const actual = childrenOf.get(c.file) || [];
  for (const d of listed) if (!actual.includes(d)) add('A3', 'descendantNotChild', c.file, d);
  for (const d of actual) if (!listed.includes(d)) add('A3', 'childNotListed', c.file, d);
}

// ancestors (nearest first), cycle-safe, following the first parent chain breadth-first
function ancestors(c) {
  const out = []; const seen = new Set([c.file]); let q = parentsOf(c);
  while (q.length) {
    const nq = [];
    for (const p of q) { if (seen.has(p)) continue; seen.add(p); const pc = byKind.class.get(p); if (!pc) continue; out.push(pc); nq.push(...parentsOf(pc)); }
    q = nq;
  }
  return out;
}

// ---------- A4 type references ----------
function typeIdents(s) {
  // Luau-style type expression: identifiers (dotted), punctuation, string literals.
  const out = [];
  const re = /\s+|"[^"]*"|'[^']*'|->|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*|\.\.\.|./g;
  const toks = [];
  let m;
  while ((m = re.exec(s))) if (!/^\s+$/.test(m[0])) toks.push(m[0]);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (!/^[A-Za-z_]/.test(t)) continue;
    if (toks[i + 1] === ':') continue; // field or parameter name
    out.push(t);
  }
  return out;
}
function typeResolves(id) {
  if (id.startsWith('Enum.')) { const r = id.slice(5); return !r.includes('.') && byKind.enum.has(r); }
  if (id.includes('.')) return false;
  return PRIMS.has(id) || byKind.class.has(id) || byKind.datatype.has(id) || byKind.enum.has(id);
}
for (const t of types) for (const m of t.members) {
  const r = m.raw; const ts = [];
  if (m.sec !== 'items') {
    for (const f of ['type', 'type_a', 'type_b', 'return_type']) if (f in r && r[f] != null) ts.push(String(r[f]));
    for (const p of r.parameters || []) if (p && p.type != null) ts.push(String(p.type));
    for (const p of r.returns || []) if (p && p.type != null) ts.push(String(p.type));
  }
  for (const s of ts) for (const id of typeIdents(s)) if (!typeResolves(id)) add('A4', 'typeUnresolved', m.key, id);
}

// ---------- A5, A9, A6, A7, A8, A10, A14c ----------
for (const t of types) {
  const ents = [[t.key, t.raw], ...t.members.map(m => [m.key, m.raw])];
  for (const [k, x] of ents) {
    if (isDep(x) && !nonEmpty(msg(x))) add('A5', 'deprecatedNoMessage', k);
    if (!isDep(x) && nonEmpty(msg(x))) add('A5', 'messageNotDeprecated', k);
    if (!nonEmpty(x.summary)) add('A9', 'emptySummary', k);
  }
  // A6
  for (const m of t.members) {
    if (m.sep) { if (!(m.name.startsWith(t.name + m.sep) && m.name.length > t.name.length + 1)) add('A6', 'memberPrefix', m.key); }
    else if (/[.:]/.test(m.name) && m.sec !== 'math_operations') add('A6', 'memberPrefix', m.key);
  }
  // A7 duplicateMember (A8 for enum items)
  if (t.kind !== 'enum') {
    const seen = new Map();
    for (const m of t.members) {
      const prev = seen.get(m.short);
      if (prev) { if (!(prev.every(p => p.callable) && m.callable)) add('A7', 'duplicateMember', m.key); prev.push(m); }
      else seen.set(m.short, [m]);
    }
  } else {
    const names = new Set(), vals = new Set();
    for (const m of t.members) {
      if (names.has(m.name)) add('A8', 'duplicateItemName', m.key); names.add(m.name);
      const v = String(m.raw.value);
      if (vals.has(v)) add('A8', 'duplicateItemValue', m.key, v); vals.add(v);
    }
  }
  // A10
  if (String(t.name) !== t.file) add('A10', 'fileNameMismatch', String(t.name), t.file);
  // A14 deprecatedTypeLiveMember
  if (isDep(t.raw)) for (const m of t.members) if (!isDep(m.raw)) add('A14', 'deprecatedTypeLiveMember', t.key, m.key);
}
// A7 memberOverride: a class member whose name is defined on an ancestor (nearest ancestor reported)
for (const c of classes) {
  const anc = ancestors(c);
  for (const m of c.members) {
    for (const a of anc) {
      const am = a.members.find(x => x.short === m.short);
      if (am) { add('A7', 'memberOverride', m.key, am.key); break; }
    }
  }
}
// A14 services
for (const c of classes) {
  if (!tags(c.raw).includes(TAG_SVC)) continue;
  if (!tags(c.raw).includes(TAG_NC)) add('A14', 'serviceCreatable', c.file);
  for (const ch of childrenOf.get(c.file) || []) add('A14', 'serviceSubclassed', c.file, ch);
}

// ---------- inline references (A12, A13) ----------
// D37 (M10): one row per distinct reference per text field; `--per-occurrence` for the other reading.
const DEDUP_FIELD = !process.argv.includes('--per-occurrence');
const REF_KIND = { Class: 'class', Datatype: 'datatype', Enum: 'enum', Global: 'global', Library: 'library' };
function stripFences(text) {
  // drop fenced code blocks (``` or ~~~)
  const lines = text.split('\n'); const out = []; let fence = null;
  for (const l of lines) {
    const m = l.match(/^\s*(`{3,}|~{3,})/);
    if (fence) { if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null; out.push(''); continue; }
    if (m) { fence = m[1]; out.push(''); continue; }
    out.push(l);
  }
  return out.join('\n');
}
function scanRefs(text) {
  if (typeof text !== 'string') return [];
  const t = stripFences(text); const out = [];
  const re = /`([^`\n]+)`/g; let m;
  while ((m = re.exec(t))) {
    const inner = m[1];
    const km = inner.match(/^(Class|Datatype|Enum|Global|Library)\.(.*)$/s);
    if (!km) continue;
    let body = km[2];
    const bar = body.indexOf('|'); if (bar >= 0) body = body.slice(0, bar);
    body = body.replace(/\([^()]*\)$/, '');
    out.push({ kind: REF_KIND[km[1]], body });
  }
  return out;
}
// key as written: `<kind>:<Type>.<member as written>` (the separator after the type name becomes `.`)
function refKey(r) { return `${r.kind}:${r.body.replace(/^([^.:]*)[.:]/, '$1.')}`; }
// resolve: returns the defined entity ({key, raw, type}) or null
function resolveRef(r) {
  const body = r.body;
  const i = body.search(/[.:]/);
  const tn = i < 0 ? body : body.slice(0, i);
  const t = byKind[r.kind].get(tn);
  if (!t) return null;
  if (i < 0) return { key: t.key, raw: t.raw, type: t };
  const mn = body.slice(i + 1);
  const chain = t.kind === 'class' ? [t, ...ancestors(t)] : [t];
  for (const c of chain) {
    const m = c.members.find(x => x.short === mn);
    if (m) return { key: m.key, raw: m.raw, type: c };
  }
  return null;
}
for (const t of types) {
  const ents = [[t.key, t.raw, t], ...t.members.map(m => [m.key, m.raw, t])];
  for (const [k, x] of ents) {
    // A13: summaries/descriptions incl. parameter and return summaries
    const texts = [x.summary, x.description];
    for (const p of x.parameters || []) texts.push(p && p.summary);
    for (const p of x.returns || []) texts.push(p && p.summary);
    for (const s of texts) { const seen = new Set(); for (const r of scanRefs(s)) { if (resolveRef(r) || (DEDUP_FIELD && seen.has(refKey(r)))) continue; seen.add(refKey(r)); add('A13', 'refUnresolved', k, refKey(r)); } }
    // A12: deprecation messages
    for (const r of scanRefs(msg(x))) {
      const e = resolveRef(r);
      if (!e) { add('A12', 'deprecationRefUnresolved', k, refKey(r)); continue; }
      if (e.key === k || e.key === t.key) continue; // names itself or its own type
      if (isDep(e.raw)) add('A12', 'deprecationRefDeprecated', k, e.key);
    }
  }
}

// ---------- A11 schema enums ----------
function schemaCheck(schemaFile, doc) {
  const S = JSON.parse(fs.readFileSync(path.join(SCHEMAS, schemaFile), 'utf8'));
  const deref = ref => { const parts = ref.replace(/^#\//, '').split('/'); let n = S; for (const p of parts) n = n[p]; return n; };
  const typeOk = (sch, v) => {
    if (!sch.type) return true;
    const ts = Array.isArray(sch.type) ? sch.type : [sch.type];
    return ts.some(ty => ty === 'string' ? typeof v === 'string' : ty === 'boolean' ? typeof v === 'boolean' : ty === 'number' ? typeof v === 'number' : ty === 'integer' ? Number.isInteger(v) : ty === 'null' ? v === null : ty === 'array' ? Array.isArray(v) : ty === 'object' ? v && typeof v === 'object' && !Array.isArray(v) : true);
  };
  // returns list of violations [nodeName, value]
  function walk(sch, v, node) {
    let errs = [];
    if (sch.$ref) { const name = sch.$ref.replace(/^#\/definitions\//, ''); errs = errs.concat(walk(deref(sch.$ref), v, name)); }
    for (const s of sch.allOf || []) errs = errs.concat(walk(s, v, node));
    if (sch.anyOf) {
      const branches = sch.anyOf.filter(s => typeOk(s.$ref ? deref(s.$ref) : s, v));
      const res = branches.map(s => walk(s, v, node));
      if (res.length && !res.some(r => r.length === 0)) errs = errs.concat(res[0]);
    }
    if (sch.enum && !sch.enum.includes(v)) errs.push([node, v]);
    if (sch.properties && v && typeof v === 'object' && !Array.isArray(v))
      for (const k of Object.keys(sch.properties)) if (k in v) errs = errs.concat(walk(sch.properties[k], v[k], `${node}.${k}`));
    if (sch.items && Array.isArray(v)) for (const x of v) errs = errs.concat(walk(sch.items, x, `${node}[]`));
    return errs;
  }
  // walk per entity: top-level fields belong to the type, member-section entries to the member
  for (const k of Object.keys(S.properties)) if (k in doc.raw) {
    const sec = SECTIONS[doc.dir].find(s => s[0] === k);
    if (sec) {
      const items = doc.raw[k] || [];
      const mems = doc.members.filter(m => m.sec === k);
      let itemSch = S.properties[k]; if (itemSch.$ref) itemSch = deref(itemSch.$ref);
      itemSch = itemSch.items || {};
      items.forEach((x, i) => { for (const [n, v] of walk(itemSch, x, k)) add('A11', 'schemaValueInvalid', mems[i].key, `${n} = ${v}`); });
    } else for (const [n, v] of walk(S.properties[k], doc.raw[k], k)) add('A11', 'schemaValueInvalid', doc.key, `${n} = ${v}`);
  }
}
for (const t of types) schemaCheck(`${t.dir}.json`, t);

if (process.argv.includes('--stats')) {
  // inline reference counts: per occurrence and distinct per text field (MILESTONE.md M4 states 20,982)
  let occA13 = 0, occA12 = 0, distA13 = 0, distA12 = 0;
  for (const t of types) for (const x of [t.raw, ...t.members.map(m => m.raw)]) {
    const texts = [x.summary, x.description];
    for (const p of x.parameters || []) texts.push(p && p.summary);
    for (const p of x.returns || []) texts.push(p && p.summary);
    for (const s of texts) { const r = scanRefs(s); occA13 += r.length; distA13 += new Set(r.map(refKey)).size; }
    const r = scanRefs(msg(x)); occA12 += r.length; distA12 += new Set(r.map(refKey)).size;
  }
  console.log({ occA13, occA12, distA13, distA12, occ: occA13 + occA12, dist: distA13 + distA12 });
}

// ---------- output ----------
const CHECKED = ['inheritsMissing', 'multiParent', 'rankViolation', 'extraRoot', 'descendantNotChild', 'childNotListed', 'typeUnresolved', 'deprecatedNoMessage', 'messageNotDeprecated', 'memberPrefix', 'duplicateMember', 'memberOverride', 'duplicateItemName', 'duplicateItemValue', 'emptySummary', 'fileNameMismatch', 'schemaValueInvalid', 'deprecationRefUnresolved', 'deprecationRefDeprecated', 'refUnresolved', 'serviceCreatable', 'serviceSubclassed', 'deprecatedTypeLiveMember'];
fs.mkdirSync(path.join(ROOT, 'verify', 'out'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'verify', 'out', 'api.json'), JSON.stringify({ checked: CHECKED, faults }, null, 1) + '\n');
const cnt = {}; for (const f of faults) cnt[f.kind] = (cnt[f.kind] || 0) + 1;
console.log(`api: ${types.length} types, ${types.reduce((a, t) => a + t.members.length, 0)} members, ${faults.length} faults`);
for (const k of CHECKED) console.log(`  ${k.padEnd(26)} ${cnt[k] || 0}`);
