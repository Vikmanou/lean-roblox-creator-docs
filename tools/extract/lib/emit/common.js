// Shared Lean emission helpers + Manifest and Names tables.
'use strict';
const L = require('../lean');

const N = L.nat;
const NL = L.natList;
const bitmap = xs => '0x' + xs.reduce((acc, i) => acc | (1n << BigInt(i)), 0n).toString(16);
const optNat = v => (v === null ? 'none' : `some (${N(v)})`);
const intLit = x => { const b = BigInt(x); return b >= 0n ? `Int.ofNat (nat_lit ${b})` : `Int.negSucc (nat_lit ${-b - 1n})`; };
const decLit = d => `⟨${intLit(d[0])}, ${intLit(d[1])}⟩`;
const optLit = (v, f) => (v === null ? 'none' : `some (${f(v)})`);

function chunked(emitted, hdr, dir, name, doc, xs) {
  const parts = [];
  for (let i = 0; i === 0 || i < xs.length; i += 5000) parts.push(xs.slice(i, i + 5000));
  const mods = parts.map((c, i) => {
    const mod = `Gen.${dir.replace(/\//g, '.')}.P${i}`;
    emitted.set(`Gen/${dir}/P${i}.lean`, [
      hdr + `set_option maxRecDepth ${L.recDepth(c.length)}`, '', `namespace ${mod}`, '',
      `noncomputable def part : List Nat := [`, c.map(n => '  ' + N(n)).join(',\n'), ']', '', `end ${mod}`, '',
    ].join('\n'));
    return mod;
  });
  return { mods, def: [`/-- ${doc} -/`, `noncomputable def ${name} : List Nat :=`, '  ' + mods.map(m => `${m}.part`).join(' ++\n  ')].join('\n') };
}

const TABLE_DOCS = {
  apiType: 'engine type-level names (types, files, type references, `inherits` targets)',
  apiMember: 'member names without their owner prefix',
  apiKey: 'API entity keys `<kind>:<File>` and `<kind>:<File>.<member>`',
  schemaNode: 'schema nodes with a closed `enum` (`<schema file>#<JSON pointer>`)',
  schemaValue: 'enum and tag values',
  page: 'source files of pages and code blocks (paths in vendor/creator-docs)',
  target: 'link targets: files under content/ (paths in vendor/creator-docs), generated routes `route:<path>`, candidate paths of links',
  anchor: 'anchors `<target>#<fragment>`: those defined by sources and those links point to',
  fmKey: 'front-matter keys',
  navTitle: 'navigation entry titles',
  cloudName: 'Open Cloud names: operation ids, parameter, scheme, scope and tag names, response codes, versions, path segments, strings and keys of example values',
  fact: 'fact names: `unit:<unit>`, `subject:<id>`, `relation:<id>`, `quote:<id>` of spec/facts.json, `field:<name>` of API dictionaries',
  cloudKey: 'Open Cloud keys: `$ref` targets and components `<file>#<pointer>`, operations `<METHOD> <path>`, example locations `<file>#<pointer>`',
};

function emitBase(facts, emitted, hdr) {
  emitted.set('Gen/Manifest.lean', [
    hdr + 'namespace Gen.Manifest', '',
    '/-- Commit of the checkout this data was extracted from. -/',
    `def commit : String := ${L.lstr(facts.meta.commit)}`, '',
    '/-- Hash of the extractor sources and spec/*.json that produced this data. -/',
    `def extractor : String := ${L.lstr(facts.meta.extractor)}`, '',
    '/-- Number of source files per category (see tools/extract/categories.js). -/',
    'def counts : List (String × Nat) := [',
    facts.manifest.counts.map(([k, n]) => `  (${L.lstr(k)}, ${n})`).join(',\n'),
    ']', '', 'end Gen.Manifest', '',
  ].join('\n'));

  for (const [tbl, doc] of Object.entries(TABLE_DOCS)) {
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
  emitted.set('Gen/Names.lean', hdr + Object.keys(TABLE_DOCS).map(t => `import Gen.Names.${t[0].toUpperCase() + t.slice(1)}`).join('\n') +
    '\n\n/-! id → name tables. Read only by `roundtrip` and `report`; never by a check. -/\n');
}

module.exports = { L, N, NL, bitmap, optNat, intLit, decLit, optLit, chunked, emitBase };
