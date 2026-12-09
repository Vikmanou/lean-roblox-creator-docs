// Interning (MILESTONE.md D6): per entity kind, every defined or referenced name gets a dense
// Nat id. Ids follow the sorted order of the names (JS code-unit order), so they depend only on
// the set of names, never on traversal order.
'use strict';

class Interner {
  constructor() { this.names = new Set(); this.ids = null; }
  add(name) {
    if (this.ids) throw new Error('interner is frozen');
    if (typeof name !== 'string' || name === '') throw new Error(`bad name: ${JSON.stringify(name)}`);
    this.names.add(name);
  }
  freeze() {
    this.table = [...this.names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    this.ids = new Map(this.table.map((n, i) => [n, i]));
    return this;
  }
  id(name) {
    const i = this.ids.get(name);
    if (i === undefined) throw new Error(`not interned: ${name}`);
    return i;
  }
}

module.exports = { Interner };
