// Independent extraction (D5): computes the same facts as index.js by a different path
// (git's object database via `git ls-tree`, not a filesystem walk) and prints canonical JSON.
// `lake exe roundtrip` must print byte-identical JSON from the generated Lean data.
//
// Usage: node tools/extract/independent.js [repoRoot=.]
'use strict';
const path = require('path');
const { execFileSync } = require('child_process');
const { CATEGORIES } = require('./categories');

const root = path.resolve(process.argv[2] || '.');
const src = path.join(root, 'vendor', 'creator-docs');
const git = (...a) => execFileSync('git', ['-C', src, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });

const commit = git('rev-parse', 'HEAD').trim();
const files = git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'content').split('\n').filter(Boolean);
const counts = CATEGORIES.map(c => [c.key, files.filter(f => c.test(f)).length]);

// Canonical form, mirrored exactly by Roundtrip.lean.
const json = '{"commit":' + JSON.stringify(commit) + ',"counts":[' +
  counts.map(([k, n]) => '[' + JSON.stringify(k) + ',' + n + ']').join(',') + ']}';
process.stdout.write(json + '\n');
