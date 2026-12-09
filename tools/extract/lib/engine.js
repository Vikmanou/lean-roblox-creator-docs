// Stage 1 for the engine reference: content/en-us/reference/engine/<kind>/<Name>.yaml plus
// Roblox's schemas -> a model of names and plain facts (strings, lengths, positions). No check
// logic: whether a fact is a fault is decided in Lean (D4).
'use strict';
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { typeNames } = require('./types');
const { refsIn } = require('./refs');
const schemaLib = require('./schema');
const { yamlBlocks, isLua } = require('./pages');

const ENGINE = 'content/en-us/reference/engine/';
// Type kinds, in id order (Lean: CreatorDocs.Api.Kind).
const KINDS = [
  { code: 0, dir: 'classes', key: 'class', shard: 'Class', schema: 'classes.json' },
  { code: 1, dir: 'datatypes', key: 'datatype', shard: 'Datatype', schema: 'datatypes.json' },
  { code: 2, dir: 'enums', key: 'enum', shard: 'Enum', schema: 'enums.json' },
  { code: 3, dir: 'globals', key: 'global', shard: 'Global', schema: 'globals.json' },
  { code: 4, dir: 'libraries', key: 'library', shard: 'Library', schema: 'libraries.json' },
];
// Member kinds, in id order (Lean: CreatorDocs.Api.MemberKind).
const MEMBER_KINDS = ['properties', 'methods', 'events', 'callbacks', 'functions', 'constructors',
  'constants', 'math_operations', 'items'];
// Reference fields (Lean: CreatorDocs.Api.Field).
const FIELD = { summary: 0, description: 1, deprecation_message: 2 };

// Trimmed length in code points (0 if absent).
const textLen = v => (typeof v === 'string' ? [...v.trim()].length : 0);

function strList(where, key, v) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every(x => typeof x === 'string')) throw new Error(`${where}: ${key} is not a list of strings`);
  return v;
}

// `Owner.Name` / `Owner:Name` -> { qual, sep, short }; sep 0 = none, 1 = '.', 2 = ':'. Split at
// the last separator; names may contain spaces (Studio settings: `Studio.Active Color`).
function splitName(name) {
  const i = Math.max(name.lastIndexOf('.'), name.lastIndexOf(':'));
  if (i > 0) {
    const qual = name.slice(0, i), short = name.slice(i + 1);
    if (short !== '' && !/[.:]/.test(short)) return { qual, sep: name[i] === '.' ? 1 : 2, short };
  }
  return { qual: null, sep: 0, short: name };
}

function refsOf(fields) {
  // fields: [[fieldCode, text]]; dedupe by (field, target) keeping the first occurrence.
  const out = [], seen = new Set();
  for (const [field, text] of fields) {
    for (const r of refsIn(text)) {
      const k = `${field}\0${r.kind}\0${r.type}\0${r.member}`;
      if (!seen.has(k)) { seen.add(k); out.push({ field, ...r }); }
    }
  }
  return out;
}

function parseEngine(src, files) {
  const schemaDir = path.join(src, 'tools', 'schemas', 'engine');
  const schemas = new Map(KINDS.map(k => [k.schema, JSON.parse(fs.readFileSync(path.join(schemaDir, k.schema), 'utf8'))]));
  const enumNodes = new Map();
  for (const [file, s] of schemas) for (const [id, vals] of schemaLib.enumNodes(file, s)) enumNodes.set(id, vals);

  const types = [];
  for (const kind of KINDS) {
    for (const rel of files.filter(f => f.startsWith(ENGINE + kind.dir + '/') && f.endsWith('.yaml'))) {
      const raw = fs.readFileSync(path.join(src, rel), 'utf8');
      const doc = yaml.load(raw);
      if (doc === null || typeof doc !== 'object' || typeof doc.name !== 'string') throw new Error(`${rel}: no name`);
      const t = {
        kind: kind.code, kindKey: kind.key, name: doc.name, file: path.posix.basename(rel, '.yaml'),
        inherits: strList(rel, 'inherits', doc.inherits), descendants: strList(rel, 'descendants', doc.descendants),
        tags: strList(rel, 'tags', doc.tags), depLen: textLen(doc.deprecation_message), summaryLen: textLen(doc.summary),
        values: [], members: [],
        refs: refsOf([[0, doc.summary], [1, doc.description], [2, doc.deprecation_message]]),
      };
      const byPath = new Map();
      MEMBER_KINDS.forEach((mk, mkind) => {
        const arr = doc[mk];
        if (arr === undefined || arr === null) return;
        if (!Array.isArray(arr)) throw new Error(`${rel}: ${mk} is not a list`);
        arr.forEach((m, i) => {
          if (!m || typeof m.name !== 'string' || m.name === '') throw new Error(`${rel}: ${mk}[${i}] has no name`);
          const sp = mkind === 8 ? { qual: null, sep: 0, short: m.name } : splitName(m.name);
          const tys = [m.type, m.type_a, m.type_b, m.return_type,
            ...(m.parameters || []).map(p => p.type), ...(m.returns || []).map(r => r.type)].filter(x => x !== undefined && x !== null);
          let value = null;
          if (mkind === 8) {
            if (!Number.isSafeInteger(m.value) || m.value < 0) throw new Error(`${rel}: item ${m.name} value ${m.value} is not a Nat`);
            value = m.value;
          }
          const mem = {
            mkind, name: m.name, ...sp, tags: strList(rel, `${m.name}.tags`, m.tags),
            depLen: textLen(m.deprecation_message), summaryLen: textLen(m.summary),
            types: tys.flatMap(typeNames), values: [], value,
            refs: refsOf([[0, m.summary], [1, m.description], [2, m.deprecation_message],
              ...(m.parameters || []).map(p => [0, p.summary]), ...(m.returns || []).map(r => [0, r.summary])]),
          };
          t.members.push(mem);
          byPath.set(`${mk}\0${i}`, mem);
        });
      });
      // Luau code blocks of the file's text, with the member that holds each (M5).
      const yb = yamlBlocks(raw, MEMBER_KINDS);
      for (const mk of MEMBER_KINDS) {
        const n = Array.isArray(doc[mk]) ? doc[mk].length : 0;
        if ((yb.items.get(mk) || 0) !== n) throw new Error(`${rel}: ${mk} has ${n} entries but ${yb.items.get(mk) || 0} list items`);
      }
      t.path = rel;
      t.blocks = yb.blocks.filter(b => isLua(b.lang)).map(b => ({
        line: b.line, code: b.code, owner: b.member ? byPath.get(`${b.member.section}\0${b.member.index}`) : null,
      }));
      for (const h of schemaLib.hits(kind.schema, schemas.get(kind.schema), doc)) {
        const owner = h.path.length >= 2 && typeof h.path[1] === 'number' ? byPath.get(`${h.path[0]}\0${h.path[1]}`) : undefined;
        (owner || t).values.push({ node: h.node, value: h.value });
      }
      types.push(t);
    }
  }
  return { types, enumNodes };
}

// Ancestor chains and ranks of classes (by name), following the first `inherits` entry.
function classTables(types) {
  const classes = new Map(types.filter(t => t.kind === 0).map(t => [t.name, t]));
  const chain = name => {
    const out = [], seen = new Set();
    for (let n = name; n !== undefined && classes.has(n) && !seen.has(n); n = classes.get(n).inherits[0]) {
      seen.add(n); out.push(n);
    }
    return out;
  };
  // Rank witness (A2): 1 + the largest rank of a defined parent; cycles get an arbitrary rank
  // and are then rejected by the kernel.
  const rank = new Map(), onStack = new Set();
  const rankOf = n => {
    if (rank.has(n)) return rank.get(n);
    if (onStack.has(n)) return 0;
    onStack.add(n);
    let r = 0;
    for (const p of classes.get(n).inherits) if (classes.has(p)) r = Math.max(r, rankOf(p) + 1);
    onStack.delete(n); rank.set(n, r);
    return r;
  };
  for (const n of classes.keys()) rankOf(n);
  return { classes, chain, rank };
}

module.exports = { parseEngine, classTables, splitName, KINDS, MEMBER_KINDS, FIELD };
