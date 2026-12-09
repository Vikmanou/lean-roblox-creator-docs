// Independent extraction (MILESTONE.md D5). Computes the facts in `Gen/` by a different path
// than tools/extract and prints them as canonical JSON; `lake exe roundtrip` must print the
// same bytes from the elaborated Gen definitions.
//
// Deliberately shares no code with tools/extract:
//   - files come from git's object database (`git ls-tree` + `git cat-file --batch`), not a
//     filesystem walk;
//   - YAML is parsed by the `yaml` package, not js-yaml;
//   - categories, interning order and the bitmap are re-derived here from their specification
//     (MILESTONE.md D6, tools/extract/categories.js), not imported.
//
// Usage: node tools/independent/index.js [repoRoot=.]
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const YAML = require('yaml');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const git = (args, input) =>
  execFileSync('git', ['-C', src, ...args], { input, maxBuffer: 1 << 30 });

const commit = git(['rev-parse', 'HEAD']).toString('utf8').trim();

// path -> blob sha, for every file under content/.
const tree = new Map();
for (const line of git(['ls-tree', '-r', '--full-tree', 'HEAD', '--', 'content']).toString('utf8').split('\n')) {
  if (!line) continue;
  const tab = line.indexOf('\t');
  const [, type, sha] = line.slice(0, tab).split(' ');
  if (type === 'blob') tree.set(line.slice(tab + 1), sha);
}
const paths = [...tree.keys()];

// Read many blobs in one `git cat-file --batch` call.
function readBlobs(ps) {
  const out = git(['cat-file', '--batch'], ps.map(p => tree.get(p)).join('\n') + '\n');
  const res = new Map();
  let pos = 0;
  for (const p of ps) {
    const nl = out.indexOf(10, pos);
    const size = Number(out.toString('utf8', pos, nl).split(' ')[2]);
    res.set(p, out.toString('utf8', nl + 1, nl + 1 + size));
    pos = nl + 1 + size + 1;
  }
  return res;
}

// Categories, re-stated from the specification.
const under = (dir, ext) => p => p.startsWith(dir) && ext.test(p);
const eng = 'content/en-us/reference/engine/';
const categories = [
  ['cloud.specs', under('content/en-us/reference/cloud/', /\.json$/)],
  ['engine.classes', under(eng + 'classes/', /\.yaml$/)],
  ['engine.datatypes', under(eng + 'datatypes/', /\.yaml$/)],
  ['engine.enums', under(eng + 'enums/', /\.yaml$/)],
  ['engine.globals', under(eng + 'globals/', /\.yaml$/)],
  ['engine.libraries', under(eng + 'libraries/', /\.yaml$/)],
  ['nav.files', under('content/common/navigation/', /\.ya?ml$/)],
  ['pages.md', under('content/en-us/', /\.md$/)],
];

// Classes.
const classPaths = paths.filter(categories[1][1]);
const blobs = readBlobs(classPaths);
const classes = classPaths.map(p => {
  const doc = YAML.parse(blobs.get(p));
  const inherits = doc.inherits == null ? [] : doc.inherits;
  return { name: String(doc.name), inherits: inherits.map(String) };
});
const nameSet = new Set();
classes.forEach(c => { nameSet.add(c.name); c.inherits.forEach(t => nameSet.add(t)); });
const classNames = [...nameSet].sort();
const defined = new Set(classes.map(c => c.name));

// Canonical JSON: no whitespace, keys in a fixed order, strings escaped like Roundtrip.jsonStr.
const str = s => '"' + s.replace(/[\\"\u0000-\u001f]/g, ch =>
  ch === '\\' ? '\\\\' : ch === '"' ? '\\"' : '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0')) + '"';
const arr = xs => '[' + xs.join(',') + ']';
const obj = kvs => '{' + kvs.map(([k, v]) => str(k) + ':' + v).join(',') + '}';

// Id order (= sorted name order, D6); duplicate names by their serialisation.
const idOf = new Map(classNames.map((n, i) => [n, i]));
const ser = c => obj([['name', str(c.name)], ['inherits', arr(c.inherits.map(str))]]);
const byName = [...classes].sort((a, b) => idOf.get(a.name) - idOf.get(b.name) || (ser(a) < ser(b) ? -1 : ser(a) > ser(b) ? 1 : 0));
process.stdout.write(obj([
  ['commit', str(commit)],
  ['counts', arr(categories.map(([k, test]) => arr([str(k), String(paths.filter(test).length)])))],
  ['api', obj([
    ['classNames', arr(classNames.map(str))],
    ['classes', arr(byName.map(ser))],
    ['definedClasses', arr(classNames.filter(n => defined.has(n)).map(str))],
  ])],
]) + '\n');
