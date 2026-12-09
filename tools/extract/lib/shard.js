// Sharding (MILESTONE.md D9): records grouped by a source-derived key, at most MAX per file.
'use strict';
const MAX = 5000;

// groups: Map key -> records (already in final order). Keys must be Lean identifier components.
function shards(groups) {
  const out = [];
  for (const key of [...groups.keys()].sort()) {
    const rs = groups.get(key);
    if (rs.length <= MAX) { out.push({ name: key, records: rs }); continue; }
    for (let i = 0; i * MAX < rs.length; i++) out.push({ name: `${key}_${i + 1}`, records: rs.slice(i * MAX, (i + 1) * MAX) });
  }
  return out;
}

// Shard key of an engine name: its initial letter, or `Other`.
const initialKey = name => (/^[A-Za-z]/.test(name) ? name[0].toUpperCase() : 'Other');

module.exports = { shards, initialKey, MAX };
