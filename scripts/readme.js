// README.md numbers from report/summary.json (MILESTONE.md M11, D13). README.md is hand-written
// prose with generated blocks between `<!-- gen:NAME -->` and `<!-- /gen:NAME -->`; this script
// rewrites every block from summary.json and leaves the prose alone. It then fails if the prose
// outside the blocks holds a number of two or more digits (outside code spans and link targets),
// so that no result can be typed into the README by hand.
//
// Usage: node scripts/readme.js [repoRoot=.]   (rewrites README.md; CI then diffs it)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const file = path.join(root, 'README.md');
const s = JSON.parse(fs.readFileSync(path.join(root, 'report', 'summary.json'), 'utf8'));
const n = x => x.toLocaleString('en-US');

const FAMILY = {
  api: 'Engine API reference', pages: 'Inline API references on pages', code: 'Code snippets',
  site: 'Site structure', cloud: 'Open Cloud specs', facts: 'Facts', models: 'Rule models',
};

const faultKinds = s.checks.filter(c => !c.reading);
// Check codes in report order of their family, then by number; questions from spec/checks.json.
const cat = require('./lib/checks.js').load(root);
const { cell } = require('./lib/checks.js').md;
const codes = cat.codes;
const num = c => +c.slice(1);
const theorems = s.checks.reduce((a, c) => a + c.shards, 0);

const blocks = {
  headline: () =>
    `At the pinned creator-docs commit \`${s.creatorDocsCommit.slice(0, 12)}\`, ${codes.length} checks ` +
    `(${n(faultKinds.length)} fault kinds) are proved in ${n(theorems)} shard theorems. They list ` +
    `**${n(s.totalFaults)} faults**: ${n(s.defects)} defects, ${n(s.byDesign)} by design and ` +
    `${n(s.counterexamples)} counterexamples to conjectures, with ${n(s.untriaged)} untriaged. ` +
    `A further ${n(s.readings)} numeric mentions that no rule classifies are listed as readings.`,
  families: () => {
    const fam = {};
    for (const c of s.checks) {
      const f = (fam[c.family] ??= { codes: [], kinds: 0, faults: 0, defect: 0, byDesign: 0, counterexample: 0 });
      if (!f.codes.includes(c.code)) { f.codes.push(c.code); f.codes.sort((x, y) => num(x) - num(y)); }
      if (c.reading) continue;
      f.kinds++;
      for (const k of ['faults', 'defect', 'byDesign', 'counterexample']) f[k] += c[k];
    }
    const out = ['| family | checks | fault kinds | faults | defects | by design | counterexamples |',
      '|---|---|---:|---:|---:|---:|---:|'];
    for (const [k, f] of Object.entries(fam)) {
      const range = f.codes.length > 2 ? `${f.codes[0]}–${f.codes[f.codes.length - 1]}` : f.codes.join(', ');
      out.push(`| ${FAMILY[k] ?? k} | ${range} | ${f.kinds} | ${n(f.faults)} | ${n(f.defect)} | ${n(f.byDesign)} | ${n(f.counterexample)} |`);
    }
    out.push(`| **all** | | **${faultKinds.length}** | **${n(s.totalFaults)}** | **${n(s.defects)}** | **${n(s.byDesign)}** | **${n(s.counterexamples)}** |`);
    return out.join('\n');
  },
  checks: () => {
    const out = ['| code | question | records checked | faults | defects | by design | counterexamples |',
      '|---|---|---:|---:|---:|---:|---:|'];
    for (const code of codes) {
      const ks = s.checks.filter(c => c.code === code);
      const recs = [...new Set(ks.map(c => c.subjects))].map(n).join(' / ');
      const sum = k => ks.reduce((a, c) => a + (c.reading ? 0 : c[k]), 0);
      const reading = ks.filter(c => c.reading).reduce((a, c) => a + c.faults, 0);
      const faults = reading ? `${n(reading)} readings` : n(sum('faults'));
      out.push(`| ${code} | ${cell(cat.spec[code].question)} | ${recs} | ${faults} | ${n(sum('defect'))} | ${n(sum('byDesign'))} | ${n(sum('counterexample'))} |`);
    }
    return out.join('\n');
  },
};

let text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const seen = new Set();
text = text.replace(/<!-- gen:(\w+) -->[\s\S]*?<!-- \/gen:\1 -->/g, (_, name) => {
  if (!blocks[name]) throw new Error(`readme.js: unknown block ${name}`);
  seen.add(name);
  return `<!-- gen:${name} -->\n${blocks[name]()}\n<!-- /gen:${name} -->`;
});
for (const b of Object.keys(blocks)) if (!seen.has(b)) throw new Error(`readme.js: README.md lacks block ${b}`);

// No hand-typed numbers in the prose.
const prose = text
  .replace(/<!-- gen:(\w+) -->[\s\S]*?<!-- \/gen:\1 -->/g, '')
  .replace(/```[\s\S]*?```/g, '')
  .replace(/`[^`\n]*`/g, '')
  .replace(/\]\([^)\s]*\)/g, ']');
const bad = [];
prose.split('\n').forEach(line => {
  for (const m of line.matchAll(/(?<![\w.\-])\d[\d,.]*\d(?![\w\-])/g)) bad.push(`${m[0]}  in: ${line.trim()}`);
});
if (bad.length) {
  console.error('README.md: numbers outside generated blocks (put results in a gen block, or in code):');
  for (const b of bad) console.error('  ' + b);
  process.exit(1);
}
fs.writeFileSync(file, text);
console.log(`README.md: ${seen.size} blocks from summary.json`);
