// Roblox's JSON schemas for the engine YAML (vendor/creator-docs/tools/schemas/engine/*.json)
// as A11 (V7) facts:
//   - enumNodes(file, schema): every schema node with a closed `enum`, by id `<file>#<pointer>`,
//     with its allowed values;
//   - hits(file, schema, doc): every string value in a YAML document that sits at such a node,
//     as { path, node, value }.
// The walker only follows the schema's own structure ($ref, allOf, anyOf, properties, items); it
// does not decide whether a value is allowed. That is the Lean check against the enum bitmaps.
'use strict';

function pointerGet(schema, ptr) {
  if (!ptr.startsWith('#')) throw new Error(`external $ref not supported: ${ptr}`);
  let cur = schema;
  for (const seg of ptr.slice(1).split('/').filter(s => s !== '')) {
    cur = cur?.[seg.replace(/~1/g, '/').replace(/~0/g, '~')];
  }
  if (cur === undefined) throw new Error(`unresolved $ref ${ptr}`);
  return cur;
}

// Follow $ref chains; returns [node, pointer].
function deref(schema, node, ptr) {
  const seen = new Set();
  while (node && typeof node === 'object' && typeof node.$ref === 'string') {
    if (seen.has(node.$ref)) throw new Error(`$ref cycle at ${node.$ref}`);
    seen.add(node.$ref);
    ptr = node.$ref;
    node = pointerGet(schema, ptr);
  }
  return [node, ptr];
}

const esc = k => k.replace(/~/g, '~0').replace(/\//g, '~1');

function enumNodes(file, schema) {
  const out = new Map();
  (function visit(node, ptr) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((n, i) => visit(n, `${ptr}/${i}`)); return; }
    if (Array.isArray(node.enum)) {
      if (!node.enum.every(v => typeof v === 'string')) throw new Error(`${file}${ptr}: non-string enum`);
      out.set(`${file}${ptr}`, node.enum);
    }
    for (const [k, v] of Object.entries(node)) if (k !== 'enum') visit(v, `${ptr}/${esc(k)}`);
  })(schema, '#');
  return out;
}

const jsonType = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? 'number' : typeof v);

function hits(file, schema, doc) {
  const out = [];
  function walk(node, ptr, value, path) {
    [node, ptr] = deref(schema, node, ptr);
    if (!node || typeof node !== 'object') return;
    (node.allOf || []).forEach((s, i) => walk(s, `${ptr}/allOf/${i}`, value, path));
    (node.anyOf || []).forEach((s, i) => {
      const [d] = deref(schema, s, `${ptr}/anyOf/${i}`);
      // Only branches whose declared type admits the value (e.g. skip `{type: null}` for strings).
      if (d && (d.type === undefined || d.type === jsonType(value) || (d.type === 'integer' && Number.isInteger(value))))
        walk(s, `${ptr}/anyOf/${i}`, value, path);
    });
    if (Array.isArray(node.enum) && typeof value === 'string') out.push({ path, node: `${file}${ptr}`, value });
    if (Array.isArray(value) && node.items && !Array.isArray(node.items)) {
      value.forEach((v, i) => walk(node.items, `${ptr}/items`, v, [...path, i]));
    } else if (value && typeof value === 'object' && !Array.isArray(value) && node.properties) {
      for (const [k, v] of Object.entries(value)) {
        if (Object.prototype.hasOwnProperty.call(node.properties, k)) walk(node.properties[k], `${ptr}/properties/${esc(k)}`, v, [...path, k]);
      }
    }
  }
  walk(schema, '#', doc, []);
  return out;
}

module.exports = { enumNodes, hits };
