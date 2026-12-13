// The check catalogue (spec/checks.json) joined with report/summary.json and the Lean sources
// (MILESTONE.md M12). Used by the generators of README.md, FINDINGS.md, findings/ and docs/.
// It fails when the two disagree: a kind of summary.json without an entry, an entry without a
// kind, a kind without exactly one `def` in CreatorDocs/Checks, a lemma that names no declaration
// (or, by its short name, more than one), or a check without a mutant.
'use strict';
const fs = require('fs');
const path = require('path');

const FAMILY = {
  api: 'Engine API reference',
  pages: 'Inline API references',
  code: 'Code snippets',
  site: 'Site structure',
  cloud: 'Open Cloud specs',
  facts: 'Facts',
  models: 'Rule models',
};
const STATUS = { defect: 'defect', byDesign: 'by design', counterexample: 'counterexample' };
const plural = (k, one, many = one + 's') => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;
const readJsonl = file => fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.lean')) out.push(p);
  }
  return out;
}

// Every `def`/`theorem`/`lemma`/`abbrev` of the given files: full name (with the enclosing
// namespaces) → { file (repo-relative, `/`), line }. Attributes and modifiers before the keyword
// are allowed; `section … end` and `namespace … end` are tracked on one stack. Nested Lean
// `/- ... -/` block comments and `--` line comments are skipped.
const DECL = /^(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|noncomputable|partial|unsafe|nonrec)\s+)*(def|theorem|lemma|abbrev)\s+([^\s(:{[]+)/;
function stripComments(line, state) {
  let out = '';
  for (let j = 0; j < line.length; j++) {
    const ch = line[j], next = line[j + 1];
    if (state.depth > 0) {
      if (ch === '/' && next === '-') { state.depth++; j++; }
      else if (ch === '-' && next === '/') { state.depth--; j++; }
    } else if (ch === '/' && next === '-') {
      state.depth++; j++;
    } else if (ch === '-' && next === '-') {
      break;
    } else {
      out += ch;
    }
  }
  return out;
}
function declarations(root, files) {
  const at = new Map();
  for (const f of files) {
    const rel = path.relative(root, f).split(path.sep).join('/');
    const stack = [];
    const state = { depth: 0 };
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((raw, i) => {
      const l = stripComments(raw, state);
      if (!l) return;
      let m;
      if ((m = /^namespace\s+(\S+)/.exec(l))) stack.push({ ns: m[1] });
      else if (/^(?:noncomputable\s+)?section\b/.test(l)) stack.push({ ns: null });
      else if (/^end\b/.test(l)) stack.pop();
      else if ((m = DECL.exec(l))) {
        const name = [...stack.filter(s => s.ns).map(s => s.ns), m[2]].join('.');
        if (!at.has(name)) at.set(name, { file: rel, line: i + 1, kind: m[1] });
      }
    });
  }
  return at;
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

  // Lean declarations: the hand-written library, and the generated theorems.
  const handDecls = declarations(root, walk(path.join(root, 'CreatorDocs')));
  const resultDecls = declarations(root, walk(path.join(root, 'Results')));
  const byShort = (decls, short, pred = () => true) =>
    [...decls].filter(([name, d]) => name.split('.').pop() === short && pred(d));
  const defOf = {};
  for (const k of Object.keys(kindOf)) {
    const hits = byShort(handDecls, k, d => d.kind === 'def' && d.file.startsWith('CreatorDocs/Checks/'));
    if (hits.length === 1) defOf[k] = hits[0][1];
    else errors.push(`${hits.length} \`def ${k}\` in CreatorDocs/Checks (need exactly one)`);
  }
  const lemmaOf = {};
  for (const [code, c] of Object.entries(spec)) for (const name of c.lemmas || []) {
    if (name.includes('.')) {
      const d = resultDecls.get(name) || handDecls.get(name);
      if (d) lemmaOf[name] = d; else errors.push(`${code}: lemma ${name} is declared nowhere`);
    } else {
      const hits = byShort(handDecls, name, d => d.kind === 'theorem' || d.kind === 'lemma');
      if (hits.length === 1) lemmaOf[name] = hits[0][1];
      else errors.push(`${code}: lemma ${name} names ${hits.length} declarations in CreatorDocs (need exactly one; qualify it)`);
    }
  }
  for (const [code, c] of Object.entries(spec)) {
    if (c.model && !fs.existsSync(path.join(root, c.model))) errors.push(`${code}: model ${c.model} does not exist`);
  }

  // Mutants, by the code prefix of their name (`a12-deprecated` → A12). Every check needs one.
  const dataMutants = Object.keys(require(path.join(root, 'scripts', 'mutants.js')));
  const sourceMutants = [...fs.readFileSync(path.join(root, 'scripts', 'mutate.sh'), 'utf8').matchAll(/^source_mutant ([\w-]+)/gm)].map(m => m[1]);
  const mutantsOf = {};
  for (const m of [...dataMutants, ...sourceMutants]) {
    const code = m.split('-')[0].toUpperCase();
    if (spec[code]) (mutantsOf[code] ??= []).push(m);
  }
  for (const code of Object.keys(spec)) if (!mutantsOf[code]?.length) errors.push(`${code} has no mutant in scripts/mutants.js or scripts/mutate.sh`);

  if (errors.length) throw new Error('spec/checks.json:\n  ' + errors.join('\n  '));

  // Check codes in summary order of their family, then by number.
  const fams = [...new Set(summary.checks.map(s => s.family))];
  const familyOf = Object.fromEntries(summary.checks.map(s => [s.code, s.family]));
  const num = c => +c.slice(1);
  const codes = Object.keys(spec).sort((a, b) =>
    fams.indexOf(familyOf[a]) - fams.indexOf(familyOf[b]) || num(a) - num(b));

  // The theorems of Results/: full name → file and line.
  const theoremMap = new Map([...resultDecls].filter(([, d]) => d.kind === 'theorem'));
  const pipelineMutants = sourceMutants.filter(m => !spec[m.split('-')[0].toUpperCase()]);

  return {
    spec, summary, codes, familyOf, kindOf, defOf, lemmaOf, mutantsOf, sourceMutants, pipelineMutants,
    theorems: () => theoremMap,
    rule: kind => spec[kindOf[kind]].kinds[kind],
    kindsOf: code => summary.checks.filter(s => s.code === code),
  };
}

// Markdown helpers shared by the generators.
// A table cell: `|` must be escaped, even inside a code span.
const cell = s => String(s).replace(/\|/g, '\\|');
// A code span that holds any text: a fence longer than any backtick run inside, padded when the
// text starts or ends with a backtick. Backslashes stay as they are (code spans do not unescape).
const code = s => {
  s = String(s);
  if (!s) return '';
  const ticks = '`'.repeat(Math.max(0, ...(s.match(/`+/g) || []).map(t => t.length)) + 1);
  const pad = /^`|`$/.test(s) ? ' ' : '';
  return cell(`${ticks}${pad}${s}${pad}${ticks}`);
};

const CLASS_KINDS = new Set([
  'inheritsMissing', 'rankViolation', 'multiParent', 'extraRoot', 'descendantNotChild', 'childNotListed',
]);

// The rows of report/faults.jsonl, each placed in the pinned source (file and line) and tied to
// the theorem that proves it. Shared by scripts/findings.js and scripts/explorer.js.
function rows(root, cat) {
  const src = path.join(root, 'vendor', 'creator-docs');
  const commit = cat.summary.creatorDocsCommit;
  const raw = readJsonl(path.join(root, 'report', 'faults.jsonl'));

  const dirOf = { class: 'classes', enum: 'enums', datatype: 'datatypes', global: 'globals', library: 'libraries' };
  const yamlLines = new Map();
  const engineFile = (dir, name) => `content/en-us/reference/engine/${dir}/${name}.yaml`;
  function nameLine(file, names) {
    if (!yamlLines.has(file)) {
      const p = path.join(src, file);
      yamlLines.set(file, fs.existsSync(p) ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : null);
    }
    const ls = yamlLines.get(file);
    if (!ls) return null;
    if (!names) { const i = ls.findIndex(l => l.startsWith('name:')); return i < 0 ? null : i + 1; }
    const i = ls.findIndex(l => { const t = /^\s*- name: (.*)$/.exec(l); return t && names.includes(t[1].replace(/^['"]|['"]$/g, '')); });
    return i < 0 ? null : i + 1;
  }
  function where(r) {
    let m = /^(content\/.*):(\d+)$/.exec(r.subject);
    if (m) return { file: m[1], line: Number(m[2]) || null };
    if (/^content\//.test(r.subject)) return { file: r.subject, line: null };
    m = /^([a-z]+):([^.]+)(?:\.(.*))?$/.exec(r.subject);
    if (m && dirOf[m[1]]) {
      const file = engineFile(dirOf[m[1]], m[2]);
      const names = m[3] === undefined ? null : [`${m[2]}.${m[3]}`, `${m[2]}:${m[3]}`, m[3]];
      return { file, line: nameLine(file, names), entity: r.subject };
    }
    // A10: the declared name differs from the file name (target); derive engine subdirectory from shard.
    if (r.kind === 'fileNameMismatch') {
      const sm = /^Api\/Types\/([^/]+)/.exec(r.shard || '');
      const dir = (sm && dirOf[sm[1].toLowerCase()]) || 'globals';
      const file = engineFile(dir, r.target);
      return { file, line: nameLine(file), entity: r.subject };
    }
    // A1-A3 class hierarchy and A14 services: bare class name.
    if (CLASS_KINDS.has(r.kind) || /^service/.test(r.kind)) {
      const file = engineFile('classes', r.subject);
      return { file, line: nameLine(file), entity: `class:${r.subject}` };
    }
    return { file: null, line: null, entity: r.subject };
  }
  // findings/pages/<page>.md for a source file.
  const pageOf = file => {
    const rel = file.replace(/^content\/en-us\//, '').replace(/^content\//, '');
    return rel.endsWith('.md') ? rel : rel + '.md';
  };
  const sourceUrl = (file, line) =>
    `https://github.com/Roblox/creator-docs/blob/${commit}/${file}${line ? (file.endsWith('.md') ? '?plain=1' : '') + '#L' + line : ''}`;

  const theoremAt = cat.theorems();
  const all = raw.map((r, i) => {
    const w = where(r);
    const thm = theoremAt.get(r.theorem);
    if (!thm) throw new Error(`rows: theorem ${r.theorem} not found in Results/`);
    return { ...r, i, ...w, thm, page: w.file ? pageOf(w.file) : null };
  });
  return { raw, all, sourceUrl, pageOf };
}

module.exports = { load, rows, FAMILY, STATUS, plural, readJsonl, md: { cell, code } };
