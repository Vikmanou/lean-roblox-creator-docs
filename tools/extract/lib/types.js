// Type strings of the engine reference (`type`, parameter/return `type`, `type_a`, `type_b`,
// `return_type`) -> the type names they mention (A4 facts). A small recursive-descent parser for
// the Luau-style syntax the reference uses:
//   type  := opt (('|' | '&') opt)*          opt  := atom '?'*
//   atom  := '(' [list] ')' ['->' type]  |  '{' [body] '}'  |  '...' [atom]  |  string literal
//          | Name ['<' list '>']           (Name may be dotted: `Enum.Material`)
//   list  := item (',' item)*              item := [Name ':'] type
//   body  := field ((',' | ';') field)*    field := '[' type ']' ':' type | Name ':' type | type
// Table field names and parameter names are not type references. A string the grammar does not
// accept is reported whole, as one name, so it can never resolve silently.
'use strict';

function lex(s) {
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (s.startsWith('->', i)) { toks.push('->'); i += 2; continue; }
    if (s.startsWith('...', i)) { toks.push('...'); i += 3; continue; }
    if ('(){}[]<>,;:?|&'.includes(c)) { toks.push(c); i++; continue; }
    if (c === '"' || c === "'") {
      const j = s.indexOf(c, i + 1);
      if (j < 0) return null;
      toks.push({ str: s.slice(i, j + 1) }); i = j + 1; continue;
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/.exec(s.slice(i));
    if (!m) return null;
    toks.push({ name: m[0] }); i += m[0].length;
  }
  return toks;
}

// -> [{ enumQual: boolean, name: string }] in source order (duplicates kept), or null.
function parse(s) {
  const toks = lex(s);
  if (!toks || toks.length === 0) return null;
  let p = 0;
  const out = [];
  const peek = () => toks[p];
  const is = t => toks[p] === t;
  const isName = () => toks[p] !== undefined && typeof toks[p] === 'object' && 'name' in toks[p];
  const expect = t => { if (toks[p] !== t) throw 0; p++; };

  function type() {
    opt();
    while (is('|') || is('&')) { p++; opt(); }
  }
  function opt() {
    atom();
    while (is('?')) p++;
  }
  function list(close) {
    if (is(close)) return;
    item();
    while (is(',')) { p++; item(); }
  }
  function item() {
    if (isName() && toks[p + 1] === ':') p += 2;
    type();
  }
  function atom() {
    const t = peek();
    if (t === '(') {
      p++; list(')'); expect(')');
      if (is('->')) { p++; type(); }
    } else if (t === '{') {
      p++;
      if (!is('}')) {
        field();
        while (is(',') || is(';')) { p++; if (is('}')) break; field(); }
      }
      expect('}');
    } else if (t === '...') {
      p++;
      if (isName() || is('(') || is('{')) atom();
    } else if (t !== undefined && typeof t === 'object' && 'str' in t) {
      p++;
    } else if (isName()) {
      const n = t.name; p++;
      if (/^Enum\.[A-Za-z_][A-Za-z0-9_]*$/.test(n)) out.push({ enumQual: true, name: n.slice(5) });
      else out.push({ enumQual: false, name: n });
      if (is('<')) { p++; list('>'); expect('>'); }
    } else throw 0;
  }
  function field() {
    if (is('[')) { p++; type(); expect(']'); expect(':'); type(); return; }
    if (isName() && toks[p + 1] === ':') { p += 2; type(); return; }
    type();
  }

  try { type(); } catch (e) { if (e === 0) return null; throw e; }
  return p === toks.length ? out : null;
}

// Every type string yields at least one name; unparseable strings yield themselves.
function typeNames(s) {
  if (typeof s !== 'string') throw new Error(`type is not a string: ${JSON.stringify(s)}`);
  const r = parse(s);
  return r === null ? [{ enumQual: false, name: s }] : r;
}

module.exports = { typeNames, parse };
