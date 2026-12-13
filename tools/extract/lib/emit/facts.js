// Lean emitters for Gen/Facts/**.
'use strict';
const { L, N, NL, decLit } = require('./common');

function emitFacts(facts, emitted, hdr) {
  const ff = facts.facts;
  const optDecLit = v => (v === null ? 'none' : `some ${decLit(v)}`);
  const factChunks = (name, type, xs, lit, size) => {
    const out = [], parts = [];
    for (let i = 0; i === 0 || i < xs.length; i += size) {
      const p = `${name}${i / size}`; parts.push(p);
      out.push(`noncomputable def ${p} : List ${type} := [`, xs.slice(i, i + size).map(x => '  ' + lit(x)).join(',\n'), ']', '');
    }
    out.push(`noncomputable def records : List ${type} := ${parts.join(' ++ ')}`);
    out.push('', '/-- The whole corpus (one shard). -/', `noncomputable def all : List ${type} := records`);
    return out.join('\n');
  };
  const factModule = (mod, doc, body, depth, imports = ['CreatorDocs.Facts.Records']) => emitted.set(`Gen/Facts/${mod}.lean`, [
    hdr + imports.map(i => `import ${i}`).join('\n'), '', `set_option maxRecDepth ${L.recDepth(depth)}`, '',
    `namespace Gen.Facts.${mod}`, 'open CreatorDocs.Facts', '', `/-! ${doc} -/`, '', body, '', `end Gen.Facts.${mod}`, '',
  ].join('\n'));
  factModule('Mentions', 'Every numeric mention of the pages (F1), in page and line order.',
    factChunks('m', 'Mention', ff.mentions, ([f, l, u, v, sb]) => `⟨${N(f)}, ${N(l)}, ${N(u)}, ${decLit(v)}, ${sb === null ? 'none' : `some (${N(sb)})`}⟩`, 500), 600);
  factModule('Relations', 'Every instance of a relation of spec/facts.json (worked examples and table rows).',
    factChunks('r', 'Relation', ff.relations, ([r, f, l, as]) => `⟨${N(r)}, ${N(f)}, ${N(l)}, [${as.map(optDecLit).join(', ')}]⟩`, 500),
    ff.relations.reduce((a, x) => a + 1 + x[3].length, 0));
  factModule('Quotes', 'The quotes of spec/facts.json and the line each occurs on (0: absent).',
    factChunks('q', 'Quote', ff.quotes, ([q, f, l]) => `⟨${N(q)}, ${N(f)}, ${N(l)}⟩`, 500), ff.quotes.length);
  factModule('Apis', 'The API members a rule requires (R3), the fields it names and the fields their reference documents.',
    factChunks('a', 'ApiReq', ff.apis, ([k, fs, ds]) => `⟨${N(k)}, ${NL(fs)}, ${NL(ds)}⟩`, 500), ff.apis.reduce((a, x) => a + 1 + x[1].length + x[2].length, 0));
  factModule('Subjects', 'The subjects without a model and their source pages (F2).',
    `noncomputable def sources : List (Nat × Nat) := [${ff.sources.map(([sb, f]) => `(${N(sb)}, ${N(f)})`).join(', ')}]`, ff.sources.length);
  factModule('Env', 'F2 reference values: the first mention of each subject in its source page (`Results.Facts.references_eq`).',
    `noncomputable def references : List (Nat × CreatorDocs.Cloud.Dec) := [${ff.references.map(([sb, v]) => `(${N(sb)}, ${decLit(v)})`).join(', ')}]`, ff.references.length);
  const modelModules = [...new Set([...ff.bindings, ...ff.predicates].map(b => b[2].split('.').slice(0, -1).join('.')))].sort();
  factModule('Bindings', 'The model constant of each subject and the model predicate of each relation (spec/facts.json `model`).', [
    '-- Computable: `lake exe compute` runs the model predicates compiled.',
    'open CreatorDocs.Models in',
    'def bindings : List Binding := [',
    ff.bindings.map(([sb, r, c]) => `  ⟨${N(sb)}, ${N(r)}, ToDec.toDec ${c}⟩`).join(',\n'), ']', '',
    'def predicates : List Predicate := [',
    ff.predicates.map(([rl, r, c]) => `  ⟨${N(rl)}, ${N(r)}, ${c}⟩`).join(',\n'), ']',
  ].join('\n'), ff.bindings.length + ff.predicates.length, ['CreatorDocs.Facts.Records', ...modelModules]);
}

module.exports = { emitFacts };
