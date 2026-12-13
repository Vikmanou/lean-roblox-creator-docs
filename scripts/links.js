// Link check for the repository's own Markdown (MILESTONE.md M12 step 7). Every relative link in a
// tracked .md file (outside vendor/ and verify/notes/, which quote other trees) must name a file or
// folder that exists; a `#fragment` on a Markdown file must be one of its headings (GitHub's slug
// rule) or an explicit `<a id>`; a `#L<n>` or `#L<n>-L<m>` on another file must be a valid range
// within its length.
//
// Usage: node scripts/links.js [repoRoot=.]   (exit 1 on any broken link)
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(process.argv[2] || '.');
// Every file git would publish (tracked, or new and not ignored), with the exact case of its
// path: GitHub paths are case-sensitive even where the local file system is not.
const published = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter(f => f && fs.existsSync(path.join(root, f)));
const exists = new Set(published);
for (const f of published) { const s = f.split('/'); for (let i = 1; i < s.length; i++) exists.add(s.slice(0, i).join('/')); }
// The submodule's own files are not listed; its path is.
const files = published.filter(f => f.endsWith('.md') && !/^(vendor|verify\/notes)\//.test(f));

// Text outside fenced code blocks and code spans, line by line (lengths kept).
function prose(text) {
  let fence = null;
  return text.split(/\r?\n/).map(l => {
    const m = /^\s*(`{3,}|~{3,})/.exec(l);
    if (m) { if (!fence) fence = m[1][0]; else if (m[1][0] === fence) fence = null; return ''; }
    if (fence) return '';
    return l.replace(/(`+)[\s\S]*?\1/g, s => ' '.repeat(s.length));
  });
}

const anchorCache = new Map();
function anchors(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const text = fs.readFileSync(file, 'utf8');
  const set = new Set();
  const seen = new Map();
  let fence = null;
  for (const l of text.split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    for (const m of l.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) set.add(m[1]);
    const h = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(l);
    if (!h) continue;
    const slug = h[1]
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')   // links → their text
      .replace(/<[^>]+>/g, '')                     // tags
      .replace(/`/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\- _]/gu, '')
      .replace(/ /g, '-');
    const k = seen.get(slug) || 0;
    set.add(k ? `${slug}-${k}` : slug);
    seen.set(slug, k + 1);
  }
  anchorCache.set(file, set);
  return set;
}

const lineCount = new Map();
const bad = [];
let count = 0;
for (const f of files) {
  const abs = path.join(root, f);
  prose(fs.readFileSync(abs, 'utf8')).forEach((l, i) => {
    for (const m of l.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const href = m[1];
      if (/^(https?:|mailto:)/.test(href)) continue;
      count++;
      const [p, frag] = href.split('#');
      const where = `${f}:${i + 1}: ${href}`;
      let decoded;
      try { decoded = decodeURIComponent(p); } catch { bad.push(`${where} (malformed escape)`); continue; }
      const target = p ? path.resolve(path.dirname(abs), decoded) : abs;
      const relTarget = path.relative(root, target).split(path.sep).join('/');
      if (relTarget.startsWith('..') || !(relTarget === '' || exists.has(relTarget) || /^vendor\//.test(relTarget) && fs.existsSync(target))) {
        bad.push(`${where} (no such file, or wrong letter case)`); continue;
      }
      if (frag === undefined || fs.statSync(target).isDirectory()) continue;
      if (target.endsWith('.md')) {
        if (!anchors(target).has(frag)) bad.push(`${where} (no anchor #${frag})`);
      } else if (/^L\d+(?:-L\d+)?$/.test(frag)) {
        const lm = /^L(\d+)(?:-L(\d+))?$/.exec(frag);
        const start = Number(lm[1]);
        const end = lm[2] !== undefined ? Number(lm[2]) : start;
        if (!lineCount.has(target)) lineCount.set(target, fs.readFileSync(target, 'utf8').split(/\r?\n/).length);
        const max = lineCount.get(target);
        if (start < 1 || end < start || end > max) {
          bad.push(`${where} (invalid line range; file has ${max} lines)`);
        }
      }
    }
  });
}
if (bad.length) {
  console.error(`links: ${bad.length} broken of ${count} relative links:`);
  for (const b of bad.slice(0, 50)) console.error('  ' + b);
  process.exit(1);
}
console.log(`links: ${count} relative links in ${files.length} Markdown files, all resolve`);
