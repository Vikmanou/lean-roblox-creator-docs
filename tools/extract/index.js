// Extractor: vendor/creator-docs -> build/facts/facts.json -> Gen/**.lean (MILESTONE.md §3 step 1).
// D4: this program only *reports facts* found in the source (names, interned ids, lengths,
// positions). It never decides a fault; every judgement is a Lean check proved by the kernel.
// Deterministic: same checkout and same extractor -> byte-identical output.
//
// Usage: node tools/extract/index.js [repoRoot=.]
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { CATEGORIES } = require('./categories');
const { Interner } = require('./lib/intern');
const { shards, initialKey } = require('./lib/shard');
const { parseEngine, classTables, KINDS } = require('./lib/engine');
const L = require('./lib/lean');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const genDir = path.join(root, 'Gen');
const factsDir = path.join(root, 'build', 'facts');
const specFile = path.join(root, 'spec', 'engine.json');

if (!fs.existsSync(path.join(src, 'content'))) {
  console.error(`extract: ${src} has no content/. Run: git submodule update --init --depth 1 vendor/creator-docs`);
  process.exit(2);
}

// ---------------------------------------------------------------- stage 1: parse
const commit = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// Identity of this extractor: hash of its own sources and the spec (a commit sha would be circular).
function extractorId() {
  const dir = __dirname;
  const files = ['index.js', 'categories.js', ...fs.readdirSync(path.join(dir, 'lib')).sort().map(f => 'lib/' + f)];
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(f + '\0' + fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') + '\0');
  h.update('spec/engine.json\0' + fs.readFileSync(specFile, 'utf8').replace(/\r\n/g, '\n'));
  return h.digest('hex').slice(0, 12);
}

// Walk the working tree (the independent extraction reads git objects instead).
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const files = walk(path.join(src, 'content')).map(f => path.relative(src, f).split(path.sep).join('/')).sort();
const counts = CATEGORIES.map(c => [c.key, files.filter(f => c.test(f)).length]);

const spec = JSON.parse(fs.readFileSync(specFile, 'utf8'));
const { types, enumNodes } = parseEngine(src, files);
const ct = classTables(types);
const fileOfClass = n => ct.classes.get(n).file;

// Keys of API entities: `<kind>:<File>` for a type, `<kind>:<File>.<member>` for a member.
const typeKey = t => `${t.kindKey}:${t.file}`;
const memberKey = (t, short) => `${t.kindKey}:${t.file}.${short}`;
// Candidate keys of an inline reference: the literal target first, then (for members of a
// defined class) the same member on each ancestor, nearest first.
function candidates(r) {
  if (r.member === null) return [`${r.kind}:${r.type}`];
  if (r.kind === 'class' && ct.classes.has(r.type)) return ct.chain(r.type).map(n => `class:${fileOfClass(n)}.${r.member}`);
  return [`${r.kind}:${r.type}.${r.member}`];
}
for (const t of types) {
  t.key = typeKey(t);
  for (const r of t.refs) r.cands = candidates(r);
  for (const m of t.members) {
    m.key = memberKey(t, m.short);
    for (const r of m.refs) r.cands = candidates(r);
    m.overrides = t.kind === 0 ? ct.chain(t.name).slice(1).map(n => `class:${fileOfClass(n)}.${m.short}`) : [];
  }
}

// ---------------------------------------------------------------- stage 2: intern
const apiType = new Interner(), apiMember = new Interner(), apiKey = new Interner();
const schemaNode = new Interner(), schemaValue = new Interner();
apiType.add(spec.rootClass.name);
spec.primitiveTypes.forEach(p => apiType.add(p.name));
[spec.tags.deprecated, spec.tags.service, spec.tags.notCreatable].forEach(v => schemaValue.add(v));
for (const [id, vals] of enumNodes) { schemaNode.add(id); vals.forEach(v => schemaValue.add(v)); }
for (const t of types) {
  [t.name, t.file, ...t.inherits, ...t.descendants].forEach(n => apiType.add(n));
  apiKey.add(t.key);
  t.tags.forEach(v => schemaValue.add(v));
  t.values.forEach(v => schemaValue.add(v.value));
  t.refs.forEach(r => r.cands.forEach(k => apiKey.add(k)));
  for (const m of t.members) {
    if (m.qual !== null) apiType.add(m.qual);
    apiMember.add(m.short);
    apiKey.add(m.key);
    m.tags.forEach(v => schemaValue.add(v));
    m.values.forEach(v => schemaValue.add(v.value));
    m.types.forEach(x => apiType.add(x.name));
    m.refs.forEach(r => r.cands.forEach(k => apiKey.add(k)));
    m.overrides.forEach(k => apiKey.add(k));
  }
}
[apiType, apiMember, apiKey, schemaNode, schemaValue].forEach(i => i.freeze());

// ---------------------------------------------------------------- stage 3: facts
const T = n => apiType.id(n), K = k => apiKey.id(k), V = v => schemaValue.id(v);
// Schema values per entity, sorted by (node, value) so their order is canonical.
const values = vs => vs.map(v => [schemaNode.id(v.node), V(v.value)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const refs = rs => rs.map(r => [r.field, r.cands.map(K)]);
const typeRec = t => ({
  kind: t.kind, id: T(t.name), key: K(t.key), file: T(t.file),
  inherits: t.inherits.map(T), descendants: t.descendants.map(T),
  rank: t.kind === 0 ? ct.rank.get(t.name) : 0,
  tags: t.tags.map(V), depLen: t.depLen, summaryLen: t.summaryLen,
  values: values(t.values), refs: refs(t.refs),
  members: t.members.map(m => ({
    mkind: m.mkind, key: K(m.key), qual: m.qual === null ? null : T(m.qual), sep: m.sep, short: apiMember.id(m.short),
    tags: m.tags.map(V), depLen: m.depLen, summaryLen: m.summaryLen,
    types: m.types.map(x => [x.enumQual, T(x.name)]), values: values(m.values), refs: refs(m.refs),
    overrides: m.overrides.map(K), value: m.value,
  })),
});
const weight = t => 1 + t.members.length + t.refs.length + t.members.reduce((a, m) => a + m.refs.length, 0);
const typeShards = KINDS.flatMap(kind => {
  const groups = new Map();
  for (const t of types.filter(x => x.kind === kind.code).sort((a, b) => T(a.name) - T(b.name) || (a.file < b.file ? -1 : 1))) {
    const k = initialKey(t.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  return shards(groups, weight).map(s => ({ kind: kind.shard, name: s.name, records: s.records.map(typeRec) }));
});
const ids = (pred, f) => [...new Set(types.filter(pred).map(f))].sort((a, b) => a - b);
const isDep = tags => tags.includes(spec.tags.deprecated);
const facts = {
  meta: { commit, extractor: extractorId() },
  manifest: { counts },
  names: { apiType: apiType.table, apiMember: apiMember.table, apiKey: apiKey.table, schemaNode: schemaNode.table, schemaValue: schemaValue.table },
  api: {
    consts: { rootClass: T(spec.rootClass.name), tagDeprecated: V(spec.tags.deprecated), tagService: V(spec.tags.service), tagNotCreatable: V(spec.tags.notCreatable) },
    defined: {
      class: ids(t => t.kind === 0, t => T(t.name)), datatype: ids(t => t.kind === 1, t => T(t.name)),
      enum: ids(t => t.kind === 2, t => T(t.name)),
      primitive: [...new Set(spec.primitiveTypes.map(p => T(p.name)))].sort((a, b) => a - b),
      key: [...new Set(types.flatMap(t => [K(t.key), ...t.members.map(m => K(m.key))]))].sort((a, b) => a - b),
      deprecatedKey: [...new Set(types.flatMap(t => [...(isDep(t.tags) ? [K(t.key)] : []), ...t.members.filter(m => isDep(m.tags)).map(m => K(m.key))]))].sort((a, b) => a - b),
    },
    allowed: schemaNode.table.map(n => [...new Set(enumNodes.get(n).map(V))].sort((a, b) => a - b)),
    shards: typeShards,
  },
};
// Mutation testing only (scripts/mutate.sh): apply one data mutant to the facts before Gen/ is
// emitted, and record the theorem it must break. facts.json keeps the real facts.
if (process.env.CREATOR_DOCS_MUTANT) {
  const mutant = require(path.join(root, 'scripts', 'mutants.js'))[process.env.CREATOR_DOCS_MUTANT];
  if (!mutant) throw new Error(`unknown mutant ${process.env.CREATOR_DOCS_MUTANT}`);
  fs.mkdirSync(path.join(root, 'build'), { recursive: true });
  fs.writeFileSync(path.join(root, 'build', 'mutant-expect.txt'), mutant(facts) + '\n');
} else {
  fs.mkdirSync(factsDir, { recursive: true });
  fs.writeFileSync(path.join(factsDir, 'facts.json'), JSON.stringify(facts) + '\n');
}

// ---------------------------------------------------------------- stage 4: emit Gen/**
// Reads only `facts`, so Gen is a pure function of build/facts/facts.json.
const emitted = new Map(); // relative path -> content
const hdr = L.header(facts.meta);
const N = L.nat, NL = L.natList;
const bitmap = xs => '0x' + xs.reduce((acc, i) => acc | (1n << BigInt(i)), 0n).toString(16);

emitted.set('Gen/Manifest.lean', [
  hdr + 'namespace Gen.Manifest', '',
  '/-- Commit of the checkout this data was extracted from. -/',
  `def commit : String := ${L.lstr(facts.meta.commit)}`, '',
  '/-- Hash of the extractor sources (and spec/engine.json) that produced this data. -/',
  `def extractor : String := ${L.lstr(facts.meta.extractor)}`, '',
  '/-- Number of source files per category (see tools/extract/categories.js). -/',
  'def counts : List (String × Nat) := [',
  facts.manifest.counts.map(([k, n]) => `  (${L.lstr(k)}, ${n})`).join(',\n'),
  ']', '', 'end Gen.Manifest', '',
].join('\n'));

// id -> name tables, chunked (≤ 5000 entries per file).
const tableDocs = {
  apiType: 'engine type-level names (types, files, type references, `inherits` targets)',
  apiMember: 'member names without their owner prefix',
  apiKey: 'API entity keys `<kind>:<File>` and `<kind>:<File>.<member>`',
  schemaNode: 'schema nodes with a closed `enum` (`<schema file>#<JSON pointer>`)',
  schemaValue: 'enum and tag values',
};
for (const [tbl, doc] of Object.entries(tableDocs)) {
  const names = facts.names[tbl];
  const cap = Tbl => Tbl[0].toUpperCase() + Tbl.slice(1);
  const chunks = [];
  for (let i = 0; i === 0 || i < names.length; i += 5000) chunks.push(names.slice(i, i + 5000));
  const parts = chunks.map((c, i) => {
    const mod = `Gen.Names.${cap(tbl)}.P${i}`;
    emitted.set(`Gen/Names/${cap(tbl)}/P${i}.lean`, [
      hdr + `set_option maxRecDepth ${L.recDepth(c.length)}`, '',
      `namespace ${mod}`, '',
      `/-- \`${tbl}\` names ${i * 5000}–${i * 5000 + c.length - 1}. -/`,
      'def names : List String := [', c.map(n => '  ' + L.lstr(n)).join(',\n'), ']', '', `end ${mod}`, '',
    ].join('\n'));
    return mod;
  });
  emitted.set(`Gen/Names/${cap(tbl)}.lean`, [
    hdr + parts.map(m => `import ${m}`).join('\n'), '', 'namespace Gen.Names', '',
    `/-- ${doc}; the index is the id. -/`,
    `def ${tbl} : List String :=`, '  ' + parts.map(m => `${m}.names`).join(' ++\n  '), '', 'end Gen.Names', '',
  ].join('\n'));
}
emitted.set('Gen/Names.lean', hdr + Object.keys(tableDocs).map(t => `import Gen.Names.${t[0].toUpperCase() + t.slice(1)}`).join('\n') +
  '\n\n/-! id → name tables. Read only by `roundtrip` and `report`; never by a check. -/\n');

const c = facts.api.consts;
emitted.set('Gen/Api/Consts.lean', [
  hdr + 'namespace Gen.Api.Consts', '',
  '/-- `apiType` id of the root class named in spec/engine.json (A2). -/',
  `noncomputable def rootClass : Nat := ${N(c.rootClass)}`,
  '/-- `schemaValue` ids of the tags named in spec/engine.json (A5, A14). -/',
  `noncomputable def tagDeprecated : Nat := ${N(c.tagDeprecated)}`,
  `noncomputable def tagService : Nat := ${N(c.tagService)}`,
  `noncomputable def tagNotCreatable : Nat := ${N(c.tagNotCreatable)}`, '',
  'end Gen.Api.Consts', '',
].join('\n'));

const d = facts.api.defined;
emitted.set('Gen/Api/Bitmaps.lean', [
  hdr + 'namespace Gen.Api.Bitmaps', '',
  '/-! Id sets as bitmaps. Each one that is derived from the type records is tied to them by a',
  'theorem in `Results.Api.Bitmaps`; `primitiveType` comes from spec/engine.json. -/', '',
  '/-- `apiType` ids of the defined classes. -/',
  `noncomputable def definedClass : Nat := nat_lit ${bitmap(d.class)}`,
  '/-- `apiType` ids of the defined datatypes. -/',
  `noncomputable def definedDatatype : Nat := nat_lit ${bitmap(d.datatype)}`,
  '/-- `apiType` ids of the defined enums. -/',
  `noncomputable def definedEnum : Nat := nat_lit ${bitmap(d.enum)}`,
  '/-- `apiType` ids of the primitive type names of spec/engine.json. -/',
  `noncomputable def primitiveType : Nat := nat_lit ${bitmap(d.primitive)}`,
  '/-- `apiKey` ids of every defined type and member. -/',
  `noncomputable def definedKey : Nat := nat_lit ${bitmap(d.key)}`,
  '/-- `apiKey` ids of the types and members tagged `Deprecated`. -/',
  `noncomputable def deprecatedKey : Nat := nat_lit ${bitmap(d.deprecatedKey)}`, '',
  'end Gen.Api.Bitmaps', '',
].join('\n'));

emitted.set('Gen/Api/Schema.lean', [
  hdr + 'namespace Gen.Api.Schema', '',
  '/-- Per `schemaNode` id, the bitmap of its allowed `schemaValue` ids (the closed `enum`s of',
  'tools/schemas/engine/*.json). -/',
  'noncomputable def allowed : List Nat := [',
  facts.api.allowed.map(a => `  nat_lit ${bitmap(a)}`).join(',\n'),
  ']', '', 'end Gen.Api.Schema', '',
].join('\n'));

// Records. Field order follows CreatorDocs.Api.TypeRec / MemberRec.
const optNat = v => (v === null ? 'none' : `some (${N(v)})`);
const valuesLit = vs => '[' + vs.map(([n, v]) => `⟨${N(n)}, ${N(v)}⟩`).join(', ') + ']';
const refsLit = rs => '[' + rs.map(([f, cs]) => `⟨${N(f)}, ${NL(cs)}⟩`).join(', ') + ']';
const memberLit = m => `⟨${N(m.mkind)}, ${N(m.key)}, ${optNat(m.qual)}, ${N(m.sep)}, ${N(m.short)}, ${NL(m.tags)}, ` +
  `${N(m.depLen)}, ${N(m.summaryLen)}, [${m.types.map(([q, n]) => `⟨${q}, ${N(n)}⟩`).join(', ')}], ` +
  `${valuesLit(m.values)}, ${refsLit(m.refs)}, ${NL(m.overrides)}, ${optNat(m.value)}⟩`;
const typeLit = t => [
  `  ⟨${N(t.kind)}, ${N(t.id)}, ${N(t.key)}, ${N(t.file)}, ${NL(t.inherits)}, ${NL(t.descendants)}, ${N(t.rank)},`,
  `   ${NL(t.tags)}, ${N(t.depLen)}, ${N(t.summaryLen)}, ${valuesLit(t.values)}, ${refsLit(t.refs)}, [`,
  t.members.map(m => '    ' + memberLit(m)).join(',\n'),
  '   ]⟩',
].join('\n');
const shardMod = s => `Gen.Api.Types.${s.kind}.${s.name}`;
for (const s of facts.api.shards) {
  const n = s.records.reduce((a, t) => a + 1 + t.members.length, 0);
  emitted.set(`Gen/Api/Types/${s.kind}/${s.name}.lean`, [
    hdr + 'import CreatorDocs.Api.Records', '',
    `set_option maxRecDepth ${L.recDepth(n)}`, '',
    `namespace ${shardMod(s)}`, 'open CreatorDocs.Api', '',
    `/-- The ${s.kind.toLowerCase()} types with initial \`${s.name}\`, ordered by \`apiType\` id. -/`,
    'noncomputable def records : List TypeRec := [',
    s.records.map(typeLit).join(',\n'),
    ']', '', `end ${shardMod(s)}`, '',
  ].join('\n'));
}
const classShards = facts.api.shards.filter(s => s.kind === 'Class');
emitted.set('Gen/Api/Types.lean', [
  hdr + facts.api.shards.map(s => `import ${shardMod(s)}`).join('\n'), '',
  'namespace Gen.Api.Types', 'open CreatorDocs.Api', '',
  '/-- Every class record, in shard order. -/',
  'noncomputable def classes : List TypeRec :=',
  '  ' + classShards.map(s => `${s.kind}.${s.name}.records`).join(' ++\n  '), '',
  '/-- The class list that checks use to look up other classes (A2, A3, A14). A separate constant',
  'from `classes`, so that a corpus theorem can unfold its data argument and leave this one alone. -/',
  'noncomputable def classEnv : List TypeRec := classes', '',
  '/-- Every type record (classes, datatypes, enums, globals, libraries), in shard order. -/',
  'noncomputable def all : List TypeRec :=',
  '  ' + facts.api.shards.map(s => `${s.kind}.${s.name}.records`).join(' ++\n  '), '',
  'end Gen.Api.Types', '',
].join('\n'));

const modules = [...emitted.keys()].filter(p => p.startsWith('Gen/')).map(p => p.slice(0, -5).replace(/\//g, '.')).sort();
emitted.set('Gen.lean', hdr + modules.map(m => `import ${m}`).join('\n') + '\n');

// Make Gen/ exactly `emitted`: remove files no longer emitted, and write only files whose
// content changed (rewriting identical files would make Lake's up-to-date builds look stale
// to CreatorDocs.Tooling.loadEnv, which compares modification times).
const existing = fs.existsSync(genDir) ? walk(genDir).map(f => path.relative(root, f).split(path.sep).join('/')) : [];
for (const rel of existing) if (!emitted.has(rel)) fs.rmSync(path.join(root, rel));
for (const [rel, content] of emitted) {
  const file = path.join(root, rel);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
(function prune(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) prune(path.join(dir, e.name));
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
})(genDir);
const nMembers = types.reduce((a, t) => a + t.members.length, 0);
const nRefs = types.reduce((a, t) => a + t.refs.length + t.members.reduce((b, m) => b + m.refs.length, 0), 0);
console.log(`extract: creator-docs@${commit.slice(0, 12)} extractor@${facts.meta.extractor}: ` +
  `${types.length} types, ${nMembers} members, ${nRefs} refs, ${apiKey.table.length} keys, ` +
  `${facts.api.shards.length} shards, ${emitted.size} files`);
