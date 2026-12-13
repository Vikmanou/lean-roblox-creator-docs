// Open Cloud specs (O0–O7). Facts only: per OpenAPI document its version, `$ref`s, defined
// components, operations (method, path, parameters, security requirements, responses, tags,
// anchors), security schemes, tag orderings, examples with the schema nodes they must conform
// to, and the routes the site renders it at. Whether any of it is right is decided in Lean.
// tools/independent re-implements these rules on its own parser path.
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const J = require('./json');
const S = require('./site');

const P = path.posix;
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
// Component types, in the order of the OpenAPI 3.0 Components Object; `any` = no expectation.
const COMPONENTS = ['schemas', 'responses', 'parameters', 'examples', 'requestBodies', 'headers', 'securitySchemes', 'links', 'callbacks'];
const ANY = COMPONENTS.length;
// Schema keywords the conformance check (O6) does not model: a schema that an example must
// conform to may not use them (the extractor stops, so a pin bump that needs them is noticed).
// `format` and `pattern` constrain the characters of strings, which O6 does not see (strings are
// interned); annotations (`readOnly`, `description`, `example`, `x-*`, …) constrain nothing.
const UNSUPPORTED = ['not', 'minLength', 'maxLength', 'minItems', 'maxItems',
  'uniqueItems', 'multipleOf', 'minProperties', 'maxProperties', 'exclusiveMinimum', 'exclusiveMaximum', 'discriminator'];

const ptrEsc = k => String(k).replace(/~/g, '~0').replace(/\//g, '~1');
const ptrOf = keys => '#' + keys.map(k => '/' + ptrEsc(k)).join('');
const hostLabel = url => new URL(url).hostname.split('.')[0];

// OpenAPI documents: parsed JSON files under content/ with a top-level `openapi` key.
function parseSpecs(src, files) {
  const out = [];
  for (const f of files.filter(f => f.startsWith('content/') && f.endsWith('.json'))) {
    const root = J.parse(fs.readFileSync(path.join(src, f), 'utf8'));
    if (J.get(root, 'openapi') !== undefined) out.push({ file: f, root });
  }
  return out;
}

// Parse navigation YAML files once and collect cloudfeature/clouddomain entries.
function loadNavs(src, files) {
  const navDocs = new Map();
  const entries = [];
  for (const f of files.filter(f => f.startsWith(S.NAV + '/') && /\.ya?ml$/.test(f))) {
    const text = fs.readFileSync(path.join(src, f), 'utf8');
    const doc = yaml.load(text);
    navDocs.set(f, { text, doc });
    const walk = v => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        if ((v.type === 'cloudfeature' || v.type === 'clouddomain') && typeof v.path === 'string' && typeof v.source === 'string') {
          entries.push({ type: v.type, prefix: P.normalize(v.path).replace(/\/$/, ''), source: P.normalize(P.join(S.EN, v.source)) });
        }
        Object.values(v).forEach(walk);
      }
    };
    walk(doc);
  }
  return { navDocs, entries };
}

// One OpenAPI document -> facts with names (strings).
function specFacts(file, root, entries, schemaTypes) {
  const resolvePtr = ref => {
    if (!ref.startsWith('#/')) return undefined;
    let n = root;
    for (const k of ref.slice(2).split('/').map(s => s.replace(/~1/g, '/').replace(/~0/g, '~'))) {
      n = n && n.t === 'obj' ? J.get(n, k) : n && n.t === 'arr' ? n.v[Number(k)] : undefined;
      if (n === undefined) return undefined;
    }
    return n;
  };
  const deref = n => {
    for (let k = 0; k < 64 && n && J.get(n, '$ref') && J.get(n, '$ref').t === 'str'; k++) n = resolvePtr(J.get(n, '$ref').v);
    return n;
  };
  const str = (n, k) => { const x = J.get(n, k); return x && x.t === 'str' ? x.v : undefined; };

  // Defined components.
  const components = [];
  const comps = J.get(root, 'components');
  for (const [i, t] of COMPONENTS.entries()) for (const e of J.entries(J.get(comps, t))) components.push({ key: `${file}${ptrOf(['components', t, e.key])}`, kind: i });

  // Structural walk: the expected component type of `$ref`s by position, schema objects,
  // example sites.
  const want = new Map(); // object node -> component type index
  const schemas = new Set(); // schema object nodes in document positions
  const sites = []; // { value node, ptr, schema node }
  const schema = (n, keys) => {
    if (!n || n.t !== 'obj') return;
    want.set(n, 0);
    if (schemas.has(n)) return;
    schemas.add(n);
    for (const k of ['example', 'default']) { const v = J.get(n, k); if (v !== undefined) sites.push({ value: v, ptr: ptrOf([...keys, k]), schema: n }); }
    for (const e of J.entries(J.get(n, 'properties'))) schema(e.node, [...keys, 'properties', e.key]);
    schema(J.get(n, 'items'), [...keys, 'items']);
    const ap = J.get(n, 'additionalProperties');
    if (ap && ap.t === 'obj') schema(ap, [...keys, 'additionalProperties']);
    for (const k of ['allOf', 'oneOf', 'anyOf']) { const xs = J.get(n, k); if (xs && xs.t === 'arr') xs.v.forEach((x, i) => schema(x, [...keys, k, i])); }
    schema(J.get(n, 'not'), [...keys, 'not']);
  };
  // A parameter, header or media type: `schema`, `example`, `examples`, `content`.
  const withSchema = (n, keys, kind) => {
    if (!n || n.t !== 'obj') return;
    if (kind !== undefined) want.set(n, kind);
    const s = J.get(n, 'schema');
    schema(s, [...keys, 'schema']);
    if (s !== undefined) {
      const ex = J.get(n, 'example');
      if (ex !== undefined) sites.push({ value: ex, ptr: ptrOf([...keys, 'example']), schema: s });
      for (const e of J.entries(J.get(n, 'examples'))) {
        want.set(e.node, 3);
        const x = deref(e.node);
        const v = J.get(x, 'value');
        if (v !== undefined) sites.push({ value: v, ptr: ptrOf([...keys, 'examples', e.key, 'value']), schema: s });
      }
    }
    for (const e of J.entries(J.get(n, 'content'))) withSchema(e.node, [...keys, 'content', e.key]);
  };
  const response = (n, keys) => {
    if (!n || n.t !== 'obj') return;
    want.set(n, 1);
    for (const e of J.entries(J.get(n, 'headers'))) withSchema(e.node, [...keys, 'headers', e.key], 5);
    for (const e of J.entries(J.get(n, 'content'))) withSchema(e.node, [...keys, 'content', e.key]);
  };
  const requestBody = (n, keys) => {
    if (!n || n.t !== 'obj') return;
    want.set(n, 4);
    for (const e of J.entries(J.get(n, 'content'))) withSchema(e.node, [...keys, 'content', e.key]);
  };
  const params = (n, keys) => { if (n && n.t === 'arr') n.v.forEach((p, i) => withSchema(p, [...keys, i], 2)); };

  const nav = entries.filter(e => e.source === file);
  const features = nav.filter(e => e.type === 'cloudfeature').map(e => e.prefix);
  const domains = nav.filter(e => e.type === 'clouddomain').map(e => e.prefix);
  const tagPath = new Map();
  const tags = [];
  const tagsNode = J.get(root, 'tags');
  if (tagsNode && tagsNode.t === 'arr') {
    for (const t of tagsNode.v) {
      const info = J.get(t, 'x-roblox-tag-info');
      const name = str(t, 'name');
      if (name !== undefined && str(info, 'path') !== undefined) tagPath.set(name, str(info, 'path'));
      const ord = J.get(info, 'ordering');
      if (name !== undefined && ord && ord.t === 'arr') tags.push({ line: t.line, name, ordering: ord.v.filter(x => x.t === 'str').map(x => x.v) });
    }
  }
  const featureRoutes = tagNames => tagNames.filter(t => tagPath.has(t)).flatMap(t => features.map(p => `route:${p}/${tagPath.get(t)}`));
  const topServers = J.get(root, 'servers');
  const urls = n => (n && n.t === 'arr' ? n.v.map(s => str(s, 'url')).filter(u => u !== undefined) : []);

  const ops = [];
  for (const pe of J.entries(J.get(root, 'paths'))) {
    const pathKey = pe.key;
    const item = pe.node;
    params(J.get(item, 'parameters'), ['paths', pathKey, 'parameters']);
    const clean = pathKey.replace(/#.*$/, '');
    for (const m of METHODS) {
      const op = J.get(item, m);
      if (!op || op.t !== 'obj') continue;
      const keys = ['paths', pathKey, m];
      params(J.get(op, 'parameters'), [...keys, 'parameters']);
      requestBody(J.get(op, 'requestBody'), [...keys, 'requestBody']);
      for (const e of J.entries(J.get(op, 'responses'))) response(e.node, [...keys, 'responses', e.key]);
      // Declared path parameters: the operation's, then the path item's not overridden (by name).
      const declared = [];
      const seen = new Set();
      for (const list of [J.get(op, 'parameters'), J.get(item, 'parameters')]) {
        if (!list || list.t !== 'arr') continue;
        for (const p0 of list.v) {
          const p = deref(p0);
          const name = str(p, 'name');
          if (name === undefined || str(p, 'in') === undefined) continue;
          const id = str(p, 'in') + '\0' + name;
          if (seen.has(id)) continue;
          seen.add(id);
          if (str(p, 'in') === 'path') declared.push({ line: p0.line, name });
        }
      }
      const security = [];
      const sec = J.get(op, 'security') || J.get(root, 'security');
      if (sec && sec.t === 'arr') for (const req of sec.v) for (const e of J.entries(req)) {
        security.push({ line: e.keyLine, scheme: e.key, scopes: e.node.t === 'arr' ? e.node.v.filter(x => x.t === 'str').map(x => x.v) : [] });
      }
      const responses = J.entries(J.get(op, 'responses')).map(e => ({ line: e.keyLine, code: e.key }));
      const opTags = (J.get(op, 'tags') && J.get(op, 'tags').t === 'arr') ? J.get(op, 'tags').v.filter(x => x.t === 'str').map(x => x.v) : [];
      const opId = str(op, 'operationId') ?? null;
      const doc = S.parseUrl(str(J.get(op, 'externalDocs'), 'url') || '');
      const name = doc && doc.frag ? doc.frag : opId;
      const servers = [J.get(op, 'servers'), J.get(item, 'servers'), topServers].map(urls).find(u => u.length > 0) || [];
      const routes = [...new Set([...featureRoutes(opTags), ...servers.flatMap(u => domains.map(p => `${p}/${hostLabel(u)}`)).map(r => 'route:' + r)])];
      ops.push({
        line: op.line, key: `${m.toUpperCase()} ${pathKey}`, opId, method: METHODS.indexOf(m),
        // Path segments with template parameter names erased: the shape that identifies an
        // operation across documents (O2); parameter names are O3's, within a document.
        segs: clean.split('/').filter(s => s !== '').map(s => s.replace(/\{[^}]*\}/g, '{}')),
        tmpl: [...clean.matchAll(/\{([^}]*)\}/g)].map(x => x[1]),
        decl: declared, security, responses, tags: opTags, name,
        anchors: name === null ? [] : [...routes, file].map(r => `${r}#${name}`),
        home: featureRoutes(opTags)[0] || null,
      });
    }
  }
  for (const e of J.entries(J.get(comps, 'schemas'))) schema(e.node, ['components', 'schemas', e.key]);
  for (const e of J.entries(J.get(comps, 'responses'))) response(e.node, ['components', 'responses', e.key]);
  for (const e of J.entries(J.get(comps, 'parameters'))) withSchema(e.node, ['components', 'parameters', e.key], 2);
  for (const e of J.entries(J.get(comps, 'requestBodies'))) requestBody(e.node, ['components', 'requestBodies', e.key]);
  for (const e of J.entries(J.get(comps, 'headers'))) withSchema(e.node, ['components', 'headers', e.key], 5);
  for (const e of J.entries(J.get(comps, 'examples'))) want.set(e.node, 3);
  for (const e of J.entries(J.get(comps, 'securitySchemes'))) want.set(e.node, 6);

  // Every `$ref`, anywhere in the document.
  const refs = [];
  const walkRefs = n => {
    if (n.t === 'arr') n.v.forEach(walkRefs);
    else if (n.t === 'obj') {
      const r = J.get(n, '$ref');
      if (r && r.t === 'str') {
        const m = /^#\/components\/([^/]+)\//.exec(r.v);
        const got = m && COMPONENTS.includes(m[1]) ? COMPONENTS.indexOf(m[1]) : ANY;
        const w = want.has(n) ? want.get(n) : ANY;
        refs.push({ line: r.line, key: r.v.startsWith('#') ? file + r.v : r.v, want: w, got });
      }
      for (const e of n.v) walkRefs(e.node);
    }
  };
  walkRefs(root);

  // Security schemes.
  const schemes = J.entries(J.get(comps, 'securitySchemes')).map(e => {
    const s = deref(e.node);
    const flows = J.entries(J.get(s, 'flows'));
    return { name: e.key, oauth2: str(s, 'type') === 'oauth2', scopes: [...new Set(flows.flatMap(f => J.entries(J.get(f.node, 'scopes')).map(x => x.key)))] };
  });

  // Schema nodes of the examples: each schema object reached from an example site, by `$ref`
  // resolved (an unresolved `$ref` is an unconstrained node; O1 reports it).
  const nodes = [];
  const index = new Map();
  const nodeOf = n0 => {
    const n = deref(n0);
    if (!n || n.t !== 'obj') {
      if (!index.has('any')) { index.set('any', nodes.length); nodes.push(null); nodes[index.get('any')] = emptyNode(); }
      return index.get('any');
    }
    if (index.has(n)) return index.get(n);
    const i = nodes.length;
    index.set(n, i);
    nodes.push(null);
    for (const e of n.v) {
      if (UNSUPPORTED.includes(e.key)) throw new Error(`cloud: ${file}: schema at line ${n.line} uses ${e.key}, which O6 does not model`);
    }
    const t = str(n, 'type');
    const nb = J.get(n, 'nullable');
    const en = J.get(n, 'enum');
    const req = J.get(n, 'required');
    const ap = J.get(n, 'additionalProperties');
    const num = k => { const x = J.get(n, k); return x && x.t === 'num' ? J.decimal(x.v) : null; };
    const node = {
      types: t === undefined ? [] : [schemaTypes.includes(t) ? schemaTypes.indexOf(t) : schemaTypes.length],
      nullable: !!(nb && nb.v === true),
      enum: en && en.t === 'arr' ? en.v.map(scalar) : [],
      hasEnum: !!(en && en.t === 'arr'),
      props: [],
      required: req && req.t === 'arr' ? req.v.filter(x => x.t === 'str').map(x => x.v) : [],
      closed: !!(ap && ap.t === 'bool' && ap.v === false),
      addl: null, items: null, minimum: num('minimum'), maximum: num('maximum'), allOf: [], anyOf: [], oneOf: [],
    };
    nodes[i] = node;
    node.props = J.entries(J.get(n, 'properties')).map(e => [e.key, nodeOf(e.node)]);
    if (ap && ap.t === 'obj') node.addl = nodeOf(ap);
    if (J.get(n, 'items') !== undefined) node.items = nodeOf(J.get(n, 'items'));
    for (const k of ['allOf', 'anyOf', 'oneOf']) { const xs = J.get(n, k); if (xs && xs.t === 'arr') node[k] = xs.v.map(nodeOf); }
    return i;
  };
  // Canonical numbering: examples ordered by (line, pointer), nodes numbered depth-first from
  // them (properties in document order, then additionalProperties, items, allOf, anyOf, oneOf).
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const ordered = sites.map(s => ({ ...s, ptr: `${file}${s.ptr}` })).sort((a, b) => a.value.line - b.value.line || cmp(a.ptr, b.ptr));
  const examples = ordered.map(s => ({ line: s.value.line, ptr: s.ptr, node: nodeOf(s.schema), value: jval(s.value) }));

  const version = J.get(root, 'openapi');
  const routes = [...new Set(ops.flatMap(o => o.anchors.map(a => a.slice(0, a.lastIndexOf('#'))).filter(r => r !== file)))];
  return {
    file, version: version && version.t === 'str' ? version.v : '', versionLine: version ? version.line : 1,
    refs, components, ops, schemes, tags, examples, nodes, routes,
  };
}

const emptyNode = () => ({ types: [], nullable: false, enum: [], hasEnum: false, props: [], required: [], closed: false, addl: null, items: null, minimum: null, maximum: null, allOf: [], anyOf: [], oneOf: [] });

// JSON node -> value facts: ['null'] | ['bool', b] | ['num', m, e] | ['str', s] | ['arr', [..]] | ['obj', [[k, v]..]].
function scalar(n) {
  if (n.t === 'null') return ['null'];
  if (n.t === 'bool') return ['bool', n.v];
  if (n.t === 'num') return ['num', ...J.decimal(n.v)];
  if (n.t === 'str') return ['str', n.v];
  throw new Error(`cloud: non-scalar enum value at line ${n.line}`);
}
function jval(n, depth = 0) {
  if (depth > 60) throw new Error(`cloud: example nested deeper than 60 at line ${n.line}`);
  if (n.t === 'arr') return ['arr', n.v.map(x => jval(x, depth + 1))];
  if (n.t === 'obj') return ['obj', J.entries(n).map(e => [e.key, jval(e.node, depth + 1)])];
  return scalar(n);
}

// Strings of a document that the site renders as markdown (`description`, `summary`), and the
// URLs `externalDocs.url` and `documentationUrl`, with the page a fragment-only link refers to
// (`home`): in a document that navigation renders, a tag's text renders on its feature page, an
// operation's on its first tag's feature page, the rest with the document (whose anchors are all
// its operations'); a document that nothing renders has no such page (null, not checked) (D33).
function specTexts(spec, root) {
  const out = [];
  // A document that no navigation entry renders has no page for a fragment-only link (null).
  const rendered = spec.routes.length > 0;
  const self = rendered ? spec.file : null;
  const homeOf = new Map(spec.ops.map(o => [o.key, o.home || self]));
  const visit = (n, keys, home) => {
    if (n.t === 'arr') {
      n.v.forEach((x, i) => {
        let h = home;
        if (keys.length === 1 && keys[0] === 'tags') { const name = J.get(x, 'name'); h = (name && name.t === 'str' && spec.tagRoutes.get(name.v)) || self; }
        visit(x, [...keys, i], h);
      });
    } else if (n.t === 'obj') {
      for (const e of n.v) {
        let h = home;
        if (keys.length === 2 && keys[0] === 'paths' && homeOf.has(`${e.key.toUpperCase()} ${keys[1]}`)) h = homeOf.get(`${e.key.toUpperCase()} ${keys[1]}`);
        if ((e.key === 'description' || e.key === 'summary') && e.node.t === 'str') out.push({ line: e.node.line, text: e.node.v, home: h });
        if (((e.key === 'url' && keys[keys.length - 1] === 'externalDocs') || e.key === 'documentationUrl') && e.node.t === 'str') out.push({ line: e.node.line, url: e.node.v, home: h });
        visit(e.node, [...keys, e.key], h);
      }
    }
  };
  visit(root, [], self);
  return out;
}

// -> { specs: [...facts], texts: Map(file -> [{ line, text | url, home }]), navDocs, specDocs }
function buildCloud(src, files, cloudSpec) {
  const schemaTypes = cloudSpec.schemaTypes.values;
  const { navDocs, entries } = loadNavs(src, files);
  const specs = [];
  const texts = new Map();
  const specDocs = new Map();
  for (const { file: f, root } of parseSpecs(src, files)) {
    specDocs.set(f, J.plain(root));
    const spec = specFacts(f, root, entries, schemaTypes);
    // Feature page of each tag (first cloudfeature prefix rendering this document).
    const features = entries.filter(e => e.source === f && e.type === 'cloudfeature').map(e => e.prefix);
    spec.tagRoutes = new Map();
    const tagsNode = J.get(root, 'tags');
    if (features.length > 0 && tagsNode && tagsNode.t === 'arr') for (const t of tagsNode.v) {
      const name = J.get(t, 'name'), p = J.get(J.get(t, 'x-roblox-tag-info'), 'path');
      if (name && name.t === 'str' && p && p.t === 'str') spec.tagRoutes.set(name.v, `route:${features[0]}/${p.v}`);
    }
    texts.set(f, specTexts(spec, root));
    specs.push(spec);
  }
  return { specs, texts, navDocs, specDocs };
}

module.exports = { buildCloud, COMPONENTS, METHODS };
