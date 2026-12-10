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

// One line per check code (MILESTONE.md §5).
const CODE = {
  A1: 'every class\'s superclass is defined',
  A2: 'inheritance is acyclic and has one root',
  A3: '`descendants` lists exactly the direct subclasses',
  A4: 'every type reference resolves',
  A5: 'the `Deprecated` tag goes with a deprecation message, and only with one',
  A6: 'member names carry their owner\'s prefix',
  A7: 'member names are unique per type; overrides (conjecture)',
  A8: 'enum items are unique by name and by value',
  A9: 'summaries are not empty',
  A10: 'the file name is the declared name',
  A11: 'values lie in the enums of Roblox\'s own JSON schemas',
  A12: 'deprecation messages point to defined APIs that are not deprecated',
  A13: 'inline API references in the engine reference resolve',
  A14: 'services and deprecated types (conjectures)',
  P1: 'inline API references on pages resolve',
  P2: 'pages refer to deprecated APIs only where they discuss deprecation',
  P3: '`GetService("X")` names a service',
  P4: '`Instance.new("X")` names a creatable class',
  P5: '`Enum.A.B` in code exists',
  P6: 'member uses on receivers of known type exist',
  P7: 'code uses no deprecated API',
  S1: 'links resolve',
  S2: 'link anchors resolve',
  S3: 'images and assets exist',
  S4: 'imports resolve and do not form a cycle',
  S5: 'navigation entries resolve',
  S6: 'every page is in the navigation (conjecture)',
  S7: '`prev`/`next` exist, are mutual (conjecture) and do not loop',
  S8: 'front matter is present, known and well typed',
  S9: 'sibling navigation titles are unique (conjecture)',
  O0: 'OpenAPI versions are supported',
  O1: '`$ref`s resolve to a component of the expected kind',
  O2: 'operation ids are unique and consistent; tag orderings match',
  O3: 'path template parameters are exactly the declared ones',
  O4: 'security schemes and scopes are defined and declared',
  O5: 'response codes are valid; a success response exists (conjecture)',
  O6: 'examples and defaults conform to their schemas',
  O7: 'links to operation anchors resolve',
  F1: 'every numeric mention is classified, or listed as a reading',
  F2: 'a repeated fact has one value across a page',
  R0: 'each model\'s source quote is on its page',
  R1: 'Marketplace fees and commissions',
  R2: 'Developer Exchange rates and eligibility',
  R3: 'paid random items',
  R4: 'the content-maturity questionnaire',
  R5: 'Paid Access, subscriptions, regional pricing and payouts',
  R6: 'the Marketplace category policy',
  R7: 'age-gated features',
};
const FAMILY = {
  api: 'Engine API reference', pages: 'Inline API references on pages', code: 'Code snippets',
  site: 'Site structure', cloud: 'Open Cloud specs', facts: 'Facts', models: 'Rule models',
};

const faultKinds = s.checks.filter(c => !c.reading);
// Check codes in report order of their family, then by number.
const fams = [...new Set(s.checks.map(c => c.family))];
const num = c => +c.slice(1);
const codes = [...new Set(s.checks.map(c => c.code))].sort((a, b) => {
  const fa = fams.indexOf(s.checks.find(c => c.code === a).family);
  const fb = fams.indexOf(s.checks.find(c => c.code === b).family);
  return fa - fb || num(a) - num(b);
});
for (const c of codes) if (!CODE[c]) throw new Error(`readme.js: no description for ${c}`);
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
    const out = ['| code | what is checked | records checked | faults | defects | by design | counterexamples |',
      '|---|---|---:|---:|---:|---:|---:|'];
    for (const code of codes) {
      const ks = s.checks.filter(c => c.code === code);
      const recs = [...new Set(ks.map(c => c.subjects))].map(n).join(' / ');
      const sum = k => ks.reduce((a, c) => a + (c.reading ? 0 : c[k]), 0);
      const reading = ks.filter(c => c.reading).reduce((a, c) => a + c.faults, 0);
      const faults = reading ? `${n(reading)} readings` : n(sum('faults'));
      out.push(`| ${code} | ${CODE[code]} | ${recs} | ${faults} | ${n(sum('defect'))} | ${n(sum('byDesign'))} | ${n(sum('counterexample'))} |`);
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
