// The check catalogue (spec/checks.json) joined with report/summary.json and the Lean sources
// (MILESTONE.md M12). Used by the generators of README.md, FINDINGS.md, findings/ and docs/.
// It fails when the two disagree: a kind of summary.json without an entry, an entry without a
// kind, a kind without its `def` in CreatorDocs/Checks, or a lemma that no Lean file declares.
'use strict';
const fs = require('fs');
const path = require('path');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.lean')) out.push(p);
  }
  return out;
}

// First line (1-based) of `re` in each file, as { file (repo-relative, `/`), line }.
function findDecl(root, files, re) {
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    const i = lines.findIndex(l => re.test(l));
    if (i >= 0) return { file: path.relative(root, f).split(path.sep).join('/'), line: i + 1 };
  }
  return null;
}

function load(root) {
  root = path.resolve(root);
  const spec = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'checks.json'), 'utf8')).checks;
  const summary = JSON.parse(fs.readFileSync(path.join(root, 'report', 'summary.json'), 'utf8'));
  const errors = [];

  // Kinds, both directions.
  const kindOf = {};
  for (const [code, c] of Object.entries(spec)) for (const k of Object.keys(c.kinds)) kindOf[k] = code;
  for (const s of summary.checks) {
    if (kindOf[s.kind] !== s.code) errors.push(`summary.json kind ${s.code} ${s.kind} has no entry in spec/checks.json`);
  }
  const inSummary = new Set(summary.checks.map(s => s.kind));
  for (const [k, code] of Object.entries(kindOf)) if (!inSummary.has(k)) errors.push(`spec/checks.json ${code} ${k} is no kind of summary.json`);

  // Lean declarations.
  const checkFiles = walk(path.join(root, 'CreatorDocs', 'Checks'));
  const leanFiles = [...walk(path.join(root, 'CreatorDocs')), ...walk(path.join(root, 'Results')).filter(f => f.endsWith('Corpus.lean'))];
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const defOf = {};
  for (const k of Object.keys(kindOf)) {
    const d = findDecl(root, checkFiles, new RegExp(`^def ${esc(k)}\\b`));
    if (d) defOf[k] = d; else errors.push(`no \`def ${k}\` in CreatorDocs/Checks`);
  }
  const lemmaOf = {};
  for (const [code, c] of Object.entries(spec)) for (const name of c.lemmas || []) {
    const short = name.split('.').pop();
    const pool = name.startsWith('Results.')
      ? leanFiles.filter(f => f.includes(path.join('Results', name.split('.')[1]) + path.sep))
      : leanFiles;
    const d = findDecl(root, pool, new RegExp(`^(?:theorem|lemma) (?:[\\w.]*\\.)?${esc(short)}\\b`));
    if (d) lemmaOf[name] = d; else errors.push(`${code}: lemma ${name} is declared in no Lean file`);
  }
  for (const [code, c] of Object.entries(spec)) {
    if (c.model && !fs.existsSync(path.join(root, c.model))) errors.push(`${code}: model ${c.model} does not exist`);
  }

  // Mutants, by the code prefix of their name (`a12-deprecated` → A12).
  const dataMutants = Object.keys(require(path.join(root, 'scripts', 'mutants.js')));
  const sourceMutants = [...fs.readFileSync(path.join(root, 'scripts', 'mutate.sh'), 'utf8').matchAll(/^source_mutant ([\w-]+)/gm)].map(m => m[1]);
  const mutantsOf = {};
  for (const m of [...dataMutants, ...sourceMutants]) {
    const code = m.split('-')[0].toUpperCase();
    if (spec[code]) (mutantsOf[code] ??= []).push(m);
  }

  if (errors.length) throw new Error('spec/checks.json:\n  ' + errors.join('\n  '));

  // Check codes in summary order of their family, then by number.
  const fams = [...new Set(summary.checks.map(s => s.family))];
  const familyOf = Object.fromEntries(summary.checks.map(s => [s.code, s.family]));
  const num = c => +c.slice(1);
  const codes = Object.keys(spec).sort((a, b) =>
    fams.indexOf(familyOf[a]) - fams.indexOf(familyOf[b]) || num(a) - num(b));

  // Every theorem of Results/**.lean: full name (from the enclosing namespaces) → file and line.
  let theoremAt = null;
  const theorems = () => {
    if (theoremAt) return theoremAt;
    theoremAt = new Map();
    for (const f of walk(path.join(root, 'Results'))) {
      const rel = path.relative(root, f).split(path.sep).join('/');
      const ns = [];
      fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, i) => {
        let m;
        if ((m = /^namespace (\S+)/.exec(l))) ns.push(m[1]);
        else if (/^end\b/.test(l)) ns.pop();
        else if ((m = /^theorem (\S+)/.exec(l))) theoremAt.set([...ns, m[1]].join('.'), { file: rel, line: i + 1 });
      });
    }
    return theoremAt;
  };

  return {
    spec, summary, codes, theorems, familyOf, kindOf, defOf, lemmaOf, mutantsOf,
    rule: kind => spec[kindOf[kind]].kinds[kind],
    kindsOf: code => summary.checks.filter(s => s.code === code),
  };
}

module.exports = { load };
