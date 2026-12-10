// Independent verifier, family `cloud` (O0–O7). Written from MILESTONE.md (D32, D33, D36, §5 M7),
// report/SCHEMA.md and spec/cloud.json only. Own JSON parser with lines: verify/cloud-json.js.
// Usage (repo root): node verify/cloud.js   -> writes verify/out/cloud.json
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const J = require('./cloud-json.js');

const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor', 'creator-docs');
const SPEC = JSON.parse(fs.readFileSync(path.join(ROOT, 'spec', 'cloud.json'), 'utf8'));
const VERSIONS = new Set(SPEC.versions.values);
const CODES = new Set(SPEC.responseCodes.values);
const SUCCESS = new Set(SPEC.successCodes.values);
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

const files = cp.execSync('git ls-files content', { cwd: VENDOR, maxBuffer: 1 << 28 }).toString().split('\n').filter(Boolean);
const fileSet = new Set(files);
const read = f => fs.readFileSync(path.join(VENDOR, f), 'utf8');

const faults = [];
const fault = (code, kind, subject, target) => faults.push({ code, kind, subject, target: target ?? '' });

const esc = s => String(s).replace(/~/g, '~0').replace(/\//g, '~1');
const ptr = segs => '#' + segs.map(s => '/' + esc(s)).join('');

// ---------------------------------------------------------------- documents (O0, D33)
const docs = [];
for (const f of files) {
  if (!f.endsWith('.json')) continue;
  const root = J.parse(read(f));
  if (root.t === 'object' && J.get(root, 'openapi') !== undefined) docs.push({ file: f, root });
}

const G = J.get;
const entries = n => (n && n.t === 'object' ? n.entries : []);
const str = n => (n && n.t === 'string' ? n.v : undefined);

for (const d of docs) {
  const loc = l => `${d.file}:${l}`;
  d.loc = loc;
  const v = G(d.root, 'openapi');
  if (!(v.t === 'string' && VERSIONS.has(v.v))) fault('O0', 'specVersionUnsupported', loc(v.line), v.t === 'string' ? v.v : J.plain(v) + '');

  const comps = G(d.root, 'components');
  d.comp = {};
  for (const e of entries(comps)) { d.comp[e.key] = new Map(entries(e.value).map(x => [x.key, x.value])); }

  // collected facts
  d.refs = []; d.ops = []; d.examples = []; d.secReqs = []; d.texts = []; d.tags = [];
  d.schemaRefSeen = new Set();

  const resolveRef = (ref) => {
    const m = /^#\/components\/([^/]+)\/([^/]+)$/.exec(ref);
    if (!m) return null;
    const name = m[2].replace(/~1/g, '/').replace(/~0/g, '~');
    const tbl = d.comp[m[1]];
    if (!tbl || !tbl.has(name)) return null;
    return { type: m[1], node: tbl.get(name) };
  };
  d.resolveRef = resolveRef;
  const refOf = n => (n && n.t === 'object' ? str(G(n, '$ref')) : undefined);
  const noteRef = (n, expect) => {
    const r = refOf(n);
    if (r === undefined) return false;
    const refNode = G(n, '$ref');
    d.refs.push({ line: refNode.line, objLine: n.line, ref: r, expect });
    return true;
  };
  const deref = (n, type) => { const r = refOf(n); if (r === undefined) return n; const t = resolveRef(r); return t && t.type === type ? t.node : null; };

  // rendering context for fragment-only links in text: 'doc' | {tag} | {op}
  const text = (n, ctx, segs) => { if (n && n.t === 'string') d.texts.push({ s: n.v, line: n.line, ctx, segs }); };

  // generic walk of non-structural subtrees (extensions etc.): collect description/summary/url texts
  function walkExt(n, ctx, segs) {
    if (!n) return;
    if (n.t === 'object' && noteRef(n, null)) return; // $ref in an extension: no expected kind, resolution only
    if (n.t === 'object') for (const e of n.entries) {
      if ((e.key === 'description' || e.key === 'summary') && e.value.t === 'string') text(e.value, ctx, segs.concat(e.key));
      else if ((e.key === 'documentationUrl' || e.key === 'url') && e.value.t === 'string' && e.key === 'documentationUrl') d.texts.push({ url: e.value.v, line: e.value.line, ctx, segs });
      else walkExt(e.value, ctx, segs.concat(e.key));
    }
    else if (n.t === 'array') n.items.forEach((x, i) => walkExt(x, ctx, segs.concat(i)));
  }
  function extKeys(n, ctx, segs, handled) {
    for (const e of entries(n)) if (!handled.has(e.key)) {
      if ((e.key === 'description' || e.key === 'summary') && e.value.t === 'string') text(e.value, ctx, segs.concat(e.key));
      else if (e.key === 'externalDocs') externalDocs(e.value, ctx, segs.concat(e.key));
      else if (e.key.startsWith('x-')) walkExt(e.value, ctx, segs.concat(e.key));
    }
  }
  function externalDocs(n, ctx, segs) {
    const u = G(n, 'url');
    if (u && u.t === 'string') d.texts.push({ url: u.v, line: u.line, ctx, segs: segs.concat('url') });
    const ds = G(n, 'description'); if (ds) text(ds, ctx, segs.concat('description'));
  }

  // ---- schema walk
  function schema(n, segs, ctx) {
    if (!n || n.t !== 'object') return;
    if (noteRef(n, 'schemas')) {
      // OAS 3.0: siblings of $ref are ignored, but they are still rendered text
      for (const e of n.entries) {
        if ((e.key === 'description' || e.key === 'summary') && e.value.t === 'string') text(e.value, ctx, segs.concat(e.key));
        // every example/default is checked; next to a $ref it is checked against the referenced schema
        if (e.key === 'example' || e.key === 'default') d.examples.push({ value: e.value, schema: n, segs: segs.concat(e.key), line: e.value.line });
      }
      return;
    }
    for (const e of n.entries) {
      const s = segs.concat(e.key);
      switch (e.key) {
        case 'properties': for (const p of entries(e.value)) schema(p.value, s.concat(p.key), ctx); break;
        case 'items': case 'not': schema(e.value, s, ctx); break;
        case 'additionalProperties': if (e.value.t === 'object') schema(e.value, s, ctx); break;
        case 'allOf': case 'anyOf': case 'oneOf': if (e.value.t === 'array') e.value.items.forEach((x, i) => schema(x, s.concat(i), ctx)); break;
        case 'example': case 'default': d.examples.push({ value: e.value, schema: n, segs: s, line: e.value.line }); break;
        case 'description': case 'title': if (e.key === 'description') text(e.value, ctx, s); break;
        case 'externalDocs': externalDocs(e.value, ctx, s); break;
        default: if (e.key.startsWith('x-')) walkExt(e.value, ctx, s);
      }
    }
  }
  function examplesMap(n, sch, segs, ctx) {
    for (const e of entries(n)) {
      const ex = e.value;
      if (noteRef(ex, 'examples')) continue;
      const val = G(ex, 'value');
      if (val && sch) d.examples.push({ value: val, schema: sch, segs: segs.concat(e.key, 'value'), line: val.line });
      extKeys(ex, ctx, segs.concat(e.key), new Set(['value']));
    }
  }
  function media(n, segs, ctx) {
    const sch = G(n, 'schema');
    if (sch) schema(sch, segs.concat('schema'), ctx);
    const ex = G(n, 'example');
    if (ex && sch) d.examples.push({ value: ex, schema: sch, segs: segs.concat('example'), line: ex.line });
    const exs = G(n, 'examples'); if (exs) examplesMap(exs, sch, segs.concat('examples'), ctx);
    for (const e of entries(G(n, 'encoding'))) for (const h of entries(G(e.value, 'headers'))) header(h.value, segs.concat('encoding', e.key, 'headers', h.key), ctx);
    extKeys(n, ctx, segs, new Set(['schema', 'example', 'examples', 'encoding']));
  }
  function content(n, segs, ctx) { for (const e of entries(n)) media(e.value, segs.concat(e.key), ctx); }
  function paramLike(n, segs, ctx) {
    const sch = G(n, 'schema');
    if (sch) schema(sch, segs.concat('schema'), ctx);
    const ex = G(n, 'example');
    if (ex && sch) d.examples.push({ value: ex, schema: sch, segs: segs.concat('example'), line: ex.line });
    const exs = G(n, 'examples'); if (exs) examplesMap(exs, sch, segs.concat('examples'), ctx);
    const c = G(n, 'content'); if (c) content(c, segs.concat('content'), ctx);
    extKeys(n, ctx, segs, new Set(['schema', 'example', 'examples', 'content']));
  }
  function parameter(n, segs, ctx) { if (noteRef(n, 'parameters')) return; paramLike(n, segs, ctx); }
  function header(n, segs, ctx) { if (noteRef(n, 'headers')) return; paramLike(n, segs, ctx); }
  function requestBody(n, segs, ctx) {
    if (noteRef(n, 'requestBodies')) return;
    const c = G(n, 'content'); if (c) content(c, segs.concat('content'), ctx);
    extKeys(n, ctx, segs, new Set(['content']));
  }
  function response(n, segs, ctx) {
    if (noteRef(n, 'responses')) return;
    for (const h of entries(G(n, 'headers'))) header(h.value, segs.concat('headers', h.key), ctx);
    const c = G(n, 'content'); if (c) content(c, segs.concat('content'), ctx);
    extKeys(n, ctx, segs, new Set(['headers', 'content', 'links']));
  }
  function security(arr, segs) {
    if (!arr || arr.t !== 'array') return;
    arr.items.forEach((req, i) => { for (const e of entries(req)) d.secReqs.push({ scheme: e.key, value: e.value, segs: segs.concat(i, e.key) }); });
  }

  // ---- root
  text(G(G(d.root, 'info'), 'description'), 'doc', ['info', 'description']);
  text(G(G(d.root, 'info'), 'summary'), 'doc', ['info', 'summary']);
  if (G(d.root, 'externalDocs')) externalDocs(G(d.root, 'externalDocs'), 'doc', ['externalDocs']);
  security(G(d.root, 'security'), ['security']);
  for (const e of entries(d.root)) if (e.key.startsWith('x-')) walkExt(e.value, 'doc', [e.key]);
  for (const t of (G(d.root, 'tags') || { items: [] }).items) {
    const name = str(G(t, 'name'));
    const info = G(t, 'x-roblox-tag-info');
    d.tags.push({ name, node: t, path: str(G(info, 'path')), ordering: G(info, 'ordering') });
    const ctx = { tag: name };
    text(G(t, 'description'), ctx, ['tags']);
    if (G(t, 'externalDocs')) externalDocs(G(t, 'externalDocs'), ctx, ['tags']);
    if (info) walkExt(info, ctx, ['tags']);
  }
  for (const pe of entries(G(d.root, 'paths'))) {
    const p = pe.key, pi = pe.value, ps = ['paths', p];
    const piParams = G(pi, 'parameters');
    const docCtx = 'doc';
    text(G(pi, 'summary'), docCtx, ps.concat('summary'));
    text(G(pi, 'description'), docCtx, ps.concat('description'));
    if (piParams) piParams.items.forEach((x, i) => parameter(x, ps.concat('parameters', i), docCtx));
    for (const e of entries(pi)) if (e.key.startsWith('x-')) walkExt(e.value, docCtx, ps.concat(e.key));
    for (const me of entries(pi)) {
      if (!METHODS.includes(me.key)) continue;
      const o = me.value, os = ps.concat(me.key);
      const tags = (G(o, 'tags') || { items: [] }).items.map(str);
      const op = { doc: d, method: me.key, path: p, node: o, line: o.line, opId: str(G(o, 'operationId')), tags, pathItem: pi };
      const ext = str(G(G(o, 'externalDocs'), 'url'));
      op.anchor = ext && ext.includes('#') ? ext.slice(ext.indexOf('#') + 1) : op.opId;
      const servers = G(o, 'servers') || G(pi, 'servers') || G(d.root, 'servers');
      op.servers = servers ? servers.items.map(s => str(G(s, 'url'))).filter(Boolean) : [];
      d.ops.push(op);
      const ctx = { op };
      for (const e of entries(o)) {
        const s = os.concat(e.key);
        switch (e.key) {
          case 'parameters': e.value.items.forEach((x, i) => parameter(x, s.concat(i), ctx)); break;
          case 'requestBody': requestBody(e.value, s, ctx); break;
          case 'responses': for (const r of entries(e.value)) response(r.value, s.concat(r.key), ctx); break;
          case 'security': security(e.value, s); break;
          case 'summary': case 'description': text(e.value, ctx, s); break;
          case 'externalDocs': externalDocs(e.value, ctx, s); break;
          case 'callbacks': break;
          default: if (e.key.startsWith('x-')) walkExt(e.value, ctx, s);
        }
      }
    }
  }
  const cs = ['components'];
  for (const [k, v] of d.comp.schemas || []) schema(v, cs.concat('schemas', k), 'doc');
  for (const [k, v] of d.comp.parameters || []) parameter(v, cs.concat('parameters', k), 'doc');
  for (const [k, v] of d.comp.responses || []) response(v, cs.concat('responses', k), 'doc');
  for (const [k, v] of d.comp.requestBodies || []) requestBody(v, cs.concat('requestBodies', k), 'doc');
  for (const [k, v] of d.comp.headers || []) header(v, cs.concat('headers', k), 'doc');
  for (const [k, v] of d.comp.securitySchemes || []) extKeys(v, 'doc', cs.concat('securitySchemes', k), new Set());
  d.deref = deref;
}

// ---------------------------------------------------------------- O1 refs
for (const d of docs) for (const r of d.refs) {
  const t = d.resolveRef(r.ref);
  const key = `${d.file}${r.ref.startsWith('#') ? r.ref : '#' + r.ref}`;
  if (!t) fault('O1', 'specRefUnresolved', d.loc(r.line), key);
  else if (r.expect !== null && t.type !== r.expect) fault('O1', 'specRefKindMismatch', d.loc(r.line), key);
}

// ---------------------------------------------------------------- O2
const allOps = docs.flatMap(d => d.ops);
for (const d of docs) {
  const byId = new Map();
  for (const op of d.ops) if (op.opId !== undefined) { if (!byId.has(op.opId)) byId.set(op.opId, []); byId.get(op.opId).push(op); }
  for (const [id, ops] of byId) if (ops.length > 1) for (const op of ops.slice(1)) fault('O2', 'operationIdDuplicate', d.loc(op.line), id);
  // tag ordering = anchors of the tag's operations
  for (const t of d.tags) {
    if (!t.ordering || t.ordering.t !== 'array') continue;
    const listed = t.ordering.items.map(str);
    const actual = d.ops.filter(o => o.tags.includes(t.name)).map(o => o.anchor);
    const A = new Set(actual), L = new Set(listed);
    for (const x of L) if (!A.has(x)) fault('O2', 'tagOrderingMismatch', d.loc(t.node.line), x);
    for (const x of A) if (!L.has(x)) fault('O2', 'tagOrderingMismatch', d.loc(t.node.line), x);
  }
}
{
  const erase = p => p.replace(/\{[^}]*\}/g, '{}');
  const byId = new Map();
  for (const op of allOps) if (op.opId !== undefined) { if (!byId.has(op.opId)) byId.set(op.opId, []); byId.get(op.opId).push(op); }
  let shared = 0;
  for (const [id, ops] of byId) {
    const docsOf = new Set(ops.map(o => o.doc));
    if (docsOf.size < 2) continue;
    shared++;
    for (const op of ops) {
      const bad = ops.some(o => o.doc !== op.doc && !(o.method === op.method && (erase(o.path).endsWith(erase(op.path)) || erase(op.path).endsWith(erase(o.path)))));
      if (bad) fault('O2', 'operationIdConflict', op.doc.loc(op.line), id);
    }
  }
  process.stderr.write(`shared operation ids: ${shared}\n`);
}

// ---------------------------------------------------------------- O3 path parameters
for (const d of docs) {
  const unusedSeen = new Set();
  for (const op of d.ops) {
    const tmpl = [...op.path.matchAll(/\{([^}]+)\}/g)].map(m => m[1]);
    const declared = new Map(); // name -> node location
    const collect = (arr, level) => {
      for (const p of (arr ? arr.items : [])) {
        const pp = d.deref(p, 'parameters');
        if (!pp) continue;
        if (str(G(pp, 'in')) !== 'path') continue;
        const name = str(G(pp, 'name'));
        if (level === 'item' && declared.has(name)) continue;
        declared.set(name, p.line);
      }
    };
    collect(G(op.node, 'parameters'), 'op');
    collect(G(op.pathItem, 'parameters'), 'item');
    for (const t of tmpl) if (!declared.has(t)) fault('O3', 'pathParamUndeclared', d.loc(op.line), t);
    for (const [name, line] of declared) if (!tmpl.includes(name)) {
      const k = `${line}\u0000${name}`;
      if (unusedSeen.has(k)) continue; unusedSeen.add(k);
      fault('O3', 'pathParamUnused', d.loc(line), name);
    }
  }
}

// ---------------------------------------------------------------- O4 security
for (const d of docs) for (const r of d.secReqs) {
  const sch = (d.comp.securitySchemes || new Map()).get(r.scheme);
  const scopes = r.value.t === 'array' ? r.value.items.map(str) : [];
  if (!sch) { fault('O4', 'securitySchemeUndefined', d.loc(r.value.line), r.scheme); continue; }
  const type = str(G(sch, 'type'));
  if (type !== 'oauth2') { for (const s of scopes) fault('O4', 'securityScopeInvalid', d.loc(r.value.line), s); continue; }
  const declared = new Set();
  for (const f of entries(G(sch, 'flows'))) for (const s of entries(G(f.value, 'scopes'))) declared.add(s.key);
  for (const s of scopes) if (!declared.has(s)) fault('O4', 'securityScopeUndeclared', d.loc(r.value.line), s);
}

// ---------------------------------------------------------------- O5 responses
for (const d of docs) for (const op of d.ops) {
  const rs = G(op.node, 'responses');
  let ok = false;
  for (const e of entries(rs)) {
    if (!CODES.has(e.key)) fault('O5', 'responseCodeInvalid', d.loc(e.value.line), e.key);
    if (SUCCESS.has(e.key)) ok = true;
  }
  if (!ok) fault('O5', 'successResponseMissing', d.loc(op.line), `${op.method.toUpperCase()} ${op.path}`);
}

// ---------------------------------------------------------------- O6 examples conform
const cmpDec = (a, b) => { // compare exact decimals
  const e = Math.min(a.e, b.e);
  const x = a.m * 10n ** BigInt(a.e - e), y = b.m * 10n ** BigInt(b.e - e);
  return x < y ? -1 : x > y ? 1 : 0;
};
const eqJson = (a, b) => {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case 'number': return cmpDec(a.num, b.num) === 0;
    case 'array': return a.items.length === b.items.length && a.items.every((x, i) => eqJson(x, b.items[i]));
    case 'object': return a.entries.length === b.entries.length && a.entries.every(e => { const o = G(b, e.key); return o && eqJson(e.value, o); });
    default: return a.v === b.v;
  }
};
const KNOWN = new Set(['type', 'nullable', 'enum', 'properties', 'required', 'additionalProperties', 'items', 'minimum', 'maximum', 'allOf', 'anyOf', 'oneOf', '$ref',
  'pattern', 'format', 'description', 'title', 'example', 'default', 'readOnly', 'writeOnly', 'deprecated', 'externalDocs', 'xml', 'discriminator']);
const unknownKw = new Map();
function conforms(d, v, s, depth = 0) {
  if (!s || s.t !== 'object' || depth > 200) return true;
  const r = str(G(s, '$ref'));
  if (r !== undefined) { const t = d.resolveRef(r); return t ? conforms(d, v, t.node, depth + 1) : true; }
  for (const e of s.entries) if (!KNOWN.has(e.key) && !e.key.startsWith('x-')) unknownKw.set(e.key, (unknownKw.get(e.key) || 0) + 1);
  const type = str(G(s, 'type'));
  const nullable = G(s, 'nullable'); const isNullable = nullable && nullable.v === true;
  if (v.t === 'null') {
    if (type !== undefined && !isNullable) return false;
  } else if (type !== undefined) {
    const ok = type === 'string' ? v.t === 'string' : type === 'boolean' ? v.t === 'bool' : type === 'array' ? v.t === 'array'
      : type === 'object' ? v.t === 'object' : type === 'number' ? v.t === 'number' : type === 'integer' ? v.t === 'number' && v.num.e >= 0 : false;
    if (!ok) return false;
  }
  const en = G(s, 'enum');
  if (en && en.t === 'array' && !(v.t === 'null' && isNullable) && !en.items.some(x => eqJson(x, v))) return false;
  if (v.t === 'object') {
    const props = G(s, 'properties');
    const req = G(s, 'required');
    if (req && req.t === 'array') for (const q of req.items) if (!G(v, q.v)) return false;
    const ap = G(s, 'additionalProperties');
    for (const e of v.entries) {
      const ps = G(props, e.key);
      if (ps) { if (!conforms(d, e.value, ps, depth + 1)) return false; }
      else if (ap) { if (ap.t === 'bool') { if (ap.v === false) return false; } else if (!conforms(d, e.value, ap, depth + 1)) return false; }
    }
  }
  if (v.t === 'array') { const it = G(s, 'items'); if (it) for (const x of v.items) if (!conforms(d, x, it, depth + 1)) return false; }
  if (v.t === 'number') {
    const mn = G(s, 'minimum'), mx = G(s, 'maximum');
    if (mn && mn.t === 'number' && cmpDec(v.num, mn.num) < 0) return false;
    if (mx && mx.t === 'number' && cmpDec(v.num, mx.num) > 0) return false;
  }
  const all = G(s, 'allOf'); if (all && all.t === 'array' && !all.items.every(x => conforms(d, v, x, depth + 1))) return false;
  const any = G(s, 'anyOf'); if (any && any.t === 'array' && !any.items.some(x => conforms(d, v, x, depth + 1))) return false;
  const one = G(s, 'oneOf'); if (one && one.t === 'array' && one.items.filter(x => conforms(d, v, x, depth + 1)).length !== 1) return false;
  return true;
}
let exampleCount = 0;
for (const d of docs) for (const ex of d.examples) {
  exampleCount++;
  if (!conforms(d, ex.value, ex.schema)) fault('O6', 'exampleInvalid', d.loc(ex.line), d.file + ptr(ex.segs));
}
process.stderr.write(`examples+defaults: ${exampleCount}; $refs: ${docs.reduce((a, d) => a + d.refs.length, 0)}; ops: ${allOps.length}; ref-sibling examples: ${docs.reduce((a, d) => a + (d.refSiblingExamples || []).length, 0)}\n`);
if (unknownKw.size) process.stderr.write(`schema keywords outside the subset: ${JSON.stringify([...unknownKw])}\n`);

// ---------------------------------------------------------------- O7 operation anchors
// routes: navigation entries with type cloudfeature / clouddomain generate per-tag / per-host routes from their source
const navFiles = files.filter(f => f.startsWith('content/common/navigation/') && /\.ya?ml$/.test(f));
const YAML = require('yaml');
const anchorsOf = new Map(); // target -> Set(anchor)
const addAnchor = (t, a) => { if (!anchorsOf.has(t)) anchorsOf.set(t, new Set()); if (a !== undefined) anchorsOf.get(t).add(a); };
const docByFile = new Map(docs.map(d => [d.file, d]));
const renderedDocs = new Map(); // doc file -> {featureBase}
for (const nf of navFiles) {
  const y = YAML.parse(read(nf));
  (function walk(x) {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if ((x.type === 'cloudfeature' || x.type === 'clouddomain') && typeof x.source === 'string' && typeof x.path === 'string') {
      const src = 'content/en-us' + (x.source.startsWith('/') ? x.source : '/' + x.source);
      const d = docByFile.get(src);
      if (d) {
        const base = x.path.replace(/\/+$/, '');
        const rd = renderedDocs.get(d.file) || {}; renderedDocs.set(d.file, rd);
        if (x.type === 'cloudfeature') {
          rd.featureBase = base;
          const tagPath = new Map(d.tags.map(t => [t.name, t.path]));
          for (const t of d.tags) if (t.path) addAnchor(`route:${base}/${t.path}`);
          for (const op of d.ops) for (const tn of op.tags) { const p = tagPath.get(tn); if (p) addAnchor(`route:${base}/${p}`, op.anchor); }
        } else {
          for (const op of d.ops) for (const s of op.servers) {
            const m = /^https?:\/\/([^./]+)\./.exec(s); if (m) addAnchor(`route:${base}/${m[1]}`, op.anchor);
          }
        }
      }
    }
    for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v);
  })(y);
}
for (const d of docs) { addAnchor(d.file); for (const op of d.ops) addAnchor(d.file, op.anchor); }

// link extraction from markdown prose (D32, simplified to what can carry a link)
function proseLinks(text, startLine = 1) {
  const out = [];
  const lines = text.split('\n');
  let inFence = null, inComment = false, inJsxComment = false, fm = false;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    const ln = startLine + i;
    if (i === 0 && l.trim() === '---' && startLine === 1 && text.startsWith('---')) { fm = true; continue; }
    if (fm) { if (l.trim() === '---') fm = false; continue; }
    const fence = /^\s*(```+|~~~+)/.exec(l);
    if (inFence) { if (fence && fence[1][0] === inFence[0] && fence[1].length >= inFence.length && l.trim().replace(/^[`~]+/, '') === '') inFence = null; continue; }
    if (fence) { inFence = fence[1]; continue; }
    // comments
    let s = '';
    let k = 0;
    while (k < l.length) {
      if (inComment) { const j = l.indexOf('-->', k); if (j < 0) { k = l.length; break; } inComment = false; k = j + 3; continue; }
      if (inJsxComment) { const j = l.indexOf('*/}', k); if (j < 0) { k = l.length; break; } inJsxComment = false; k = j + 3; continue; }
      if (l.startsWith('<!--', k)) { inComment = true; k += 4; continue; }
      if (l.startsWith('{/*', k)) { inJsxComment = true; k += 3; continue; }
      s += l[k]; k++;
    }
    // inline code spans
    s = s.replace(/(`+)[\s\S]*?\1/g, m => ' '.repeat(m.length));
    for (const m of s.matchAll(/(!?)\[(?:[^\[\]]|\[[^\[\]]*\])*\]\(\s*<?([^\s)<>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g)) if (!m[1]) out.push({ url: m[2], line: ln });
    const def = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(\s|$)/.exec(s); if (def) out.push({ url: def[1], line: ln });
    for (const m of s.matchAll(/\bhref\s*=\s*\{?\s*(["'])([^"']*)\1/g)) out.push({ url: m[2], line: ln });
  }
  return out;
}
const SITE = /^(?:https?:)?\/\/create\.roblox\.com\/docs(?:\/[a-z]{2}-[a-z]{2})?(\/[^#?]*)?(?:\?[^#]*)?(#.*)?$/i;
const norm = p => { const out = []; for (const s of p.split('/')) { if (s === '' || s === '.') continue; if (s === '..') out.pop(); else out.push(s); } return out.join('/'); };
// resolve a link written in file `from` -> {target, frag} or null when external / no fragment
function resolve(url, from, fragCtxTarget) {
  url = url.trim();
  let base, frag;
  const m = SITE.exec(url);
  if (m) { base = (m[1] || '/'); frag = m[2] ? m[2].slice(1) : undefined; base = base || '/'; }
  else {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) return null;
    const h = url.indexOf('#');
    base = h < 0 ? url : url.slice(0, h); frag = h < 0 ? undefined : url.slice(h + 1);
    base = base.replace(/\?.*$/, '');
  }
  if (frag === undefined) return null;
  if (base === '') return fragCtxTarget ? { target: fragCtxTarget, frag } : null;
  let p;
  try { base = decodeURI(base); } catch (e) { /* keep */ }
  if (base.startsWith('/')) p = norm('content/en-us/' + base);
  else p = norm(path.posix.dirname(from) + '/' + base);
  for (const c of [p, p + '.md', p + '/index.md', p + '.yaml']) if (fileSet.has(c)) return { target: c, frag };
  const site = '/' + (p.startsWith('content/en-us/') ? p.slice('content/en-us/'.length) : p);
  return { target: `route:${site.replace(/\/+$/, '')}`, frag };
}
function checkLink(url, from, line, fragCtxTarget) {
  const r = resolve(url, from, fragCtxTarget);
  if (!r) return;
  const set = anchorsOf.get(r.target);
  if (!set) return; // not an Open Cloud page or document
  if (!set.has(r.frag)) fault('O7', 'opAnchorUnresolved', `${from}:${line}`, `${r.target}#${r.frag}`);
}
let siteFiles = 0;
for (const f of files) {
  const isPage = f.startsWith('content/en-us/') && f.endsWith('.md');
  const isEngine = f.startsWith('content/en-us/reference/engine/') && f.endsWith('.yaml');
  if (!isPage && !isEngine) continue;
  siteFiles++;
  for (const l of proseLinks(read(f))) checkLink(l.url, f, l.line, null);
}
for (const d of docs) {
  siteFiles++;
  const rd = renderedDocs.get(d.file);
  const tagRoute = new Map(d.tags.map(t => [t.name, t.path]));
  const ctxTarget = ctx => {
    if (!rd) return null; // a document no navigation renders: fragment-only links not checked
    if (ctx === 'doc') return d.file;
    if (ctx.tag !== undefined) { const p = tagRoute.get(ctx.tag); return p && rd.featureBase ? `route:${rd.featureBase}/${p}` : d.file; }
    if (ctx.op) { const t0 = ctx.op.tags[0]; const p = tagRoute.get(t0); return p && rd.featureBase ? `route:${rd.featureBase}/${p}` : d.file; }
    return d.file;
  };
  for (const t of d.texts) {
    if (t.url !== undefined) { checkLink(t.url, d.file, t.line, ctxTarget(t.ctx)); continue; }
    for (const l of proseLinks(t.s, t.line)) checkLink(l.url, d.file, t.line, ctxTarget(t.ctx));
  }
}
process.stderr.write(`site files scanned for O7: ${siteFiles}; open cloud targets: ${anchorsOf.size}\n`);

// ---------------------------------------------------------------- output
const KINDS = ['specVersionUnsupported', 'specRefUnresolved', 'specRefKindMismatch', 'operationIdDuplicate', 'operationIdConflict', 'tagOrderingMismatch',
  'pathParamUndeclared', 'pathParamUnused', 'securitySchemeUndefined', 'securityScopeInvalid', 'securityScopeUndeclared', 'responseCodeInvalid',
  'successResponseMissing', 'exampleInvalid', 'opAnchorUnresolved'];
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'out', 'cloud.json'), JSON.stringify({ checked: KINDS, faults }, null, 1) + '\n');
const counts = {}; for (const f of faults) counts[f.kind] = (counts[f.kind] || 0) + 1;
process.stderr.write(`documents: ${docs.length}; faults: ${faults.length} ${JSON.stringify(counts)}\n`);
