// Independent extraction of the site structure facts (M6, MILESTONE.md D32), re-implemented
// from the rules stated in tools/extract/lib/{site,sitebuild}.js without sharing code. Differences
// from the extractor's path: files come from git objects, YAML (navigation, front matter, OpenAPI
// servers) is read with the `yaml` package and lines are taken from its source ranges instead of
// scanning the text for `key:` lines.
'use strict';
const P = require('path').posix;
const YAML = require('yaml');

const EN = 'content/en-us';
const NAV = 'content/common/navigation';
const TYPES = ['string', 'boolean', 'number', 'null', 'list<string>', 'list', 'object', 'date'];

const splitLines = text => text.split('\n').map(l => (l.endsWith('\r') ? l.slice(0, -1) : l));
const lineAt = text => {
  const starts = [0];
  for (let k = 0; k < text.length; k++) if (text[k] === '\n') starts.push(k + 1);
  return off => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= off) lo = m; else hi = m - 1; } return lo + 1; };
};

// ------------------------------------------------------------------ fences (as for M5)
function fencedLines(lines) {
  const mark = new Array(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]*(`{3,})(.*)$/.exec(lines[i]);
    if (!m || m[2].includes('`')) continue;
    let j = i + 1;
    for (; j < lines.length; j++) { const c = /^[ \t]*(`{3,})[ \t]*$/.exec(lines[j]); if (c && c[1].length >= m[1].length) break; }
    for (let k = i; k <= Math.min(j, lines.length - 1); k++) mark[k] = true;
    i = j;
  }
  return mark;
}

// ------------------------------------------------------------------ MDX code
// One line of JavaScript: strings collected and emptied, `//` and `/* */` comments dropped.
function scanJs(line, state) {
  const strings = [];
  let code = '', k = 0;
  while (k < line.length) {
    if (state.inComment) {
      const e = line.indexOf('*/', k);
      if (e === -1) break;
      state.inComment = false; k = e + 2;
    } else if (line.startsWith('//', k)) break;
    else if (line.startsWith('/*', k)) { state.inComment = true; k += 2; }
    else if (line[k] === '"' || line[k] === "'" || line[k] === '`') {
      const q = line[k];
      let s = '';
      k++;
      while (k < line.length && line[k] !== q) {
        if (line[k] === '\\' && k + 1 < line.length) { s += line[k + 1]; k += 2; } else { s += line[k]; k++; }
      }
      strings.push(s); code += q + q; k++;
    } else { code += line[k]; k++; }
  }
  return { code, strings };
}
const bracketSum = code => [...code].reduce((d, c) => d + ('([{'.includes(c) ? 1 : ')]}'.includes(c) ? -1 : 0), 0);

// The source lines of a file split into rendered prose and MDX code (markdown with `mdx`).
function splitSource(text, mdx) {
  const lines = splitLines(text);
  const fenced = fencedLines(lines);
  let first = 0;
  if (mdx && lines.length > 0 && lines[0].trim() === '---') {
    const c = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
    if (c > 0) first = c + 1;
  }
  const isCode = new Array(lines.length).fill(false);
  if (mdx) {
    for (let i = first; i < lines.length; i++) {
      if (fenced[i]) continue;
      const st = { inComment: false };
      if (/^(?:import|export)\s/.test(lines[i])) {
        let depth = 0, j = i;
        while (j < lines.length && !(depth <= 0 && lines[j].trim() === '')) { depth += bracketSum(scanJs(lines[j], st).code); isCode[j] = true; j++; }
        i = j;
      } else if (lines[i].startsWith('{') && !lines[i].startsWith('{/*')) {
        let depth = 0, j = i;
        do { depth += bracketSum(scanJs(lines[j], st).code); isCode[j] = true; j++; } while (j < lines.length && depth > 0);
        i = j - 1;
      }
    }
  }
  const js = lines.map(() => null);
  const st = { inComment: false };
  lines.forEach((l, k) => { if (k >= first && isCode[k]) js[k] = scanJs(l, st); });
  const prose = lines.map((l, k) => (k < first || fenced[k] || isCode[k] ? '' : l));
  // Comments: `<!-- … -->` and `{/* … */}`, possibly across lines.
  let closer = null;
  for (let k = first; k < lines.length; k++) {
    if (fenced[k] || isCode[k]) continue;
    let rest = lines[k], kept = '';
    for (;;) {
      if (closer !== null) {
        const e = rest.indexOf(closer);
        if (e === -1) { rest = ''; break; }
        rest = rest.slice(e + closer.length); closer = null; continue;
      }
      const opens = [['<!--', '-->'], ['{/*', '*/}']].map(([o, c]) => [rest.indexOf(o), o, c]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]);
      if (opens.length === 0) { kept += rest; break; }
      const [at, o, c] = opens[0];
      kept += rest.slice(0, at); rest = rest.slice(at + o.length); closer = c;
    }
    prose[k] = kept;
  }
  return { prose, js };
}

const dropCode = l => l.replace(/`[^`]*`/g, '');
const MD_LINK = /(?<!!)\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*<?((?:[^()\s>]|\([^()\s>]*\))*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const MD_IMAGE = /!\[(?:[^[\]]|\[[^\]]*\])*\]\(\s*<?((?:[^()\s>]|\([^()\s>]*\))*)/g;
const nthString = (j, end) => j.strings[(j.code.slice(0, end - 2).match(/(["'`])\1/g) || []).length];

function refsOf({ prose, js }) {
  const links = [], assets = [], imports = [];
  prose.forEach((raw, k) => {
    const l = dropCode(raw), line = k + 1;
    for (const m of l.matchAll(MD_LINK)) links.push({ line, url: m[1], js: false });
    const d = /^\s*\[[^\]]+\]:\s*<?([^\s>]+)/.exec(l);
    if (d) links.push({ line, url: d[1], js: false });
    for (const m of l.matchAll(/\bhref\s*[=:]\s*(["'])(.*?)\1/g)) links.push({ line, url: m[2], js: false });
    for (const m of l.matchAll(MD_IMAGE)) assets.push({ line, url: m[1], js: false });
    for (const m of l.matchAll(/\b(?:src|poster|image|media)\s*[=:]\s*(["'])(.*?)\1/g)) assets.push({ line, url: m[2], js: false });
  });
  // Links whose text spans lines of one paragraph: found in the whole text, placed at the line
  // of their `[`.
  const whole = prose.map(dropCode);
  const starts = [];
  whole.reduce((at, l) => (starts.push(at), at + l.length + 1), 0);
  for (const m of whole.join('\n').matchAll(MD_LINK)) {
    const lineStart = starts.findLastIndex(s => s <= m.index);
    const lineEnd = starts.findLastIndex(s => s <= m.index + m[0].length - 1);
    if (lineEnd === lineStart) continue;
    if (whole.slice(lineStart + 1, lineEnd + 1).some(l => l.trim() === '')) continue;
    links.push({ line: lineStart + 1, url: m[1], js: false });
  }
  js.forEach((j, k) => {
    if (!j) return;
    const line = k + 1;
    for (const m of j.code.matchAll(/\bhref\s*[=:]\s*(["'`])\1/g)) links.push({ line, url: nthString(j, m.index + m[0].length), js: true });
    for (const m of j.code.matchAll(/\b(?:src|poster|image|media)\s*[=:]\s*(["'`])\1/g)) assets.push({ line, url: nthString(j, m.index + m[0].length), js: true });
    for (const s of j.strings) {
      for (const m of s.matchAll(MD_LINK)) links.push({ line, url: m[1], js: true });
      for (const m of s.matchAll(MD_IMAGE)) assets.push({ line, url: m[1], js: true });
    }
    if (/^import\s/.test(j.code) && j.strings.length > 0) imports.push({ line, url: j.strings[j.strings.length - 1], js: true });
  });
  return { links, assets, imports };
}

// ------------------------------------------------------------------ anchors
const ENT = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&#39;': "'" };
function slugOf(heading) {
  let t = heading.replace(/\s+#+\s*$/, '').replace(/`([^`]*)`/g, '$1').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '').trim();
  t = t.replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39);/g, e => ENT[e]).toLowerCase();
  return [...t].filter(c => /[\p{L}\p{M}\p{N} _-]/u.test(c)).join('').split(' ').join('-');
}
function anchorNames({ prose, js }, yamlText) {
  const out = [], count = new Map();
  for (const l of prose) {
    const h = (yamlText ? /^\s+#{1,6}\s+(.*)$/ : /^#{1,6}\s+(.*)$/).exec(l);
    if (h) {
      const s = slugOf(h[1]);
      if (count.has(s)) { count.set(s, count.get(s) + 1); out.push(s + '-' + count.get(s)); } else { count.set(s, 0); out.push(s); }
    }
    for (const m of dropCode(l).matchAll(/\bid\s*=\s*(["'])(.*?)\1/g)) if (m[2]) out.push(m[2]);
  }
  for (const j of js) if (j) for (const m of j.code.matchAll(/\bid\s*=\s*(["'`])\1/g)) { const s = nthString(j, m.index + m[0].length); if (s) out.push(s); }
  return out;
}

// ------------------------------------------------------------------ URLs
function urlParts(url) {
  let u = url.trim();
  const self = /^https?:\/\/create\.roblox\.com\/docs(?:\/[a-z]{2}-[a-z]{2})?(?=[/?#]|$)(.*)$/i.exec(u);
  if (self) u = self[1][0] === '/' ? self[1] : '/' + self[1];
  else if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) return null;
  const hash = u.indexOf('#');
  let p = hash === -1 ? u : u.slice(0, hash);
  const q = p.indexOf('?');
  if (q !== -1) p = p.slice(0, q);
  try { p = decodeURIComponent(p); } catch (e) { /* as written */ }
  return { path: p, frag: hash === -1 ? undefined : u.slice(hash + 1) };
}
const noSlash = p => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p);
function fileCands(p, abs, dir) {
  const base = noSlash(P.normalize(abs ? P.join(EN, p) : P.join(dir, p)));
  const out = [base, base + '.md', base + '/index.md', base + '.yaml'];
  if (base === EN) out.push('route:/');
  else if (base.startsWith(EN + '/')) out.push('route:' + base.slice(EN.length));
  return out;
}

// ------------------------------------------------------------------ build
function site({ paths, readBlobs, types, siteSpec, specs }) {
  const pathSet = new Set(paths);
  const navPaths = paths.filter(p => p.startsWith(NAV + '/') && /\.ya?ml$/.test(p));
  const navText = readBlobs(navPaths);
  const jsonCache = new Map();
  const readJson = p => { if (!jsonCache.has(p)) jsonCache.set(p, JSON.parse(readBlobs([p]).get(p))); return jsonCache.get(p); };

  // Routes declared by navigation entries.
  const routes = new Set();
  const visitMaps = (node, f) => {
    if (YAML.isSeq(node)) node.items.forEach(x => visitMaps(x, f));
    else if (YAML.isMap(node)) { f(node); node.items.forEach(pr => visitMaps(pr.value, f)); }
  };
  const scalar = (map, k) => { const v = map.get(k); return typeof v === 'string' ? v : undefined; };
  for (const p of navPaths) {
    visitMaps(YAML.parseDocument(navText.get(p)).contents, m => {
      const path = scalar(m, 'path'), source = scalar(m, 'source'), type = scalar(m, 'type');
      if (path !== undefined && path.startsWith('/') && source !== undefined && pathSet.has(P.normalize(P.join(EN, source)))) routes.add('route:' + noSlash(P.normalize(path)));
      if ((type === 'cloudfeature' || type === 'clouddomain') && path !== undefined && source !== undefined) {
        const doc = readJson(P.normalize(P.join(EN, source)));
        const prefix = P.normalize(path).replace(/\/$/, '');
        routes.add('route:' + prefix);
        if (type === 'cloudfeature') {
          for (const t of doc.tags || []) { const tp = t['x-roblox-tag-info'] && t['x-roblox-tag-info'].path; if (tp) routes.add(`route:${prefix}/${tp}`); }
        } else {
          const hosts = new Set();
          for (const s of doc.servers || []) hosts.add(s.url);
          for (const item of Object.values(doc.paths || {})) {
            for (const s of item.servers || []) hosts.add(s.url);
            for (const op of Object.values(item)) if (op && typeof op === 'object') for (const s of op.servers || []) hosts.add(s.url);
          }
          for (const h of hosts) routes.add(`route:${prefix}/${new URL(h).hostname.split('.')[0]}`);
        }
      }
    });
  }
  const exists = c => pathSet.has(c) || routes.has(c);
  const trunc = cs => { const k = cs.findIndex(exists); return k === -1 ? cs : cs.slice(0, k + 1); };
  const bases = (file, js) => (js && P.basename(file) === 'index.md' ? [P.dirname(file), P.dirname(P.dirname(file))] : [P.dirname(file)]);
  const linkOf = (file, r, fromRoot) => {
    const u = urlParts(r.url);
    if (!u) return null;
    if (u.path === '') return { line: r.line, cands: [file], frag: u.frag };
    const abs = u.path.startsWith('/') || fromRoot;
    const p = abs && !u.path.startsWith('/') ? '/' + u.path : u.path;
    return { line: r.line, cands: trunc([...new Set(bases(file, r.js).flatMap(d => fileCands(p, abs, d)))]), frag: u.frag };
  };
  const fileOf = (file, r) => {
    const u = urlParts(r.url);
    if (!u) return null;
    const abs = u.path.startsWith('/');
    return { line: r.line, cands: trunc([...new Set(bases(file, r.js).map(d => P.normalize(abs ? P.join(EN, u.path) : P.join(d, u.path))))]), frag: undefined };
  };
  const present = xs => xs.filter(Boolean);

  const recs = [];
  const fmKeys = new Set(siteSpec.frontMatter.map(k => k.key));
  const mdPaths = paths.filter(p => p.startsWith(EN + '/') && p.endsWith('.md'));
  const mdText = readBlobs(mdPaths);
  for (const p of mdPaths) {
    const text = mdText.get(p);
    const src = splitSource(text, true);
    const refs = refsOf(src);
    const links = present(refs.links.map(r => linkOf(p, r)));
    const assets = present(refs.assets.map(r => fileOf(p, r)));
    const fm = [], prev = [], next = [];
    const lines = splitLines(text);
    if (lines.length > 0 && lines[0].trim() === '---') {
      const close = lines.findIndex((l, k) => k > 0 && l.trim() === '---');
      if (close > 0) {
        const body = lines.slice(1, close).join('\n');
        const doc = YAML.parseDocument(body);
        const at = lineAt(body);
        const ln = node => at(node.range[0]) + 1; // body starts on line 2
        if (YAML.isMap(doc.contents)) {
          for (const pr of doc.contents.items) {
            const key = String(pr.key.value), v = pr.value === null ? null : pr.value.toJSON();
            const type = v === null || v === undefined ? 'null' : Array.isArray(v) ? (v.every(x => typeof x === 'string') ? 'list<string>' : 'list')
              : v instanceof Date ? 'date' : typeof v === 'object' ? 'object' : typeof v;
            const len = typeof v === 'string' ? [...v.trim()].length : Array.isArray(v) ? v.length : 0;
            fm.push({ line: ln(pr.key), key, type, len });
            fmKeys.add(key);
            if (key === 'related' && YAML.isSeq(pr.value)) {
              for (const it of pr.value.items) if (typeof it.value === 'string') { const l = linkOf(p, { line: ln(it), url: it.value, js: false }, true); if (l) links.push(l); }
            }
            if (key === 'thumbnail' && typeof v === 'string') { const a = fileOf(p, { line: ln(pr.key), url: v, js: false }); if (a) assets.push(a); }
            if (key === 'cover' && YAML.isMap(pr.value)) {
              const s = pr.value.items.find(x => x.key.value === 'src');
              if (s && s.value && typeof s.value.value === 'string') { const a = fileOf(p, { line: ln(s.key), url: s.value.value, js: false }); if (a) assets.push(a); }
            }
            if ((key === 'prev' || key === 'next') && typeof v === 'string') {
              const l = linkOf(p, { line: ln(pr.key), url: v, js: false });
              if (l) (key === 'prev' ? prev : next).push(l);
            }
          }
        }
      }
    }
    const scopes = [];
    for (const l of src.prose) for (const m of l.matchAll(/<ScopeTable\s+spec=\{(\w+)\}/g)) {
      const imp = src.js.find(j => j && new RegExp(`^import\\s+${m[1]}\\s+from\\s`).test(j.code));
      if (!imp) continue;
      const doc = readJson(P.normalize(P.join(P.dirname(p), imp.strings[imp.strings.length - 1])));
      const names = new Set();
      for (const item of Object.values(doc.paths || {})) for (const op of Object.values(item)) {
        if (op && typeof op === 'object') for (const s of op['x-roblox-scopes'] || []) if (typeof s.name === 'string') names.add(s.name);
      }
      scopes.push(...names);
    }
    recs.push({ file: p, kind: p.startsWith(EN + '/includes/') ? 1 : 0, own: [...anchorNames(src, false), ...scopes],
      links, assets, imports: present(refs.imports.map(r => fileOf(p, r))), fm, prev, next });
  }
  const engText = readBlobs(types.map(t => t.path));
  for (const t of types) {
    const src = splitSource(engText.get(t.path), false);
    const refs = refsOf(src);
    recs.push({ file: t.path, kind: 2, own: [...t.members.map(m => m.short), ...anchorNames(src, true)],
      links: present(refs.links.map(r => linkOf(t.path, r))), assets: present(refs.assets.map(r => fileOf(t.path, r))),
      imports: present(refs.imports.map(r => fileOf(t.path, r))), fm: [], prev: [], next: [] });
  }
  // OpenAPI documents (M7): links and images of their rendered text and URLs; a fragment-only
  // link points into the page its text renders on (none: skipped).
  for (const sp of specs) {
    const links = [], assets = [];
    for (const t of sp.texts) {
      const found = t.url !== undefined ? { links: [{ line: 1, url: t.url, js: false }], assets: [] } : refsOf(splitSource(t.text, false));
      for (const r of found.links) {
        const u = urlParts(r.url);
        if (!u) continue;
        if (u.path === '') { if (t.home !== null) links.push({ line: t.line, cands: [t.home], frag: u.frag }); continue; }
        const l = linkOf(sp.file, { line: t.line, url: r.url, js: false });
        if (l) links.push(l);
      }
      for (const r of found.assets) { const a = fileOf(sp.file, { line: t.line, url: r.url, js: false }); if (a) assets.push(a); }
    }
    recs.push({ file: sp.file, kind: 3, own: [], links, assets, imports: [], fm: [], prev: [], next: [] });
  }
  const byFile = new Map(recs.map(r => [r.file, r]));
  const target = l => l.cands.find(exists);

  // Anchors of a file: its own and those of the files it imports, transitively.
  const closure = new Map();
  const anchorsOf = f => {
    if (closure.has(f)) return closure.get(f);
    const seen = new Set([f]), todo = [f], out = new Set();
    while (todo.length) {
      const g = todo.pop();
      for (const a of byFile.get(g).own) out.add(a);
      for (const l of byFile.get(g).imports) { const t = target(l); if (t && byFile.has(t) && !seen.has(t)) { seen.add(t); todo.push(t); } }
    }
    closure.set(f, out);
    return out;
  };
  const importers = new Map();
  for (const r of recs) for (const l of r.imports) { const t = target(l); if (t) { if (!importers.has(t)) importers.set(t, new Set()); importers.get(t).add(r.file); } }
  const cu = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  for (const r of recs) {
    r.anchors = [...anchorsOf(r.file)].map(a => `${r.file}#${a}`).sort(cu);
    const imp = r.kind === 3 ? undefined : importers.get(r.file);
    let links = r.links;
    if (imp) links = links.flatMap(l => (l.cands.length === 1 && l.cands[0] === r.file && l.frag !== undefined
      ? [...imp].sort(cu).map(q => ({ line: l.line, cands: [q], frag: l.frag })) : [l]));
    r.links = links.map(l => ({ line: l.line, cands: l.cands, anchors: l.frag ? l.cands.map(c => `${c}#${l.frag}`) : [] }));
    for (const k of ['assets', 'imports', 'prev', 'next']) r[k] = r[k].map(l => ({ line: l.line, cands: l.cands, anchors: [] }));
  }

  // Navigation files.
  const navs = [];
  for (const p of navPaths) {
    const text = navText.get(p), at = lineAt(text);
    const doc = YAML.parseDocument(text);
    const rec = { file: p, paths: [], sources: [], refs: [], sections: [] };
    const walk = node => {
      if (YAML.isSeq(node)) {
        const titles = [];
        for (const it of node.items) {
          if (YAML.isMap(it)) {
            const t = it.items.find(pr => pr.key.value === 'title');
            if (t && t.value && typeof t.value.value === 'string') titles.push({ line: at(t.key.range[0]), title: t.value.value });
          }
          walk(it);
        }
        const kept = titles.filter(x => x.title !== '');
        if (kept.length > 0) rec.sections.push(kept);
      } else if (YAML.isMap(node)) {
        for (const pr of node.items) {
          const k = pr.key.value, v = pr.value && pr.value.value;
          if (typeof v === 'string') {
            const line = at(pr.key.range[0]);
            if (k === 'path') {
              const u = urlParts(v);
              if (u) rec.paths.push({ line, cands: trunc(fileCands(u.path.startsWith('/') ? u.path : '/' + u.path, true, '')), anchors: [] });
            } else if (k === 'source') rec.sources.push({ line, cands: [P.normalize(P.join(EN, v))], anchors: [] });
            else if (k === 'navigation' || k === 'include') rec.refs.push({ line, cands: [P.normalize(v.startsWith('/') ? P.join(NAV, v) : P.join(P.dirname(p), v))], anchors: [] });
          }
          walk(pr.value);
        }
      }
    };
    walk(doc.contents);
    navs.push(rec);
  }
  return { routes, recs, navs, fmKeys, exists, target };
}

module.exports = { site, TYPES, splitSource };
