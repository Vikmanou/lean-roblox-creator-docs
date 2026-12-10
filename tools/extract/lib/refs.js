// Inline API references in reference text (A12, A13; the page syntax of P1 is the same):
//   `Class.Part`  `Class.Part.Size`  `Class.Players:GetPlayers()`  `Enum.Material.Plastic`
//   `Datatype.CFrame.new()`  `Library.math.floor()`  `Global.LuaGlobals.print()`
// with an optional `|display` suffix and an optional trailing argument list. Only the target
// before `|` matters. A target that is not `Type` or `Type<.|:>Member` is kept whole, so it can
// only resolve if that exact key exists.
'use strict';

const KINDS = { Class: 'class', Datatype: 'datatype', Enum: 'enum', Global: 'global', Library: 'library' };
const RE = /^(Class|Datatype|Enum|Global|Library)\.([\s\S]*)$/;

// The contents of the CommonMark code spans of `text`, in order (M10): a run of n backticks opens
// a span that closes at the next run of exactly n backticks (an opener without one is literal);
// line endings become spaces, and one space is stripped from each end when both ends have one
// and the content is not all spaces (`` ` Class.X ` `` is `Class.X`).
function codeSpans(text) {
  const runs = [...text.matchAll(/`+/g)];
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    const n = runs[i][0].length;
    let j = i + 1;
    while (j < runs.length && runs[j][0].length !== n) j++;
    if (j === runs.length) continue;
    let c = text.slice(runs[i].index + n, runs[j].index).replace(/\r?\n/g, ' ');
    if (c.length >= 2 && c.startsWith(' ') && c.endsWith(' ') && c.trim() !== '') c = c.slice(1, -1);
    out.push(c);
    i = j;
  }
  return out;
}

// -> [{ kind, type, member|null }] in order of appearance.
function refsIn(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const span of codeSpans(text)) {
    const m = RE.exec(span);
    if (!m) continue;
    let target = m[2];
    const bar = target.indexOf('|');
    if (bar >= 0) target = target.slice(0, bar);
    target = target.replace(/\([^()]*\)$/, '');
    const p = /^([A-Za-z0-9_]+)(?:[.:]([A-Za-z0-9_]+))?$/.exec(target);
    out.push(p ? { kind: KINDS[m[1]], type: p[1], member: p[2] ?? null }
               : { kind: KINDS[m[1]], type: target, member: null });
  }
  return out;
}

module.exports = { refsIn, KINDS };
