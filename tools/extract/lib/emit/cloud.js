// Lean emitters for Gen/Cloud/**.
'use strict';
const { L, N, NL, bitmap, decLit, optLit } = require('./common');

function emitCloud(facts, emitted, hdr) {
  const cf = facts.cloud;
  const scalarLit = v => v[0] === 'null' ? 'Scalar.null' : v[0] === 'bool' ? `Scalar.bool ${v[1]}` : v[0] === 'num' ? `Scalar.num ${decLit([v[1], v[2]])}` : `Scalar.str (${N(v[1])})`;
  const jvalLit = v => v[0] === 'arr' ? `JVal.arr [${v[1].map(jvalLit).join(', ')}]` :
    v[0] === 'obj' ? `JVal.obj [${v[1].map(([k, x]) => `(${N(k)}, ${jvalLit(x)})`).join(', ')}]` : `JVal.scalar (${scalarLit(v)})`;
  const jvalSize = v => 1 + (v[0] === 'arr' ? v[1].reduce((a, x) => a + jvalSize(x), 0) : v[0] === 'obj' ? v[1].reduce((a, [, x]) => a + 1 + jvalSize(x), 0) : 0);
  const schemaLit = n => `⟨${NL(n.types)}, ${n.nullable}, ${n.hasEnum}, [${n.enum.map(scalarLit).join(', ')}], ` +
    `[${n.props.map(([k, i]) => `(${N(k)}, ${N(i)})`).join(', ')}], ${NL(n.required)}, ${n.closed}, ${optLit(n.addl, N)}, ${optLit(n.items, N)}, ` +
    `${optLit(n.minimum, decLit)}, ${optLit(n.maximum, decLit)}, ${NL(n.allOf)}, ${NL(n.anyOf)}, ${NL(n.oneOf)}⟩`;
  const namedLit = ([l, n]) => `⟨${N(l)}, ${N(n)}⟩`;
  const opLit = o => `⟨${N(o.line)}, ${N(o.key)}, ${optLit(o.opId, N)}, ${N(o.method)}, ${NL(o.segs)}, ${NL(o.tmpl)}, ` +
    `[${o.decl.map(namedLit).join(', ')}], [${o.security.map(([l, sc, xs]) => `⟨${N(l)}, ${N(sc)}, ${NL(xs)}⟩`).join(', ')}], ` +
    `[${o.responses.map(namedLit).join(', ')}], ${NL(o.tags)}, ${optLit(o.name, N)}, ${NL(o.anchors)}⟩`;

  // A document's fields are separate definitions (lists chunked), so that no single term is too
  // big to elaborate; `records` assembles them.
  const CHUNK = { refs: 1000, components: 2000, ops: 60, schemes: 100, tags: 20, examples: 40, nodes: 80 };
  const TYPE = { refs: 'SpecRef', components: 'Nat', ops: 'OpRec', schemes: 'SchemeRec', tags: 'TagRec', examples: 'Example', nodes: 'Schema' };
  const fieldLit = {
    refs: ([l, k, w, g]) => `⟨${N(l)}, ${N(k)}, ${N(w)}, ${N(g)}⟩`, components: N, ops: opLit,
    schemes: ([n, b, xs]) => `⟨${N(n)}, ${b}, ${NL(xs)}⟩`, tags: ([l, n, xs]) => `⟨${N(l)}, ${N(n)}, ${NL(xs)}⟩`,
    examples: ([l, k, i, v]) => `⟨${N(l)}, ${N(k)}, ${N(i)}, ${jvalLit(v)}⟩`, nodes: schemaLit,
  };
  const fieldSize = {
    refs: () => 1, components: () => 1, schemes: x => 1 + x[2].length, tags: t => 1 + t[2].length,
    ops: o => 8 + o.segs.length + o.tmpl.length + o.decl.length + o.security.reduce((b, r) => b + 1 + r[2].length, 0) + o.responses.length + o.tags.length + o.anchors.length,
    examples: x => 1 + jvalSize(x[3]), nodes: n => 4 + n.enum.length + n.props.length + n.required.length,
  };
  const specDefs = sp => {
    const out = [], parts = {};
    let depth = 0;
    for (const f of Object.keys(CHUNK)) {
      const xs = sp[f];
      parts[f] = [];
      for (let i = 0; i === 0 || i < xs.length; i += CHUNK[f]) {
        const c = xs.slice(i, i + CHUNK[f]);
        const name = `${f}${i / CHUNK[f]}`;
        parts[f].push(name);
        depth = Math.max(depth, c.reduce((a, x) => a + fieldSize[f](x), 0));
        out.push(`noncomputable def ${name} : List ${TYPE[f]} := [`, c.map(x => '  ' + fieldLit[f](x)).join(',\n'), ']', '');
      }
    }
    out.push('/-- The document. -/', 'noncomputable def records : List SpecRec := [',
      `  ⟨${N(sp.file)}, ${NL(sp.pages)}, ${namedLit(sp.version)}, ${Object.keys(CHUNK).map(f => parts[f].join(' ++ ')).join(',\n   ')}⟩`, ']');
    return { text: out.join('\n'), depth };
  };
  for (const s of cf.shards) {
    const d = specDefs(s.records[0]);
    emitted.set(`Gen/Cloud/Specs/${s.name}.lean`, [
      hdr + 'import CreatorDocs.Cloud.Records', '',
      `set_option maxRecDepth ${L.recDepth(d.depth)}`, '',
      `namespace Gen.Cloud.Specs.${s.name}`, 'open CreatorDocs.Cloud', '',
      `/-! The OpenAPI document \`${facts.names.target[s.records[0].file]}\`. -/`, '',
      d.text, '', `end Gen.Cloud.Specs.${s.name}`, '',
    ].join('\n'));
  }
  emitted.set('Gen/Cloud.lean', [
    hdr + cf.shards.map(s => `import Gen.Cloud.Specs.${s.name}`).join('\n'), '',
    'namespace Gen.Cloud', 'open CreatorDocs.Cloud', '',
    '/-- Every OpenAPI document, in shard order. -/',
    'noncomputable def all : List SpecRec :=',
    '  ' + cf.shards.map(s => `Specs.${s.name}.records`).join(' ++\n  '), '',
    'end Gen.Cloud', '',
  ].join('\n'));
  const allSpecs = cf.shards.flatMap(s => s.records);
  const opKeys = allSpecs.flatMap(sp => sp.ops.filter(o => o.opId !== null).map(o => [sp.file, o.opId, o.key, o.method, o.segs]));
  emitted.set('Gen/Cloud/Env.lean', [
    hdr + 'import CreatorDocs.Cloud.Records', '',
    `set_option maxRecDepth ${L.recDepth(opKeys.reduce((a, k) => a + 2 + k[4].length, 0))}`, '',
    'namespace Gen.Cloud.Env', 'open CreatorDocs.Cloud', '',
    '/-- What O2 compares across documents: every operation with an `operationId`, in the order of',
    '`Gen.Cloud.all` (tied by `Results.Cloud.ops_eq`). -/',
    'noncomputable def ops : List OpKey := [',
    opKeys.map(([f, i, k, m, sg]) => `  ⟨${N(f)}, ${N(i)}, ${N(k)}, ${N(m)}, ${NL(sg)}⟩`).join(',\n'),
    ']', '', 'end Gen.Cloud.Env', '',
  ].join('\n'));
  emitted.set('Gen/Cloud/Bitmaps.lean', [
    hdr + 'namespace Gen.Cloud.Bitmaps', '',
    '/-! Id sets as bitmaps. `supportedVersion`, `validCode` and `successCode` come from',
    'spec/cloud.json; the others are tied to the records by theorems in `Results.Cloud.Bitmaps`. -/', '',
    '/-- `cloudName` ids of the OpenAPI versions spec/cloud.json supports (O0). -/',
    `noncomputable def supportedVersion : Nat := nat_lit ${bitmap(cf.supportedVersion)}`,
    '/-- `cloudName` ids of the valid response codes of spec/cloud.json (O5). -/',
    `noncomputable def validCode : Nat := nat_lit ${bitmap(cf.validCode)}`,
    '/-- `cloudName` ids of the success response codes of spec/cloud.json (O5). -/',
    `noncomputable def successCode : Nat := nat_lit ${bitmap(cf.successCode)}`,
    '/-- `cloudKey` ids of the components the documents define (O1). -/',
    `noncomputable def definedComponent : Nat := nat_lit ${bitmap(allSpecs.flatMap(sp => sp.components))}`,
    '/-- `target` ids of the OpenAPI documents and the reference pages rendered from them (O7). -/',
    `noncomputable def opTarget : Nat := nat_lit ${bitmap(cf.opTarget)}`,
    '/-- `anchor` ids of the operations on those pages (O7). -/',
    `noncomputable def opAnchor : Nat := nat_lit ${bitmap(allSpecs.flatMap(sp => sp.ops.flatMap(o => o.anchors)))}`, '',
    'end Gen.Cloud.Bitmaps', '',
  ].join('\n'));
}

module.exports = { emitCloud };
