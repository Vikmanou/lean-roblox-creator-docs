// A JSON parser that keeps positions (M7). JSON.parse loses both the line of a value and the
// exact digits of a number (int64 examples exceed doubles), so this one keeps them:
//   { t: 'null'|'bool'|'num'|'str'|'arr'|'obj', line, v }
// where v is the boolean, the number's source text, the string, the element nodes, or the
// object's entries [{ key, keyLine, node }] in document order (a repeated key: the last wins
// for `get`, as in JSON.parse).
'use strict';

const NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

function parse(text) {
  let i = 0, line = 1;
  const err = m => { throw new Error(`json: ${m} at line ${line}`); };
  const ws = () => {
    for (;;) {
      const c = text[i];
      if (c === '\n') { line++; i++; } else if (c === ' ' || c === '\t' || c === '\r') i++; else return;
    }
  };
  const str = () => {
    i++; // opening quote
    let s = '';
    for (;;) {
      const c = text[i];
      if (c === undefined || c === '\n') err('unterminated string');
      if (c === '"') { i++; return s; }
      if (c === '\\') {
        const e = text[i + 1];
        const map = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e === 'u') {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) err('bad \\u escape');
          s += String.fromCharCode(parseInt(hex, 16));
          i += 6;
        } else if (e in map) { s += map[e]; i += 2; } else err('bad escape');
      } else { s += c; i++; }
    }
  };
  const value = () => {
    ws();
    const c = text[i], at = line;
    if (c === '{') {
      i++; const v = []; ws();
      if (text[i] === '}') { i++; return { t: 'obj', line: at, v }; }
      for (;;) {
        ws(); if (text[i] !== '"') err('expected key');
        const keyLine = line, key = str(); ws();
        if (text[i] !== ':') err('expected :'); i++;
        v.push({ key, keyLine, node: value() }); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return { t: 'obj', line: at, v }; }
        err('expected , or }');
      }
    }
    if (c === '[') {
      i++; const v = []; ws();
      if (text[i] === ']') { i++; return { t: 'arr', line: at, v }; }
      for (;;) {
        v.push(value()); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return { t: 'arr', line: at, v }; }
        err('expected , or ]');
      }
    }
    if (c === '"') return { t: 'str', line: at, v: str() };
    for (const [w, t, v] of [['true', 'bool', true], ['false', 'bool', false], ['null', 'null', null]]) {
      if (text.startsWith(w, i)) { i += w.length; return { t, line: at, v }; }
    }
    NUM_RE.lastIndex = i;
    const m = NUM_RE.exec(text);
    if (!m) err('unexpected character');
    i += m[0].length;
    return { t: 'num', line: at, v: m[0] };
  };
  const root = value(); ws();
  if (i !== text.length) err('trailing text');
  return root;
}

// The entry of an object node (the last one with that key), or undefined.
const get = (n, k) => {
  if (!n || n.t !== 'obj') return undefined;
  let out;
  for (const e of n.v) if (e.key === k) out = e.node;
  return out;
};
// Entries of an object node with unique keys (the last wins), in first-occurrence order.
const entries = n => {
  if (!n || n.t !== 'obj') return [];
  const m = new Map();
  for (const e of n.v) m.set(e.key, e);
  return [...m.values()];
};
// The plain JavaScript value (numbers as source text).
const plain = n => n.t === 'arr' ? n.v.map(plain) : n.t === 'obj' ? Object.fromEntries(entries(n).map(e => [e.key, plain(e.node)])) : n.v;

// A number's source text -> [m, e] (value m·10^e as decimal strings), canonical: m has no
// trailing zeros (and e = 0 for zero).
function decimal(src) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(src);
  if (!m) throw new Error(`json: invalid decimal "${src}"`);
  let digits = (m[2] + (m[3] || '')).replace(/^0+(?=\d)/, '');
  let e = BigInt(m[4] || '0') - BigInt((m[3] || '').length);
  if (/^0+$/.test(digits)) return ['0', '0'];
  while (digits.endsWith('0')) { digits = digits.slice(0, -1); e += 1n; }
  return [(m[1] === '-' ? '-' : '') + digits, e.toString()];
}

module.exports = { parse, get, entries, plain, decimal };
