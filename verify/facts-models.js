// Independent verifier (M10, D23): the rule models R1-R7 re-implemented in JS.
// Constant values, constructor names and catalogs are taken from CreatorDocs/Models/*.lean (the
// recorded exception of the verifier brief); every check below is evaluated here, not copied.
'use strict';
const { dec, eqv, le, mul, ofNat, pctOf, toInt } = require('./facts-prose');
const D = (m, e) => ({ m: BigInt(m), e });

// ---------- constants (CreatorDocs.Models.*) ----------
const M = {};
// Marketplace (R1)
const split = { marketplacePurchase: [30, 0, 70, 0], inGamePurchase: [30, 40, 30, 0], resale: [10, 10, 30, 50] }; // creator, affiliate, roblox, reseller
M['Marketplace.uploadFeeStandard'] = 80;
M['Marketplace.uploadFeeEmissive'] = 500;
M['Marketplace.uploadFeeBackground'] = 200;
M['Marketplace.uploadFeeMax'] = Math.max(80, Math.max(500, 200));
M['Marketplace.creatorPct'] = split.inGamePurchase[0];
M['Marketplace.affiliatePct'] = split.inGamePurchase[1];
M['Marketplace.robloxPct'] = split.inGamePurchase[2];
M['Marketplace.ownGameCreatorPct'] = split.inGamePurchase[0] + split.inGamePurchase[1];
M['Marketplace.resaleResellerPct'] = split.resale[3];
M['Marketplace.resaleCreatorPct'] = split.resale[0];
M['Marketplace.resaleAffiliatePct'] = split.resale[1];
M['Marketplace.resaleRobloxPct'] = split.resale[2];
// DevEx (R2)
M['DevEx.standardRate'] = D(38, -4);
M['DevEx.us18Rate'] = D(54, -4);
M['DevEx.legacyRate'] = D(35, -4);
M['DevEx.minimumRobux'] = 30000;
M['DevEx.minAge'] = 13;
M['DevEx.us18Age'] = 18;
M['DevEx.walletRobuxPrice'] = D(38, -4);
// PaidRandom (R3)
M['PaidRandom.oddsTotalPct'] = 100;
// Access (R5)
M['Access.experienceCreatorPct'] = 70;
M['Access.experienceRobloxPct'] = 30;
M['Access.paidAccessMin'] = 25;
M['Access.paidAccessMax'] = 1000;
M['Access.subscriptionMinRobux'] = 49;
M['Access.subscriptionRobuxPct'] = 70;
M['Access.subscriptionLocalFirstPct'] = 70;
M['Access.subscriptionLocalLaterPct'] = 100;
M['Access.subscriptionUsdPerRobux'] = D(1, -2);
M['Access.regionalMaxDiscountPct'] = 70;
M['Access.regionalFloorPct'] = 100 - 70;
M['Access.regionalCeilingPct'] = 100;
M['Access.dailyEngagementRobux'] = 5;
M['Access.dailyEngagementMinutes'] = 10;
M['Access.activeSpenderUsd'] = D(999, -2);
M['Access.audienceExpansionPct'] = 35;
M['Access.audienceExpansionCapUsd'] = 100;
M['Access.transferPct'] = 10;
M['Access.transferMin'] = 10;
M['Access.transferMax'] = 500;
M['Access.privateServerCap'] = 100;
M['Access.privateServerMinutes'] = 60;
M['Access.privateServerPct'] = 70;
M['Access.signupMonthlyRobux'] = 250;
M['Access.signupTotalRobux'] = 3 * 250;
// Age (R7)
const AGE = { kidsMin: 5, kidsMax: 8, selectMin: 9, selectMax: 15, standardMin: 16, restrictedMin: 18 };
for (const k in AGE) M['Age.' + k] = AGE[k];
const GATE = { socialHangout: 16, freeFormCreation: 16, sensitiveIssue: 16, mediaSharing: 16, unplayableGambling: 13, crossExperience: 13, voiceChat: 13, notifications: 13, socialMediaLinks: 16 };
for (const g in GATE) M['Age.' + g + 'Age'] = GATE[g];
// the spec's binding names for the two that are spelled differently
M['Age.unplayableGamblingAge'] = GATE.unplayableGambling;

function constant(name) {
  const k = name.replace(/^CreatorDocs\.Models\./, '');
  if (!(k in M)) throw new Error('unknown model constant ' + name);
  const v = M[k];
  return typeof v === 'number' ? ofNat(v) : v;
}

// ---------- predicates over relation instances (Option Dec lists; null = none) ----------
const progressive = [[D(1, 0), 30], [D(13, -1), 37], [D(15, -1), 41], [D(2, 0), 50], [D(25, -1), 57], [D(3, 0), 62],
  [D(35, -1), 65], [D(4, 0), 67], [D(5, 0), 69], [D(6, 0), 70], [D(8, 0), 70], [D(1, 1), 70]];
const progressiveShare = m => { const p = progressive.find(p => eqv(p[0], m)); return p ? p[1] : null; };
const roundHalfEven = (n, d) => { const q = Math.floor(n / d), r = n % d; return 2 * r < d ? q : d < 2 * r ? q + 1 : q % 2 === 0 ? q : q + 1; };
const payout = (price, pct) => Math.floor(price * pct / 100);
const N = x => (x === null ? null : Number(toInt(x)));
const all = (l, n) => l.length === n && l.every(x => x !== null);
const advance = 1000, advancePrice = 400;
const rebate = n => Math.min(payout(advancePrice, M['Marketplace.robloxPct']), advance - Math.min(advance, payout(advancePrice, M['Marketplace.robloxPct']) * Math.max(0, n - 1)));
const localShare = [[D(999, -2), 50], [D(2999, -2), 60], [D(4999, -2), 70]];
const localPrices = [D(299, -2), D(499, -2), D(799, -2), D(999, -2), D(1499, -2)];
const privateServerPayout = p => Math.min(Math.floor(p * M['Access.privateServerPct'] / 100), M['Access.privateServerCap']);

const P = {
  'Arith.product': l => all(l, 3) && eqv(mul(l[0], l[1]), l[2]),
  'Arith.pctOfHundred': l => all(l, 2) && eqv(pctOf(l[0], ofNat(100)), l[1]),
  'Marketplace.progressiveRow': l => all(l, 2) && toInt(l[1]) !== null && progressiveShare(l[0]) === Number(toInt(l[1])),
  'Marketplace.progressiveExampleRow': l => {
    if (!all(l, 3)) return false;
    const [p, s, c] = l.map(toInt);
    if (p === null || s === null || c === null) return false;
    return progressiveShare({ m: l[0].m, e: l[0].e - 2 }) === Number(s) && roundHalfEven(Number(p) * Number(s), 100) === Number(c);
  },
  'Marketplace.advanceExampleRow': l => {
    if (l.length !== 5) return false;
    if (l[0] === null) return true;
    const [n, c, r, roblox, a] = l;
    if (c === null || r === null || a === null) return false;
    const ni = toInt(n); if (ni === null) return false;
    const rb = rebate(Number(ni));
    return eqv(c, ofNat(payout(advancePrice, M['Marketplace.creatorPct']))) && eqv(r, ofNat(rb)) &&
      eqv(a, ofNat(payout(advancePrice, M['Marketplace.affiliatePct']))) &&
      (roblox === null ? rb === payout(advancePrice, M['Marketplace.robloxPct']) : eqv(roblox, ofNat(payout(advancePrice, M['Marketplace.robloxPct']) - rb)));
  },
  'Marketplace.licenseSplit': l => {
    if (!all(l, 5)) return false;
    const [t, a, p, b, q] = l;
    const e = Math.min(a.e, b.e);
    const sum = { m: a.m * 10n ** BigInt(a.e - e) + b.m * 10n ** BigInt(b.e - e), e };
    return eqv(pctOf(p, t), a) && eqv(pctOf(q, t), b) && eqv(sum, t);
  },
  'Marketplace.groupSplit': l => all(l, 7) && eqv(pctOf(l[4], l[0]), l[1]) && eqv(pctOf(l[5], l[0]), l[2]) && eqv(pctOf(l[6], l[0]), l[3]),
  'DevEx.cashOutExample': l => all(l, 3) && (eqv(l[0], M['DevEx.standardRate']) || eqv(l[0], M['DevEx.legacyRate'])) && eqv(mul(l[0], l[2]), l[1]),
  'DevEx.walletExample': l => all(l, 2) && eqv(mul(M['DevEx.walletRobuxPrice'], l[0]), l[1]),
  'PaidRandom.directPriceExample': l => all(l, 3) && eqv(mul(l[2], l[1]), mul(l[0], ofNat(100))),
  'Access.localShareRow': l => all(l, 2) && localShare.some(p => eqv(p[0], l[0]) && eqv(ofNat(p[1]), l[1])),
  'Access.localSubscriptionPrices': l => l.length === localPrices.length && l.every((p, i) => p !== null && eqv(p, localPrices[i])),
  'Access.localSubscriptionPrice': l => all(l, 1) && localPrices.some(q => eqv(q, l[0])),
  'Access.regionalExample': l => all(l, 3) && eqv(pctOf(ofNat(M['Access.regionalFloorPct']), l[0]), l[1]) && eqv(pctOf(ofNat(M['Access.regionalCeilingPct']), l[0]), l[2]),
  'Access.priceLevelPct': l => all(l, 2) && eqv(l[0], mul(l[1], ofNat(10))),
  'Access.privateServerExample': l => {
    if (!all(l, 3)) return false;
    const p = toInt(l[0]), s = toInt(l[2]);
    if (p === null || s === null) return false;
    return eqv(l[1], ofNat(M['Access.privateServerPct'])) && Number(p) === privateServerPayout(Number(s));
  },
  'Access.transferExample': l => {
    if (!all(l, 5)) return false;
    const [p, rest, t, r, g] = l, tp = M['Access.transferPct'];
    return eqv(p, ofNat(tp)) && eqv(rest, ofNat(100 - tp)) && eqv(pctOf(rest, t), r) && eqv(pctOf(p, t), g);
  },
  'Access.transferExamplePlus': l => {
    if (!all(l, 6)) return false;
    const [p, t, r, q, g, p2] = l, tp = M['Access.transferPct'];
    return eqv(p, ofNat(tp)) && eqv(p2, p) && eqv(q, ofNat(100 - tp)) && eqv(pctOf(q, t), r) && eqv(pctOf(p, t), g);
  },
};
function predicate(name) {
  const k = name.replace(/^CreatorDocs\.Models\./, '');
  if (!(k in P)) throw new Error('unknown model predicate ' + name);
  return P[k];
}

// ---------- R4: audiences of the questionnaire ratings ----------
const LEVELS = ['minimal', 'mild', 'moderate', 'restricted'];
function admits(level, a) {
  const A = AGE;
  switch (level) {
    case 'minimal': case 'mild': return (A.kidsMin <= a && a <= A.kidsMax) || (A.selectMin <= a && a <= A.selectMax);
    case 'moderate': return (A.selectMin <= a && a <= A.selectMax) || A.standardMin <= a;
    case 'restricted': return A.restrictedMin <= a;
  }
}
// conjecture: a more mature rating never reaches an age a less mature one doesn't.
// fault: [less mature, more mature, youngest age only the more mature admits]
function maturityAudience(maxAge = 200) {
  const out = [];
  for (let i = 0; i < LEVELS.length; i++) for (let j = i + 1; j < LEVELS.length; j++) {
    for (let a = 0; a <= maxAge; a++) if (admits(LEVELS[j], a) && !admits(LEVELS[i], a)) { out.push([LEVELS[i], LEVELS[j], a]); break; }
  }
  return { pairs: LEVELS.length * (LEVELS.length - 1) / 2, faults: out };
}

// ---------- R6: category policy ----------
const CATS = ['hair', 'hat', 'face', 'shoulder', 'tops', 'bottoms', 'other'];
const CATALOG = [
  ['completeHair', 'must', ['hair']], ['partialHair', 'may', ['hat', 'face', 'hair']], ['facialHair', 'must', ['face']],
  ['aboveNeckNonHair', 'must', ['hat', 'face']], ['notAboveNeck', 'mustNot', ['hat', 'face']], ['shoulderOnly', 'may', ['shoulder']],
  ['top', 'must', ['tops']], ['bottom', 'must', ['bottoms']], ['hat', 'must', ['hat']], ['hatWithHair', 'may', ['hat', 'hair']],
  ['facialAnatomy', 'must', ['face']]];
const ITEMS = {
  baseballCap: ['hat', 'aboveNeckNonHair'], beanieWithHair: ['hat', 'aboveNeckNonHair', 'hatWithHair'],
  mohawkWithHeadphones: ['hatWithHair', 'aboveNeckNonHair'], bangs: ['partialHair'], fullHairstyle: ['completeHair'],
  mustache: ['facialHair', 'facialAnatomy'], eyeshadow: ['facialAnatomy'], shoulderPet: ['shoulderOnly', 'notAboveNeck'],
  tShirt: ['top', 'notAboveNeck'], shorts: ['bottom', 'notAboveNeck']};
// An item's allowed categories: every `must` holds and no `mustNot` is broken. A conflict is a
// category a `may` rule permits that the item's other rules forbid; `none` when nothing is allowed.
function policyConflicts(catalog = CATALOG, items = ITEMS) {
  const out = [];
  for (const [item, feats] of Object.entries(items)) {
    const norms = catalog.filter(n => feats.includes(n[0]));
    const allowed = CATS.filter(c => norms.every(([, mod, cats]) => mod === 'must' ? cats.includes(c) : mod === 'mustNot' ? !cats.includes(c) : true));
    if (!allowed.length) { out.push([item, 'none']); continue; }
    const seen = new Set();
    for (const [, mod, cats] of norms) if (mod === 'may') for (const c of cats) if (!allowed.includes(c) && !seen.has(c)) { seen.add(c); out.push([item, c]); }
  }
  return { items: Object.keys(items).length, faults: out };
}

// ---------- R7: gates off the account-type boundaries ----------
function ageGateOffBracket(gates = GATE) {
  const boundaries = [AGE.kidsMin, AGE.selectMin, AGE.standardMin, AGE.restrictedMin];
  const out = [];
  for (const [g, a] of Object.entries(gates)) if (!boundaries.includes(a)) out.push([g, a]);
  return { gates: Object.keys(gates).length, faults: out };
}

module.exports = { M, AGE, GATE, constant, predicate, maturityAudience, policyConflicts, ageGateOffBracket, CATALOG, ITEMS, admits, LEVELS };
