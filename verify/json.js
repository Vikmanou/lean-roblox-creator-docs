// Independent verifier: line-tracking JSON parser shared by verify/site.js and verify/cloud.js.
// Records the 1-based line of every value and object key, validates \uXXXX escapes, preserves
// exact decimal values (BigInt mantissa + exponent), and uses last-key-wins semantics matching JSON.parse.
'use strict';

const NUM_RE = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;

function parse(text) {
  let i = 0, line = 1;
  const n = text.length;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  function ws() {
    while (i < n) {
      const c = text[i];
      if (c === '\n') { line++; i++; }
      else if (c === ' ' || c === '\t' || c === '\r') i++;
      else break;
    }
  }
  function err(m) { throw new Error(`JSON ${m} at line ${line} offset ${i}`); }
  function str() {
    if (text[i] !== '"') err('expected string');
    i++;
    let out = '';
    for (;;) {
      if (i >= n) err('unterminated string');
      const c = text[i];
      if (c === '"') { i++; return out; }
      if (c === '\n') err('newline in string');
      if (c === '\\') {
        const e = text[i + 1];
        i += 2;
        switch (e) {
          case '"': out += '"'; break;
          case '\\': out += '\\'; break;
          case '/': out += '/'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'u': {
            const h = text.slice(i, i + 4);
            if (!/^[0-9a-fA-F]{4}$/.test(h)) err('bad \\u escape');
            out += String.fromCharCode(parseInt(h, 16)); i += 4; break;
          }
          default: err('bad escape');
        }
      } else { out += c; i++; }
    }
  }
  function value() {
    ws();
    const l = line, c = text[i];
    if (c === '{') {
      i++; const entries = [];
      ws();
      if (text[i] === '}') { i++; return { t: 'object', line: l, entries }; }
      for (;;) {
        ws(); const kl = line; const k = str(); ws();
        if (text[i] !== ':') err('expected :'); i++;
        const v = value(); entries.push({ key: k, keyLine: kl, value: v });
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return { t: 'object', line: l, entries }; }
        err('expected , or }');
      }
    }
    if (c === '[') {
      i++; const items = [];
      ws();
      if (text[i] === ']') { i++; return { t: 'array', line: l, items }; }
      for (;;) {
        items.push(value()); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return { t: 'array', line: l, items }; }
        err('expected , or ]');
      }
    }
    if (c === '"') return { t: 'string', line: l, v: str() };
    if (text.startsWith('true', i)) { i += 4; return { t: 'bool', line: l, v: true }; }
    if (text.startsWith('false', i)) { i += 5; return { t: 'bool', line: l, v: false }; }
    if (text.startsWith('null', i)) { i += 4; return { t: 'null', line: l, v: null }; }
    NUM_RE.lastIndex = i;
    const m = NUM_RE.exec(text);
    if (!m) err('unexpected token');
    i += m[0].length;
    return { t: 'number', line: l, raw: m[0], num: decimal(m[0]) };
  }
  const v = value(); ws();
  if (i !== n) err('trailing content');
  return v;
}

// exact decimal m * 10^e (BigInt mantissa), normalised so m has no trailing zeros (m=0 -> e=0)
function decimal(raw) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) throw new Error(`JSON invalid decimal "${raw}"`);
  const digits = m[2] + (m[3] || '');
  let e = (m[4] ? parseInt(m[4], 10) : 0) - (m[3] ? m[3].length : 0);
  let mant = BigInt(digits);
  if (mant === 0n) return { m: 0n, e: 0 };
  while (mant % 10n === 0n) { mant /= 10n; e++; }
  return { m: m[1] ? -mant : mant, e };
}

// Last-key-wins lookup, matching JSON.parse.
function get(node, key) {
  if (!node || node.t !== 'object') return undefined;
  let out;
  for (const en of node.entries) if (en.key === key) out = en.value;
  return out;
}

function plain(node) {
  switch (node.t) {
    case 'object': { const o = {}; for (const e of node.entries) o[e.key] = plain(e.value); return o; }
    case 'array': return node.items.map(plain);
    case 'number': return Number(node.raw);
    default: return node.v;
  }
}

module.exports = { parse, decimal, get, plain };
