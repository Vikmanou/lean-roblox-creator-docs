// Independent re-derivation of the Open Cloud facts (M7, D33) for the roundtrip (D5). Shares no
// code with tools/extract: documents come from git blobs, are parsed by the `yaml` package (JSON
// is YAML 1.2), lines come from source ranges and numbers from their source tokens.
'use strict';
const P = require('path').posix;
const YAML = require('yaml');

const EN = 'content/en-us';
const NAV = 'content/common/navigation';
const VERBS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const COMP = ['schemas', 'responses', 'parameters', 'examples', 'requestBodies', 'headers', 'securitySchemes', 'links', 'callbacks'];
const NOT_MODELLED = new Set(['not', 'minLength', 'maxLength', 'minItems', 'maxItems', 'uniqueItems', 'multipleOf',
  'minProperties', 'maxProperties', 'exclusiveMinimum', 'exclusiveMaximum', 'discriminator']);
const TYPES = ['string', 'number', 'integer', 'boolean', 'array', 'object'];

// A parsed document with helpers over its AST.
function load(text) {
  const lc = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter: lc, keepSourceTokens: true, intAsBigInt: true });
  if (doc.errors.length > 0) throw new Error(`independent cloud: ${doc.errors[0].message}`);
  const line = n => lc.linePos(n.range[0]).line;
  return { root: doc.contents, line };
}
const isObj = n => YAML.isMap(n);
const isArr = n => YAML.isSeq(n);
const pairs = n => (isObj(n) ? n.items : []);
const at = (n, k) => { if (!isObj(n)) return undefined; const p = n.items.find(x => x.key.value === k); return p ? p.value : undefined; };
const text = n => (n && YAML.isScalar(n) && typeof n.value === 'string' ? n.value : undefined);
const kindOf = n => {
  if (isObj(n)) return 'obj';
  if (isArr(n)) return 'arr';
  const v = n.value;
  if (v === null) return 'null';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'string') return 'str';
  return 'num';
};
const pointer = ks => '#' + ks.map(k => '/' + String(k).split('~').join('~0').split('/').join('~1')).join('');

// m·10^e from a number's source text, trailing zeros moved into e.
function decimalOf(src) {
  let neg = false, t = src;
  if (t[0] === '-') { neg = true; t = t.slice(1); }
  let exp = 0n;
  const e = t.search(/[eE]/);
  if (e >= 0) { exp = BigInt(t.slice(e + 1)); t = t.slice(0, e); }
  const dot = t.indexOf('.');
  if (dot >= 0) { exp -= BigInt(t.length - dot - 1); t = t.slice(0, dot) + t.slice(dot + 1); }
  let m = BigInt(t);
  if (m === 0n) return ['0', '0'];
  while (m % 10n === 0n) { m /= 10n; exp += 1n; }
  return [(neg ? -m : m).toString(), exp.toString()];
}
const numSource = n => n.srcToken.source;

function cloud({ paths, readBlobs }) {
  const jsonPaths = paths.filter(p => p.startsWith('content/') && p.endsWith('.json'));
  const blobs = readBlobs(jsonPaths);
  const navPaths = paths.filter(p => p.startsWith(NAV + '/') && /\.ya?ml$/.test(p));
  const navText = readBlobs(navPaths);
  // cloudfeature / clouddomain entries, in navigation file order.
  const renders = [];
  const visit = n => {
    if (YAML.isSeq(n)) n.items.forEach(visit);
    else if (YAML.isMap(n)) {
      const g = k => { const v = n.get(k); return typeof v === 'string' ? v : undefined; };
      const type = g('type'), p = g('path'), source = g('source');
      if ((type === 'cloudfeature' || type === 'clouddomain') && p !== undefined && source !== undefined) {
        renders.push({ type, prefix: P.normalize(p).replace(/\/$/, ''), source: P.normalize(P.join(EN, source)) });
      }
      n.items.forEach(x => visit(x.value));
    }
  };
  for (const p of navPaths) visit(YAML.parseDocument(navText.get(p)).contents);

  const specs = [];
  for (const file of jsonPaths) {
    const { root, line } = load(blobs.get(file));
    if (at(root, 'openapi') === undefined) continue;
    const byPointer = ref => {
      if (!ref.startsWith('#/')) return undefined;
      let n = root;
      for (const raw of ref.slice(2).split('/')) {
        const k = raw.split('~1').join('/').split('~0').join('~');
        if (isObj(n)) n = at(n, k); else if (isArr(n)) n = n.items[Number(k)]; else return undefined;
        if (n === undefined || n === null) return undefined;
      }
      return n;
    };
    const follow = n => {
      let hops = 0;
      while (n && isObj(n) && text(at(n, '$ref')) !== undefined && hops < 64) { n = byPointer(text(at(n, '$ref'))); hops++; }
      return n;
    };
    const features = renders.filter(r => r.source === file && r.type === 'cloudfeature').map(r => r.prefix);
    const domains = renders.filter(r => r.source === file && r.type === 'clouddomain').map(r => r.prefix);

    const components = [];
    const comps = at(root, 'components');
    COMP.forEach((t, i) => { for (const pr of pairs(at(comps, t))) components.push({ key: file + pointer(['components', t, pr.key.value]), kind: i }); });

    // Positions: expected component types of objects, schema objects, example sites.
    const expect = new Map(), schemaSet = new Set(), sites = [];
    const asSchema = (n, ks) => {
      if (!isObj(n)) return;
      expect.set(n, 0);
      if (schemaSet.has(n)) return;
      schemaSet.add(n);
      for (const k of ['example', 'default']) { const v = at(n, k); if (v !== undefined) sites.push({ v, ptr: pointer([...ks, k]), s: n }); }
      for (const pr of pairs(at(n, 'properties'))) asSchema(pr.value, [...ks, 'properties', pr.key.value]);
      asSchema(at(n, 'items'), [...ks, 'items']);
      if (isObj(at(n, 'additionalProperties'))) asSchema(at(n, 'additionalProperties'), [...ks, 'additionalProperties']);
      for (const k of ['allOf', 'oneOf', 'anyOf']) if (isArr(at(n, k))) at(n, k).items.forEach((x, i) => asSchema(x, [...ks, k, i]));
      asSchema(at(n, 'not'), [...ks, 'not']);
    };
    const holder = (n, ks, kind) => {
      if (!isObj(n)) return;
      if (kind !== undefined) expect.set(n, kind);
      const s = at(n, 'schema');
      asSchema(s, [...ks, 'schema']);
      if (s !== undefined) {
        if (at(n, 'example') !== undefined) sites.push({ v: at(n, 'example'), ptr: pointer([...ks, 'example']), s });
        for (const pr of pairs(at(n, 'examples'))) {
          expect.set(pr.value, 3);
          const v = at(follow(pr.value), 'value');
          if (v !== undefined) sites.push({ v, ptr: pointer([...ks, 'examples', pr.key.value, 'value']), s });
        }
      }
      for (const pr of pairs(at(n, 'content'))) holder(pr.value, [...ks, 'content', pr.key.value]);
    };
    const response = (n, ks) => {
      if (!isObj(n)) return;
      expect.set(n, 1);
      for (const pr of pairs(at(n, 'headers'))) holder(pr.value, [...ks, 'headers', pr.key.value], 5);
      for (const pr of pairs(at(n, 'content'))) holder(pr.value, [...ks, 'content', pr.key.value]);
    };
    const body = (n, ks) => {
      if (!isObj(n)) return;
      expect.set(n, 4);
      for (const pr of pairs(at(n, 'content'))) holder(pr.value, [...ks, 'content', pr.key.value]);
    };
    const paramList = (n, ks) => { if (isArr(n)) n.items.forEach((x, i) => holder(x, [...ks, i], 2)); };

    // Tags and the feature page of each.
    const tagPage = new Map(), tags = [], featureOfTag = new Map();
    if (isArr(at(root, 'tags'))) {
      for (const t of at(root, 'tags').items) {
        const name = text(at(t, 'name'));
        const info = at(t, 'x-roblox-tag-info');
        const p = text(at(info, 'path'));
        if (name !== undefined && p !== undefined) { tagPage.set(name, p); if (features.length > 0) featureOfTag.set(name, `route:${features[0]}/${p}`); }
        const ord = at(info, 'ordering');
        if (name !== undefined && isArr(ord)) tags.push({ line: line(t), name, ordering: ord.items.filter(x => kindOf(x) === 'str').map(x => x.value) });
      }
    }
    const urlsOf = n => (isArr(n) ? n.items.map(x => text(at(x, 'url'))).filter(u => u !== undefined) : []);
    const label = u => new URL(u).hostname.split('.')[0];

    const ops = [];
    for (const pr of pairs(at(root, 'paths'))) {
      const pathText = pr.key.value, item = pr.value;
      paramList(at(item, 'parameters'), ['paths', pathText, 'parameters']);
      const bare = pathText.split('#')[0];
      for (const verb of VERBS) {
        const op = at(item, verb);
        if (!isObj(op)) continue;
        const ks = ['paths', pathText, verb];
        paramList(at(op, 'parameters'), [...ks, 'parameters']);
        body(at(op, 'requestBody'), [...ks, 'requestBody']);
        for (const r of pairs(at(op, 'responses'))) response(r.value, [...ks, 'responses', r.key.value]);
        const decl = [], seen = new Set();
        for (const list of [at(op, 'parameters'), at(item, 'parameters')]) {
          if (!isArr(list)) continue;
          for (const raw of list.items) {
            const p = follow(raw);
            const nm = text(at(p, 'name')), where = text(at(p, 'in'));
            if (nm === undefined || where === undefined || seen.has(where + ' ' + nm)) continue;
            seen.add(where + ' ' + nm);
            if (where === 'path') decl.push({ line: line(raw), name: nm });
          }
        }
        const sec = at(op, 'security') !== undefined ? at(op, 'security') : at(root, 'security');
        const security = [];
        if (isArr(sec)) for (const req of sec.items) for (const r of pairs(req)) {
          security.push({ line: line(r.key), scheme: r.key.value, scopes: isArr(r.value) ? r.value.items.filter(x => kindOf(x) === 'str').map(x => x.value) : [] });
        }
        const opTags = isArr(at(op, 'tags')) ? at(op, 'tags').items.filter(x => kindOf(x) === 'str').map(x => x.value) : [];
        const opId = text(at(op, 'operationId')) ?? null;
        // The anchor: the fragment of a documentation URL on this site, else the operationId.
        const docUrl = text(at(at(op, 'externalDocs'), 'url'));
        const onSite = docUrl !== undefined && /^https?:\/\/create\.roblox\.com\/docs(?:\/[a-z]{2}-[a-z]{2})?(?=[/?#]|$)/i.test(docUrl.trim());
        const hash = onSite ? docUrl.indexOf('#') : -1;
        const name = hash >= 0 && hash < docUrl.length - 1 ? docUrl.slice(hash + 1) : opId;
        let servers = urlsOf(at(op, 'servers'));
        if (servers.length === 0) servers = urlsOf(at(item, 'servers'));
        if (servers.length === 0) servers = urlsOf(at(root, 'servers'));
        const featurePages = opTags.filter(t => tagPage.has(t)).flatMap(t => features.map(f => `route:${f}/${tagPage.get(t)}`));
        const pages = [];
        for (const pg of [...featurePages, ...servers.flatMap(u => domains.map(d => `route:${d}/${label(u)}`))]) if (!pages.includes(pg)) pages.push(pg);
        ops.push({
          line: line(op), key: `${verb.toUpperCase()} ${pathText}`, opId, method: VERBS.indexOf(verb),
          segs: bare.split('/').filter(Boolean).map(sg => sg.replace(/\{[^}]*\}/g, '{}')),
          tmpl: (bare.match(/\{[^}]*\}/g) || []).map(x => x.slice(1, -1)), decl, security,
          responses: pairs(at(op, 'responses')).map(r => ({ line: line(r.key), code: String(r.key.value) })),
          tags: opTags, name, pages, anchors: name === null ? [] : [...pages, file].map(pg => `${pg}#${name}`),
          home: featurePages.length > 0 ? featurePages[0] : null,
        });
      }
    }
    for (const pr of pairs(at(comps, 'schemas'))) asSchema(pr.value, ['components', 'schemas', pr.key.value]);
    for (const pr of pairs(at(comps, 'responses'))) response(pr.value, ['components', 'responses', pr.key.value]);
    for (const pr of pairs(at(comps, 'parameters'))) holder(pr.value, ['components', 'parameters', pr.key.value], 2);
    for (const pr of pairs(at(comps, 'requestBodies'))) body(pr.value, ['components', 'requestBodies', pr.key.value]);
    for (const pr of pairs(at(comps, 'headers'))) holder(pr.value, ['components', 'headers', pr.key.value], 5);
    for (const pr of pairs(at(comps, 'examples'))) expect.set(pr.value, 3);
    for (const pr of pairs(at(comps, 'securitySchemes'))) expect.set(pr.value, 6);

    const refs = [];
    const scan = n => {
      if (isArr(n)) n.items.forEach(scan);
      else if (isObj(n)) {
        const r = at(n, '$ref');
        if (r !== undefined && kindOf(r) === 'str') {
          const m = /^#\/components\/([^/]+)\//.exec(r.value);
          refs.push({ line: line(r), key: r.value.startsWith('#') ? file + r.value : r.value,
            want: expect.has(n) ? expect.get(n) : COMP.length, got: m && COMP.includes(m[1]) ? COMP.indexOf(m[1]) : COMP.length });
        }
        n.items.forEach(x => scan(x.value));
      }
    };
    scan(root);

    const schemes = pairs(at(comps, 'securitySchemes')).map(pr => {
      const s = follow(pr.value);
      const scopes = [];
      for (const fl of pairs(at(s, 'flows'))) for (const sc of pairs(at(fl.value, 'scopes'))) if (!scopes.includes(sc.key.value)) scopes.push(sc.key.value);
      return { name: pr.key.value, oauth2: text(at(s, 'type')) === 'oauth2', scopes };
    });

    // Schema nodes, numbered depth-first from the examples in (line, pointer) order.
    const value = n => {
      const k = kindOf(n);
      if (k === 'arr') return ['arr', n.items.map(value)];
      if (k === 'obj') return ['obj', n.items.map(x => [x.key.value, value(x.value)])];
      if (k === 'num') return ['num', ...decimalOf(numSource(n))];
      if (k === 'str') return ['str', n.value];
      if (k === 'bool') return ['bool', n.value];
      return ['null'];
    };
    const scalarValue = n => { const v = value(n); if (v[0] === 'arr' || v[0] === 'obj') throw new Error('independent cloud: non-scalar enum'); return v; };
    const nodes = [], numbering = new Map();
    const ANY = {};
    const number = raw => {
      let n = follow(raw);
      if (!isObj(n)) n = ANY;
      if (numbering.has(n)) return numbering.get(n);
      const i = nodes.length;
      numbering.set(n, i);
      nodes.push(null);
      if (n === ANY) { nodes[i] = blank(); return i; }
      for (const x of n.items) if (NOT_MODELLED.has(x.key.value)) throw new Error(`independent cloud: ${file} uses ${x.key.value}`);
      const t = text(at(n, 'type'));
      const dec = k => { const x = at(n, k); return x !== undefined && kindOf(x) === 'num' ? decimalOf(numSource(x)) : null; };
      const en = at(n, 'enum'), req = at(n, 'required'), ap = at(n, 'additionalProperties');
      const rec = blank();
      rec.types = t === undefined ? [] : [TYPES.includes(t) ? TYPES.indexOf(t) : TYPES.length];
      rec.nullable = at(n, 'nullable') !== undefined && at(n, 'nullable').value === true;
      rec.hasEnum = isArr(en);
      rec.enum = isArr(en) ? en.items.map(scalarValue) : [];
      rec.required = isArr(req) ? req.items.filter(x => kindOf(x) === 'str').map(x => x.value) : [];
      rec.closed = ap !== undefined && kindOf(ap) === 'bool' && ap.value === false;
      rec.minimum = dec('minimum'); rec.maximum = dec('maximum');
      nodes[i] = rec;
      rec.props = pairs(at(n, 'properties')).map(pr => [pr.key.value, number(pr.value)]);
      if (isObj(ap)) rec.addl = number(ap);
      if (at(n, 'items') !== undefined) rec.items = number(at(n, 'items'));
      for (const k of ['allOf', 'anyOf', 'oneOf']) if (isArr(at(n, k))) rec[k] = at(n, k).items.map(number);
      return i;
    };
    const examples = sites.map(x => ({ line: line(x.v), ptr: file + x.ptr, s: x.s, v: x.v }))
      .sort((a, b) => a.line - b.line || (a.ptr < b.ptr ? -1 : a.ptr > b.ptr ? 1 : 0))
      .map(x => ({ line: x.line, ptr: x.ptr, node: number(x.s), value: value(x.v) }));

    // Rendered text and URLs, with the page of fragment-only links.
    const rendered = ops.some(o => o.pages.length > 0);
    const docPage = rendered ? file : null;
    const homes = new Map(ops.map(o => [o.key, o.home || docPage]));
    const texts = [];
    const walkText = (n, ks, home) => {
      if (isArr(n)) n.items.forEach((x, i) => {
        let h = home;
        if (ks.length === 1 && ks[0] === 'tags') { const nm = text(at(x, 'name')); h = (nm !== undefined && featureOfTag.get(nm)) || docPage; }
        walkText(x, [...ks, i], h);
      });
      else if (isObj(n)) {
        for (const pr of n.items) {
          const k = pr.key.value;
          let h = home;
          if (ks.length === 2 && ks[0] === 'paths' && homes.has(`${String(k).toUpperCase()} ${ks[1]}`)) h = homes.get(`${String(k).toUpperCase()} ${ks[1]}`);
          const v = pr.value;
          if ((k === 'description' || k === 'summary') && v && kindOf(v) === 'str') texts.push({ line: line(v), text: v.value, home: h });
          if (((k === 'url' && ks[ks.length - 1] === 'externalDocs') || k === 'documentationUrl') && v && kindOf(v) === 'str') texts.push({ line: line(v), url: v.value, home: h });
          if (v !== null) walkText(v, [...ks, k], h);
        }
      }
    };
    walkText(root, [], docPage);

    const ver = at(root, 'openapi');
    specs.push({
      file, version: [line(ver), text(ver) ?? ''], refs, components, ops, schemes, tags, examples, nodes,
      pages: [...new Set(ops.flatMap(o => o.pages))], texts,
    });
  }
  return specs;
}
const blank = () => ({ types: [], nullable: false, hasEnum: false, enum: [], props: [], required: [], closed: false,
  addl: null, items: null, minimum: null, maximum: null, allOf: [], anyOf: [], oneOf: [] });

module.exports = { cloud };
