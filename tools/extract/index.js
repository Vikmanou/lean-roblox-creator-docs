// Extractor: vendor/creator-docs -> build/facts/*.json -> Gen/**.lean (MILESTONE.md §3 step 1).
// D4: this program only *reports facts* found in the source (names, interned ids, positions).
// It never decides a fault; every judgement is a Lean check proved by the kernel.
// Deterministic: same checkout and same extractor -> byte-identical output.
//
// Usage: node tools/extract/index.js [repoRoot=.]
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const yaml = require('js-yaml');
const { CATEGORIES } = require('./categories');
const { Interner } = require('./lib/intern');
const { shards, initialKey } = require('./lib/shard');
const L = require('./lib/lean');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const genDir = path.join(root, 'Gen');
const factsDir = path.join(root, 'build', 'facts');
const ENGINE = 'content/en-us/reference/engine/';

if (!fs.existsSync(path.join(src, 'content'))) {
  console.error(`extract: ${src} has no content/. Run: git submodule update --init --depth 1 vendor/creator-docs`);
  process.exit(2);
}

// ---------------------------------------------------------------- stage 1: parse
const commit = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// Identity of this extractor: hash of its own sources (a commit sha would be circular).
function extractorId() {
  const dir = __dirname;
  const files = ['index.js', 'categories.js', ...fs.readdirSync(path.join(dir, 'lib')).sort().map(f => 'lib/' + f)];
  const h = crypto.createHash('sha256');
  for (const f of files) h.update(f + '\0' + fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') + '\0');
  return h.digest('hex').slice(0, 12);
}

// Walk the working tree (the independent extraction reads git objects instead).
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const files = walk(path.join(src, 'content')).map(f => path.relative(src, f).split(path.sep).join('/')).sort();
const counts = CATEGORIES.map(c => [c.key, files.filter(f => c.test(f)).length]);

function loadYaml(rel) {
  const doc = yaml.load(fs.readFileSync(path.join(src, rel), 'utf8'));
  if (doc === null || typeof doc !== 'object') throw new Error(`${rel}: not a YAML mapping`);
  return doc;
}
const strList = (rel, key, v) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every(x => typeof x === 'string')) throw new Error(`${rel}: ${key} is not a list of strings`);
  return v;
};

const classFiles = files.filter(f => f.startsWith(ENGINE + 'classes/') && f.endsWith('.yaml'));
const classes = classFiles.map(rel => {
  const d = loadYaml(rel);
  if (typeof d.name !== 'string') throw new Error(`${rel}: missing name`);
  return { file: rel, name: d.name, inherits: strList(rel, 'inherits', d.inherits) };
});

// ---------------------------------------------------------------- stage 2: intern
const classIds = new Interner();
for (const c of classes) { classIds.add(c.name); c.inherits.forEach(t => classIds.add(t)); }
classIds.freeze();

// ---------------------------------------------------------------- stage 3: facts
const byKey = new Map();
for (const c of [...classes].sort((a, b) => classIds.id(a.name) - classIds.id(b.name))) {
  const k = initialKey(c.name);
  if (!byKey.has(k)) byKey.set(k, []);
  byKey.get(k).push({ id: classIds.id(c.name), inherits: c.inherits.map(t => classIds.id(t)) });
}
const facts = {
  meta: { commit, extractor: extractorId() },
  manifest: { counts },
  names: { apiClass: classIds.table },
  api: {
    classShards: shards(byKey),
    definedClass: classes.map(c => classIds.id(c.name)).sort((a, b) => a - b),
  },
};
fs.mkdirSync(factsDir, { recursive: true });
fs.writeFileSync(path.join(factsDir, 'facts.json'), JSON.stringify(facts) + '\n');

// ---------------------------------------------------------------- stage 4: emit Gen/**
// Reads only `facts`, so Gen is a pure function of build/facts/facts.json.
const emitted = new Map(); // relative path -> content
const hdr = L.header(facts.meta);

emitted.set('Gen/Manifest.lean', [
  hdr + 'namespace Gen.Manifest', '',
  '/-- Commit of the checkout this data was extracted from. -/',
  `def commit : String := ${L.lstr(facts.meta.commit)}`, '',
  '/-- Hash of the extractor sources that produced this data. -/',
  `def extractor : String := ${L.lstr(facts.meta.extractor)}`, '',
  '/-- Number of source files per category (see tools/extract/categories.js). -/',
  'def counts : List (String × Nat) := [',
  facts.manifest.counts.map(([k, n]) => `  (${L.lstr(k)}, ${n})`).join(',\n'),
  ']', '', 'end Gen.Manifest', '',
].join('\n'));

const names = facts.names.apiClass;
emitted.set('Gen/Names.lean', [
  hdr + '/-! id → name tables. Read only by `roundtrip` and `report`; never by a check. -/',
  `set_option maxRecDepth ${L.recDepth(names.length)}`, '',
  'namespace Gen.Names', '',
  '/-- `apiClass` names; the index is the id. -/',
  'def apiClass : List String := [',
  names.map(n => '  ' + L.lstr(n)).join(',\n'),
  ']', '', 'end Gen.Names', '',
].join('\n'));

const bm = facts.api.definedClass.reduce((acc, i) => acc | (1n << BigInt(i)), 0n);
emitted.set('Gen/Api/Bitmaps.lean', [
  hdr + 'namespace Gen.Api.Bitmaps', '',
  '/-- Bitmap of the defined `apiClass` ids (one class file each). Tied to the class records by',
  '`Results.Api.Bitmaps.definedClass_eq`. -/',
  `noncomputable def definedClass : Nat := nat_lit 0x${bm.toString(16)}`, '',
  'end Gen.Api.Bitmaps', '',
].join('\n'));

for (const s of facts.api.classShards) {
  emitted.set(`Gen/Api/Classes/${s.name}.lean`, [
    hdr + 'import CreatorDocs.Kernel.Records', '',
    `set_option maxRecDepth ${L.recDepth(s.records.length)}`, '',
    `namespace Gen.Api.Classes.${s.name}`, 'open CreatorDocs', '',
    '/-- ⟨class id, inherits ids⟩, ordered by id. -/',
    'noncomputable def records : List ClassRec := [',
    s.records.map(r => `  ⟨${L.nat(r.id)}, ${L.natList(r.inherits)}⟩`).join(',\n'),
    ']', '', `end Gen.Api.Classes.${s.name}`, '',
  ].join('\n'));
}
const shardNames = facts.api.classShards.map(s => s.name);
emitted.set('Gen/Api/Classes.lean', [
  hdr + shardNames.map(n => `import Gen.Api.Classes.${n}`).join('\n'), '',
  'namespace Gen.Api.Classes', 'open CreatorDocs', '',
  '/-- Every class record, in shard order (not necessarily id order). -/',
  'noncomputable def all : List ClassRec :=',
  '  ' + shardNames.map(n => `${n}.records`).join(' ++\n  '), '',
  'end Gen.Api.Classes', '',
].join('\n'));

const modules = [...emitted.keys()].filter(p => p.startsWith('Gen/')).map(p => p.slice(0, -5).replace(/\//g, '.')).sort();
emitted.set('Gen.lean', hdr + modules.map(m => `import ${m}`).join('\n') + '\n');

// Replace Gen/ wholesale so that removed shards disappear.
fs.rmSync(genDir, { recursive: true, force: true });
for (const [rel, content] of emitted) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
}
console.log(`extract: creator-docs@${commit.slice(0, 12)} extractor@${facts.meta.extractor}: ` +
  `${classes.length} classes, ${names.length} class names, ${shardNames.length} shards, ${emitted.size} files`);
