// Stage 1 for the site structure (S1–S9): source files -> records of names (paths, anchors,
// keys, titles) with lines. Interning and emission happen in index.js / lib/emit/.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const S = require('./site');

const P = path.posix;

// Routes that navigation entries declare: an entry with `path:` and a `source:` file that exists
// serves that file at the route; an entry of `type` cloudfeature/clouddomain generates, from its
// `source` OpenAPI document, `<path>/<tag x-roblox-tag-info.path>` and `<path>/<first label of a
// server host>`, plus the prefix itself.
const routeOf = p => { const r = P.normalize(p); return 'route:' + (r.length > 1 && r.endsWith('/') ? r.slice(0, -1) : r); };
function generatedRoutes(src, files, navDocs, specDocs) {
  const routes = new Set();
  const fileSet = new Set(files);
  const readSpec = p => specDocs.get(p) ?? JSON.parse(fs.readFileSync(path.join(src, p), 'utf8'));
  for (const f of files.filter(f => f.startsWith(S.NAV + '/') && /\.ya?ml$/.test(f))) {
    const walk = v => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        if (typeof v.path === 'string' && v.path.startsWith('/') && typeof v.source === 'string' &&
          fileSet.has(P.normalize(P.join(S.EN, v.source)))) routes.add(routeOf(v.path));
        if ((v.type === 'cloudfeature' || v.type === 'clouddomain') && typeof v.path === 'string' && typeof v.source === 'string') {
          const spec = readSpec(P.normalize(P.join(S.EN, v.source)));
          const prefix = P.normalize(v.path).replace(/\/$/, '');
          routes.add('route:' + prefix);
          if (v.type === 'cloudfeature') {
            for (const t of spec.tags || []) if (t['x-roblox-tag-info'] && t['x-roblox-tag-info'].path) routes.add(`route:${prefix}/${t['x-roblox-tag-info'].path}`);
          } else {
            const hosts = new Set((spec.servers || []).map(s => s.url));
            for (const o of Object.values(spec.paths || {})) {
              for (const s of o.servers || []) hosts.add(s.url);
              for (const x of Object.values(o)) if (x && typeof x === 'object') for (const s of x.servers || []) hosts.add(s.url);
            }
            for (const h of hosts) routes.add(`route:${prefix}/${new URL(h).hostname.split('.')[0]}`);
          }
        }
        Object.values(v).forEach(walk);
      }
    };
    const cached = navDocs.get(f);
    walk(cached ? cached.doc : yaml.load(fs.readFileSync(path.join(src, f), 'utf8')));
  }
  return routes;
}

// Scope names of an OpenAPI document (`x-roblox-scopes[].name` of its operations).
function scopeNames(spec) {
  const out = new Set();
  for (const o of Object.values(spec.paths || {})) for (const x of Object.values(o)) {
    if (x && typeof x === 'object') for (const s of x['x-roblox-scopes'] || []) if (typeof s.name === 'string') out.add(s.name);
  }
  return [...out];
}

// -> { routes: Set, recs: [...], navs: [...], fmKeys: [...] } with names (strings). `cloud`: buildCloud().
function buildSite(src, files, types, spec, cloud) {
  const fileSet = new Set(files);
  const navDocs = cloud.navDocs || new Map();
  const specDocs = cloud.specDocs || new Map();
  const routes = generatedRoutes(src, files, navDocs, specDocs);
  const exists = c => fileSet.has(c) || routes.has(c);
  const read = f => fs.readFileSync(path.join(src, f), 'utf8');
  const readSpec = f => specDocs.get(f) ?? JSON.parse(read(f));
  const fmKeys = new Set(spec.frontMatter.map(k => k.key));

  // Directories a relative URL is resolved against: the file's directory; for a URL written in
  // MDX code (component data) of an `index.md` page, then also the directory of the page's route
  // (the page is served at its directory's route, whose directory is the parent).
  const dirs = (file, js) => {
    const d = P.dirname(file);
    return js && P.basename(file) === 'index.md' ? [d, P.dirname(d)] : [d];
  };
  // A link written in `file` -> null (external) or { line, cands, frag }.
  const route = (file, r, rootRelative = false) => {
    const u = S.parseUrl(r.url);
    if (u === null) return null;
    if (u.path === '') return { line: r.line, cands: [file], frag: u.frag };
    const abs = u.abs || rootRelative;
    const p = abs && !u.abs ? '/' + u.path : u.path;
    const cands = [...new Set(dirs(file, r.js).flatMap(d => S.candidates(p, abs, d)))];
    return { line: r.line, cands: S.upToFirst(cands, exists), frag: u.frag };
  };
  // An asset or import: the file itself (per directory, as for links).
  const exact = (file, r) => {
    const u = S.parseUrl(r.url);
    if (u === null) return null;
    const cands = [...new Set(dirs(file, r.js).map(d => P.normalize(u.abs ? P.join(S.EN, u.path) : P.join(d, u.path))))];
    return { line: r.line, cands: S.upToFirst(cands, exists), frag: undefined };
  };
  const some = xs => xs.filter(x => x !== null);

  const md = files.filter(f => f.startsWith(S.EN + '/') && f.endsWith('.md'));
  const eng = files.filter(f => f.startsWith(S.EN + '/reference/engine/') && f.endsWith('.yaml'));
  const typeOfPath = new Map(types.map(t => [t.path, t]));

  const recs = [];
  for (const f of md) {
    const text = read(f);
    const lines = S.proseLines(text, true);
    const prose = lines.prose;
    const refs = S.references(lines);
    const fm = S.frontMatter(text);
    const links = some(refs.links.map(r => route(f, r)));
    const assets = some(refs.assets.map(r => exact(f, r)));
    const seq = { prev: [], next: [] };
    const entries = [];
    if (fm) {
      for (const e of fm.entries) entries.push(e);
      const v = fm.value;
      if (Array.isArray(v.related)) {
        const rl = fm.nested('related', /^\s*-\s/);
        v.related.forEach((x, i) => { if (typeof x === 'string') { const l = route(f, { line: rl[i], url: x, js: false }, true); if (l) links.push(l); } });
      }
      if (typeof v.thumbnail === 'string') { const a = exact(f, { line: fm.line('thumbnail'), url: v.thumbnail, js: false }); if (a) assets.push(a); }
      if (v.cover && typeof v.cover === 'object' && typeof v.cover.src === 'string') {
        const a = exact(f, { line: fm.nested('cover', /^\s+src\s*:/)[0], url: v.cover.src, js: false }); if (a) assets.push(a);
      }
      for (const k of ['prev', 'next']) if (typeof v[k] === 'string') { const l = route(f, { line: fm.line(k), url: v[k], js: false }); if (l) seq[k].push(l); }
    }
    // `<ScopeTable spec={X}/>` renders the scopes of the imported OpenAPI document X (anchors).
    const extra = [];
    for (const l of prose) for (const m of l.matchAll(/<ScopeTable\s+spec=\{(\w+)\}/g)) {
      const im = lines.js.find(x => x !== null && new RegExp(`^import\\s+${m[1]}\\s+from\\s`).test(x.code));
      if (im) extra.push(...scopeNames(readSpec(P.normalize(P.join(P.dirname(f), im.strings[im.strings.length - 1])))));
    }
    recs.push({
      file: f, kind: f.startsWith(S.EN + '/includes/') ? 1 : 0, own: [...S.anchorsOf(lines, false), ...extra],
      links, assets, imports: some(refs.imports.map(r => exact(f, r))), fm: entries, prev: seq.prev, next: seq.next,
    });
  }
  for (const f of eng) {
    const lines = S.proseLines(read(f), false);
    const refs = S.references(lines);
    const t = typeOfPath.get(f);
    if (!t) throw new Error(`site: no engine type for ${f}`);
    recs.push({
      file: f, kind: 2, own: [...t.members.map(m => m.short), ...S.anchorsOf(lines, true)],
      links: some(refs.links.map(r => route(f, r))), assets: some(refs.assets.map(r => exact(f, r))),
      imports: some(refs.imports.map(r => exact(f, r))), fm: [], prev: [], next: [],
    });
  }
  // OpenAPI documents (M7, D33): the links and images of their rendered text (`description`,
  // `summary`) and their URLs (`externalDocs.url`, `documentationUrl`). A fragment-only link
  // points into the page the text renders on (`home`; none: not checked); other relative URLs
  // resolve against the file, as everywhere.
  for (const [f, texts] of cloud.texts) {
    const links = [], assets = [];
    for (const t of texts) {
      const refs = t.url !== undefined ? { links: [{ line: 1, url: t.url, js: false }], assets: [] } : S.references(S.proseLines(t.text, false));
      for (const r of refs.links) {
        const u = S.parseUrl(r.url);
        if (u === null) continue;
        if (u.path === '') { if (t.home !== null) links.push({ line: t.line, cands: [t.home], frag: u.frag }); }
        else { const l = route(f, { line: t.line, url: r.url, js: false }); if (l) links.push(l); }
      }
      for (const r of refs.assets) { const a = exact(f, { line: t.line, url: r.url, js: false }); if (a) assets.push(a); }
    }
    recs.push({ file: f, kind: 3, own: [], links, assets, imports: [], fm: [], prev: [], next: [] });
  }
  const recOf = new Map(recs.map(r => [r.file, r]));
  const resolved = l => l.cands.find(exists);

  // Imports: importers of each file, ranks (longest import chain below), anchors (own and those
  // of imported files, transitively).
  const importers = new Map();
  for (const r of recs) for (const l of r.imports) { const t = resolved(l); if (t) importers.set(t, [...(importers.get(t) || []), r.file]); }
  const height = (edges, key) => {
    const memo = new Map(), busy = new Set();
    const h = f => {
      if (memo.has(f)) return memo.get(f);
      if (busy.has(f)) return 0;
      busy.add(f);
      let m = 0;
      for (const g of edges(f)) if (recOf.has(g)) m = Math.max(m, h(g) + 1);
      busy.delete(f); memo.set(f, m);
      return m;
    };
    for (const r of recs) r[key] = h(r.file);
  };
  height(f => recOf.get(f).imports.map(resolved).filter(Boolean), 'rank');
  // Reading order: an edge A -> B for `A.next = B` and for `B.prev = A`. seqRank is the length of
  // the longest chain of strongly connected components ending at the page's component, so the
  // pages of one cycle share a rank: S7 then lists exactly the edges that lie on a cycle, not one
  // arbitrary edge set that breaks them (M10).
  const before = new Map();
  for (const r of recs) {
    for (const l of r.next) { const t = resolved(l); if (t) before.set(t, [...(before.get(t) || []), r.file]); }
    for (const l of r.prev) { const t = resolved(l); if (t) before.set(r.file, [...(before.get(r.file) || []), t]); }
  }
  const preds = f => (before.get(f) || []).filter(g => recOf.has(g));
  // Tarjan's algorithm, iterative; components are numbered in completion order.
  const comp = new Map(), index = new Map(), low = new Map(), onStack = new Set(), stack = [];
  let next = 0, ncomp = 0;
  for (const r of recs) {
    if (index.has(r.file)) continue;
    const work = [[r.file, 0]];
    index.set(r.file, next); low.set(r.file, next); next++; stack.push(r.file); onStack.add(r.file);
    while (work.length) {
      const top = work[work.length - 1];
      const [v, i] = top;
      const ps = preds(v);
      if (i < ps.length) {
        top[1]++;
        const w = ps[i];
        if (!index.has(w)) {
          index.set(w, next); low.set(w, next); next++; stack.push(w); onStack.add(w);
          work.push([w, 0]);
        } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
        continue;
      }
      work.pop();
      if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
      if (low.get(v) === index.get(v)) {
        let w;
        do { w = stack.pop(); onStack.delete(w); comp.set(w, ncomp); } while (w !== v);
        ncomp++;
      }
    }
  }
  const members = new Map();
  for (const r of recs) members.set(comp.get(r.file), [...(members.get(comp.get(r.file)) || []), r.file]);
  const compRank = new Map();
  const rankOf = c => {
    if (compRank.has(c)) return compRank.get(c);
    let m = 0;
    for (const f of members.get(c)) for (const g of preds(f)) if (comp.get(g) !== c) m = Math.max(m, rankOf(comp.get(g)) + 1);
    compRank.set(c, m);
    return m;
  };
  for (const r of recs) r.seqRank = rankOf(comp.get(r.file));
  const anchorsMemo = new Map();
  const anchorsOf = (f, busy = new Set()) => {
    if (anchorsMemo.has(f)) return anchorsMemo.get(f);
    const r = recOf.get(f);
    const out = new Set(r.own);
    busy.add(f);
    for (const l of r.imports) {
      const t = resolved(l);
      if (t && recOf.has(t) && !busy.has(t)) for (const a of anchorsOf(t, busy)) out.add(a);
    }
    busy.delete(f);
    const list = [...out].sort();
    anchorsMemo.set(f, list);
    return list;
  };
  for (const r of recs) r.anchors = anchorsOf(r.file).map(a => `${r.file}#${a}`);
  // A fragment-only link in an imported file renders on each importing page: one link per page.
  // (An OpenAPI document imported as data renders nothing there: its links stay its own.)
  for (const r of recs) {
    const imp = importers.get(r.file);
    if (!imp || r.kind === 3) continue;
    r.links = r.links.flatMap(l => (l.cands.length === 1 && l.cands[0] === r.file && l.frag !== undefined)
      ? [...new Set(imp)].sort().map(p => ({ line: l.line, cands: [p], frag: l.frag })) : [l]);
  }
  const withAnchors = l => ({ line: l.line, cands: l.cands, anchors: l.frag ? l.cands.map(c => `${c}#${l.frag}`) : [] });
  for (const r of recs) {
    r.links = r.links.map(withAnchors);
    for (const k of ['assets', 'imports', 'prev', 'next']) r[k] = r[k].map(l => ({ line: l.line, cands: l.cands, anchors: [] }));
    for (const e of r.fm) if (!fmKeys.has(e.key)) fmKeys.add(e.key);
  }

  // Navigation files.
  const navs = [];
  for (const f of files.filter(f => f.startsWith(S.NAV + '/') && /\.ya?ml$/.test(f))) {
    const cached = navDocs.get(f);
    const nav = cached ? S.navigation(cached.text, cached.doc) : S.navigation(read(f));
    const out = { file: f, paths: [], sources: [], refs: [], sections: nav.sections };
    for (const e of nav.entries) {
      if (e.key === 'path') {
        const u = S.parseUrl(e.value);
        if (u === null) continue;
        const p = u.path.startsWith('/') ? u.path : '/' + u.path;
        out.paths.push({ line: e.line, cands: S.upToFirst(S.candidates(p, true, ''), exists), anchors: [] });
      } else if (e.key === 'source') {
        out.sources.push({ line: e.line, cands: [P.normalize(P.join(S.EN, e.value))], anchors: [] });
      } else {
        const t = e.value.startsWith('/') ? P.join(S.NAV, e.value) : P.join(P.dirname(f), e.value);
        out.refs.push({ line: e.line, cands: [P.normalize(t)], anchors: [] });
      }
    }
    navs.push(out);
  }
  return { routes, recs, navs, fmKeys: [...fmKeys] };
}

module.exports = { buildSite };
