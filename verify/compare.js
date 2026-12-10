// Compare the independent verifier's fault lists with report/ (MILESTONE.md M10, D23).
// Each family writes verify/out/<family>.json = { checked: [kind…], faults: [{code, kind, subject, target}…] }.
// A kind agrees when it is in some `checked` list and its multiset of (subject, target) equals the
// report's. Status and shard are not compared: the verifier decides what is a fault, not its triage.
//
// Usage: node verify/compare.js [repoRoot=.] [--family f[,g]] [--show n] [--json out.json]
'use strict';
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const root = path.resolve(args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--'))) || '.');
const onlyFamily = opt('--family', null);
const show = Number(opt('--show', 20));
const jsonOut = opt('--json', null);

const summary = JSON.parse(fs.readFileSync(path.join(root, 'report', 'summary.json'), 'utf8'));
const report = fs.readFileSync(path.join(root, 'report', 'faults.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

const outDir = path.join(root, 'verify', 'out');
const checked = new Map(); // kind -> family file
const mine = [];
for (const f of fs.existsSync(outDir) ? fs.readdirSync(outDir).filter(f => f.endsWith('.json')) : []) {
  const d = JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
  for (const k of d.checked) checked.set(k, f);
  for (const r of d.faults) mine.push(r);
}

const key = r => `${r.subject}\u0000${r.target ?? ''}`;
const bag = rs => { const m = new Map(); for (const r of rs) m.set(key(r), (m.get(key(r)) || 0) + 1); return m; };
const kinds = summary.checks.filter(c => !c.reading && (!onlyFamily || onlyFamily.split(',').includes(c.family)));
let agree = 0, total = 0, missingAll = 0, extraAll = 0;
const result = [];
for (const c of kinds) {
  total++;
  const exp = bag(report.filter(r => r.kind === c.kind && r.code === c.code));
  const got = bag(mine.filter(r => r.kind === c.kind && r.code === c.code));
  const missing = [], extra = [];
  for (const [k, n] of exp) for (let i = (got.get(k) || 0); i < n; i++) missing.push(k);
  for (const [k, n] of got) for (let i = (exp.get(k) || 0); i < n; i++) extra.push(k);
  const isChecked = checked.has(c.kind);
  const ok = isChecked && !missing.length && !extra.length;
  if (ok) agree++;
  missingAll += missing.length; extraAll += extra.length;
  const expN = [...exp.values()].reduce((a, b) => a + b, 0);
  result.push({ code: c.code, kind: c.kind, family: c.family, checked: isChecked, expected: expN, missing: missing.length, extra: extra.length, ok });
  const tag = ok ? 'ok  ' : isChecked ? 'DIFF' : 'TODO';
  console.log(`${tag} ${c.code.padEnd(4)} ${c.kind.padEnd(26)} report ${String(expN).padStart(5)}  missing ${String(missing.length).padStart(4)}  extra ${String(extra.length).padStart(4)}`);
  const fmt = k => k.replace('\u0000', ' | ');
  for (const k of missing.slice(0, show)) console.log(`       - missing: ${fmt(k)}`);
  if (missing.length > show) console.log(`       … ${missing.length - show} more missing`);
  for (const k of extra.slice(0, show)) console.log(`       + extra:   ${fmt(k)}`);
  if (extra.length > show) console.log(`       … ${extra.length - show} more extra`);
}
console.log(`compare: ${agree}/${total} kinds agree; ${missingAll} rows missing, ${extraAll} extra`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ agree, total, missing: missingAll, extra: extraAll, kinds: result }, null, 2) + '\n');
process.exit(agree === total ? 0 : 1);
