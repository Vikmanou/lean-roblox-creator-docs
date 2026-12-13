// Lean emitters for Gen/Site/** and Gen/Nav/**.
'use strict';
const { L, N, NL, bitmap, chunked } = require('./common');

function emitSite(facts, emitted, hdr) {
  const st = facts.site;
  const tg = chunked(emitted, hdr, 'Site/Targets', 'targets', '`target` ids of every file under content/ and every generated route: the targets that exist.', st.targets);
  emitted.set('Gen/Site/Targets.lean', [
    hdr + tg.mods.map(m => `import ${m}`).join('\n'), '', 'namespace Gen.Site.Targets', '', tg.def, '', 'end Gen.Site.Targets', '',
  ].join('\n'));
  emitted.set('Gen/Site/Consts.lean', [
    hdr + 'namespace Gen.Site.Consts', '',
    '/-- `fmKey` ids of the keys every page must have (spec/site.json `required`). -/',
    `noncomputable def titleKey : Nat := ${N(st.consts.titleKey)}`,
    `noncomputable def descriptionKey : Nat := ${N(st.consts.descriptionKey)}`,
    '/-- The type code of strings (spec/site.json `types`). -/',
    `noncomputable def typeString : Nat := ${N(st.consts.typeString)}`, '',
    'end Gen.Site.Consts', '',
  ].join('\n'));
  emitted.set('Gen/Site/Schema.lean', [
    hdr + 'namespace Gen.Site.Schema', '',
    '/-- `fmKey` ids of the front-matter keys of spec/site.json. -/',
    `noncomputable def known : List Nat := ${NL(st.fmKnown)}`, '',
    '/-- Per `fmKey` id, the bitmap of the type codes spec/site.json allows for it (null always). -/',
    'noncomputable def allowed : List Nat := [',
    st.fmAllowed.map(a => `  nat_lit ${bitmap(a)}`).join(',\n'), ']', '', 'end Gen.Site.Schema', '',
  ].join('\n'));
  const siteRecsAll = st.shards.flatMap(s => s.records);
  const resolveIn = (def, l) => l[1].find(c => def.has(c));
  const definedT = new Set(st.targets);
  emitted.set('Gen/Site/Bitmaps.lean', [
    hdr + 'namespace Gen.Site.Bitmaps', '',
    '/-! Id sets as bitmaps, each tied to the records by a theorem in `Results.Site.Bitmaps`. -/', '',
    '/-- `target` ids that exist: the files under content/ and the generated routes. -/',
    `noncomputable def definedTarget : Nat := nat_lit ${bitmap(st.targets)}`,
    '/-- `target` ids of the pages, includes and engine reference pages: their anchors are known (S2). -/',
    `noncomputable def sourceFile : Nat := nat_lit ${bitmap(siteRecsAll.filter(r => r.kind !== 3).map(r => r.file))}`,
    '/-- `anchor` ids that the source files define. -/',
    `noncomputable def definedAnchor : Nat := nat_lit ${bitmap(siteRecsAll.flatMap(r => r.anchors))}`,
    '/-- `target` ids that navigation entries resolve to (`path:` and `source:`). -/',
    `noncomputable def navTarget : Nat := nat_lit ${bitmap(facts.nav.shards.flatMap(s => s.records).flatMap(n => [...n.paths, ...n.sources]).map(l => resolveIn(definedT, l)).filter(x => x !== undefined))}`,
    '/-- `fmKey` ids of the front-matter schema (spec/site.json). -/',
    `noncomputable def fmKnown : Nat := nat_lit ${bitmap(st.fmKnown)}`, '',
    'end Gen.Site.Bitmaps', '',
  ].join('\n'));
  const linkLit = ([l, cs, as]) => `⟨${N(l)}, ${NL(cs)}, ${NL(as)}⟩`;
  const linksLit = ls => '[' + ls.map(linkLit).join(', ') + ']';
  const siteLit = r => [
    `  ⟨${N(r.file)}, ${N(r.kind)}, ${NL(r.anchors)},`,
    `   ${linksLit(r.links)},`,
    `   ${linksLit(r.assets)}, ${linksLit(r.imports)}, ${N(r.rank)},`,
    `   [${r.fm.map(([l, k, t, n]) => `⟨${N(l)}, ${N(k)}, ${N(t)}, ${N(n)}⟩`).join(', ')}], ${linksLit(r.prev)}, ${linksLit(r.next)}, ${N(r.seqRank)}⟩`,
  ].join('\n');
  const linkElems = ls => ls.reduce((a, [, cs, as]) => a + 1 + cs.length + as.length, 0);
  const siteElems = r => 1 + r.anchors.length + linkElems(r.links) + linkElems(r.assets) + linkElems(r.imports) + r.fm.length + linkElems(r.prev) + linkElems(r.next);
  for (const s of st.shards) {
    emitted.set(`Gen/Site/Files/${s.name}.lean`, [
      hdr + 'import CreatorDocs.Site.Records', '',
      `set_option maxRecDepth ${L.recDepth(s.records.reduce((a, r) => a + siteElems(r), 0))}`, '',
      `namespace Gen.Site.Files.${s.name}`, 'open CreatorDocs.Site', '',
      `/-- The source files of group \`${s.name}\`, ordered by \`target\` id. -/`,
      'noncomputable def records : List SiteRec := [',
      s.records.map(siteLit).join(',\n'),
      ']', '', `end Gen.Site.Files.${s.name}`, '',
    ].join('\n'));
  }
  emitted.set('Gen/Site.lean', [
    hdr + st.shards.map(s => `import Gen.Site.Files.${s.name}`).join('\n'), '',
    'namespace Gen.Site', 'open CreatorDocs.Site', '',
    '/-- Every source file (pages, includes, engine reference pages), in shard order. -/',
    'noncomputable def all : List SiteRec :=',
    '  ' + st.shards.map(s => `Files.${s.name}.records`).join(' ++\n  '), '',
    'end Gen.Site', '',
  ].join('\n'));
  // The lookup environment of S4/S7: one SeqRec per site file (tied by Results.Site.env_eq).
  emitted.set('Gen/Site/Env.lean', [
    hdr + 'import CreatorDocs.Site.Records', '',
    `set_option maxRecDepth ${L.recDepth(siteRecsAll.reduce((a, r) => a + 1 + linkElems(r.imports) + linkElems(r.prev) + linkElems(r.next), 0))}`, '',
    'namespace Gen.Site.Env', 'open CreatorDocs.Site', '',
    '/-- What S4 and S7 look up about every site file, in the order of `Gen.Site.all`. -/',
    'noncomputable def env : List SeqRec := [',
    siteRecsAll.map(r => `  ⟨${N(r.file)}, ${linksLit(r.imports)}, ${N(r.rank)}, ${linksLit(r.prev)}, ${linksLit(r.next)}, ${N(r.seqRank)}⟩`).join(',\n'),
    ']', '', 'end Gen.Site.Env', '',
  ].join('\n'));
  const navLit = n => [
    `  ⟨${N(n.file)},`,
    `   ${linksLit(n.paths)},`,
    `   ${linksLit(n.sources)},`,
    `   ${linksLit(n.refs)},`,
    `   [${n.sections.map(sec => '[' + sec.map(([l, t]) => `⟨${N(l)}, ${N(t)}⟩`).join(', ') + ']').join(',\n    ')}]⟩`,
  ].join('\n');
  for (const s of facts.nav.shards) {
    const n = s.records.reduce((a, r) => a + 1 + linkElems(r.paths) + linkElems(r.sources) + linkElems(r.refs) + r.sections.reduce((b, x) => b + 1 + x.length, 0), 0);
    emitted.set(`Gen/Nav/${s.name}.lean`, [
      hdr + 'import CreatorDocs.Site.Records', '',
      `set_option maxRecDepth ${L.recDepth(n)}`, '',
      `namespace Gen.Nav.${s.name}`, 'open CreatorDocs.Site', '',
      `/-- The navigation file \`${facts.names.target[s.records[0].file]}\`. -/`,
      'noncomputable def records : List NavRec := [',
      s.records.map(navLit).join(',\n'),
      ']', '', `end Gen.Nav.${s.name}`, '',
    ].join('\n'));
  }
  emitted.set('Gen/Nav.lean', [
    hdr + facts.nav.shards.map(s => `import Gen.Nav.${s.name}`).join('\n'), '',
    'namespace Gen.Nav', 'open CreatorDocs.Site', '',
    '/-- Every navigation file, in shard order. -/',
    'noncomputable def all : List NavRec :=',
    '  ' + facts.nav.shards.map(s => `${s.name}.records`).join(' ++\n  '), '',
    'end Gen.Nav', '',
  ].join('\n'));
}

module.exports = { emitSite };
