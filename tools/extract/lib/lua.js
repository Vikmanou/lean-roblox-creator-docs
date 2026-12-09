// Lexical scan of Luau code blocks (M5: P3–P7, V6). No Luau semantics: a token stream, a count
// of the places each name is bound, and five fixed patterns. Every use found is reported with
// its line; whether it is a fault is decided in Lean (D4).
//
// Patterns (`free` = a name with no binding in the block, not after `.`/`:`):
//   0 service      `:GetService("X")` / `:FindService("X")`                 -> class:X
//   1 instanceNew  `Instance.new("X"` (Instance free)                        -> class:X
//   2 enum         `Enum.A` / `Enum.A.B` (Enum free)                         -> enum:A / enum:A.B
//   3 member       `R:M` on a receiver of known class, `D.m` / `D:m` on a free datatype or
//                  library name                                             -> candidate keys
//   4 global       `f(` for a free name f that a global type defines        -> candidate keys
// A receiver of known class is `game:GetService("X")` itself, a name bound exactly once in the
// block, by `local V = <receiver of known class>`, or a free global of class type (`game`,
// `workspace`, from the globals reference).
'use strict';

const KEYWORDS = new Set(['and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
  'continue']);
const PUNCT = ['...', '..=', '//=', '::', '->', '==', '~=', '<=', '>=', '..', '+=', '-=', '*=', '/=',
  '%=', '^=', '//'];

// -> [{ t: 'name'|'string'|'number'|'punct', v, line }]; comments are dropped. Never throws:
// snippets need not be valid Luau.
function lex(src, line0 = 1) {
  const out = [];
  let i = 0, line = line0;
  const n = src.length;
  const longOpen = j => { // `[`, `=`*, `[` at j -> level, else -1
    if (src[j] !== '[') return -1;
    let k = j + 1;
    while (src[k] === '=') k++;
    return src[k] === '[' ? k - j - 1 : -1;
  };
  const skipLong = (j, level) => { // j just after the opening bracket -> index after the close
    const close = ']' + '='.repeat(level) + ']';
    const e = src.indexOf(close, j);
    const end = e < 0 ? n : e + close.length;
    for (let k = j; k < end; k++) if (src[k] === '\n') line++;
    return end;
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (c === '-' && src[i + 1] === '-') {
      const lv = longOpen(i + 2);
      if (lv >= 0) { i = skipLong(i + 2 + lv + 2, lv); continue; }
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    const startLine = line;
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, v = '';
      while (j < n && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < n) {
          const e = src[j + 1];
          const map = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v', '\\': '\\', '"': '"', "'": "'", '`': '`' };
          if (e in map) { v += map[e]; j += 2; continue; }
          if (e === '\n') { v += '\n'; line++; j += 2; continue; }
          v += src[j]; j++; continue;
        }
        v += src[j]; j++;
      }
      out.push({ t: c === '`' ? 'istring' : 'string', v, line: startLine });
      i = j < n && src[j] === c ? j + 1 : j;
      continue;
    }
    if (c === '[') {
      const lv = longOpen(i);
      if (lv >= 0) {
        const s = i + lv + 2;
        const close = src.indexOf(']' + '='.repeat(lv) + ']', s); // unclosed: to the end
        out.push({ t: 'string', v: src.slice(s, close < 0 ? n : close), line: startLine });
        i = skipLong(s, lv);
        continue;
      }
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: 'name', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[0-9A-Za-z_.]/.test(src[j])) j++;
      out.push({ t: 'number', v: src.slice(i, j), line });
      i = j;
      continue;
    }
    const p = PUNCT.find(q => src.startsWith(q, i));
    const v = p || c;
    out.push({ t: 'punct', v, line });
    i += v.length;
  }
  return out;
}

const isName = (tok, v) => tok !== undefined && tok.t === 'name' && (v === undefined || tok.v === v);
const isP = (tok, v) => tok !== undefined && tok.t === 'punct' && tok.v === v;
const isId = tok => isName(tok) && !KEYWORDS.has(tok.v);
// The token after a callee: `(`, a string literal or a table constructor.
const isCall = tok => isP(tok, '(') || isP(tok, '{') || (tok !== undefined && tok.t === 'string');

// Number of binding occurrences of each name: `local a, b`, `local function f`, `function f`,
// parameters, `for a, b`, and assignment targets `a =` / `a, b =` (compound too).
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '^=', '..=', '//=']);
function bindings(toks) {
  const count = new Map();
  const bind = v => count.set(v, (count.get(v) || 0) + 1);
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    if (isName(tk, 'local') && isName(toks[i + 1], 'function')) {
      continue; // the `function` keyword next binds the name and the parameters
    } else if (isName(tk, 'local') || isName(tk, 'for')) {
      let j = i + 1;
      while (isId(toks[j])) {
        bind(toks[j].v); j++;
        if (isP(toks[j], ':')) { // type annotation: skip to `,` / `=` / `in` at bracket depth 0
          let depth = 0; j++;
          while (j < toks.length) {
            const x = toks[j];
            if (depth <= 0 && (isP(x, ',') || isP(x, '=') || isName(x, 'in') || x.line !== toks[j - 1].line)) break;
            if (isP(x, '(') || isP(x, '{') || isP(x, '<') || isP(x, '[')) depth++;
            else if (isP(x, ')') || isP(x, '}') || isP(x, '>') || isP(x, ']')) depth--;
            j++;
          }
        }
        if (isP(toks[j], ',')) j++; else break;
      }
      i = j - 1;
    } else if (isName(tk, 'function')) {
      let j = i + 1;
      if (isId(toks[j]) && !isP(toks[j + 1], '.') && !isP(toks[j + 1], ':')) bind(toks[j].v);
      while (j < toks.length && !isP(toks[j], '(')) j++;
      for (j++; j < toks.length && !isP(toks[j], ')'); j++) {
        if (isId(toks[j]) && (isP(toks[j - 1], '(') || isP(toks[j - 1], ','))) bind(toks[j].v);
      }
      i = j;
    } else if (isId(tk) && !isP(toks[i - 1], '.') && !isP(toks[i - 1], ':')) {
      let j = i;
      const targets = [];
      while (isId(toks[j])) {
        targets.push(toks[j].v); j++;
        if (isP(toks[j], ',')) j++; else break;
      }
      if (toks[j] && toks[j].t === 'punct' && ASSIGN.has(toks[j].v)) { targets.forEach(bind); i = j; }
    }
  }
  return count;
}

// ctx: { isDatatype(n), isLibrary(n), globalClass(n) -> class name | undefined,
//        globalFunction(n) -> bool }
// -> [{ line, kind, target: { kind: 'class'|'enum'|..., type, member|null } }]
function usesIn(code, line0, ctx) {
  const toks = lex(code, line0);
  const bound = bindings(toks);
  const free = i => isId(toks[i]) && !bound.has(toks[i].v) && !isP(toks[i - 1], '.') && !isP(toks[i - 1], ':');
  const out = [];
  const str = j => (toks[j] && toks[j].t === 'string' ? toks[j].v : null);
  // Argument string of a call at j (`(` "X" or "X" directly).
  const argStr = j => (isP(toks[j], '(') ? str(j + 1) : str(j));
  // Receiver class of the expression ending at index e (inclusive), and where it starts.
  const vars = new Map(); // name bound once -> class
  const serviceCallAt = e => { // `<x>:GetService("X")` ending at e -> X
    // e is `)` closing, or the string itself
    let s = e;
    if (isP(toks[e], ')')) s = e - 1;
    if (!(toks[s] && toks[s].t === 'string')) return null;
    let k = s - 1;
    if (isP(toks[k], '(')) k--;
    if (isName(toks[k], 'GetService') && isP(toks[k - 1], ':')) return toks[s].v;
    return null;
  };
  // First pass: `local V = <class receiver>` with V bound once.
  for (let i = 0; i < toks.length; i++) {
    if (!isName(toks[i], 'local') || !isId(toks[i + 1]) || !isP(toks[i + 2], '=')) continue;
    const v = toks[i + 1].v;
    if (bound.get(v) !== 1) continue;
    // RHS: `game:GetService("X")` exactly, ending the statement (next token not a suffix).
    const a = i + 3;
    let cls = null, end = -1;
    if (isId(toks[a]) && isP(toks[a + 1], ':') && isName(toks[a + 2], 'GetService')) {
      if (isP(toks[a + 3], '(') && str(a + 4) !== null && isP(toks[a + 5], ')')) { cls = str(a + 4); end = a + 5; }
      else if (str(a + 3) !== null) { cls = str(a + 3); end = a + 3; }
    } else if (free(a) && ctx.globalClass(toks[a].v)) { cls = ctx.globalClass(toks[a].v); end = a; }
    if (cls === null) continue;
    const nx = toks[end + 1];
    if (nx && (isP(nx, '.') || isP(nx, ':') || isP(nx, '(') || isP(nx, '[') || nx.t === 'string' || isP(nx, '{'))) continue;
    vars.set(v, cls);
  }
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    if (tk.t !== 'name') continue;
    // 0: :GetService("X") / :FindService("X")
    if ((tk.v === 'GetService' || tk.v === 'FindService') && isP(toks[i - 1], ':')) {
      const s = argStr(i + 1);
      if (s !== null) out.push({ line: tk.line, kind: 0, target: { kind: 'class', type: s, member: null } });
      continue;
    }
    if (!free(i)) continue;
    // 1: Instance.new("X"
    if (tk.v === 'Instance' && isP(toks[i + 1], '.') && isName(toks[i + 2], 'new')) {
      const s = argStr(i + 3);
      if (s !== null) out.push({ line: tk.line, kind: 1, target: { kind: 'class', type: s, member: null } });
      continue;
    }
    // 2: Enum.A[.B]
    if (tk.v === 'Enum' && isP(toks[i + 1], '.') && isName(toks[i + 2])) {
      const a = toks[i + 2].v;
      const b = isP(toks[i + 3], '.') && isName(toks[i + 4]) ? toks[i + 4].v : null;
      out.push({ line: tk.line, kind: 2, target: { kind: 'enum', type: a, member: b } });
      continue;
    }
    // 3: datatype / library members
    if ((isP(toks[i + 1], '.') || (isP(toks[i + 1], ':') && isCall(toks[i + 3]))) && isName(toks[i + 2])) {
      if (ctx.isDatatype(tk.v)) { out.push({ line: tk.line, kind: 3, target: { kind: 'datatype', type: tk.v, member: toks[i + 2].v } }); continue; }
      if (ctx.isLibrary(tk.v)) { out.push({ line: tk.line, kind: 3, target: { kind: 'library', type: tk.v, member: toks[i + 2].v } }); continue; }
    }
    // 4: f( for a global function name
    if (isCall(toks[i + 1]) && ctx.globalFunction(tk.v)) {
      out.push({ line: tk.line, kind: 4, target: { kind: 'global', type: null, member: tk.v } });
    }
  }
  // 3: method calls on receivers of known class: `R:M` where R is a bound var, a free class
  // global, or `…:GetService("X")`.
  for (let i = 1; i < toks.length; i++) {
    if (!isP(toks[i], ':') || !isName(toks[i + 1])) continue;
    const r = i - 1;
    let cls = null;
    if (isId(toks[r]) && !isP(toks[r - 1], '.') && !isP(toks[r - 1], ':')) {
      if (vars.has(toks[r].v)) cls = vars.get(toks[r].v);
      else if (free(r) && ctx.globalClass(toks[r].v)) cls = ctx.globalClass(toks[r].v);
    } else {
      cls = serviceCallAt(r);
    }
    if (cls === null || !isCall(toks[i + 2])) continue;
    out.push({ line: toks[i + 1].line, kind: 3, target: { kind: 'class', type: cls, member: toks[i + 1].v } });
  }
  return out;
}

module.exports = { lex, bindings, usesIn };
