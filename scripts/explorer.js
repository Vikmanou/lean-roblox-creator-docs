// Builds the findings explorer into build/site/ (MILESTONE.md M13, D43): the hand-written page in
// explorer/ plus data.json, made from report/ and spec/checks.json with the same row placement as
// findings/ (scripts/lib/rows.js). Nothing is committed: .github/workflows/pages.yml runs this
// and deploys build/site; scripts/ci.sh runs it as a smoke test.
//
// Theorem links point at this repository at the commit being built (GITHUB_SHA on GitHub,
// `git rev-parse HEAD` locally), so a deployed site always links to the proofs it was built from.
//
// Usage: node scripts/explorer.js [repoRoot=.] [outDir=build/site]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(root, process.argv[3] || 'build/site');
const cat = require('./lib/checks.js').load(root);
const { summary } = cat;
const { all } = require('./lib/rows.js').rows(root, cat);

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const sha = process.env.GITHUB_SHA || git('rev-parse', 'HEAD');
let repo = process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : '';
if (!repo) {
  const remote = git('remote', 'get-url', 'origin');
  const m = /github\.com[/:]([^/]+\/[^/.]+?)(?:\.git)?$/.exec(remote);
  if (!m) throw new Error(`explorer: cannot derive the GitHub URL from remote ${remote}`);
  repo = `https://github.com/${m[1]}`;
}

const FAMILY = {
  api: 'Engine API reference', pages: 'Inline API references', code: 'Code snippets',
  site: 'Site structure', cloud: 'Open Cloud specs', facts: 'Facts', models: 'Rule models',
};
const STATUSES = ['defect', 'byDesign', 'counterexample'];
const theorems = cat.theorems();
function corpusProof(kind) {
  const hits = [...theorems].filter(([name]) => name.split('.').pop() === `${kind}_all`);
  if (hits.length !== 1) throw new Error(`explorer: ${hits.length} corpus theorems ${kind}_all (need exactly one)`);
  const [name, at] = hits[0];
  return { name, at: `${at.file}#L${at.line}` };
}
const families = [...new Set(cat.codes.map(c => cat.familyOf[c]))];

const data = {
  creatorDocsCommit: summary.creatorDocsCommit,
  repo, sha,
  totals: {
    faults: summary.totalFaults, defects: summary.defects, byDesign: summary.byDesign,
    counterexamples: summary.counterexamples, untriaged: summary.untriaged, readings: summary.readings,
  },
  families: families.map(id => ({ id, name: FAMILY[id] ?? id })),
  statuses: STATUSES,
  checks: cat.codes.map(code => ({
    code, family: cat.familyOf[code], question: cat.spec[code].question,
    kinds: cat.kindsOf(code).map(k => ({
      kind: k.kind, rule: cat.rule(k.kind), conjecture: k.conjecture, reading: k.reading,
      faults: k.faults, def: `${cat.defOf[k.kind].file}#L${cat.defOf[k.kind].line}`,
      // The corpus theorem: the exact list over all shards (an empty list proves the property).
      proof: corpusProof(k.kind),
    })),
  })),
  // One array per row: check code, kind, file, line, entity, target, status, theorem, theorem file:line.
  rows: all.map(r => [r.code, r.kind, r.file, r.line, r.entity ?? null, r.target, STATUSES.indexOf(r.status),
    r.theorem, `${r.thm.file}#L${r.thm.line}`]),
};

if (data.rows.length !== summary.totalFaults) throw new Error(`explorer: ${data.rows.length} rows != totalFaults ${summary.totalFaults}`);
for (const s of STATUSES) {
  const k = data.rows.filter(r => STATUSES[r[6]] === s).length;
  const want = { defect: summary.defects, byDesign: summary.byDesign, counterexample: summary.counterexamples }[s];
  if (k !== want) throw new Error(`explorer: ${k} ${s} rows != summary.json ${want}`);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// Regular files only (not this folder's DESIGN.md, which is for whoever changes the page).
for (const e of fs.readdirSync(path.join(root, 'explorer'), { withFileTypes: true })) {
  if (e.isFile() && !e.name.endsWith('.md')) fs.copyFileSync(path.join(root, 'explorer', e.name), path.join(out, e.name));
}
fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(data));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`explorer: ${data.rows.length} rows, ${data.checks.length} checks → ${path.relative(root, out)} (${(fs.statSync(path.join(out, 'data.json')).size / 1024).toFixed(0)} KB data)`);
