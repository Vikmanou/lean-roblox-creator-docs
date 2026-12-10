// Independent verifier for the `site` family (S1–S9), MILESTONE.md M10 / D23.
// Written from MILESTONE.md (D32, D33, §5 M6/M7), report/SCHEMA.md and spec/site.json only.
// Usage (from the repository root): node verify/site.js  → verify/out/site.json
'use strict';
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { scan, slugs } = require('./site-md');
const { parseJSON, get } = require('./site-json');

const REPO = path.resolve(process.argv[2] || '.');
const VROOT = path.join(REPO, 'vendor', 'creator-docs');
const P = path.posix;
const EN = 'content/en-us';
const NAVDIR = 'content/common/navigation';
const ENGINE_DIRS = ['classes', 'datatypes', 'enums', 'globals', 'libraries'];
const spec = JSON.parse(fs.readFileSync(path.join(REPO, 'spec', 'site.json'), 'utf8'));

// ---------- inventory ----------
const files = new Set();
(function walk(rel) {
  for (const e of fs.readdirSync(path.join(VROOT, rel), { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(r); else files.add(r);
  }
})('');
const read = rel => fs.readFileSync(path.join(VROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const sorted = [...files].sort();
const pages = sorted.filter(f => f.startsWith(EN + '/') && f.endsWith('.md'));
const isInclude = f => f.startsWith(EN + '/includes/');
const engineFiles = sorted.filter(f => ENGINE_DIRS.some(d => f.startsWith(`${EN}/reference/engine/${d}/`)) && f.endsWith('.yaml'));
const navFiles = sorted.filter(f => f.startsWith(NAVDIR + '/') && f.endsWith('.yaml'));
const jsonFiles = sorted.filter(f => f.startsWith('content/') && f.endsWith('.json'));

const faults = [];
const fault = (code, kind, subject, target = '') => faults.push({ code, kind, subject, target });

// ---------- OpenAPI documents ----------
const docs = new Map(); // rel -> {root (positioned), data}
for (const f of jsonFiles) {
  const text = read(f);
  let data; try { data = JSON.parse(text); } catch { continue; }
  if (data && typeof data === 'object' && !Array.isArray(data) && 'openapi' in data) docs.set(f, { root: parseJSON(text), data });
}
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

// ---------- navigation ----------
const routes = new Map();   // site path (no trailing slash) -> {source, cloud}
const navEntries = [];      // {file, line, key, value}
const normRoute = r => (r.length > 1 ? r.replace(/\/+$/, '') : r) || '/';
function lineOf(lc, node) { return lc.linePos(node.range[0]).line; }
for (const nf of navFiles) {
  const lc = new YAML.LineCounter();
  const doc = YAML.parseDocument(read(nf), { lineCounter: lc });
  const visit = node => {
    if (YAML.isSeq(node)) {
      // S9: sibling titles unique (conjecture)
      const seen = new Set();
      for (const it of node.items) {
        if (YAML.isMap(it)) {
          const tn = it.get('title', true);
          if (tn && YAML.isScalar(tn) && typeof tn.value === 'string' && tn.value !== '') {
            if (seen.has(tn.value)) fault('S9', 'navTitleDuplicate', `${nf}:${lineOf(lc, tn)}`, tn.value);
            seen.add(tn.value);
          }
        }
        visit(it);
      }
    } else if (YAML.isMap(node)) {
      const ent = {};
      for (const pair of node.items) {
        const k = pair.key && pair.key.value;
        if (YAML.isScalar(pair.value) && typeof pair.value.value === 'string') ent[k] = { v: pair.value.value, line: lineOf(lc, pair.value) };
      }
      if (ent.path) navEntries.push({ file: nf, key: 'path', ...ent.path, entry: ent });
      if (ent.source) navEntries.push({ file: nf, key: 'source', ...ent.source, entry: ent });
      for (const k of ['navigation', 'include']) if (ent[k]) navEntries.push({ file: nf, key: k, ...ent[k], entry: ent });
      for (const pair of node.items) if (!YAML.isScalar(pair.value)) visit(pair.value);
    }
  };
  visit(doc.contents);
}
const sourcePath = v => P.normalize(EN + '/' + v.replace(/^\/+/, ''));
for (const e of navEntries) {
  if (e.key !== 'path' || !e.entry.source) continue;
  const src = sourcePath(e.entry.source.v);
  if (!files.has(src)) continue;
  const base = normRoute(e.v);
  routes.set(base, { source: src });
  const type = e.entry.type && e.entry.type.v;
  const d = docs.get(src);
  if (d && type === 'cloudfeature') {
    for (const t of d.data.tags || []) {
      const tp = t['x-roblox-tag-info'] && t['x-roblox-tag-info'].path;
      if (tp) routes.set(normRoute(base + '/' + tp), { source: src, cloud: 'feature', tag: t.name });
    }
  }
  if (d && type === 'clouddomain') {
    const hosts = new Set();
    const top = (d.data.servers || []).map(s => s.url);
    for (const pi of Object.values(d.data.paths || {})) {
      const piS = pi.servers ? pi.servers.map(s => s.url) : top;
      for (const m of METHODS) if (pi[m]) for (const u of (pi[m].servers ? pi[m].servers.map(s => s.url) : piS)) hosts.add(u);
    }
    for (const u of hosts) {
      const h = /^https?:\/\/([^/.]+)/.exec(u);
      if (h) routes.set(normRoute(base + '/' + h[1]), { source: src, cloud: 'domain' });
    }
  }
}

// ---------- resolution ----------
const SELF = /^https?:\/\/create\.roblox\.com\/docs(?=\/|$|[#?])(\/[a-z]{2}-[a-z]{2}(?=\/|$|[#?]))?(.*)$/i;
function splitUrl(url) {
  let frag = null, p = url;
  const h = p.indexOf('#');
  if (h >= 0) { frag = p.slice(h + 1); p = p.slice(0, h); }
  const q = p.indexOf('?');
  if (q >= 0) p = p.slice(0, q);
  return { p, frag };
}
// Returns null (not checked) or {p, frag, fragOnly, abs}
function classify(url) {
  if (!url) return null;
  if (url.startsWith('#')) return { p: '', frag: url.slice(1), fragOnly: true };
  const self = SELF.exec(url);
  if (self) { const s = splitUrl(self[2] || '/'); return { p: s.p || '/', frag: s.frag, abs: true }; }
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) return null;
  const s = splitUrl(url);
  if (!s.p) return s.frag !== null ? { p: '', frag: s.frag, fragOnly: true } : null;
  return { p: s.p, frag: s.frag, abs: s.p.startsWith('/') };
}
function joinPath(fromFile, p, rootRel) {
  if (p.startsWith('/') || rootRel) return P.normalize(EN + '/' + p.replace(/^\/+/, ''));
  return P.normalize(P.join(P.dirname(fromFile), p));
}
function candidates(b) {
  const b2 = b.length > 1 ? b.replace(/\/+$/, '') : b;
  const c = [b2, b2 + '.md', b2 + '/index.md', b2 + '.yaml'];
  return c;
}
function routeOf(b) {
  const b2 = b.replace(/\/+$/, '');
  if (b2 === EN) return '/';
  if (b2.startsWith(EN + '/')) return b2.slice(EN.length);
  return null;
}
// resolve a page link path: {target, ok, route}
function resolveLink(b) {
  for (const c of candidates(b)) if (files.has(c)) return { target: c, ok: true };
  const r = routeOf(b);
  if (r !== null && routes.has(normRoute(r))) return { target: 'route:' + normRoute(r), ok: true, route: routes.get(normRoute(r)) };
  return { target: candidates(b)[0], ok: false };
}

// ---------- sources ----------
// Each source yields scan results with a kind: 'page' | 'engine' | 'doc'
const pageInfo = new Map(); // rel -> {fm, scan, imports:[rel], anchors:Set}
function splitFrontMatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') return { fm: null, body: lines.map((t, i) => ({ text: t, line: i + 1 })) };
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (/^---\s*$/.test(lines[i])) { end = i; break; }
  if (end < 0) return { fm: null, body: lines.map((t, i) => ({ text: t, line: i + 1 })) };
  return { fm: lines.slice(1, end).join('\n'), fmStart: 2, body: lines.slice(end + 1).map((t, i) => ({ text: t, line: end + 2 + i })) };
}
for (const f of pages) {
  const { fm, fmStart, body } = splitFrontMatter(read(f));
  let fmDoc = null, lc = null;
  if (fm !== null) { lc = new YAML.LineCounter(); fmDoc = YAML.parseDocument(fm, { lineCounter: lc }); }
  const fmLine = node => lc.linePos(node.range[0]).line + fmStart - 1;
  pageInfo.set(f, { fmDoc, fmLine, scan: scan(body, { mdx: true }) });
}

// engine reference: every string scalar, scanned from its source lines
const engineInfo = new Map();
function scalarLines(text, lc, node) {
  const [a, b] = node.range;
  const src = text.slice(a, b);
  const startLine = lc.linePos(a).line;
  let lines = src.split('\n');
  let first = startLine;
  if (node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED') { lines = lines.slice(1); first = startLine + 1; }
  const nonEmpty = lines.filter(l => l.trim() !== '');
  const indent = node.type.startsWith('BLOCK') ? Math.min(...nonEmpty.map(l => /^ */.exec(l)[0].length)) : 0;
  return lines.map((l, i) => ({ text: node.type.startsWith('BLOCK') ? l.slice(indent) : (i === 0 ? l.replace(/^["']/, '') : l.trimStart()), line: first + i }));
}
for (const f of engineFiles) {
  const text = read(f);
  const lc = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter: lc });
  const all = { links: [], assets: [], imports: [], headings: [], ids: [] };
  const members = new Set();
  const visit = (node, key) => {
    if (YAML.isMap(node)) { for (const p of node.items) visit(p.value, p.key && p.key.value); }
    else if (YAML.isSeq(node)) { for (const it of node.items) visit(it, key); }
    else if (YAML.isScalar(node) && typeof node.value === 'string') {
      if (key === 'name') return;
      const r = scan(scalarLines(text, lc, node), { mdx: false });
      for (const k of Object.keys(all)) all[k].push(...r[k]);
    }
  };
  visit(doc.contents, null);
  const data = doc.toJS();
  for (const sect of ['properties', 'methods', 'events', 'callbacks', 'functions', 'constructors', 'constants', 'math_operations', 'items']) {
    for (const m of (data && data[sect]) || []) if (m && typeof m.name === 'string') members.add(m.name.split(/[.:]/).pop());
  }
  // member names split at the last . or :
  const mem2 = new Set();
  for (const sect of ['properties', 'methods', 'events', 'callbacks', 'functions', 'constructors', 'constants', 'math_operations', 'items']) {
    for (const m of (data && data[sect]) || []) if (m && typeof m.name === 'string') { const n = m.name; const i = Math.max(n.lastIndexOf('.'), n.lastIndexOf(':')); mem2.add(i >= 0 ? n.slice(i + 1) : n); }
  }
  engineInfo.set(f, { scan: all, members: mem2 });
}

// OpenAPI documents: description/summary text and URL fields
const docInfo = new Map();
for (const [f, d] of docs) {
  const items = []; // {scan, renderOn}
  const tagFeature = new Map();
  const featureRoute = new Map();
  for (const [r, info] of routes) if (info.cloud === 'feature' && info.source === f) featureRoute.set(info.tag, 'route:' + r);
  const rendered = [...routes.values()].some(r => r.source === f);
  const visit = (node, key, ctx) => {
    if (node.t === 'obj') {
      let c = ctx;
      for (const [k, v] of node.entries) {
        if (k === 'example' || k === 'examples' || k === 'default' || k === 'enum') continue;
        visit(v, k, c);
      }
    } else if (node.t === 'arr') { for (const it of node.items) visit(it, key, ctx); }
    else if (node.t === 'str') {
      if (key === 'description' || key === 'summary') {
        items.push({ scan: scan(node.v.split('\n').map(t => ({ text: t, line: node.line })), { mdx: false }), on: ctx });
      } else if ((key === 'url' && ctx.externalDocs) || key === 'documentationUrl') {
        items.push({ scan: { links: [{ url: node.v.trim(), line: node.line }], assets: [], imports: [], headings: [], ids: [] }, on: ctx });
      }
    }
  };
  // walk with render context
  const root = d.root;
  const walk = (node, key, on, inExt) => {
    if (node.t === 'obj') {
      for (const [k, v] of node.entries) {
        if (k === 'example' || k === 'examples' || k === 'default' || k === 'enum') continue;
        walk(v, k, on, k === 'externalDocs');
      }
    } else if (node.t === 'arr') { for (const it of node.items) walk(it, key, on, inExt); }
    else if (node.t === 'str') {
      if (key === 'description' || key === 'summary') items.push({ scan: scan(node.v.split('\n').map(t => ({ text: t, line: node.line })), { mdx: false }), on });
      else if ((key === 'url' && inExt) || key === 'documentationUrl') items.push({ scan: { links: [{ url: node.v.trim(), line: node.line }], assets: [], imports: [], headings: [], ids: [] }, on });
    }
  };
  for (const [k, v] of root.entries) {
    if (k === 'tags' && v.t === 'arr') {
      for (const t of v.items) { const nm = get(t, 'name'); walk(t, null, rendered ? (featureRoute.get(nm && nm.v) || f) : null, false); }
    } else if (k === 'paths' && v.t === 'obj') {
      for (const [, pi] of v.entries) {
        if (pi.t !== 'obj') continue;
        for (const [m, op] of pi.entries) {
          let on = rendered ? f : null;
          if (METHODS.includes(m)) {
            const tags = get(op, 'tags');
            const t0 = tags && tags.t === 'arr' && tags.items[0] && tags.items[0].v;
            if (rendered && t0 && featureRoute.get(t0)) on = featureRoute.get(t0);
          }
          walk(op, m, on, m === 'externalDocs');
        }
      }
    } else walk(v, k, rendered ? f : null, k === 'externalDocs');
  }
  void visit;
  docInfo.set(f, { items });
}

// ---------- imports (S4) and anchors ----------
const importsOf = new Map(); // page -> [{line, target, ok, md}]
for (const [f, info] of pageInfo) {
  const list = [];
  for (const im of info.scan.imports) {
    const t = P.normalize(P.join(P.dirname(f), im.spec));
    list.push({ line: im.line, target: t, ok: files.has(t) });
  }
  importsOf.set(f, list);
}
// S4 importMissing
for (const [f, list] of importsOf) for (const im of list) if (!im.ok) fault('S4', 'importMissing', `${f}:${im.line}`, im.target);
// S4 importCycle: edges on a cycle
{
  const g = new Map();
  for (const [f, list] of importsOf) g.set(f, list.filter(i => i.ok && importsOf.has(i.target)).map(i => i.target));
  const scc = sccOf(g);
  for (const [f, list] of importsOf) for (const im of list) if (im.ok && importsOf.has(im.target) && (im.target === f || (scc.has(f) && scc.get(f) === scc.get(im.target)))) fault('S4', 'importCycle', `${f}:${im.line}`, im.target);
}
function sccOf(g) {
  let idx = 0; const index = new Map(), low = new Map(), on = new Set(), st = [], comp = new Map(); let c = 0;
  const strong = v => {
    index.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v);
    for (const w of g.get(v) || []) {
      if (!index.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      const members = [];
      let w; do { w = st.pop(); on.delete(w); members.push(w); } while (w !== v);
      if (members.length > 1) for (const m of members) comp.set(m, c);
      c++;
    }
  };
  for (const v of g.keys()) if (!index.has(v)) strong(v);
  return comp; // only nodes in non-trivial SCCs
}

const anchorCache = new Map();
function pageAnchors(f, stack = new Set()) {
  if (anchorCache.has(f)) return anchorCache.get(f);
  const info = pageInfo.get(f);
  const s = new Set();
  if (!info) return s;
  stack.add(f);
  for (const x of slugs(info.scan.headings)) s.add(x);
  for (const x of info.scan.ids) s.add(x.id);
  for (const im of importsOf.get(f)) {
    if (!im.ok || stack.has(im.target)) continue;
    if (pageInfo.has(im.target)) for (const x of pageAnchors(im.target, stack)) s.add(x);
    else if (docs.has(im.target) && /<ScopeTable\b/.test(read(f))) for (const x of docScopes(im.target)) s.add(x);
  }
  stack.delete(f);
  anchorCache.set(f, s);
  return s;
}
function docScopes(f) {
  const d = docs.get(f).data;
  const s = new Set();
  const walk = (v, k) => {
    if (Array.isArray(v)) { if (k === 'x-roblox-scopes') for (const x of v) if (x && typeof x.name === 'string') s.add(x.name); v.forEach(x => walk(x, k)); }
    else if (v && typeof v === 'object') {
      if (k === 'security') for (const req of [].concat(v)) for (const sc of Object.values(req || {})) if (Array.isArray(sc)) sc.forEach(x => s.add(x));
      if (k === 'scopes' && !Array.isArray(v)) for (const x of Object.keys(v)) s.add(x);
      for (const [kk, vv] of Object.entries(v)) walk(vv, kk);
    }
  };
  walk(d, null);
  return s;
}
function engineAnchors(f) {
  const e = engineInfo.get(f);
  const s = new Set(e.members);
  for (const x of slugs(e.scan.headings)) s.add(x);
  for (const x of e.scan.ids) s.add(x.id);
  return s;
}
// anchors of a resolved target; null = not checked here (O7 or not a page)
function anchorsOf(target, route) {
  if (route) {
    if (route.cloud) return null;
    return anchorsOf(route.source, null);
  }
  if (pageInfo.has(target)) return pageAnchors(target);
  if (engineInfo.has(target)) return engineAnchors(target);
  return null;
}

// importers (direct) of each include, for fragment-only links
const importers = new Map();
for (const [f, list] of importsOf) for (const im of list) if (im.ok) { if (!importers.has(im.target)) importers.set(im.target, []); importers.get(im.target).push(f); }

// ---------- S1/S2/S3 ----------
function checkLinkList(src, links, assets, opts) {
  for (const l of links) {
    const c = classify(l.url);
    if (!c) continue;
    const subject = `${src}:${l.line}`;
    if (c.fragOnly) {
      if (opts.fragOn === null) continue;
      const ons = opts.fragOn(src);
      for (const on of ons) {
        const a = on.startsWith('route:') ? anchorsOf(on, routes.get(on.slice(6))) : anchorsOf(on, null);
        if (a && !a.has(c.frag)) fault('S2', 'anchorUnresolved', subject, `${on}#${c.frag}`);
      }
      continue;
    }
    const tryBases = [joinPath(src, c.p, c.abs || opts.rootRel)];
    if (l.code && opts.indexRoute && !c.abs) tryBases.push(P.normalize(P.join(P.dirname(P.dirname(src)), c.p)));
    let r = null;
    for (const b of tryBases) { const x = resolveLink(b); if (x.ok) { r = x; break; } if (!r) r = x; }
    if (!r.ok) { fault('S1', 'linkUnresolved', subject, r.target); continue; }
    if (c.frag) {
      const a = anchorsOf(r.target, r.route);
      if (a && !a.has(c.frag)) fault('S2', 'anchorUnresolved', subject, `${r.target}#${c.frag}`);
    }
  }
  for (const l of assets) {
    const c = classify(l.url);
    if (!c || c.fragOnly) continue;
    const subject = `${src}:${l.line}`;
    const tryBases = [joinPath(src, c.p, c.abs || opts.rootRel)];
    if (l.code && opts.indexRoute && !c.abs) tryBases.push(P.normalize(P.join(P.dirname(P.dirname(src)), c.p)));
    if (!tryBases.some(b => files.has(b))) fault('S3', 'assetMissing', subject, tryBases[0]);
  }
}

for (const [f, info] of pageInfo) {
  const links = [...info.scan.links];
  const assets = [...info.scan.assets];
  // front matter: related (root-relative links), thumbnail / cover.src (assets)
  const fm = info.fmDoc && info.fmDoc.contents;
  const extraLinks = [];
  if (YAML.isMap(fm)) {
    const rel = fm.get('related', true);
    if (YAML.isSeq(rel)) for (const it of rel.items) if (YAML.isScalar(it) && typeof it.value === 'string') extraLinks.push({ url: it.value.trim(), line: info.fmLine(it) });
    const th = fm.get('thumbnail', true);
    if (YAML.isScalar(th) && th.value !== null && th.value !== undefined && String(th.value) !== '') assets.push({ url: String(th.value).trim(), line: info.fmLine(th) });
    const cv = fm.get('cover', true);
    if (YAML.isMap(cv)) { const s = cv.get('src', true); if (YAML.isScalar(s) && s.value) assets.push({ url: String(s.value).trim(), line: info.fmLine(s) }); }
  }
  const include = isInclude(f);
  const fragOn = src => include ? (importers.get(src) || []) : [src];
  checkLinkList(f, links, assets, { fragOn, indexRoute: P.basename(f) === 'index.md' });
  checkLinkList(f, extraLinks, [], { fragOn, rootRel: true });
}
for (const [f, info] of engineInfo) checkLinkList(f, info.scan.links, info.scan.assets, { fragOn: src => [src] });
for (const [f, info] of docInfo) {
  for (const it of info.items) {
    checkLinkList(f, it.scan.links, it.scan.assets, { fragOn: it.on === null ? null : () => [it.on] });
  }
}

// ---------- S5 navigation ----------
const navReached = new Set();
for (const e of navEntries) {
  const subject = `${e.file}:${e.line}`;
  if (e.key === 'path') {
    const c = classify(e.v);
    if (!c || c.fragOnly) continue;
    const r = resolveLink(joinPath(e.file, c.p, true));
    if (!r.ok) fault('S5', 'navPathMissing', subject, r.target);
    else navReached.add(r.route ? r.route.source : r.target);
  } else if (e.key === 'source') {
    const s = sourcePath(e.v);
    if (!files.has(s)) fault('S5', 'navSourceMissing', subject, s);
    else navReached.add(s);
  } else {
    const t = e.v.startsWith('/') ? P.normalize(NAVDIR + e.v) : P.normalize(P.join(P.dirname(e.file), e.v));
    if (!files.has(t)) fault('S5', 'navFileMissing', subject, t);
  }
}

// ---------- S6 orphan pages ----------
for (const f of [...pages.filter(p => !isInclude(p)), ...engineFiles]) if (!navReached.has(f)) fault('S6', 'orphanPage', f, '');

// ---------- S7 prev/next ----------
const seq = new Map(); // page -> {prev:{line,target,ok}, next:{...}}
for (const [f, info] of pageInfo) {
  const fm = info.fmDoc && info.fmDoc.contents;
  if (!YAML.isMap(fm)) continue;
  const o = {};
  for (const k of ['prev', 'next']) {
    const n = fm.get(k, true);
    if (!YAML.isScalar(n) || typeof n.value !== 'string' || n.value.trim() === '') continue;
    const c = classify(n.value.trim());
    if (!c || c.fragOnly) continue;
    const r = resolveLink(joinPath(f, c.p, c.abs));
    const target = r.ok && r.route ? r.route.source : r.target;
    o[k] = { line: info.fmLine(n), target, ok: r.ok };
    if (!r.ok) fault('S7', 'prevNextMissing', `${f}:${o[k].line}`, r.target);
  }
  seq.set(f, o);
}
for (const [f, o] of seq) {
  for (const [k, back] of [['next', 'prev'], ['prev', 'next']]) {
    const e = o[k];
    if (!e || !e.ok) continue;
    const other = seq.get(e.target);
    const b = other && other[back];
    if (!b || !b.ok || b.target !== f) fault('S7', 'prevNextNotMutual', `${f}:${e.line}`, e.target);
  }
}
{
  const g = new Map();
  const edges = [];
  for (const [f, o] of seq) {
    if (o.next && o.next.ok) edges.push({ from: f, to: o.next.target, at: `${f}:${o.next.line}`, target: o.next.target });
    if (o.prev && o.prev.ok) edges.push({ from: o.prev.target, to: f, at: `${f}:${o.prev.line}`, target: o.prev.target });
  }
  for (const e of edges) { if (!g.has(e.from)) g.set(e.from, []); g.get(e.from).push(e.to); if (!g.has(e.to)) g.set(e.to, []); }
  const scc = sccOf(g);
  for (const e of edges) if (e.from === e.to || (scc.has(e.from) && scc.get(e.from) === scc.get(e.to))) fault('S7', 'sequenceCycle', e.at, e.target);
}

// ---------- S8 front matter ----------
const fmSpec = new Map(spec.frontMatter.map(k => [k.key, k.types]));
function typeOf(node) {
  if (YAML.isMap(node)) return 'object';
  if (YAML.isSeq(node)) return node.items.every(i => YAML.isScalar(i) && typeof i.value === 'string') ? 'list<string>' : 'list';
  const v = node.value;
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return 'number';
  if (v instanceof Date) return 'date';
  return 'string';
}
for (const [f, info] of pageInfo) {
  if (isInclude(f)) continue;
  const fm = info.fmDoc && info.fmDoc.contents;
  const has = k => {
    if (!YAML.isMap(fm)) return false;
    const n = fm.get(k, true);
    return YAML.isScalar(n) && typeof n.value === 'string' && n.value.trim() !== '';
  };
  if (!has('title')) fault('S8', 'titleMissing', f, '');
  if (!has('description')) fault('S8', 'descriptionMissing', f, '');
  if (!YAML.isMap(fm)) continue;
  for (const pair of fm.items) {
    const k = pair.key && pair.key.value;
    const line = info.fmLine(pair.key);
    if (!fmSpec.has(k)) { fault('S8', 'fmKeyUnknown', `${f}:${line}`, String(k)); continue; }
    const t = pair.value === null ? 'null' : typeOf(pair.value);
    if (t === 'null') continue;
    const ok = fmSpec.get(k).includes(t) || (t === 'list<string>' && fmSpec.get(k).includes('list'));
    if (!ok) fault('S8', 'fmTypeInvalid', `${f}:${line}`, String(k));
  }
}

// ---------- output ----------
const KINDS = ['linkUnresolved', 'anchorUnresolved', 'assetMissing', 'importMissing', 'importCycle', 'navPathMissing', 'navSourceMissing', 'navFileMissing', 'orphanPage', 'prevNextMissing', 'prevNextNotMutual', 'sequenceCycle', 'titleMissing', 'descriptionMissing', 'fmKeyUnknown', 'fmTypeInvalid', 'navTitleDuplicate'];
faults.sort((a, b) => (a.code + a.kind + a.subject + a.target).localeCompare(b.code + b.kind + b.subject + b.target));
fs.mkdirSync(path.join(REPO, 'verify', 'out'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'verify', 'out', 'site.json'), JSON.stringify({ checked: KINDS, faults }, null, 1) + '\n');
const counts = {};
for (const x of faults) counts[x.kind] = (counts[x.kind] || 0) + 1;
console.log(`site: ${pages.length} pages, ${engineFiles.length} engine files, ${docs.size} OpenAPI documents, ${navFiles.length} navigation files, ${routes.size} routes`);
console.log(counts);
