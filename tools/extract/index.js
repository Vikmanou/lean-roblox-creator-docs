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
const { pageRefs, fences, isLua } = require('./lib/pages');
const { usesIn } = require('./lib/lua');
const { buildSite } = require('./lib/sitebuild');
const { buildCloud } = require('./lib/cloud');
const { buildFacts, UNIT_IDS } = require('./lib/facts');
const { NAV: SITE_NAV } = require('./lib/site');
const L = require('./lib/lean');
const { emitBase } = require('./lib/emit/common');
const { emitApi } = require('./lib/emit/api');
const { emitSite } = require('./lib/emit/site');
const { emitCloud } = require('./lib/emit/cloud');
const { emitFacts } = require('./lib/emit/facts');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const genDir = path.join(root, 'Gen');
const factsDir = path.join(root, 'build', 'facts');
const specFile = path.join(root, 'spec', 'engine.json');
const siteSpecFile = path.join(root, 'spec', 'site.json');
const cloudSpecFile = path.join(root, 'spec', 'cloud.json');
const factsSpecFile = path.join(root, 'spec', 'facts.json');

if (!fs.existsSync(path.join(src, 'content'))) {
  console.error(`extract: ${src} has no content/. Run: git submodule update --init --depth 1 vendor/creator-docs`);
  process.exit(2);
}

// ---------------------------------------------------------------- stage 1: parse
const commit = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// Identity of this extractor: hash of its own sources and spec/*.json (a commit sha would be circular).
function extractorId() {
  const dir = __dirname;
  const libFiles = walk(path.join(dir, 'lib')).map(f => path.relative(dir, f).split(path.sep).join('/')).sort();
  const srcFiles = ['index.js', 'categories.js', ...libFiles];
  const h = crypto.createHash('sha256');
  for (const f of srcFiles) h.update(f + '\0' + fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n') + '\0');
  for (const [label, file] of [
    ['spec/engine.json', specFile],
    ['spec/site.json', siteSpecFile],
    ['spec/cloud.json', cloudSpecFile],
    ['spec/facts.json', factsSpecFile],
  ]) {
    h.update(label + '\0' + fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') + '\0');
  }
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

// Pages and code blocks (M5). A source is a page (`content/en-us/**/*.md`: inline references and
// Luau code blocks) or an engine YAML file with Luau code blocks in its text (code only; its
// inline references are A12/A13). Each block's owner is the API entity whose text holds it.
const isDatatype = new Set(types.filter(t => t.kind === 1).map(t => t.name));
const isLibrary = new Set(types.filter(t => t.kind === 4).map(t => t.name));
// Globals of class type (`game: DataModel`) and global functions, from the globals reference.
const globalClass = new Map(), globalFun = new Map();
for (const g of types.filter(t => t.kind === 3)) {
  for (const m of g.members) {
    if (m.mkind === 0 && m.types.length === 1 && !m.types[0].enumQual && ct.classes.has(m.types[0].name) &&
      !globalClass.has(m.short)) globalClass.set(m.short, m.types[0].name);
    if (m.mkind === 4) globalFun.set(m.short, [...(globalFun.get(m.short) || []), m.key]);
  }
}
const luaCtx = {
  isDatatype: n => isDatatype.has(n), isLibrary: n => isLibrary.has(n),
  globalClass: n => globalClass.get(n), globalFunction: n => globalFun.has(n),
};
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// Uses of one block, ordered by (line, kind, candidate keys).
const usesOf = b => usesIn(b.code, b.line, luaCtx)
  .map(u => ({ line: u.line, kind: u.kind, cands: u.kind === 4 ? globalFun.get(u.target.member) : candidates(u.target) }))
  .sort((a, b) => a.line - b.line || a.kind - b.kind || cmpStr(a.cands.join('\n'), b.cands.join('\n')));
// Shard group of a page: its top directory under content/en-us/ in PascalCase, or `Root`.
const pageGroup = f => {
  const rel = f.slice('content/en-us/'.length);
  if (!rel.includes('/')) return 'Root';
  return rel.split('/')[0].split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
};
const sources = [];
for (const f of files.filter(f => f.startsWith('content/en-us/') && f.endsWith('.md'))) {
  const text = fs.readFileSync(path.join(src, f), 'utf8');
  sources.push({
    path: f, group: pageGroup(f),
    refs: pageRefs(text).map(r => ({ line: r.line, ctx: r.ctx, cands: candidates(r) })),
    blocks: fences(text).blocks.filter(b => isLua(b.lang)).map(b => ({ owner: [], uses: usesOf(b) })),
  });
}
for (const t of types) {
  if (t.blocks.length === 0) continue;
  sources.push({
    path: t.path, group: 'EngineCode', refs: [],
    blocks: t.blocks.map(b => ({ owner: b.owner ? [b.owner.key, t.key] : [t.key], uses: usesOf(b) })),
  });
}

// Site structure (S1–S9): links, assets, imports, anchors, front matter, prev/next of every
// page and engine reference file, and the navigation files.
const siteSpec = JSON.parse(fs.readFileSync(siteSpecFile, 'utf8'));
const FM_TYPES = siteSpec.types;
// Open Cloud (O0–O7): the OpenAPI documents; their rendered text joins the site records.
const cloudSpec = JSON.parse(fs.readFileSync(cloudSpecFile, 'utf8'));
const cloud = buildCloud(src, files, cloudSpec);
const site = buildSite(src, files, types, siteSpec, cloud);
// Facts and rule models (M8, D35): numeric mentions of the pages, relations (worked examples and
// table rows), the quotes the models transcribe, and the API members a rule requires.
const factsSpec = JSON.parse(fs.readFileSync(factsSpecFile, 'utf8'));
const EN = 'content/en-us/';
const apiFiles = new Set(factsSpec.apis.map(a => EN + a.file));
const factData = buildFacts(factsSpec, new Map(files.filter(f => f.startsWith(EN) && (f.endsWith('.md') || apiFiles.has(f)))
  .map(f => [f.slice(EN.length), fs.readFileSync(path.join(src, f), 'utf8')])));

// ---------------------------------------------------------------- stage 2: intern
const apiType = new Interner(), apiMember = new Interner(), apiKey = new Interner();
const schemaNode = new Interner(), schemaValue = new Interner(), page = new Interner();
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
for (const s of sources) {
  page.add(s.path);
  s.refs.forEach(r => r.cands.forEach(k => apiKey.add(k)));
  for (const b of s.blocks) { b.owner.forEach(k => apiKey.add(k)); b.uses.forEach(u => u.cands.forEach(k => apiKey.add(k))); }
}
const target = new Interner(), anchor = new Interner(), fmKey = new Interner(), navTitle = new Interner();
files.forEach(f => target.add(f));
site.routes.forEach(r => target.add(r));
const siteLinks = r => [...r.links, ...r.assets, ...r.imports, ...r.prev, ...r.next];
for (const r of site.recs) {
  target.add(r.file);
  r.anchors.forEach(a => anchor.add(a));
  for (const l of siteLinks(r)) { l.cands.forEach(c => target.add(c)); l.anchors.forEach(a => anchor.add(a)); }
}
site.fmKeys.forEach(k => fmKey.add(k));
for (const n of site.navs) {
  target.add(n.file);
  for (const l of [...n.paths, ...n.sources, ...n.refs]) l.cands.forEach(c => target.add(c));
  n.sections.forEach(s => s.forEach(e => { if (e.title !== '') navTitle.add(e.title); }));
}
const cloudName = new Interner({ allowEmpty: true }), cloudKey = new Interner();
const fact = new Interner();
UNIT_IDS.forEach(u => fact.add('unit:' + u));
factsSpec.subjects.forEach(x => fact.add('subject:' + x.id));
factsSpec.relations.forEach(x => fact.add('relation:' + x.id));
factsSpec.quotes.forEach(x => fact.add('quote:' + x.id));
factData.apis.forEach(a => [...a.fields, ...a.documented].forEach(f => fact.add('field:' + f)));
fact.freeze();
const jvalNames = v => { if (v[0] === 'str') cloudName.add(v[1]); else if (v[0] === 'arr') v[1].forEach(jvalNames); else if (v[0] === 'obj') v[1].forEach(([k, x]) => { cloudName.add(k); jvalNames(x); }); };
[...cloudSpec.versions.values, ...cloudSpec.responseCodes.values, ...cloudSpec.successCodes.values].forEach(v => cloudName.add(v));
for (const sp of cloud.specs) {
  target.add(sp.file); sp.routes.forEach(r => target.add(r));
  cloudName.add(sp.version);
  sp.refs.forEach(r => cloudKey.add(r.key));
  sp.components.forEach(c => cloudKey.add(c.key));
  for (const o of sp.ops) {
    cloudKey.add(o.key);
    if (o.opId !== null) cloudName.add(o.opId);
    if (o.name !== null) cloudName.add(o.name);
    [...o.segs, ...o.tmpl, ...o.tags].forEach(x => cloudName.add(x));
    o.decl.forEach(d => cloudName.add(d.name));
    o.security.forEach(r => { cloudName.add(r.scheme); r.scopes.forEach(x => cloudName.add(x)); });
    o.responses.forEach(r => cloudName.add(r.code));
    o.anchors.forEach(a => anchor.add(a));
  }
  sp.schemes.forEach(x => { cloudName.add(x.name); x.scopes.forEach(y => cloudName.add(y)); });
  sp.tags.forEach(t => { cloudName.add(t.name); t.ordering.forEach(x => cloudName.add(x)); });
  for (const n of sp.nodes) {
    n.enum.forEach(jvalNames); n.props.forEach(([k]) => cloudName.add(k)); n.required.forEach(k => cloudName.add(k));
  }
  sp.examples.forEach(x => { cloudKey.add(x.ptr); jvalNames(x.value); });
}
[apiType, apiMember, apiKey, schemaNode, schemaValue, page, target, anchor, fmKey, navTitle, cloudName, cloudKey].forEach(i => i.freeze());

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
  for (const t of types.filter(x => x.kind === kind.code).sort((a, b) => T(a.name) - T(b.name) || cmpStr(a.file, b.file))) {
    const k = initialKey(t.name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  return shards(groups, weight).map(s => ({ kind: kind.shard, name: s.name, records: s.records.map(typeRec) }));
});
const pageRec = s => ({
  page: page.id(s.path),
  refs: s.refs.map(r => [r.line, r.ctx, r.cands.map(K)]),
  blocks: s.blocks.map(b => ({ owner: b.owner.map(K), uses: b.uses.map(u => [u.line, u.kind, u.cands.map(K)]) })),
});
const pageGroups = new Map();
for (const s of [...sources].sort((a, b) => page.id(a.path) - page.id(b.path))) {
  if (!pageGroups.has(s.group)) pageGroups.set(s.group, []);
  pageGroups.get(s.group).push(s);
}
const pageWeight = s => 1 + s.refs.length + s.blocks.reduce((a, b) => a + 1 + b.uses.length, 0);
const pageShards = shards(pageGroups, pageWeight).map(sh => ({ name: sh.name, records: sh.records.map(pageRec) }));
// Site records. Field order follows CreatorDocs.Site.SiteRec / Link / FmEntry / NavRec.
const linkRec = l => [l.line, l.cands.map(c => target.id(c)), l.anchors.map(a => anchor.id(a))];
const siteRec = r => ({
  file: target.id(r.file), kind: r.kind, anchors: [...new Set(r.anchors.map(a => anchor.id(a)))].sort((a, b) => a - b),
  links: r.links.map(linkRec), assets: r.assets.map(linkRec), imports: r.imports.map(linkRec), rank: r.rank,
  fm: r.fm.map(e => [e.line, fmKey.id(e.key), FM_TYPES.indexOf(e.type), e.len]),
  prev: r.prev.map(linkRec), next: r.next.map(linkRec), seqRank: r.seqRank,
});
const siteGroups = new Map();
for (const r of [...site.recs].sort((a, b) => target.id(a.file) - target.id(b.file))) {
  const g = r.kind === 2 ? 'EngineRef' : pageGroup(r.file);
  if (!siteGroups.has(g)) siteGroups.set(g, []);
  siteGroups.get(g).push(r);
}
const siteWeight = r => 1 + r.anchors.length + siteLinks(r).reduce((a, l) => a + 1 + l.cands.length + l.anchors.length, 0) + r.fm.length;
const siteShards = shards(siteGroups, siteWeight).map(sh => ({ name: sh.name, records: sh.records.map(siteRec) }));
const navName = f => f.slice(SITE_NAV.length + 1).replace(/\.ya?ml$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
const navRec = n => ({
  file: target.id(n.file), paths: n.paths.map(linkRec), sources: n.sources.map(linkRec), refs: n.refs.map(linkRec),
  sections: n.sections.map(s => s.filter(e => e.title !== '').map(e => [e.line, navTitle.id(e.title)])).filter(s => s.length > 0),
});
const navShards = site.navs.map(n => ({ name: navName(n.file), records: [navRec(n)] })).sort((a, b) => cmpStr(a.name, b.name));
// Open Cloud records. Field order follows CreatorDocs.Cloud.SpecRec / OpRec / Schema / Example.
const CN = x => cloudName.id(x), CK = x => cloudKey.id(x);
const jvalFact = v => v[0] === 'arr' ? ['arr', v[1].map(jvalFact)] : v[0] === 'obj' ? ['obj', v[1].map(([k, x]) => [CN(k), jvalFact(x)])] : v[0] === 'str' ? ['str', CN(v[1])] : v;
const specName = f => f.replace(/^content\/en-us\/reference\/cloud\//, '').replace(/\.json$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('');
function cloudFacts() {
  const specRec = sp => ({
    file: target.id(sp.file), pages: [...new Set(sp.routes.map(r => target.id(r)))].sort((a, b) => a - b), version: [sp.versionLine, CN(sp.version)],
    refs: sp.refs.map(r => [r.line, CK(r.key), r.want, r.got]),
    components: [...new Set(sp.components.map(c => CK(c.key)))].sort((a, b) => a - b),
    ops: sp.ops.map(o => ({
      line: o.line, key: CK(o.key), opId: o.opId === null ? null : CN(o.opId), method: o.method,
      segs: o.segs.map(CN), tmpl: o.tmpl.map(CN), decl: o.decl.map(d => [d.line, CN(d.name)]),
      security: o.security.map(r => [r.line, CN(r.scheme), r.scopes.map(CN)]),
      responses: o.responses.map(r => [r.line, CN(r.code)]), tags: o.tags.map(CN),
      name: o.name === null ? null : CN(o.name), anchors: o.anchors.map(a => anchor.id(a)),
    })),
    schemes: sp.schemes.map(x => [CN(x.name), x.oauth2, x.scopes.map(CN)]),
    tags: sp.tags.map(t => [t.line, CN(t.name), t.ordering.map(CN)]),
    examples: sp.examples.map(x => [x.line, CK(x.ptr), x.node, jvalFact(x.value)]),
    nodes: sp.nodes.map(n => ({
      types: n.types, nullable: n.nullable, hasEnum: n.hasEnum, enum: n.enum.map(jvalFact),
      props: n.props.map(([k, i]) => [CN(k), i]), required: n.required.map(CN), closed: n.closed,
      addl: n.addl, items: n.items, minimum: n.minimum, maximum: n.maximum, allOf: n.allOf, anyOf: n.anyOf, oneOf: n.oneOf,
    })),
  });
  const shards = cloud.specs.map(sp => ({ name: specName(sp.file), records: [specRec(sp)] })).sort((a, b) => cmpStr(a.name, b.name));
  const sortU = xs => [...new Set(xs)].sort((a, b) => a - b);
  return {
    supportedVersion: sortU(cloudSpec.versions.values.map(CN)),
    validCode: sortU(cloudSpec.responseCodes.values.map(CN)),
    successCode: sortU(cloudSpec.successCodes.values.map(CN)),
    opTarget: sortU(cloud.specs.flatMap(sp => [sp.file, ...sp.routes]).map(t => target.id(t))),
    shards,
  };
}
function factFacts() {
  const F = f => target.id(EN + f), S = x => fact.id('subject:' + x), R = x => fact.id('relation:' + x);
  const rule = r => Number(r.slice(1));
  const mentions = factData.mentions.map(m => [F(m.file), m.line, fact.id('unit:' + m.unit), m.value, m.subject === null ? null : S(m.subject)]);
  const sources = factsSpec.subjects.filter(x => !x.model).map(x => [S(x.id), F(x.source)]).sort((a, b) => a[0] - b[0]);
  return {
    mentions,
    relations: factData.relations.map(x => [R(x.rel), F(x.file), x.line, x.args]),
    quotes: factData.quotes.map(q => [fact.id('quote:' + q.quote), F(q.file), q.line]),
    apis: factData.apis.map(a => [apiKey.id(a.key), a.fields.map(f => fact.id('field:' + f)), a.documented.map(f => fact.id('field:' + f))]),
    sources,
    // F2 reference values: the first mention of each subject in its source page (tied to the
    // mentions by Results.Facts.references_eq).
    references: sources.map(([sb, f]) => [sb, mentions.find(m => m[4] === sb && m[0] === f)[3]]),
    bindings: factsSpec.subjects.filter(x => x.model).map(x => [S(x.id), rule(x.rule), x.model]).sort((a, b) => a[0] - b[0]),
    predicates: factsSpec.relations.map(x => [R(x.id), rule(x.rule), x.model]).sort((a, b) => a[0] - b[0]),
  };
}
const ids = (pred, f) => [...new Set(types.filter(pred).map(f))].sort((a, b) => a - b);
const isDep = tags => tags.includes(spec.tags.deprecated);
const facts = {
  meta: { commit, extractor: extractorId() },
  manifest: { counts },
  names: {
    apiType: apiType.table, apiMember: apiMember.table, apiKey: apiKey.table, schemaNode: schemaNode.table,
    schemaValue: schemaValue.table, page: page.table, target: target.table, anchor: anchor.table, fmKey: fmKey.table,
    navTitle: navTitle.table, cloudName: cloudName.table, cloudKey: cloudKey.table, fact: fact.table,
  },
  api: {
    consts: { rootClass: T(spec.rootClass.name), tagDeprecated: V(spec.tags.deprecated), tagService: V(spec.tags.service), tagNotCreatable: V(spec.tags.notCreatable) },
    defined: {
      class: ids(t => t.kind === 0, t => T(t.name)), datatype: ids(t => t.kind === 1, t => T(t.name)),
      enum: ids(t => t.kind === 2, t => T(t.name)),
      primitive: [...new Set(spec.primitiveTypes.map(p => T(p.name)))].sort((a, b) => a - b),
      key: [...new Set(types.flatMap(t => [K(t.key), ...t.members.map(m => K(m.key))]))].sort((a, b) => a - b),
      deprecatedKey: [...new Set(types.flatMap(t => [...(isDep(t.tags) ? [K(t.key)] : []), ...t.members.filter(m => isDep(m.tags)).map(m => K(m.key))]))].sort((a, b) => a - b),
      serviceKey: ids(t => t.kind === 0 && t.tags.includes(spec.tags.service), t => K(t.key)),
      notCreatableKey: ids(t => t.kind === 0 && t.tags.includes(spec.tags.notCreatable), t => K(t.key)),
    },
    allowed: schemaNode.table.map(n => [...new Set(enumNodes.get(n).map(V))].sort((a, b) => a - b)),
    shards: typeShards,
  },
  pages: { shards: pageShards },
  site: {
    // Every file under content/ and every generated route: the targets that exist.
    targets: [...files, ...site.routes].map(f => target.id(f)).sort((a, b) => a - b),
    consts: { titleKey: fmKey.id(siteSpec.required[0]), descriptionKey: fmKey.id(siteSpec.required[1]), typeString: FM_TYPES.indexOf('string') },
    // Front-matter schema: the keys of spec/site.json and, per fmKey id, the allowed type codes
    // (null is allowed for every key).
    fmKnown: siteSpec.frontMatter.map(k => fmKey.id(k.key)).sort((a, b) => a - b),
    fmAllowed: fmKey.table.map(k => { const e = siteSpec.frontMatter.find(x => x.key === k); return e ? [...e.types, 'null'].map(t => FM_TYPES.indexOf(t)).sort((a, b) => a - b) : []; }),
    shards: siteShards,
  },
  nav: { shards: navShards },
  cloud: cloudFacts(),
  facts: factFacts(),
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
emitBase(facts, emitted, hdr);
emitApi(facts, emitted, hdr);
emitSite(facts, emitted, hdr);
emitCloud(facts, emitted, hdr);
emitFacts(facts, emitted, hdr);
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
  `${facts.api.shards.length} shards; ${sources.length} sources, ${sources.reduce((a, s) => a + s.refs.length, 0)} page refs, ` +
  `${sources.reduce((a, s) => a + s.blocks.length, 0)} Luau blocks, ` +
  `${sources.reduce((a, s) => a + s.blocks.reduce((b, k) => b + k.uses.length, 0), 0)} code uses, ` +
  `${facts.pages.shards.length} shards; ${site.recs.length} site files, ${site.recs.reduce((a, r) => a + r.links.length, 0)} links, ` +
  `${site.recs.reduce((a, r) => a + r.assets.length, 0)} assets, ${site.navs.length} navigation files, ${facts.site.shards.length} shards; ` +
  `${cloud.specs.length} OpenAPI documents, ${cloud.specs.reduce((a, sp) => a + sp.ops.length, 0)} operations, ${cloud.specs.reduce((a, sp) => a + sp.refs.length, 0)} $refs, ` +
  `${cloud.specs.reduce((a, sp) => a + sp.examples.length, 0)} examples; ` +
  `${facts.facts.mentions.length} mentions, ${facts.facts.relations.length} relations, ${facts.facts.quotes.length} quotes, ${facts.facts.apis.length} apis; ` +
  `${emitted.size} files`);
