// Research probe: measure machine-checkable invariants across Roblox/creator-docs.
// Usage: node probe.js <repoRoot>
const fs = require('fs'), path = require('path'), yaml = require(process.env.JS_YAML || 'js-yaml');
const root = process.argv[2], C = path.join(root, 'content', 'en-us');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const all = walk(C).map(p => p.replace(/\\/g, '/'));
const rel = p => p.slice(C.replace(/\\/g, '/').length + 1);
const R = {}; const ex = {}; const note = (k, e) => { R[k] = (R[k] || 0) + 1; (ex[k] = ex[k] || []).length < 4 && ex[k].push(e); };
const count = (k, n = 1) => { R[k] = (R[k] || 0) + n; };

// ---------- Engine reference ----------
const E = { class: {}, enum: {}, datatype: {}, global: {}, library: {} };
for (const kind of ['classes', 'enums', 'datatypes', 'globals', 'libraries']) {
  for (const f of all.filter(p => p.includes(`/reference/engine/${kind}/`) && p.endsWith('.yaml'))) {
    let d; try { d = yaml.load(fs.readFileSync(f, 'utf8')); } catch (e) { note('yaml_parse_error', rel(f)); continue; }
    const k = { classes: 'class', enums: 'enum', datatypes: 'datatype', globals: 'global', libraries: 'library' }[kind];
    E[k][d.name] = d; count('ref_' + k);
    if (path.basename(f, '.yaml') !== d.name) note('file_name_ne_name', rel(f));
  }
}
const prim = new Set(['bool', 'boolean', 'number', 'int', 'int64', 'float', 'double', 'string', 'void', 'nil', 'any', 'Variant', 'table', 'Tuple', 'Array', 'Dictionary', 'Function', 'function', 'Objects', 'Instances', 'Content', 'ProtectedString', 'BinaryString', 'SharedTable', 'Map', 'buffer', 'Thread', 'thread', 'userdata', 'Object', 'Integer', 'integer', 'Number', 'String', 'Boolean', 'RBXScriptSignal', 'RBXScriptConnection', 'OptionalCoordinateFrame', 'QDir', 'QFont', 'SecurityCapabilities', 'CoordinateFrame', 'Rect2D', 'Library', 'Callback', 'Tuple<...>']);
const typeKnown = t => {
  if (t == null || t === '') return true;
  const base = String(t).replace(/\?$/, '').replace(/^Enum\./, '').replace(/<.*>$/, '').trim();
  return prim.has(base) || E.class[base] || E.datatype[base] || E.enum[base] || E.library[base] || E.global[base] || /^\{|\(|\|/.test(String(t));
};
const memberKinds = ['properties', 'methods', 'events', 'callbacks', 'functions', 'items', 'constructors', 'constants', 'math_operations'];
let members = 0; const memberIndex = new Set();
for (const [kname, tbl] of Object.entries(E)) for (const [n, d] of Object.entries(tbl)) {
  memberIndex.add(`${kname}:${n}`);
  // inheritance
  if (kname === 'class') for (const p of d.inherits || []) if (!E.class[p]) note('inherits_missing_target', `${n} -> ${p}`);
  // deprecation coherence on type
  const depTag = (d.tags || []).includes('Deprecated'), depMsg = !!(d.deprecation_message || '').trim();
  if (depTag !== depMsg) note('type_deprecated_tag_vs_message', `${n} tag=${depTag} msg=${depMsg}`);
  for (const mk of memberKinds) for (const m of d[mk] || []) {
    members++; memberIndex.add(`${kname}:${m.name}`);
    const mt = (m.tags || []).includes('Deprecated'), mm = !!(m.deprecation_message || '').trim();
    if (mt !== mm) note('member_deprecated_tag_vs_message', `${m.name} tag=${mt} msg=${mm}`);
    if (kname === 'class' && mk !== 'items' && m.name && !m.name.startsWith(n + '.') && !m.name.startsWith(n + ':')) note('member_not_prefixed', m.name);
    const types = [m.type, ...(m.parameters || []).map(p => p.type), ...(m.returns || []).map(r => r.type)];
    for (const t of types) { count('type_refs'); if (!typeKnown(t)) note('type_ref_unresolved', `${m.name}: ${t}`); }
    if (!(m.summary || '').trim()) note('member_empty_summary', m.name);
  }
  // enum items: unique names and values
  if (kname === 'enum') {
    const vals = (d.items || []).map(i => i.value), names = (d.items || []).map(i => i.name);
    if (new Set(vals).size !== vals.length) note('enum_duplicate_value', n);
    if (new Set(names).size !== names.length) note('enum_duplicate_name', n);
  }
}
count('members', members);
// inheritance cycles + descendants consistency
const parentOf = n => (E.class[n].inherits || [])[0];
for (const n of Object.keys(E.class)) { const seen = new Set([n]); let p = parentOf(n); while (p && E.class[p]) { if (seen.has(p)) { note('inheritance_cycle', n); break; } seen.add(p); p = parentOf(p); } }
const childrenOf = {}; for (const n of Object.keys(E.class)) for (const p of E.class[n].inherits || []) (childrenOf[p] = childrenOf[p] || new Set()).add(n);
const descClosure = n => { const out = new Set(), st = [...(childrenOf[n] || [])]; while (st.length) { const c = st.pop(); if (!out.has(c)) { out.add(c); st.push(...(childrenOf[c] || [])); } } return out; };
for (const n of Object.keys(E.class)) {
  const declared = new Set(E.class[n].descendants || []), actual = new Set(childrenOf[n] || []); // descendants = direct children (verified: 641/644 agree)
  for (const x of declared) if (!actual.has(x)) note('descendants_extra', `${n} lists ${x}`);
  for (const x of actual) if (!declared.has(x)) note('descendants_missing', `${n} omits ${x}`);
}
// tag-implication hypotheses (to see which hold)
for (const [n, d] of Object.entries(E.class)) { const t = new Set(d.tags || []); if (t.has('Service') && !t.has('NotCreatable')) note('hyp_service_not_notcreatable', n); }

// ---------- Markdown pages ----------
const md = all.filter(p => p.endsWith('.md'));
const pageSet = new Set(md.map(rel));
const apiRe = /`(Class|Enum|Datatype|Global|Library)\.([A-Za-z0-9_]+)(?:([.:])([A-Za-z0-9_]+))?(?:\(\))?(?:\|[^`]*)?`/g;
const linkRe = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const imgRe = /!\[[^\]]*\]\(([^)\s]+)/g;
let apiRefs = 0, apiBad = 0, depUse = 0;
const isDeprecated = (k, t, m) => { const d = E[k] && E[k][t]; if (!d) return false; if ((d.tags || []).includes('Deprecated')) return true; if (!m) return false; for (const mk of memberKinds) for (const x of d[mk] || []) if (x.name && (x.name.endsWith('.' + m) || x.name.endsWith(':' + m) || x.name === m) && (x.tags || []).includes('Deprecated')) return true; return false; };
const hasMember = (k, t, m) => { const d = E[k] && E[k][t]; if (!d) return false; if (!m) return true; for (const mk of memberKinds) for (const x of d[mk] || []) if (x.name && (x.name === `${t}.${m}` || x.name === `${t}:${m}` || x.name === m)) return true;
  if (k === 'class') { let p = (d.inherits || [])[0]; while (p && E.class[p]) { if (hasMember('class', p, m)) return true; p = (E.class[p].inherits || [])[0]; } } return false; };
const fmKeys = {}; const fmMissing = [];
for (const f of md) {
  const s = fs.readFileSync(f, 'utf8'), r = rel(f);
  const fm = s.match(/^---\n([\s\S]*?)\n---/);
  if (!fm && !r.startsWith('includes/') && !r.startsWith('reference/')) note('page_no_front_matter', r);
  if (fm) { let o = {}; try { o = yaml.load(fm[1]) || {}; } catch (e) { note('front_matter_yaml_error', r); }
    for (const k of Object.keys(o)) fmKeys[k] = (fmKeys[k] || 0) + 1;
    if (!o.title && !r.startsWith('includes/')) note('page_no_title', r); if (!o.description && !r.startsWith('includes/')) note('page_no_description', r); }
  for (const m of s.matchAll(apiRe)) { apiRefs++; const k = m[1].toLowerCase(); const [t, mm] = [m[2], m[4]];
    const kk = k === 'datatype' ? 'datatype' : k;
    if (!hasMember(kk, t, mm)) { apiBad++; note('api_ref_unresolved', `${r}: ${m[0]}`); }
    else if (isDeprecated(kk, t, mm)) { depUse++; note('api_ref_to_deprecated', `${r}: ${m[0]}`); } }
  for (const m of s.matchAll(linkRe)) { const l = m[1].split('#')[0]; if (!l || /^(https?:|mailto:|#)/.test(l) || l.startsWith('/')) { count('links_external_or_abs'); continue; }
    count('links_relative'); const tgt = path.posix.normalize(path.posix.join(path.posix.dirname(r), l));
    const cands = [tgt, tgt + '.md', tgt.replace(/\.md$/, '') + '.md', tgt + '/index.md', tgt.replace(/\.yaml$/, '') + '.yaml'];
    if (!cands.some(c => pageSet.has(c) || fs.existsSync(path.join(C, c)))) note('relative_link_broken', `${r} -> ${m[1]}`); }
  for (const m of s.matchAll(imgRe)) { const l = m[1]; if (/^https?:/.test(l)) continue; count('image_refs'); const tgt = path.posix.normalize(path.posix.join(path.posix.dirname(r), l)); if (!fs.existsSync(path.join(C, tgt))) note('image_missing', `${r} -> ${l}`); }
  // includes
  for (const m of s.matchAll(/<\s*(?:Include|include)[^>]*src=["']([^"']+)["']/g)) { count('include_refs'); const t = m[1].replace(/^\//, ''); const c = [t, t + '.md', 'includes/' + t, 'includes/' + t + '.md']; if (!c.some(x => fs.existsSync(path.join(C, x)))) note('include_missing', `${r} -> ${m[1]}`); }
  // numbers repeated: percentages, Robux amounts, ages
  for (const m of s.matchAll(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\s?(%|Robux|years? old|\+)/g)) count('numeric_facts');
}
count('md_pages', md.length); count('api_refs', apiRefs);

// ---------- Navigation ----------
const navFiles = all.filter(p => /\/navigation\//.test(p) || /navigation\.ya?ml$/.test(p));
count('nav_files', navFiles.length);
const navTargets = new Set();
for (const f of all.filter(p => p.includes('/navigation/') && /\.ya?ml$/.test(p))) {
  let d; try { d = yaml.load(fs.readFileSync(f, 'utf8')); } catch (e) { note('nav_yaml_error', rel(f)); continue; }
  const visit = o => { if (Array.isArray(o)) o.forEach(visit); else if (o && typeof o === 'object') { if (typeof o.path === 'string') { count('nav_entries'); navTargets.add(o.path); const p = o.path.replace(/^\/(docs\/)?/, '').replace(/^(en-us\/)?/, ''); if (/^https?:/.test(o.path)) return; const c = [p + '.md', p + '/index.md', p, p + '.yaml']; if (!c.some(x => fs.existsSync(path.join(C, x)))) note('nav_target_missing', `${rel(f)}: ${o.path}`); } Object.values(o).forEach(visit); } };
  visit(d);
}
const navNorm = new Set([...navTargets].map(p => p.replace(/^\/(docs\/)?/, '').replace(/^(en-us\/)?/, '').replace(/\/$/, '')));
for (const p of md.map(rel)) { if (p.startsWith('includes/') || p.startsWith('reference/') || p.startsWith('assets/')) continue; const k = p.replace(/\.md$/, '').replace(/\/index$/, ''); if (!navNorm.has(k)) note('page_not_in_navigation', p); }

// ---------- Cloud OpenAPI ----------
for (const f of all.filter(p => p.includes('/reference/cloud/') && p.endsWith('.json'))) {
  let d; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { note('openapi_json_error', rel(f)); continue; }
  const refs = []; const v = o => { if (Array.isArray(o)) o.forEach(v); else if (o && typeof o === 'object') { if (typeof o.$ref === 'string') refs.push(o.$ref); Object.values(o).forEach(v); } }; v(d);
  for (const ref of refs) { count('openapi_refs'); if (!ref.startsWith('#/')) continue; let cur = d; for (const seg of ref.slice(2).split('/')) { cur = cur && cur[seg.replace(/~1/g, '/').replace(/~0/g, '~')]; } if (cur === undefined) note('openapi_ref_unresolved', `${rel(f)}: ${ref}`); }
  if (d.paths) count('openapi_operations', Object.values(d.paths).reduce((a, p) => a + Object.keys(p).filter(k => /^(get|put|post|patch|delete)$/.test(k)).length, 0));
}

console.log(JSON.stringify({ counts: R, examples: ex, frontMatterKeys: fmKeys }, null, 1));
