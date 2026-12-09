// Sharding (MILESTONE.md D9, D27): records grouped by a source-derived key, at most MAX weight
// per file (a record's weight counts its nested members and references).
'use strict';
const MAX = 5000;

// groups: Map key -> records (already in final order). Keys must be Lean identifier components.
function shards(groups, weight = () => 1) {
  const out = [];
  for (const key of [...groups.keys()].sort()) {
    const parts = [[]];
    let w = 0;
    for (const r of groups.get(key)) {
      const rw = weight(r);
      if (w + rw > MAX && parts[parts.length - 1].length > 0) { parts.push([]); w = 0; }
      parts[parts.length - 1].push(r); w += rw;
    }
    if (parts.length === 1) out.push({ name: key, records: parts[0] });
    else parts.forEach((rs, i) => out.push({ name: `${key}_${i + 1}`, records: rs }));
  }
  return out;
}

// Shard key of an engine name: its initial letter (upper case), or `Other`.
const initialKey = name => (/^[A-Za-z]/.test(name) ? name[0].toUpperCase() : 'Other');

module.exports = { shards, initialKey, MAX };
