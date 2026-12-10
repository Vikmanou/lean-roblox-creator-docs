// Data mutants for scripts/mutate.sh (MILESTONE.md D14, Family DoD (e)).
//
// Each mutant edits the extracted facts (ids only, no new names) before tools/extract emits
// Gen/, so it introduces or removes exactly one fault of one check. `lake build` must then fail,
// and the failures must include the shard theorem of that check (`expect`). Every mutant picks
// its target from the data, so it applies whatever the pinned source contains.
//
// Used only when CREATOR_DOCS_MUTANT=<name> is set for tools/extract/index.js.
'use strict';

// Small shards first (libraries, globals, enums, datatypes, then classes): a mutant there
// rebuilds few modules.
const order = facts => [...facts.api.shards].reverse();
// First (shard, type) satisfying pred.
function findType(facts, pred) {
  for (const s of order(facts)) for (const t of s.records) if (pred(t, s)) return { s, t };
  throw new Error('mutant: no target in the data');
}
function findMember(facts, pred) {
  for (const s of order(facts)) for (const t of s.records) for (const m of t.members) if (pred(m, t, s)) return { s, t, m };
  throw new Error('mutant: no target in the data');
}
const thm = (check, s) => `${check}_${s.kind}_${s.name}`;
const has = (bits, i) => bits.includes(i);

// Pages (M5): the first (shard, page, entry) satisfying pred, small shards first.
const pageOrder = facts => [...facts.pages.shards].sort((a, b) => a.records.length - b.records.length || (a.name < b.name ? -1 : 1));
function findRef(facts, pred) {
  for (const s of pageOrder(facts)) for (const p of s.records) for (const r of p.refs) if (pred(r)) return { s, r };
  throw new Error('mutant: no target in the data');
}
function findUse(facts, pred) {
  for (const s of pageOrder(facts)) for (const p of s.records) for (const b of p.blocks) for (const u of b.uses) if (pred(u, b)) return { s, u };
  throw new Error('mutant: no target in the data');
}
const pthm = (check, s) => `${check}_${s.name}`;
// A key that is interned but not defined (the literal of some unresolved reference).
function undefinedKey(f) {
  const key = new Set(f.api.defined.key);
  for (let k = 0; k < f.names.apiKey.length; k++) if (!key.has(k)) return k;
  throw new Error('mutant: every key is defined');
}
const resolves = (f, cs) => { const key = new Set(f.api.defined.key); return cs.find(k => key.has(k)); };

// Site structure (M6): the first (shard, record) satisfying pred, small shards first.
const smallFirst = shards => [...shards].sort((a, b) => a.records.length - b.records.length || (a.name < b.name ? -1 : 1));
function findSite(f, pred) {
  for (const s of smallFirst(f.site.shards)) for (const r of s.records) if (pred(r)) return { s, r };
  throw new Error('mutant: no target in the data');
}
function findNav(f, pred) {
  for (const s of smallFirst(f.nav.shards)) for (const n of s.records) if (pred(n)) return { s, n };
  throw new Error('mutant: no target in the data');
}
const defTargets = f => new Set(f.site.targets);
const undefinedTarget = f => { const d = defTargets(f); for (let k = 0; k < f.names.target.length; k++) if (!d.has(k)) return k; throw new Error('mutant: every target exists'); };
const resolvesTo = (f, l) => { const d = defTargets(f); return l[1].find(c => d.has(c)); };
const siteRecs = f => f.site.shards.flatMap(s => s.records);
// Make one link of a list resolve to nothing.
const breakLink = (f, key, kind) => {
  const { s, r } = findSite(f, r => (kind === undefined || r.kind === kind) && r[key].some(l => resolvesTo(f, l) !== undefined));
  const l = r[key].find(l => resolvesTo(f, l) !== undefined);
  l[1] = [undefinedTarget(f)]; l[2] = [];
  return s;
};
const breakNav = (f, key, check) => {
  const { s, n } = findNav(f, n => n[key].some(l => resolvesTo(f, l) !== undefined));
  n[key].find(l => resolvesTo(f, l) !== undefined)[1] = [undefinedTarget(f)];
  return pthm(check, s);
};

// Open Cloud (M7): documents in shard order, small first; `spec` finds the first matching one.
const cloudShards = f => smallFirst(f.cloud.shards);
function findSpec(f, pred) {
  for (const s of cloudShards(f)) { const sp = s.records[0]; if (pred(sp)) return { s, sp }; }
  throw new Error('mutant: no OpenAPI document matches');
}
// A `cloudName` id that is none of `taken`.
const freeName = (f, taken) => { const t = new Set(taken); const k = f.names.cloudName.findIndex((_, i) => !t.has(i)); if (k < 0) throw new Error('mutant: no free cloudName'); return k; };
const schemeOf = (sp, n) => sp.schemes.find(x => x[0] === n);

// M8 facts: mentions [file, line, unit, value, subject], relations [rel, file, line, args],
// quotes [quote, file, line], apis [key, fields, documented]; one shard each.
const fname = (f, i) => f.names.fact[i];
const NINES = ['999', '0'];
const ruleOf = (f, sb) => { const b = f.facts.bindings.find(x => x[0] === sb); return b ? b[1] : 0; };
// A mention of a subject bound to model rule `r` (0: unbound), not a subject's F2 reference.
function boundMention(f, r) {
  const refs = new Set(f.facts.sources.map(([sb, file]) => `${sb}:${file}`));
  const isRef = m => refs.has(`${m[4]}:${m[0]}`) && f.facts.mentions.find(x => x[4] === m[4] && x[0] === m[0]) === m;
  const m = f.facts.mentions.find(m => m[4] !== null && ruleOf(f, m[4]) === r && !isRef(m) && m[3][0] !== NINES[0]);
  if (!m) throw new Error(`mutant: no mention for rule ${r}`);
  return m;
}
const valueMutant = (r, check) => f => { boundMention(f, r)[3] = NINES; return `${check}_Mentions`; };
// An instance of a relation of model rule `r` the model accepts: its last number becomes 999.
const exampleMutant = (r, check) => f => {
  const pr = new Map(f.facts.predicates.map(p => [p[0], p[1]]));
  const x = f.facts.relations.find(x => pr.get(x[0]) === r && x[3][0] !== null && !fname(f, x[0]).endsWith('localExamplePrice'));
  if (!x) throw new Error(`mutant: no relation for rule ${r}`);
  const k = x[3].length - 1 - [...x[3]].reverse().findIndex(a => a !== null);
  x[3][k] = NINES;
  return `${check}_Relations`;
};

const mutants = {
  'f1-unclassified': f => { boundMention(f, 1)[4] = null; return 'mentionUnclassified_Mentions'; },
  'f2-disagree': f => { boundMention(f, 0)[3] = NINES; return 'factDisagree_Mentions'; },
  'r0-quote': f => { f.facts.quotes[0][2] = 0; return 'quoteMissing_Quotes'; },
  'r1-value': valueMutant(1, 'marketplaceValue'),
  'r1-example': exampleMutant(1, 'marketplaceExample'),
  'r2-value': valueMutant(2, 'devexValue'),
  'r2-example': exampleMutant(2, 'devexExample'),
  'r3-value': valueMutant(3, 'paidRandomValue'),
  'r3-example': exampleMutant(3, 'paidRandomExample'),
  'r3-api': f => { f.facts.apis[0][2] = []; return 'paidRandomApi_Apis'; },
  'r5-value': valueMutant(5, 'accessValue'),
  'r5-example': exampleMutant(5, 'accessExample'),
  'r7-value': valueMutant(7, 'ageValue'),
  'o0-version': f => {
    const { s, sp } = findSpec(f, () => true);
    sp.version[1] = freeName(f, f.cloud.supportedVersion);
    return pthm('specVersionUnsupported', s);
  },
  'o1-ref': f => {
    const { s, sp } = findSpec(f, sp => sp.refs.length > 0 && sp.ops.length > 0);
    sp.refs[0][1] = sp.ops[0].key; // an operation key is no component
    return pthm('specRefUnresolved', s);
  },
  'o1-kind': f => {
    const { s, sp } = findSpec(f, sp => sp.refs.some(r => r[2] !== 9));
    const r = sp.refs.find(r => r[2] !== 9);
    r[3] = (r[2] + 1) % 9;
    return pthm('specRefKindMismatch', s);
  },
  'o2-duplicate': f => {
    const { s, sp } = findSpec(f, sp => sp.ops.filter(o => o.opId !== null).length >= 2);
    const [a, b] = sp.ops.filter(o => o.opId !== null);
    b.opId = a.opId;
    return pthm('operationIdDuplicate', s);
  },
  'o2-conflict': f => {
    // An operation that another document shares by operationId changes its method.
    const all = f.cloud.shards.map(s => s.records[0]);
    const shared = (sp, o) => o.opId !== null && all.some(q => q !== sp && q.ops.some(p => p.opId === o.opId));
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => shared(sp, o)));
    const o = sp.ops.find(o => shared(sp, o));
    o.method = (o.method + 1) % 8;
    return pthm('operationIdConflict', s);
  },
  'o2-ordering': f => {
    const { s, sp } = findSpec(f, sp => sp.tags.length > 0);
    sp.tags[0][2] = [...sp.tags[0][2], freeName(f, sp.ops.map(o => o.name).filter(x => x !== null))];
    return pthm('tagOrderingMismatch', s);
  },
  'o3-undeclared': f => {
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.decl.length > 0));
    sp.ops.find(o => o.decl.length > 0).decl.shift();
    return pthm('pathParamUndeclared', s);
  },
  'o3-unused': f => {
    const { s, sp } = findSpec(f, sp => sp.ops.length > 0);
    const o = sp.ops[0];
    o.decl.push([o.line, freeName(f, o.tmpl)]);
    return pthm('pathParamUnused', s);
  },
  'o4-scheme': f => {
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.security.length > 0));
    sp.ops.find(o => o.security.length > 0).security[0][1] = freeName(f, sp.schemes.map(x => x[0]));
    return pthm('securitySchemeUndefined', s);
  },
  'o4-scope-invalid': f => {
    const ok = (sp, r) => { const sc = schemeOf(sp, r[1]); return sc && !sc[1] && r[2].length === 0; };
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.security.some(r => ok(sp, r))));
    sp.ops.flatMap(o => o.security).find(r => ok(sp, r))[2].push(0);
    return pthm('securityScopeInvalid', s);
  },
  'o4-scope-undeclared': f => {
    const ok = (sp, r) => { const sc = schemeOf(sp, r[1]); return sc && sc[1] && r[2].every(x => sc[2].includes(x)); };
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.security.some(r => ok(sp, r))));
    const r = sp.ops.flatMap(o => o.security).find(r => ok(sp, r));
    r[2].push(freeName(f, schemeOf(sp, r[1])[2]));
    return pthm('securityScopeUndeclared', s);
  },
  'o5-code': f => {
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.responses.length > 0));
    sp.ops.find(o => o.responses.length > 0).responses[0][1] = freeName(f, f.cloud.validCode);
    return pthm('responseCodeInvalid', s);
  },
  'o5-success': f => {
    const ok = new Set(f.cloud.successCode);
    const { s, sp } = findSpec(f, sp => sp.ops.some(o => o.responses.some(r => ok.has(r[1]))));
    const o = sp.ops.find(o => o.responses.some(r => ok.has(r[1])));
    o.responses = o.responses.filter(r => !ok.has(r[1]));
    return pthm('successResponseMissing', s);
  },
  'o6-example': f => {
    // A string where a plain string schema is expected becomes a number.
    const plain = n => n.types.length === 1 && n.types[0] === 0 && !n.hasEnum && n.allOf.length + n.anyOf.length + n.oneOf.length === 0;
    const { s, sp } = findSpec(f, sp => sp.examples.some(x => x[3][0] === 'str' && plain(sp.nodes[x[2]])));
    sp.examples.find(x => x[3][0] === 'str' && plain(sp.nodes[x[2]]))[3] = ['num', '1', '0'];
    return pthm('exampleInvalid', s);
  },
  'o7-anchor': f => {
    // A link to an existing operation anchor now names an anchor no operation has.
    const opT = new Set(f.cloud.opTarget);
    const opA = new Set(f.cloud.shards.flatMap(s => s.records[0].ops.flatMap(o => o.anchors)));
    const good = l => { const i = l[1].findIndex(c => defTargets(f).has(c)); return i >= 0 && l[2].length > 0 && opT.has(l[1][i]) && opA.has(l[2][i]); };
    const lost = f.names.anchor.findIndex((_, k) => !opA.has(k));
    const { s, r } = findSite(f, r => r.links.some(good));
    const l = r.links.find(good);
    l[2] = l[2].map(() => lost);
    return pthm('opAnchorUnresolved', s);
  },
  's1-link': f => pthm('linkUnresolved', breakLink(f, 'links')),
  's2-anchor': f => {
    // A link to a defined anchor of a source file now names an undefined anchor.
    const src = new Set(siteRecs(f).map(r => r.file)), anc = new Set(siteRecs(f).flatMap(r => r.anchors));
    const good = l => { const i = l[1].findIndex(c => defTargets(f).has(c)); return i >= 0 && l[2].length > 0 && src.has(l[1][i]) && anc.has(l[2][i]); };
    const lost = f.names.anchor.findIndex((_, k) => !anc.has(k));
    const { s, r } = findSite(f, r => r.links.some(good));
    const l = r.links.find(good);
    l[2] = l[2].map(() => lost);
    return pthm('anchorUnresolved', s);
  },
  's3-asset': f => pthm('assetMissing', breakLink(f, 'assets')),
  's4-import': f => pthm('importMissing', breakLink(f, 'imports')),
  's4-cycle': f => {
    // An importer whose rank no longer exceeds that of the file it imports.
    const src = new Set(siteRecs(f).map(r => r.file));
    const { s, r } = findSite(f, r => r.imports.some(l => src.has(resolvesTo(f, l))));
    r.rank = 0;
    return pthm('importCycle', s);
  },
  's5-path': f => breakNav(f, 'paths', 'navPathMissing'),
  's5-source': f => breakNav(f, 'sources', 'navSourceMissing'),
  's5-file': f => breakNav(f, 'refs', 'navFileMissing'),
  's6-orphan': f => {
    // An orphan page counted as an include (which S6 skips): one counterexample fewer.
    const nav = new Set(f.nav.shards.flatMap(s => s.records).flatMap(n => [...n.paths, ...n.sources]).map(l => resolvesTo(f, l)));
    const { s, r } = findSite(f, r => r.kind === 0 && !nav.has(r.file));
    r.kind = 1;
    return pthm('orphanPage', s);
  },
  's7-missing': f => pthm('prevNextMissing', breakLink(f, 'next')),
  's7-mutual': f => {
    // A `next` that points to the page itself, whose `prev` is not itself.
    const { s, r } = findSite(f, r => r.next.length > 0 && resolvesTo(f, r.next[0]) !== undefined);
    r.next[0][1] = [r.file];
    return pthm('prevNextNotMutual', s);
  },
  's7-cycle': f => {
    const { s, r } = findSite(f, r => r.next.some(l => resolvesTo(f, l) !== undefined));
    r.seqRank = 1000000;
    return pthm('sequenceCycle', s);
  },
  's8-title': f => {
    const k = f.site.consts.titleKey;
    const { s, r } = findSite(f, r => r.kind === 0 && r.fm.some(e => e[1] === k && e[3] > 0));
    r.fm.find(e => e[1] === k)[3] = 0;
    return pthm('titleMissing', s);
  },
  's8-description': f => {
    const k = f.site.consts.descriptionKey;
    const { s, r } = findSite(f, r => r.kind === 0 && r.fm.some(e => e[1] === k && e[3] > 0));
    r.fm.find(e => e[1] === k)[3] = 0;
    return pthm('descriptionMissing', s);
  },
  's8-key': f => {
    // Drop from the schema a key that some page uses.
    const { s, r } = findSite(f, r => r.fm.length > 0);
    f.site.fmKnown = f.site.fmKnown.filter(k => k !== r.fm[0][1]);
    return pthm('fmKeyUnknown', s);
  },
  's8-type': f => {
    // A known key with a value of a type its schema entry does not allow.
    const { s, r } = findSite(f, r => r.fm.length > 0);
    const e = r.fm[0];
    e[2] = [...Array(8).keys()].find(t => !f.site.fmAllowed[e[1]].includes(t));
    return pthm('fmTypeInvalid', s);
  },
  's9-title': f => {
    const { s, n } = findNav(f, n => n.sections.some(sec => sec.length >= 2 && sec[0][1] !== sec[1][1]));
    const sec = n.sections.find(sec => sec.length >= 2 && sec[0][1] !== sec[1][1]);
    sec[1][1] = sec[0][1];
    return pthm('navTitleDuplicate', s);
  },
  'p1-unresolved': f => {
    const { s, r } = findRef(f, r => resolves(f, r[2]) !== undefined);
    r[2] = [undefinedKey(f)];
    return pthm('pageRefUnresolved', s);
  },
  'p2-deprecated': f => {
    const dep = new Set(f.api.defined.deprecatedKey);
    const { s, r } = findRef(f, r => !r[1] && resolves(f, r[2]) !== undefined && !dep.has(resolves(f, r[2])));
    r[2] = [f.api.defined.deprecatedKey[0]];
    return pthm('pageRefDeprecated', s);
  },
  'p3-service': f => {
    // GetService of a class that is not a Service (the class of some Instance.new).
    const svc = new Set(f.api.defined.serviceKey);
    const cls = findUse(f, u => u[1] === 1 && !svc.has(u[2][0])).u[2][0];
    const { s, u } = findUse(f, u => u[1] === 0);
    u[2] = [cls];
    return pthm('getServiceNotService', s);
  },
  'p4-not-creatable': f => {
    const { s, u } = findUse(f, u => u[1] === 1);
    u[2] = [f.api.defined.notCreatableKey[0]];
    return pthm('instanceNewNotCreatable', s);
  },
  'p5-enum': f => {
    const { s, u } = findUse(f, u => u[1] === 2 && resolves(f, u[2]) !== undefined);
    u[2] = [undefinedKey(f)];
    return pthm('enumUnresolved', s);
  },
  'p6-member': f => {
    const { s, u } = findUse(f, u => u[1] === 3 && resolves(f, u[2]) !== undefined);
    u[2] = [undefinedKey(f)];
    return pthm('codeMemberUnresolved', s);
  },
  'p7-deprecated': f => {
    const dep = new Set(f.api.defined.deprecatedKey);
    const { s, u } = findUse(f, (u, b) => b.owner.length === 0 && resolves(f, u[2]) !== undefined && !dep.has(resolves(f, u[2])));
    u[2] = [f.api.defined.deprecatedKey[0]];
    return pthm('codeDeprecated', s);
  },
  'a1-inherits-undefined': f => {
    // A parent id that is a primitive type name, not a class.
    const { s, t } = findType(f, t => t.kind === 0 && t.inherits.length === 1);
    t.inherits = [f.api.defined.primitive[0]];
    return thm('inheritsMissing', s);
  },
  'a2-multi-parent': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.inherits.length === 1);
    t.inherits = [t.inherits[0], t.inherits[0]];
    return thm('multiParent', s);
  },
  'a2-rank': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.inherits.length === 1);
    t.rank = 0;
    return thm('rankViolation', s);
  },
  'a2-extra-root': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.inherits.length === 1);
    t.inherits = [];
    return thm('extraRoot', s);
  },
  'a3-descendant-not-child': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.descendants.length === 0);
    t.descendants = [t.id];
    return thm('descendantNotChild', s);
  },
  'a3-child-not-listed': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.descendants.length > 0);
    t.descendants = t.descendants.slice(1);
    return thm('childNotListed', s);
  },
  'a4-type': f => {
    // `Enum.<class name>` does not resolve: only enums may be written with `Enum.`.
    const cls = f.api.defined.class, en = f.api.defined.enum;
    const { s, m } = findMember(f, m => m.types.some(([q, n]) => !q && has(cls, n) && !has(en, n)));
    const k = m.types.findIndex(([q, n]) => !q && has(cls, n) && !has(en, n));
    m.types[k] = [true, m.types[k][1]];
    return thm('typeUnresolved', s);
  },
  'a5-no-message': f => {
    const dep = f.api.consts.tagDeprecated;
    const { s, m } = findMember(f, m => m.tags.includes(dep) && m.depLen > 0);
    m.depLen = 0;
    return thm('deprecatedNoMessage', s);
  },
  'a5-not-deprecated': f => {
    const dep = f.api.consts.tagDeprecated;
    const { s, m } = findMember(f, m => !m.tags.includes(dep) && m.depLen === 0);
    m.depLen = 1;
    return thm('messageNotDeprecated', s);
  },
  'a6-prefix': f => {
    const { s, m } = findMember(f, (m, t) => t.kind === 0 && m.mkind === 0);
    m.sep = 2;
    return thm('memberPrefix', s);
  },
  'a7-duplicate': f => {
    const { s, t } = findType(f, t => t.members.some(m => m.mkind === 0));
    t.members.push({ ...t.members.find(m => m.mkind === 0) });
    return thm('duplicateMember', s);
  },
  'a7-override': f => {
    // Remove the ancestor keys of a member that overrides one: its listing disappears.
    const key = new Set(f.api.defined.key);
    const { s, m } = findMember(f, m => m.overrides.some(k => key.has(k)));
    m.overrides = [];
    return thm('memberOverride', s);
  },
  'a8-item-name': f => {
    const { s, t } = findType(f, t => t.kind === 2 && t.members.length >= 2);
    t.members[1].short = t.members[0].short;
    return thm('duplicateItemName', s);
  },
  'a8-item-value': f => {
    const { s, t } = findType(f, t => t.kind === 2 && t.members.length >= 2);
    t.members[1].value = t.members[0].value;
    return thm('duplicateItemValue', s);
  },
  'a9-summary': f => {
    const { s, m } = findMember(f, m => m.summaryLen > 0);
    m.summaryLen = 0;
    return thm('emptySummary', s);
  },
  'a10-file': f => {
    const { s, t } = findType(f, t => t.kind === 0 && t.inherits.length === 1);
    t.file = t.inherits[0];
    return thm('fileNameMismatch', s);
  },
  'a11-value': f => {
    // A value of another schema node that this node does not allow.
    const allowed = f.api.allowed;
    const { s, m } = findMember(f, m => m.values.length > 0);
    const [node] = m.values[0];
    const other = allowed.flat().find(v => !allowed[node].includes(v));
    m.values[0] = [node, other];
    return thm('schemaValueInvalid', s);
  },
  'a12-unresolved': f => {
    // The literal key of a reference in a description that resolves to nothing.
    const key = new Set(f.api.defined.key);
    const lost = findMember(f, m => m.refs.some(([, cs]) => !cs.some(k => key.has(k)))).m.refs.find(([, cs]) => !cs.some(k => key.has(k)))[1];
    const { s, m } = findMember(f, m => m.refs.some(([fld]) => fld === 2));
    m.refs.find(([fld]) => fld === 2)[1] = lost;
    return thm('deprecationRefUnresolved', s);
  },
  'a12-deprecated': f => {
    // Point a resolving deprecation reference at a deprecated entity of another type.
    const key = new Set(f.api.defined.key), dep = f.api.defined.deprecatedKey;
    const { s, t, m } = findMember(f, m => m.refs.some(([fld, cs]) => fld === 2 && cs.some(k => key.has(k))));
    const target = dep.find(k => k !== m.key && k !== t.key);
    m.refs.find(([fld, cs]) => fld === 2 && cs.some(k => key.has(k)))[1] = [target];
    return thm('deprecationRefDeprecated', s);
  },
  'a13-unresolved': f => {
    const key = new Set(f.api.defined.key);
    const lost = findMember(f, m => m.refs.some(([, cs]) => !cs.some(k => key.has(k)))).m.refs.find(([, cs]) => !cs.some(k => key.has(k)))[1];
    const { s, m } = findMember(f, m => m.refs.some(([fld, cs]) => fld !== 2 && cs.some(k => key.has(k))));
    m.refs.find(([fld, cs]) => fld !== 2 && cs.some(k => key.has(k)))[1] = lost;
    return thm('refUnresolved', s);
  },
  'a14-service-creatable': f => {
    const { tagService: svc, tagNotCreatable: nc } = f.api.consts;
    const { s, t } = findType(f, t => t.kind === 0 && t.tags.includes(svc) && t.tags.includes(nc));
    t.tags = t.tags.filter(x => x !== nc);
    return thm('serviceCreatable', s);
  },
  'a14-service-subclassed': f => {
    // Tag the parent of some class as a Service (tags are not part of any bitmap).
    const svc = f.api.consts.tagService;
    const child = findType(f, t => t.kind === 0 && t.inherits.length === 1).t;
    const { s, t } = findType(f, t => t.kind === 0 && t.id === child.inherits[0]);
    if (!t.tags.includes(svc)) t.tags = [...t.tags, svc];
    return thm('serviceSubclassed', s);
  },
  'a14-deprecated-type': f => {
    // Tag a type with live members `Deprecated`. (The deprecatedKey bitmap tie fails too.)
    const dep = f.api.consts.tagDeprecated;
    const { s, t } = findType(f, t => !t.tags.includes(dep) && t.members.some(m => !m.tags.includes(dep)));
    t.tags = [...t.tags, dep];
    return thm('deprecatedTypeLiveMember', s);
  },
};

module.exports = mutants;
