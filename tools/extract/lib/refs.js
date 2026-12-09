// Inline API references in reference text (A12, A13; the page syntax of P1 is the same):
//   `Class.Part`  `Class.Part.Size`  `Class.Players:GetPlayers()`  `Enum.Material.Plastic`
//   `Datatype.CFrame.new()`  `Library.math.floor()`  `Global.LuaGlobals.print()`
// with an optional `|display` suffix and an optional trailing argument list. Only the target
// before `|` matters. A target that is not `Type` or `Type<.|:>Member` is kept whole, so it can
// only resolve if that exact key exists.
'use strict';

const KINDS = { Class: 'class', Datatype: 'datatype', Enum: 'enum', Global: 'global', Library: 'library' };
const RE = /`(Class|Datatype|Enum|Global|Library)\.([^`]*)`/g;

// -> [{ kind, type, member|null }] in order of appearance.
function refsIn(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const m of text.matchAll(RE)) {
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
