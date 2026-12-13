// Lean emitters for Gen/Api/** and Gen/Pages/**.
'use strict';
const { L, N, NL, bitmap, optNat } = require('./common');

function emitApi(facts, emitted, hdr) {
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
    `noncomputable def deprecatedKey : Nat := nat_lit ${bitmap(d.deprecatedKey)}`,
    '/-- `apiKey` ids of the classes tagged `Service` (P3). -/',
    `noncomputable def serviceKey : Nat := nat_lit ${bitmap(d.serviceKey)}`,
    '/-- `apiKey` ids of the classes tagged `NotCreatable` (P4). -/',
    `noncomputable def notCreatableKey : Nat := nat_lit ${bitmap(d.notCreatableKey)}`, '',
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

  // Pages. Field order follows CreatorDocs.Pages.PageRec / PageRef / CodeBlock / CodeUse.
  const pageLit = p => [
    `  ⟨${N(p.page)}, [${p.refs.map(([l, rc, ks]) => `⟨${N(l)}, ${rc}, ${NL(ks)}⟩`).join(', ')}],`,
    `   [${p.blocks.map(b => `⟨${NL(b.owner)}, [${b.uses.map(([l, k, ks]) => `⟨${N(l)}, ${N(k)}, ${NL(ks)}⟩`).join(', ')}]⟩`).join(',\n    ')}]⟩`,
  ].join('\n');
  const pageElems = p => 1 + p.refs.length + p.blocks.reduce((b, k) => b + 1 + k.uses.length, 0);
  for (const s of facts.pages.shards) {
    emitted.set(`Gen/Pages/${s.name}.lean`, [
      hdr + 'import CreatorDocs.Pages.Records', '',
      `set_option maxRecDepth ${L.recDepth(s.records.reduce((a, p) => a + pageElems(p), 0))}`, '',
      `namespace Gen.Pages.${s.name}`, 'open CreatorDocs.Pages', '',
      `/-- The sources of group \`${s.name}\`, ordered by \`page\` id. -/`,
      'noncomputable def records : List PageRec := [',
      s.records.map(pageLit).join(',\n'),
      ']', '', `end Gen.Pages.${s.name}`, '',
    ].join('\n'));
  }
  emitted.set('Gen/Pages.lean', [
    hdr + facts.pages.shards.map(s => `import Gen.Pages.${s.name}`).join('\n'), '',
    'namespace Gen.Pages', 'open CreatorDocs.Pages', '',
    '/-- Every source (pages and engine files with code blocks), in shard order. -/',
    'noncomputable def all : List PageRec :=',
    '  ' + facts.pages.shards.map(s => `${s.name}.records`).join(' ++\n  '), '',
    'end Gen.Pages', '',
  ].join('\n'));
}

module.exports = { emitApi };
