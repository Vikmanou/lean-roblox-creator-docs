// The rows of report/faults.jsonl, each placed in the pinned source (file and line) and tied to
// the theorem that proves it. Shared by scripts/findings.js (Markdown) and scripts/explorer.js
// (the site). The one lookup in the source is the line of an engine API entity, which the report
// keys by name: the line of its `name:` in the pinned YAML file.
'use strict';
const fs = require('fs');
const path = require('path');
const { readJsonl } = require('./checks.js');

const CLASS_KINDS = new Set([
  'inheritsMissing', 'rankViolation', 'multiParent', 'extraRoot', 'descendantNotChild', 'childNotListed',
]);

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

module.exports = { rows };
