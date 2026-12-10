// Independent verifier, site family: a small JSON parser that records the 1-based line of every value.
// Values: {t:'obj', line, entries:[[key, value]]} | {t:'arr', line, items} | {t:'str'|'num'|'lit', line, v}.
'use strict';

function parseJSON(text) {
  let i = 0, line = 1;
  const ws = () => {
    while (i < text.length) {
      const c = text[i];
      if (c === '\n') { line++; i++; } else if (c === ' ' || c === '\t' || c === '\r') i++; else break;
    }
  };
  const str = () => {
    if (text[i] !== '"') throw new Error(`string expected at line ${line}`);
    i++;
    let v = '';
    while (text[i] !== '"') {
      const c = text[i];
      if (c === undefined) throw new Error('unterminated string');
      if (c === '\\') {
        const e = text[i + 1];
        if (e === 'u') { v += String.fromCharCode(parseInt(text.slice(i + 2, i + 6), 16)); i += 6; continue; }
        v += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[e] ?? e;
        i += 2; continue;
      }
      v += c; i++;
    }
    i++;
    return v;
  };
  const value = () => {
    ws();
    const l = line;
    const c = text[i];
    if (c === '{') {
      i++; const entries = []; ws();
      if (text[i] === '}') { i++; return { t: 'obj', line: l, entries }; }
      for (;;) {
        ws(); const kl = line; const k = str(); ws();
        if (text[i] !== ':') throw new Error(`: expected at line ${line}`);
        i++;
        const v = value(); v.keyLine = kl; entries.push([k, v]); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; break; }
        throw new Error(`, or } expected at line ${line}`);
      }
      return { t: 'obj', line: l, entries };
    }
    if (c === '[') {
      i++; const items = []; ws();
      if (text[i] === ']') { i++; return { t: 'arr', line: l, items }; }
      for (;;) {
        items.push(value()); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; break; }
        throw new Error(`, or ] expected at line ${line}`);
      }
      return { t: 'arr', line: l, items };
    }
    if (c === '"') return { t: 'str', line: l, v: str() };
    const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64));
    if (!m) throw new Error(`value expected at line ${line}`);
    i += m[0].length;
    return { t: /^[-\d]/.test(m[0]) ? 'num' : 'lit', line: l, v: m[0] };
  };
  const v = value();
  ws();
  return v;
}

function get(node, key) {
  if (!node || node.t !== 'obj') return undefined;
  for (const [k, v] of node.entries) if (k === key) return v;
  return undefined;
}

module.exports = { parseJSON, get };
