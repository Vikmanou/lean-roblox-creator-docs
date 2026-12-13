// Fault witnesses (MILESTONE.md M9, D36). For every row of report/faults.jsonl, re-read the raw
// file it names and confirm, by plain text or a `yaml` parse, the property the row asserts: the
// cited line exists and shows the reference, link, anchor, key or value; the YAML entity has the
// tag, message, summary or type the row says. A row without a witness points to an extractor bug
// (a wrong line, a mangled name, a misread field). Shares no code with tools/extract.
//
// Usage: node tools/independent/witness.js [repoRoot=.]   (exit 1 if any row lacks a witness)
'use strict';
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const rows = fs.readFileSync(path.join(root, 'report', 'faults.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);

const fileCache = new Map();
function lines(p) {
  if (!fileCache.has(p)) {
    const f = path.join(src, p);
    fileCache.set(p, fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split(/\r?\n/) : null);
  }
  return fileCache.get(p);
}
const exists = p => fs.existsSync(path.join(src, p));

// `<path>:<line>` → { file, line, text } (text null when the line does not exist).
function loc(s) {
  const m = /^(.*):(\d+)$/.exec(s);
  if (!m) return null;
  const ls = lines(m[1]);
  const n = Number(m[2]);
  return { file: m[1], line: n, text: ls && n >= 1 && n <= ls.length ? ls[n - 1] : null };
}

// The last name component of a key (`class:Part.Size` → `Size`, `enum:A` → `A`).
function tail(key) {
  const body = key.replace(/^[a-z]+:\s*/, '');
  const parts = body.split(/[.:]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : body;
}
// A target's last path segment as links write it: `x/index.md` is `x`, `content/en-us` is `/`.
function baseName(t) {
  const p = t.replace(/^route:/, '').replace(/\.(md|yaml|json)$/, '').replace(/\/index$/, '');
  return p === 'content/en-us' ? '/' : path.posix.basename(p);
}
const has = (text, needle) => text != null && text.toLowerCase().includes(needle.toLowerCase());

// ---- engine YAML ----
const dirOf = { class: 'classes', enum: 'enums', datatype: 'datatypes', global: 'globals', library: 'libraries' };
const yamlCache = new Map();
function typeDoc(kind, file) {
  const p = `content/en-us/reference/engine/${dirOf[kind]}/${file}.yaml`;
  if (!yamlCache.has(p)) yamlCache.set(p, exists(p) ? YAML.parse(fs.readFileSync(path.join(src, p), 'utf8')) : null);
  return yamlCache.get(p);
}
const SECTIONS = ['properties', 'methods', 'events', 'callbacks', 'functions', 'items', 'constructors', 'constants', 'math_operations'];
// `<kind>:<File>[.<member>]` → the YAML entities it names (several for a duplicate).
function entities(key) {
  const m = /^([a-z]+):([^.]+)(?:\.(.*))?$/.exec(key);
  if (!m) return [];
  const doc = typeDoc(m[1], m[2]);
  if (!doc) return [];
  if (m[3] === undefined) return [doc];
  const out = [];
  for (const sec of SECTIONS) for (const e of doc[sec] || []) {
    const n = String(e.name);
    if (n === m[3] || n.endsWith('.' + m[3]) || n.endsWith(':' + m[3])) out.push(e);
  }
  return out;
}
const deprecated = e => (e.tags || []).includes('Deprecated');
const blank = v => v == null || String(v).trim() === '';

// ---- witnesses per kind: (row) → true when the raw file shows what the row asserts ----
const onLine = needle => r => has(loc(r.subject)?.text, needle(r));
// OpenAPI rows cite the object (operation, parameter, security requirement) whose content is at
// fault: the witness is in the object's first lines, or on the path key above an operation.
const nearby = needle => r => {
  const l = loc(r.subject);
  if (!l || l.text == null || !/[{[]$/.test(l.text.trimEnd())) return false;
  const ls = lines(l.file);
  return ls.slice(Math.max(0, l.line - 2), l.line + 12).some(t => has(t, needle(r)));
};
const W = {
  // A
  typeUnresolved: r => entities(r.subject).some(e => JSON.stringify(e).includes(JSON.stringify(r.target.replace(/^Enum\./, '')).slice(1, -1))),
  deprecatedNoMessage: r => entities(r.subject).some(e => deprecated(e) && blank(e.deprecation_message)),
  messageNotDeprecated: r => entities(r.subject).some(e => !deprecated(e) && !blank(e.deprecation_message)),
  emptySummary: r => entities(r.subject).some(e => blank(e.summary)),
  duplicateMember: r => entities(r.subject).length >= 2,
  memberOverride: r => entities(r.subject).length > 0 && entities(r.target).length > 0,
  fileNameMismatch: r => {
    const sm = /^Api\/Types\/([^/]+)/.exec(r.shard || '');
    const kind = (sm && sm[1].toLowerCase()) || 'global';
    return typeDoc(kind, r.target)?.name === r.subject;
  },
  deprecationRefDeprecated: r => entities(r.subject).some(e => has(e.deprecation_message, tail(r.target))) && entities(r.target).some(deprecated),
  refUnresolved: r => entities(r.subject).some(e => has(JSON.stringify(e), tail(r.target))),
  serviceCreatable: r => { const d = typeDoc('class', r.subject); return !!d && (d.tags || []).includes('Service') && !(d.tags || []).includes('NotCreatable'); },
  serviceSubclassed: r => (typeDoc('class', r.target)?.inherits || []).includes(r.subject),
  deprecatedTypeLiveMember: r => entities(r.subject).some(deprecated) && entities(r.target).some(e => !deprecated(e)),
  // P
  pageRefUnresolved: onLine(r => tail(r.target)),
  pageRefDeprecated: onLine(r => tail(r.target)),
  enumUnresolved: onLine(r => tail(r.target)),
  codeMemberUnresolved: onLine(r => tail(r.target)),
  codeDeprecated: onLine(r => tail(r.target)),
  // S
  linkUnresolved: onLine(r => baseName(r.target)),
  anchorUnresolved: r => has(loc(r.subject)?.text, r.target.slice(r.target.indexOf('#') + 1).split('-').filter(Boolean).pop() || '#'),
  opAnchorUnresolved: r => has(loc(r.subject)?.text, r.target.slice(r.target.indexOf('#') + 1).split(/[-_]/).filter(Boolean).pop() || '#'),
  assetMissing: onLine(r => baseName(r.target)),
  navPathMissing: onLine(r => baseName(r.target)),
  navFileMissing: onLine(r => baseName(r.target)),
  navSourceMissing: onLine(r => baseName(r.target)),
  orphanPage: r => exists(r.subject),
  prevNextMissing: r => /^\s*(prev|next):/.test(loc(r.subject)?.text ?? '') && has(loc(r.subject).text, baseName(r.target)),
  prevNextNotMutual: r => /^\s*(prev|next):/.test(loc(r.subject)?.text ?? '') && has(loc(r.subject).text, baseName(r.target)),
  sequenceCycle: r => /^\s*(prev|next):/.test(loc(r.subject)?.text ?? '') && has(loc(r.subject).text, baseName(r.target)),
  titleMissing: r => frontMatterLacks(r.subject, 'title'),
  descriptionMissing: r => frontMatterLacks(r.subject, 'description'),
  navTitleDuplicate: onLine(r => r.target),
  // O
  pathParamUndeclared: nearby(r => r.target),
  pathParamUnused: nearby(r => r.target),
  securityScopeInvalid: r => scopeListed(r),
  securityScopeUndeclared: r => scopeListed(r),
  successResponseMissing: onLine(r => '"' + r.target.split(' ')[0].toLowerCase() + '"'),
  exampleInvalid: onLine(r => '"' + r.target.split('/').pop() + '"'),
  // F, R (pages)
  accessExample: r => /\$[\d,.]+/.test(loc(r.subject)?.text ?? ''),
};
// Rows about the Lean models themselves (R4, R6, R7): the subject is a model constructor; the
// witness is the model source, which names it.
const modelFile = { maturityAudience: 'Maturity', policyConflict: 'Policy', ageGateOffBracket: 'Age' };
for (const [k, f] of Object.entries(modelFile)) {
  const text = fs.readFileSync(path.join(root, 'CreatorDocs', 'Models', f + '.lean'), 'utf8');
  W[k] = r => text.includes('.' + r.subject) || text.includes('| ' + r.subject);
}

// A security requirement row cites the scheme's key (`"scheme": [`); the scope is in its array.
function scopeListed(r) {
  const l = loc(r.subject);
  if (!l || l.text == null || !/^\s*"[^"]+":\s*\[/.test(l.text)) return false;
  const ls = lines(l.file);
  for (let i = l.line - 1; i < ls.length; i++) {
    if (ls[i].includes('"' + r.target + '"')) return true;
    if (ls[i].includes(']')) return false;
  }
  return false;
}

function frontMatterLacks(file, key) {
  const ls = lines(file);
  if (!ls) return false;
  if (ls[0].trim() !== '---') return true;
  const end = ls.findIndex((l, i) => i > 0 && l.trim() === '---');
  const fm = ls.slice(1, end < 0 ? ls.length : end);
  const line = fm.find(l => l.startsWith(key + ':'));
  return line === undefined || line.slice(key.length + 1).trim().replace(/^['"]|['"]$/g, '') === '';
}

let missing = 0;
const per = {};
for (const r of rows) {
  const w = W[r.kind];
  const p = (per[r.kind] ??= { rows: 0, witnessed: 0 });
  p.rows++;
  if (!w) { console.log(`no witness for kind ${r.kind}`); missing++; continue; }
  if (w(r)) p.witnessed++;
  else { missing++; console.log(`UNWITNESSED ${r.code} ${r.kind}: ${r.subject} | ${r.target}`); }
}
for (const [k, p] of Object.entries(per)) if (p.witnessed !== p.rows) console.log(`${k}: ${p.witnessed}/${p.rows}`);
console.log(`witness: ${rows.length - missing}/${rows.length} fault rows witnessed in the raw files`);
process.exit(missing ? 1 : 0);
