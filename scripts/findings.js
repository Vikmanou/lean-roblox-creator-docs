// FINDINGS.md and findings/ from report/ (MILESTONE.md M9 D36, M12 D42). Nothing is judged here:
// every row is a row of report/faults.jsonl, the rule texts come from spec/checks.json.
//
//   FINDINGS.md                 the entry page: totals, every check, the areas with most defects
//   findings/README.md          how to read a row; index of checks; tree of every file with faults
//   findings/checks/<code>.md   one page per check: its question, rules and every row
//   findings/pages/<path>.md    one page per creator-docs file with faults, <path> as in the
//                               source without `content/en-us/` (`content/` for the rest); a file
//                               that is not Markdown keeps its name and gets `.md` appended
//
// Every row links to its line in the pinned source on GitHub and to the theorem that proves it.
// The one lookup in the source is the line of an engine API entity (the report keys it by name):
// the line of its `name:` in the pinned YAML file. Each row appears once in findings/checks/ and,
// when it belongs to a file, once in findings/pages/; the script asserts both.
//
// Usage: node scripts/findings.js [repoRoot=.]   (rewrites FINDINGS.md and findings/)
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const cat = require('./lib/checks.js').load(root);
const { summary } = cat;
const rows = fs.readFileSync(path.join(root, 'report', 'faults.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const commit = summary.creatorDocsCommit;
const n = x => x.toLocaleString('en-US');
const plural = (k, one, many = one + 's') => `${n(k)} ${k === 1 ? one : many}`;

// ---- Markdown helpers
const cell = s => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const code = s => {
  s = String(s);
  if (!s) return '';
  const ticks = '`'.repeat(Math.max(0, ...(s.match(/`+/g) || []).map(t => t.length)) + 1);
  const pad = /^`|`$/.test(s) ? ' ' : '';
  return cell(`${ticks}${pad}${s}${pad}${ticks}`);
};
const anchor = s => s.toLowerCase().replace(/[^\w\- ]/g, '').replace(/ /g, '-');
const STATUS = { defect: 'defect', byDesign: 'by design', counterexample: 'counterexample' };
const STATUS_ORDER = { defect: 0, byDesign: 1, counterexample: 2 };

// ---- Where a row is: file and line in the pinned source.
const dirOf = { class: 'classes', enum: 'enums', datatype: 'datatypes', global: 'globals', library: 'libraries' };
const yamlLines = new Map();
const engineFile = (dir, name) => `content/en-us/reference/engine/${dir}/${name}.yaml`;
function nameLine(file, names) {
  if (!yamlLines.has(file)) {
    const p = path.join(src, file);
    yamlLines.set(file, fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : null);
  }
  const ls = yamlLines.get(file);
  if (!ls) return { ok: false, line: null };
  if (!names) { const i = ls.findIndex(l => l.startsWith('name:')); return { ok: true, line: i < 0 ? null : i + 1 }; }
  const i = ls.findIndex(l => { const t = /^\s*- name: (.*)$/.exec(l); return t && names.includes(t[1].replace(/^['"]|['"]$/g, '')); });
  return { ok: true, line: i < 0 ? null : i + 1 };
}
function where(r) {
  let m = /^(content\/.*):(\d+)$/.exec(r.subject);
  if (m) return { file: m[1], line: Number(m[2]) || null };
  if (/^content\//.test(r.subject)) return { file: r.subject, line: null };
  m = /^([a-z]+):([^.]+)(?:\.(.*))?$/.exec(r.subject);
  if (m && dirOf[m[1]]) {
    const file = engineFile(dirOf[m[1]], m[2]);
    const names = m[3] === undefined ? null : [`${m[2]}.${m[3]}`, `${m[2]}:${m[3]}`, m[3]];
    return { file, line: nameLine(file, names).line, entity: r.subject };
  }
  // A10: the declared name of a globals file, which is named after the target.
  if (r.kind === 'fileNameMismatch') { const file = engineFile('globals', r.target); return { file, line: nameLine(file).line, entity: r.subject }; }
  // A14 services: a class name.
  if (/^service/.test(r.kind)) { const file = engineFile('classes', r.subject); return { file, line: nameLine(file).line, entity: `class:${r.subject}` }; }
  return { file: null, line: null, entity: r.subject };
}
const sourceUrl = (file, line) => `https://github.com/Roblox/creator-docs/blob/${commit}/${file}${line ? (file.endsWith('.md') ? '?plain=1' : '') + '#L' + line : ''}`;
// findings/pages/<page>.md for a source file.
const pageOf = file => {
  const rel = file.replace(/^content\/en-us\//, '').replace(/^content\//, '');
  return rel.endsWith('.md') ? rel : rel + '.md';
};

// ---- Theorems: full name → file and line, from the namespaces of Results/**.lean.
const theoremAt = new Map();
(function scan(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { scan(p); continue; }
    if (!e.name.endsWith('.lean')) continue;
    const rel = path.relative(root, p).split(path.sep).join('/');
    const ns = [];
    fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach((l, i) => {
      let m;
      if ((m = /^namespace (\S+)/.exec(l))) ns.push(m[1]);
      else if (/^end\b/.test(l)) ns.pop();
      else if ((m = /^theorem (\S+)/.exec(l))) theoremAt.set([...ns, m[1]].join('.'), { file: rel, line: i + 1 });
    });
  }
})(path.join(root, 'Results'));

// ---- Rows, enriched.
const all = rows.map((r, i) => {
  const w = where(r);
  const thm = theoremAt.get(r.theorem);
  if (!thm) throw new Error(`findings: theorem ${r.theorem} not found in Results/`);
  return { ...r, i, ...w, thm, page: w.file ? pageOf(w.file) : null };
});
const byStatus = (a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
const order = (a, b) => cat.codes.indexOf(a.code) - cat.codes.indexOf(b.code) || byStatus(a, b) || a.i - b.i;

// Links relative to the file being written.
const rel = (fromFile, toFile) => path.posix.relative(path.posix.dirname(fromFile), toFile) || path.posix.basename(toFile);
const theoremLink = (from, r) => `[${code(r.theorem.replace(/^Results\./, ''))}](${rel(from, r.thm.file)}#L${r.thm.line})`;
const lineLink = r => r.file ? `[${r.line ?? 'file'}](${sourceUrl(r.file, r.line)})` : '';
const counts = rs => {
  const c = { defect: 0, byDesign: 0, counterexample: 0 };
  for (const r of rs) c[r.status]++;
  return c;
};
const countText = rs => {
  const c = counts(rs);
  return [c.defect && plural(c.defect, 'defect'), c.byDesign && `${n(c.byDesign)} by design`,
    c.counterexample && plural(c.counterexample, 'counterexample')].filter(Boolean).join(', ');
};
const kindHeading = (kind, conj) => `${code(kind)}${conj && !/conjecture/.test(cat.rule(kind)) ? ' (conjecture)' : ''}`;
const conj = Object.fromEntries(summary.checks.map(s => [s.kind, s.conjecture]));

const outDir = path.join(root, 'findings');
fs.rmSync(outDir, { recursive: true, force: true });
const written = [];
function write(relPath, lines) {
  const p = path.join(root, relPath);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, lines.join('\n') + '\n');
  written.push(relPath);
}
const HEADER = '<!-- Generated by scripts/findings.js from report/ and spec/checks.json. Do not edit. -->';
const STATUS_NOTE = 'A *defect* breaks a rule the documentation states or its format requires. *By design* rows are ' +
  'real exceptions, each justified in `CreatorDocs/Allow.lean`. A *counterexample* refutes a conjecture, a ' +
  'property the documentation does not promise; it is not a defect.';

// ---- findings/pages/<path>.md
const pages = new Map();
for (const r of all) if (r.page) (pages.get(r.page) ?? pages.set(r.page, []).get(r.page)).push(r);
for (const [page, rs] of [...pages].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
  const f = `findings/pages/${page}`;
  const file = rs[0].file;
  rs.sort(order);
  const parts = page.split('/');
  const crumbs = [`[findings](${rel(f, 'findings/README.md')})`,
    ...parts.slice(0, -1).map((p, i) => `[${p}](${rel(f, 'findings/README.md')}#${anchor(parts.slice(0, i + 1).join('/'))})`),
    path.posix.basename(file)];
  const out = [HEADER, '', `# ${file.replace(/^content\/en-us\//, '')}`, '', crumbs.join(' / '), '',
    `**${countText(rs)}** in [\`${file}\`](${sourceUrl(file)}) at creator-docs \`${commit.slice(0, 12)}\`.`, ''];
  for (const codeId of cat.codes) {
    const cr = rs.filter(r => r.code === codeId);
    if (!cr.length) continue;
    out.push(`## ${codeId}: ${cat.spec[codeId].question}`, '');
    for (const kind of [...new Set(cr.map(r => r.kind))]) {
      const kr = cr.filter(r => r.kind === kind);
      out.push(`${kindHeading(kind, conj[kind])}: ${cat.rule(kind)}`, '');
      const hasEntity = kr.some(r => r.entity);
      out.push(`| line |${hasEntity ? ' entity |' : ''} points at | status | proved by |`);
      out.push(`|---:|${hasEntity ? '---|' : ''}---|---|---|`);
      for (const r of kr) {
        out.push(`| ${lineLink(r)} |${hasEntity ? ` ${code(r.entity ?? '')} |` : ''} ${code(r.target)} | ${STATUS[r.status]} | ${theoremLink(f, r)} |`);
      }
      out.push('');
    }
  }
  out.push(`[What the checks ask](${rel(f, 'docs/checks.md')}) · [How to read this page](${rel(f, 'findings/README.md')}#how-to-read-a-row)`);
  write(f, out);
}

// ---- findings/checks/<code>.md
for (const codeId of cat.codes) {
  const f = `findings/checks/${codeId}.md`;
  const rs = all.filter(r => r.code === codeId).sort(order);
  const kinds = cat.kindsOf(codeId);
  const reading = kinds.some(k => k.reading);
  const out = [HEADER, '', `# ${codeId}: ${cat.spec[codeId].question}`, '',
    `[findings](${rel(f, 'findings/README.md')}) / ${codeId} · [the check in Lean](${rel(f, 'docs/checks.md')}#${codeId.toLowerCase()})`, ''];
  if (reading) {
    out.push('This check lists *readings*, not faults: numeric mentions that no rule of `spec/facts.json` ' +
      'classifies. They are in [`report/readings.csv`](../../report/readings.csv), each in the right-hand side ' +
      'of a kernel-proved theorem.', '');
  }
  for (const k of kinds) {
    if (k.reading) { out.push(`- ${kindHeading(k.kind)}: ${cat.rule(k.kind)} **${n(k.faults)} readings.**`); continue; }
    out.push(`- ${kindHeading(k.kind, k.conjecture)}: ${cat.rule(k.kind)} **${k.faults ? countText(rs.filter(r => r.kind === k.kind)) : 'No faults.'}**`);
  }
  out.push('');
  if (rs.length) {
    out.push(STATUS_NOTE, '');
    for (const k of kinds) {
      const kr = rs.filter(r => r.kind === k.kind);
      if (!kr.length) continue;
      out.push(`## ${kindHeading(k.kind, k.conjecture)}`, '', cat.rule(k.kind), '');
      out.push('| file | line | entity | points at | status | proved by |', '|---|---:|---|---|---|---|');
      for (const r of kr) {
        const fileCell = r.page ? `[${cell(r.file.replace(/^content\/en-us\//, ''))}](${rel(f, 'findings/pages/' + r.page)})` : '';
        out.push(`| ${fileCell} | ${lineLink(r)} | ${code(r.entity ?? '')} | ${code(r.target)} | ${STATUS[r.status]} | ${theoremLink(f, r)} |`);
      }
      out.push('');
    }
  }
  write(f, out);
}

// ---- findings/README.md
{
  const f = 'findings/README.md';
  const out = [HEADER, '', '# Findings by page and by check', '',
    `Every fault that the Lean kernel proves in [Roblox/creator-docs](https://github.com/Roblox/creator-docs) at commit ` +
    `\`${commit.slice(0, 12)}\`: ${countText(all)}. [\`FINDINGS.md\`](../FINDINGS.md) has the overview.`, '',
    '## How to read a row', '',
    '- **line** links to the line in the pinned source on GitHub. For an engine API entity it is the line of its ' +
    '`name:`; a fault of a whole file has no line.',
    '- **entity** is the engine API type or member at fault (`class:Part.Size`), when there is one.',
    '- **points at** is what the faulty item refers to: the link target, the API reference as written, the type name.',
    '- **status**: ' + STATUS_NOTE,
    '- **proved by** links to the Lean theorem. It states the exact list of faults its check returns on one shard of ' +
    'the data, and the kernel checked it (`decide +kernel`). The row is one element of that list.',
    '',
    'To find your page: its findings live at `findings/pages/<path>`, where `<path>` is its path under ' +
    '`content/en-us/` (an engine reference file such as `reference/engine/classes/Part.yaml` becomes ' +
    '`reference/engine/classes/Part.yaml.md`). A page without a file here has no faults. On GitHub, press `t` and ' +
    'type part of the path.', '',
    '## By check', '',
    '| check | question | faults | defects | by design | counterexamples |', '|---|---|---:|---:|---:|---:|'];
  for (const codeId of cat.codes) {
    const rs = all.filter(r => r.code === codeId);
    const c = counts(rs);
    const reading = cat.kindsOf(codeId).find(k => k.reading);
    out.push(`| [${codeId}](checks/${codeId}.md) | ${cell(cat.spec[codeId].question)} | ${reading ? n(reading.faults) + ' readings' : n(rs.length)} | ${n(c.defect)} | ${n(c.byDesign)} | ${n(c.counterexample)} |`);
  }
  out.push('', '## By page', '',
    `${plural(pages.size, 'file')} with at least one fault, by folder, with that file's faults.`, '');
  // Tree by folder: a heading per top-level area, a nested list below (every ancestor folder
  // listed, so the nesting never skips a level).
  const tree = new Map();
  for (const [page, rs] of pages) {
    const dir = page.includes('/') ? page.slice(0, page.lastIndexOf('/')) : '';
    (tree.get(dir) ?? tree.set(dir, []).get(dir)).push([page, rs]);
  }
  const allDirs = new Set(tree.keys());
  for (const d of [...allDirs]) { const s = d.split('/'); for (let i = 1; i < s.length; i++) allDirs.add(s.slice(0, i).join('/')); }
  const dirs = [...allDirs].sort();
  const top = d => d.split('/')[0];
  const under = d => [...tree].filter(([k]) => k === d || k.startsWith(d + '/')).flatMap(([, ps]) => ps);
  for (const area of [...new Set(dirs.map(top))]) {
    const inArea = dirs.filter(d => top(d) === area);
    const files = area ? under(area) : tree.get('');
    out.push(`### ${area || '(top level)'}`, '', `${countText(files.flatMap(([, rs]) => rs))} in ${plural(files.length, 'file')}.`, '');
    for (const d of inArea) {
      const depth = d ? d.split('/').length - 1 : 0;
      if (d && d !== area) out.push(`${'  '.repeat(depth - 1)}- <a id="${anchor(d)}"></a>**${cell(d.split('/').pop())}/**`);
      else if (d) out.push(`<a id="${anchor(d)}"></a>`, '');
      for (const [page, rs] of (tree.get(d) || []).sort((a, b) => a[0] < b[0] ? -1 : 1)) {
        out.push(`${'  '.repeat(depth)}- [${cell(page.split('/').pop().replace(/\.(yaml|json)\.md$/, '.$1'))}](pages/${page}): ${countText(rs)}`);
      }
    }
    out.push('');
  }
  const loose = all.filter(r => !r.page);
  if (loose.length) {
    out.push('## Findings on the rule models', '',
      'These rows concern a Lean model of a policy page, not a line of the documentation.', '',
      '| check | kind | subject | points at | status | proved by |', '|---|---|---|---|---|---|');
    for (const r of loose.sort(order)) {
      out.push(`| [${r.code}](checks/${r.code}.md) | ${code(r.kind)} | ${code(r.subject)} | ${code(r.target)} | ${STATUS[r.status]} | ${theoremLink(f, r)} |`);
    }
    out.push('');
  }
  write(f, out);
}

// ---- FINDINGS.md
{
  const f = 'FINDINGS.md';
  const c = counts(all);
  const out = ['# Findings', '', HEADER, '',
    `What the Lean kernel proves about [Roblox/creator-docs](https://github.com/Roblox/creator-docs) at commit ` +
    `\`${commit.slice(0, 12)}\`: **${plural(c.defect, 'defect')}**, ${n(c.byDesign)} faults by design and ` +
    `${plural(c.counterexample, 'counterexample')} to conjectures, with ${n(summary.untriaged)} untriaged. ` +
    `${n(summary.readings)} readings are listed apart in [\`report/readings.csv\`](report/readings.csv).`, '',
    '- **Find your page:** [findings by page](findings/README.md#by-page). Each file with faults has its own page, ' +
    'with every row linked to its source line and to the theorem that proves it.',
    '- **Browse by check:** the table below, or [what each check asks and how it is written in Lean](docs/checks.md).',
    '- **All rows as data:** [`report/faults.csv`](report/faults.csv) (columns in [`report/SCHEMA.md`](report/SCHEMA.md)).', '',
    STATUS_NOTE, '',
    '## By check', '',
    '| check | question | defects | by design | counterexamples |', '|---|---|---:|---:|---:|'];
  for (const codeId of cat.codes) {
    const rs = all.filter(r => r.code === codeId);
    if (!rs.length) continue;
    const k = counts(rs);
    out.push(`| [${codeId}](findings/checks/${codeId}.md) | ${cell(cat.spec[codeId].question)} | ${n(k.defect)} | ${n(k.byDesign)} | ${n(k.counterexample)} |`);
  }
  const clean = cat.codes.filter(x => !all.some(r => r.code === x) && !cat.kindsOf(x).some(k => k.reading));
  out.push('', `No faults: ${clean.map(x => `[${x}](findings/checks/${x}.md)`).join(', ')}.`, '');
  // Areas: first two path segments.
  const areas = new Map();
  for (const r of all) if (r.page && r.status === 'defect') {
    const segs = r.page.split('/');
    // A folder two levels deep, a top-level folder, or a top-level file.
    const a = segs.length > 2 ? segs.slice(0, 2).join('/') : segs.length === 2 ? segs[0] : r.page;
    areas.set(a, (areas.get(a) || 0) + 1);
  }
  out.push('## Where the defects are', '', '| area | defects |', '|---|---:|');
  for (const [a, k] of [...areas].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 15)) {
    const target = pages.has(a) ? `findings/pages/${a}` : `findings/README.md#${anchor(a)}`;
    out.push(`| [${cell(a)}](${target}) | ${n(k)} |`);
  }
  out.push('', `[All ${plural(pages.size, 'file')} with faults, by folder](findings/README.md#by-page).`);
  write(f, out);
}

// ---- Every row once per view.
const onPages = [...pages.values()].reduce((a, rs) => a + rs.length, 0);
const loose = all.filter(r => !r.page).length;
if (onPages + loose !== rows.length || all.length !== summary.totalFaults) {
  throw new Error(`findings: ${onPages} rows on pages + ${loose} without a file != ${rows.length} rows`);
}
console.log(`findings: ${rows.length} rows; ${pages.size} pages, ${cat.codes.length} checks; ${loose} rows without a file`);
