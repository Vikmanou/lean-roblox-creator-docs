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

const checksLib = require('./lib/checks.js');
const { FAMILY } = checksLib;

const root = path.resolve(process.argv[2] || '.');
const out = path.resolve(root, process.argv[3] || 'build/site');
const cat = checksLib.load(root);
const { summary } = cat;
const { all } = require('./lib/rows.js').rows(root, cat);

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const sha = process.env.GITHUB_SHA || git('rev-parse', 'HEAD');
const DEFAULT_REPO = 'https://github.com/vikmanou/lean-roblox-creator-docs';
let repo = process.env.EXPLORER_REPO || (process.env.GITHUB_REPOSITORY ? `https://github.com/${process.env.GITHUB_REPOSITORY}` : '');
if (!repo) {
  try {
    const remote = git('remote', 'get-url', 'origin');
    const m = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(remote);
    if (m) repo = `https://github.com/${m[1]}`;
  } catch { /* local-only repo without origin */ }
}
if (!repo) {
  repo = DEFAULT_REPO;
  console.warn(`explorer: no GitHub origin remote; falling back to ${repo} (set EXPLORER_REPO to override)`);
}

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

// What each kind's rows say in words (M15, D46): spec/explain.json, checked against the kinds and
// against every row, so a template never names a value its row leaves empty.
const explain = JSON.parse(fs.readFileSync(path.join(root, 'spec', 'explain.json'), 'utf8')).kinds;
const kinds = new Set(data.checks.flatMap(c => c.kinds.map(k => k.kind)));
for (const k of kinds) {
  const e = explain[k];
  if (!e) throw new Error(`explorer: spec/explain.json has no entry for kind ${k}`);
  const found = typeof e.found === 'string' ? { '*': e.found } : e.found;
  if (!found || typeof found['*'] !== 'string' || ![e.name, e.expected, e.fix, ...Object.values(found)].every(t => typeof t === 'string' && t.trim())) {
    throw new Error(`explorer: spec/explain.json entry ${k} needs name, found ('*' when keyed), expected and fix`);
  }
}
for (const k of Object.keys(explain)) if (!kinds.has(k)) throw new Error(`explorer: spec/explain.json entry ${k} is no kind`);
const names = Object.values(explain).map(e => e.name);
const twice = names.filter((x, i) => names.indexOf(x) !== i);
if (twice.length) throw new Error(`explorer: spec/explain.json names used twice: ${twice.join(', ')}`);
for (const r of all) {
  const e = explain[r.kind];
  const found = typeof e.found === 'string' ? e.found : e.found[r.target] ?? e.found['*'];
  const split = (r.target || '').indexOf(', ');
  const have = { entity: !!r.entity, target: !!r.target, t1: split > 0, t2: split > 0 };
  for (const t of [found, e.expected, e.fix]) {
    for (const [, name] of t.matchAll(/\$(entity|target|t1|t2)/g)) {
      if (!have[name]) throw new Error(`explorer: spec/explain.json ${r.kind} uses $${name}, empty for the row at ${r.file}:${r.line} (${r.entity ?? ''} / ${r.target ?? ''})`);
    }
  }
}
data.explain = Object.fromEntries([...kinds].map(k => [k, explain[k]]));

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
