// The findings explorer. Reads data.json, built by scripts/explorer.js from report/, and renders
// three views: Pages (folder tree and one file), Checks (all checks, or one) and All rows. Search
// and filters apply to every view; the state lives in the URL query, so every view can be linked.
// All text from the data goes in as text nodes.
'use strict';

const STATUS = {
  defect: { label: 'defect', plural: 'defects', title: 'Defect', what: 'breaks a rule the docs state or their format requires' },
  byDesign: { label: 'by design', plural: 'by design', title: 'By design', what: 'breaks a rule on purpose, with a written reason' },
  counterexample: { label: 'counterexample', plural: 'counterexamples', title: 'Counterexample', what: 'disproves a guess this project tested; not necessarily an error' },
};
const ORDER = Object.keys(STATUS);
const ROW_SORTS = ['default', 'file', 'check', 'line'];
const MODEL_KEY = 'rule-models';
const PAGE_SIZE = 200;
const n = x => x.toLocaleString('en-US');
// Kept in a variable: an unreferenced MediaQueryList can be collected along with its listener.
const NARROW = matchMedia('(max-width: 52rem)');
const narrow = () => NARROW.matches;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- DOM helper: h('tag.class', {attrs}, ...children). Strings become text nodes.
function h(spec, attrs, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag);
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const SVG = 'http://www.w3.org/2000/svg';
function chevron() {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 12 12'); s.setAttribute('class', 'chev'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', 'M4.5 2.5 8 6l-3.5 3.5'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  s.append(p);
  return s;
}
const mark = s => h('span.mark.' + s, { 'aria-hidden': 'true' });
// A path that wraps only after a slash, never inside a name.
const breakable = p => p.split('/').flatMap((part, i, a) => i < a.length - 1 ? [part + '/', h('wbr')] : [part]);
const statusEl = s => h('span.status', mark(s), STATUS[s].label);
// A rule's text, with its `code spans` set as code.
const rich = s => s.split(/`([^`]+)`/).map((part, i) => i % 2 ? h('code', part) : part);
// Expands camelCase kind names into searchable tokens for row.hay (e.g. fmKeyUnknown → "front-matter key unknown").
const WORDS = { fm: 'front-matter', op: 'operation', id: 'ID', ref: 'reference', refs: 'references', nav: 'navigation' };
function words(kind) {
  const w = kind.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(' ');
  const out = [];
  for (let i = 0; i < w.length; i++) {
    if (w[i] === 'prev' && w[i + 1] === 'next') { out.push('prev/next'); i++; continue; }
    out.push(WORDS[w[i]] ?? w[i]);
  }
  return out.join(' ');
}

let D = null;          // data.json
let ROWS = [];         // rows as objects
const CHECK = {};      // code → check
let CODE_AT = {};      // code → index in D.checks
const state = {
  view: 'pages', q: '', show: new Set(ORDER), family: '', code: '',
  file: null, check: null, kind: null, sort: 'az', rowSort: 'default', limit: PAGE_SIZE,
};

// ---- URL state
function readURL() {
  const p = new URLSearchParams(location.search);
  state.view = ['pages', 'checks', 'rows'].includes(p.get('view')) ? p.get('view') : 'pages';
  state.q = p.get('q') || '';
  const s = p.get('show');
  if (s === 'none') {
    state.show = new Set();
  } else {
    const parsed = s ? s.split(',').filter(x => STATUS[x]) : [];
    state.show = new Set(parsed.length ? parsed : ORDER);
  }
  state.family = D.families.some(f => f.id === p.get('family')) ? p.get('family') : '';
  state.code = CHECK[p.get('code')] && (!state.family || CHECK[p.get('code')].family === state.family) ? p.get('code') : '';
  state.file = p.get('file');
  state.check = CHECK[p.get('check')] ? p.get('check') : null;
  const k = p.get('kind');
  state.kind = state.check && CHECK[state.check].kinds.some(x => x.kind === k) ? k : null;
  state.sort = p.get('sort') === 'defects' ? 'defects' : 'az';
  state.rowSort = ROW_SORTS.includes(p.get('rsort')) ? p.get('rsort') : 'default';
  state.limit = PAGE_SIZE;
}
function writeURL(push) {
  const p = new URLSearchParams();
  if (state.view !== 'pages') p.set('view', state.view);
  if (state.q) p.set('q', state.q);
  if (state.show.size !== ORDER.length) p.set('show', state.show.size ? [...state.show].join(',') : 'none');
  if (state.family) p.set('family', state.family);
  if (state.code) p.set('code', state.code);
  if (state.view === 'pages' && state.file) p.set('file', state.file);
  if (state.view === 'pages' && state.sort !== 'az') p.set('sort', state.sort);
  if (state.view === 'checks' && state.check) p.set('check', state.check);
  if (state.view === 'checks' && state.check && state.kind) p.set('kind', state.kind);
  if (state.view === 'rows' && state.rowSort !== 'default') p.set('rsort', state.rowSort);
  history[push ? 'pushState' : 'replaceState'](null, '', location.pathname + (p.toString() ? '?' + p : ''));
}
// Change the state and redraw. A navigation (push) brings the target section or top of the view into sight.
function go(changes, push = true) {
  const key = document.activeElement?.dataset?.focus;
  if (('check' in changes || ('view' in changes && changes.view !== 'checks')) && !('kind' in changes)) {
    changes = { ...changes, kind: null };
  }
  Object.assign(state, changes, { limit: PAGE_SIZE });
  writeURL(push);
  render();
  if (!push && key) document.querySelector(`[data-focus="${key}"]`)?.focus({ preventScroll: true });
  if (push) {
    const behavior = reduceMotion() ? 'auto' : 'smooth';
    if (state.view === 'checks' && state.check && state.kind) {
      const target = document.getElementById('kind-' + state.kind);
      if (target) {
        target.scrollIntoView({ block: 'start', behavior });
        target.focus({ preventScroll: true });
        return;
      }
    }
    const main = document.getElementById('main');
    if (main.getBoundingClientRect().top < 0) main.scrollIntoView({ block: 'start', behavior });
    main.focus({ preventScroll: true });
  }
}
const filtersChanged = () => !!(state.q || state.show.size !== ORDER.length || state.family || state.code);

// ---- Data & search
const pageOf = file => file.replace(/^content\/en-us\//, '').replace(/^content\//, '');
const sourceUrl = (file, line) => `https://github.com/Roblox/creator-docs/blob/${D.creatorDocsCommit}/${file}` +
  (line ? (file.endsWith('.md') ? '?plain=1' : '') + '#L' + line : '');
const repoUrl = at => `${D.repo}/blob/${D.sha}/${at}`;
const tokensOf = q => q.trim().toLowerCase().split(/\s+/).filter(Boolean);
const matches = (r, tokens) => !tokens.length || tokens.every(t => r.hay.includes(t));
function visible(rows = ROWS) {
  const tokens = tokensOf(state.q);
  return rows.filter(r => state.show.has(r.status) && matches(r, tokens) &&
    (!state.family || CHECK[r.code].family === state.family) && (!state.code || r.code === state.code));
}
function counts(rows) {
  const c = { defect: 0, byDesign: 0, counterexample: 0 };
  for (const r of rows) c[r.status]++;
  return c;
}
const countText = c => ORDER.filter(s => c[s]).map(s => `${n(c[s])} ${c[s] === 1 ? STATUS[s].label : STATUS[s].plural}`).join(', ') || 'no faults';
const worst = rows => Math.min(...rows.map(r => ORDER.indexOf(r.status)));
const shortThm = name => name.replace(/^Results\./, '');

// ---- A fault in words (spec/explain.json): its name, what was found, what was expected, the fix.
// A key as a reader writes it: `class:Players.Kick` → `Players.Kick`, `enum:Material` → `Enum.Material`.
const plain = v => String(v).replace(/^enum:/, 'Enum.').replace(/^(class|datatype|global|library|subject|relation):/, '')
  .replace(/^content\/en-us\//, '');
const EX = kind => D.explain[kind];
const nameOf = kind => EX(kind).name;
function fillVars(t, r) {
  const i = (r.target || '').indexOf(', ');
  const v = { entity: r.entity, target: r.target, t1: i > 0 ? r.target.slice(0, i) : '', t2: i > 0 ? r.target.slice(i + 2) : '' };
  return s => s.replace(/\$(entity|target|t1|t2)/g, (_, k) => plain(v[k] ?? ''));
}
// The template's own `code spans` are split first, so a value is always text, backticks and all.
function fill(t, r) {
  const sub = fillVars(t, r);
  return t.split(/`([^`]+)`/).map((part, j) => j % 2 ? h('code', sub(part)) : sub(part));
}
function fillText(t, r) {
  return fillVars(t, r)(t).replace(/`/g, '');
}
// A row value no template of its kind shows, so the reader still sees it (e.g. the key of an example).
const unshown = (r, key) => r[key] && !(key === 'entity' ? /\$entity/ : /\$(target|t1|t2)/).test(JSON.stringify(EX(r.kind)));
function foundTemplate(r) {
  const f = EX(r.kind).found;
  return typeof f === 'string' ? f : f[r.target] ?? f['*'];
}
const foundOf = r => fill(foundTemplate(r), r);
// Expected and fix name the row's own values for a few kinds: then each row says them.
const perRow = kind => /\$(entity|target|t1|t2)/.test(EX(kind).expected + EX(kind).fix);
const allowLink = () => h('a', { href: repoUrl('CreatorDocs/Allow.lean') }, 'Allow.lean');
const fixText = (kind, rows) => rows.length && rows.every(r => r.status === 'byDesign')
  ? ['Nothing: each is an intended exception, with its reason, in ', allowLink(), '.']
  : [rich(EX(kind).fix), rows.some(r => r.status === 'byDesign') ? [' Rows marked by design are intended exceptions (', allowLink(), ').'] : null];
// A counterexample disproves a guess, not a rule: its fix applies only if it turns out to be a mistake.
const fixLabel = rows => rows.length && rows.every(r => r.status === 'counterexample') ? 'If it’s a mistake' : 'How to fix';
// What every row of a kind is held to, said once above its rows.
//   rule: the rule as the check states it (on a check's page, for readers of the Lean).
function expectBlock(kind, rows, rule = null) {
  const dl = h('dl.expect');
  const exempt = rows.length && rows.every(r => r.status === 'byDesign');
  if (!perRow(kind)) dl.append(h('div', h('dt', 'Expected'), h('dd', rich(EX(kind).expected))));
  if (!perRow(kind) || exempt) dl.append(h('div', h('dt', fixLabel(rows)), h('dd', fixText(kind, rows))));
  if (rule) dl.append(h('div.rule', h('dt', 'Rule as checked'), h('dd', rich(rule))));
  return dl.children.length ? dl : null;
}
function copyLinkBtn() {
  let resetTimer = null;
  const btn = h('button.copy-link', { type: 'button' }, 'Copy link');
  btn.addEventListener('click', async () => {
    const url = location.href;
    let ok = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {}
    }
    if (!ok) {
      try {
        const ta = h('textarea', { readonly: true, style: 'position:fixed;opacity:0' }, url);
        document.body.append(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch (e) {}
    }
    if (ok) {
      clearTimeout(resetTimer);
      btn.textContent = 'Copied';
      btn.dataset.copied = 'true';
      document.getElementById('status').textContent = 'Link copied to clipboard.';
      resetTimer = setTimeout(() => { btn.textContent = 'Copy link'; delete btn.dataset.copied; }, 1800);
    } else {
      document.getElementById('status').textContent = 'Could not copy link.';
    }
  });
  return btn;
}

// ---- A table of rows. Columns that would repeat one value for every row are left out; the
// caller states that value once above the table.
//   compact: the block above states the check, kind, status and proof the rows share.
//   proof: false when the block above names a theorem that proves every row (a check page).
// A status shared by every row is never repeated: the count line or the block above states it.
function rowsTable(rows, { file = true, compact = false, proof = true } = {}) {
  const shown = rows.slice(0, state.limit);
  const one = key => new Set(rows.map(r => r[key])).size === 1;
  // compact: the block above names the kind and says what is expected, unless that is per row.
  const stated = compact && one('kind');
  const cols = { check: !(compact && one('code')), file, status: !one('status'), proof: proof && !(compact && one('theorem')) };
  const td = (label, ...kids) => h('td', { 'data-label': label }, ...kids);
  const th = label => h('th', { scope: 'col' }, label);
  const head = h('tr', cols.check && th('Check'), cols.file && th('File'), th('Line'), th('What’s wrong'),
    cols.status && th('Status'), cols.proof && th('Proof'));
  const body = h('tbody');
  for (const r of shown) {
    const e = EX(r.kind);
    const what = [
      stated ? null : h('strong.kname', nameOf(r.kind) + '. '),
      h('span.found', foundOf(r)),
      !stated || perRow(r.kind) ? h('span.exp', h('span.lbl', 'Expected: '), fill(e.expected, r)) : null,
      (!stated || perRow(r.kind)) && r.status !== 'byDesign' ? h('span.exp', h('span.lbl', r.status === 'counterexample' ? 'If it’s a mistake: ' : 'Fix: '), fill(e.fix, r)) : null,
      unshown(r, 'entity') ? h('span.exp', h('span.lbl', 'Entity: '), h('code', plain(r.entity))) : null,
      unshown(r, 'target') ? h('span.exp', h('span.lbl', 'Key: '), h('code', breakable(plain(r.target)))) : null,
    ];
    body.append(h('tr',
      cols.check && td('Check', h('button.linkish', { type: 'button', title: CHECK[r.code].question.replace(/`/g, ''), onclick: () => go({ view: 'checks', check: r.code }) }, r.code)),
      cols.file && td('File', r.page
        ? h('button.linkish.mono.path', { type: 'button', onclick: () => go({ view: 'pages', file: r.page }) }, breakable(r.page))
        : h('button.linkish', { type: 'button', title: 'A finding about a Lean model, not a line of the documentation', onclick: () => go({ view: 'pages', file: MODEL_KEY }) }, 'rule model')),
      td('Line', r.file ? h('a', { href: sourceUrl(r.file, r.line), title: 'Open this line in the pinned source on GitHub' }, r.line ?? 'whole file') : 'none'),
      td('What’s wrong', h('div.what', what)),
      cols.status && td('Status', statusEl(r.status)),
      cols.proof && td('Proof', h('a', { href: repoUrl(r.thmAt), title: shortThm(r.theorem), 'aria-label': `Theorem ${shortThm(r.theorem)}` }, 'theorem'))));
  }
  const out = [h('div.tablewrap.rowtable', h('table', h('thead', head), body))];
  if (rows.length > state.limit) {
    out.push(h('button.more', { type: 'button', onclick: () => { state.limit += PAGE_SIZE * 5; render(); } },
      `Show ${n(Math.min(PAGE_SIZE * 5, rows.length - state.limit))} more of ${n(rows.length - state.limit)}`));
  }
  return out;
}
// What every row of a group shares, said once above its table: status and proof.
function kindMeta(rows, { proof = true } = {}) {
  const out = [];
  if (new Set(rows.map(r => r.status)).size === 1) out.push(statusEl(rows[0].status));
  if (proof && new Set(rows.map(r => r.theorem)).size === 1) {
    out.push(h('span', 'Proved by ', h('a.mono', { href: repoUrl(rows[0].thmAt) }, shortThm(rows[0].theorem))));
  }
  return out;
}

// ---- Pages view
function buildTree(rows) {
  const root = { name: '', path: '', dirs: new Map(), files: new Map(), rows: [] };
  for (const r of rows) {
    if (!r.page) continue;
    const parts = r.page.split('/');
    let node = root;
    node.rows.push(r);
    for (const p of parts.slice(0, -1)) {
      if (!node.dirs.has(p)) node.dirs.set(p, { name: p, path: (node.path ? node.path + '/' : '') + p, dirs: new Map(), files: new Map(), rows: [] });
      node = node.dirs.get(p);
      node.rows.push(r);
    }
    const f = parts[parts.length - 1];
    if (!node.files.has(f)) node.files.set(f, { name: f, path: r.page, rows: [] });
    node.files.get(f).rows.push(r);
  }
  return root;
}
// A node's count: "◆ 3" when all are defects, "◆ 1 of 3" when mixed, else total faults.
function nodeNum(rows) {
  const c = counts(rows);
  if (!c.defect) return h('span.num', { title: countText(c) }, n(rows.length));
  const label = c.defect === rows.length ? n(c.defect) : `${n(c.defect)} of ${n(rows.length)}`;
  return h('span.num', { title: countText(c) }, mark('defect'), label);
}
function treeList(node, openAll, file) {
  const ul = h('ul');
  const byDefects = (a, b) => counts(b.rows).defect - counts(a.rows).defect || b.rows.length - a.rows.length || (a.name < b.name ? -1 : 1);
  const byName = (a, b) => a.name < b.name ? -1 : 1;
  const sort = state.sort === 'defects' ? byDefects : byName;
  for (const d of [...node.dirs.values()].sort(sort)) {
    const open = openAll || (state.file && state.file.startsWith(d.path + '/'));
    ul.append(h('li', h('details.dir', { open },
      h('summary', { 'aria-label': `${d.name}/: ${countText(counts(d.rows))}` }, h('span.node', chevron(), h('span.name', d.name + '/'), nodeNum(d.rows))), treeList(d, openAll, file))));
  }
  for (const f of [...node.files.values()].sort(sort)) {
    ul.append(h('li', h('button.file-btn', {
      type: 'button', 'aria-current': file === f.path ? 'true' : null, 'aria-label': `${f.path}: ${countText(counts(f.rows))}`,
      onclick: () => go({ file: f.path }),
    }, h('span.node', h('span.name', f.name), nodeNum(f.rows)))));
  }
  return ul;
}
function pagesView(main) {
  const rows = visible();
  const files = [...new Set(rows.filter(r => r.page).map(r => r.page))];
  const modelRows = rows.filter(r => !r.page);
  const totalNodes = files.length + (modelRows.length ? 1 : 0);
  // One matching file (or only rule models): show it at once.
  const file = state.file || (state.q.trim() && totalNodes === 1 ? (files.length === 1 ? files[0] : MODEL_KEY) : null);
  let subject;
  if (files.length && modelRows.length) subject = `${n(files.length)} ${files.length === 1 ? 'file' : 'files'} and rule models`;
  else if (modelRows.length) subject = 'Rule models';
  else subject = `${n(files.length)} ${files.length === 1 ? 'file' : 'files'}`;
  main.append(h('p.count', `${subject} with ${countText(counts(rows))}${state.q.trim() ? ` matching “${state.q.trim()}”` : ''}.`));

  const sortBtn = (id, label) => h('button', { type: 'button', 'data-focus': 'sort-' + id, 'aria-pressed': state.sort === id ? 'true' : 'false', onclick: () => go({ sort: id }, false) }, label);
  let treeBody;
  if (files.length || modelRows.length) {
    treeBody = files.length ? treeList(buildTree(rows), !!state.q.trim() && files.length <= 60, file) : h('ul');
    if (modelRows.length) {
      treeBody.append(h('li', { class: files.length ? 'tree-sep' : null }, h('button.file-btn.model-btn', {
        type: 'button', 'aria-current': file === MODEL_KEY ? 'true' : null,
        'aria-label': `Rule models: ${countText(counts(modelRows))}`,
        onclick: () => go({ file: MODEL_KEY }),
      }, h('span.node', h('span.name', 'Rule models'), nodeNum(modelRows)))));
    }
  } else {
    treeBody = h('p', 'No file matches.');
  }
  const tree = h('nav.tree', { 'aria-label': 'Files with faults' }, treeBody);
  const browse = h('details.browse', { open: !narrow() || !file },
    h('summary', chevron(), state.q.trim() ? 'Browse matching files' : file ? 'Browse all files' : 'Browse files'),
    h('div.treehead', h('div', h('h2', 'Files with faults'), h('p.key', mark('defect'), ' defects (of total when mixed)')), h('span.seg', { role: 'group', 'aria-label': 'Sort files' }, sortBtn('az', 'A–Z'), sortBtn('defects', 'Most defects'))),
    tree);

  const isModel = file === MODEL_KEY;
  const detail = h('section.detail', { 'aria-label': file ? (isModel ? 'Rule model findings' : `Findings in ${file}`) : 'Findings' });
  if (file) {
    const all = ROWS.filter(r => isModel ? !r.page : r.page === file);
    const fr = rows.filter(r => isModel ? !r.page : r.page === file);
    detail.append(
      h('div.detail-head', isModel ? h('h2', 'Rule models') : h('h2.path', breakable(file)), copyLinkBtn()),
      h('p.sub', isModel
        ? (all.length ? [countText(counts(all)), fr.length < all.length ? ` (${n(fr.length)} shown by the search and filters)` : '', '. Findings about Lean policy models rather than a single documentation file.'] : 'No rule-model findings.')
        : (all.length ? [countText(counts(all)), fr.length < all.length ? ` (${n(fr.length)} shown by the search and filters)` : '', '. ',
            h('a', { href: sourceUrl(all[0].file) }, 'View the source on GitHub'), '.'] : 'This file has no faults.')));
    if (all.length && !fr.length) detail.append(h('div.empty', h('p', isModel ? 'The search or a filter hides every rule-model row.' : 'The search or a filter hides every row of this file.')));
    for (const c of D.checks.filter(x => fr.some(r => r.code === x.code))) {
      const cr = fr.filter(r => r.code === c.code);
      detail.append(h('h3', h('span.code', c.code), rich(c.question)));
      const kinds = [...new Set(cr.map(r => r.kind))]
        .sort((a, b) => worst(cr.filter(r => r.kind === a)) - worst(cr.filter(r => r.kind === b)));
      for (const kind of kinds) {
        const kr = cr.filter(r => r.kind === kind);
        detail.append(h('div.kind', h('p.kh', h('strong', nameOf(kind)), h('span.kn', `${n(kr.length)}×`)), h('div.meta', kindMeta(kr)), expectBlock(kind, kr)));
        detail.append(...rowsTable(kr, { file: false, compact: true }));
      }
    }
  } else if (state.q.trim()) {
    detail.append(h('h2', `Rows matching “${state.q.trim()}”`), h('p.sub', 'Choose a file to see all its findings, by check.'));
    detail.append(...(rows.length ? rowsTable(rows) : [h('div.empty', h('p', 'Nothing matches. Try part of a path, an API name such as Players.Kick, or a link target.'))]));
  } else {
    detail.append(h('div.empty',
      h('p', 'Choose a file, or search for a page path, an API name such as ', h('code', 'Players.Kick'), ', or a link target.'),
      h('p', 'Each file shows its faults grouped by check, with links to the line in the source and to the theorem that proves it. Beside each name: its defect count (or defects of total when mixed).')));
  }
  main.append(h('div.split', browse, detail));
  // Bring the chosen file into sight in the tree.
  const cur = tree.querySelector('.file-btn[aria-current="true"]');
  if (cur && tree.scrollHeight > tree.clientHeight) tree.scrollTop = cur.offsetTop - tree.clientHeight / 3;
}

// ---- Checks view: the table of checks, or one check.
function checksView(main) {
  const rows = visible();
  if (state.check) { checkDetail(main, CHECK[state.check], rows); return; }
  const listed = D.checks.filter(c => (!state.family || c.family === state.family) && (!state.code || c.code === state.code)).length;
  main.append(h('p.count', `${listed} ${listed === 1 ? 'check' : 'checks'}. Choose one to see what it asks, how it is proved and every fault it finds.`));
  const body = h('tbody');
  for (const f of D.families) {
    const cs = D.checks.filter(c => c.family === f.id && (!state.family || state.family === f.id) && (!state.code || state.code === c.code));
    if (!cs.length) continue;
    body.append(h('tr', h('th.fam', { colspan: 2, scope: 'colgroup' }, f.name)));
    for (const c of cs) {
      const cr = rows.filter(r => r.code === c.code);
      const reading = c.kinds.find(k => k.reading);
      const cnt = counts(cr);
      const faults = reading ? h('span.readings', `${n(reading.faults)} readings`)
        : cr.length ? h('span.tally', ORDER.filter(s => cnt[s]).map(s => h('span.status', { title: STATUS[s].plural }, mark(s), n(cnt[s]))))
          : c.kinds.some(k => k.faults) ? h('span.zero', { title: 'This check has faults; the search or a filter hides them' }, 'hidden') : h('span.zero', { title: 'The theorems prove the lists are empty' }, 'none');
      body.append(h('tr',
        h('td.q', h('button.open', { type: 'button', 'data-code': c.code, onclick: () => go({ check: c.code }) }, h('span.code', c.code), h('span.qtext', rich(c.question)))),
        h('td.num', faults)));
    }
  }
  main.append(h('div.tablewrap.checks', h('table', h('thead', h('tr', h('th', { scope: 'col' }, 'Check'), h('th.num', { scope: 'col' }, 'Faults'))), body)));
}
// Back to the list of checks, at the check the reader came from.
function backToChecks(code) {
  go({ check: null, kind: null });
  const btn = document.querySelector(`.checks .open[data-code="${code}"]`);
  if (btn) { btn.scrollIntoView({ block: 'center', behavior: 'auto' }); btn.focus({ preventScroll: true }); }
}
function checkDetail(main, c, rows) {
  const cr = rows.filter(r => r.code === c.code);
  const sec = h('section.detail', { 'aria-label': `Check ${c.code}` },
    h('p.crumbs', h('button', { type: 'button', onclick: () => backToChecks(c.code) }, 'All checks'), ` / ${c.code}`),
    h('div.detail-head', h('h2', h('span.code', c.code), rich(c.question)), copyLinkBtn()),
    cr.length ? h('p.sub', `${countText(counts(cr))}${filtersChanged() ? ' with the current search and filters' : ''}.`) : null);
  const rank = k => { const kr = cr.filter(r => r.kind === k.kind); return kr.length ? worst(kr) : 9; };
  for (const k of [...c.kinds].sort((a, b) => rank(a) - rank(b))) {
    const kr = cr.filter(r => r.kind === k.kind);
    const result = k.reading
      ? h('span', `${n(k.faults)} readings, listed in `, h('a', { href: repoUrl('report/readings.csv') }, 'report/readings.csv'))
      : kr.length ? null : h('span', k.faults ? 'Hidden by the current search or filters.' : 'No faults: the theorem proves the list is empty.');
    const targeted = state.kind === k.kind;
    sec.append(h('div.kind' + (targeted ? '.targeted' : ''), { id: 'kind-' + k.kind, tabindex: '-1' },
      h('p.kh', h('strong', nameOf(k.kind)), k.conjecture ? h('span.kn', 'a guess, tested') : null),
      k.reading ? null : expectBlock(k.kind, kr, k.rule),
      h('div.meta',
        kr.length ? kindMeta(kr, { proof: false }) : null,
        result,
        h('span', 'Proved over all the documentation by ', h('a.mono', { href: repoUrl(k.proof.at) }, shortThm(k.proof.name))),
        h('a', { href: repoUrl(k.def) }, 'Lean definition'))));
    if (kr.length) sec.append(...rowsTable(kr, { compact: true, proof: false }));
  }
  main.append(sec);
}

// ---- All rows view
function sortedRows(rows) {
  if (state.rowSort === 'default') return rows;
  const copy = [...rows];
  const byFile = (a, b) => (a.page || '\uffff').localeCompare(b.page || '\uffff');
  const byLine = (a, b) => (a.line ?? 1e9) - (b.line ?? 1e9);
  const byCheck = (a, b) => CODE_AT[a.code] - CODE_AT[b.code];
  if (state.rowSort === 'file') copy.sort((a, b) => byFile(a, b) || byLine(a, b) || byCheck(a, b));
  else if (state.rowSort === 'check') copy.sort((a, b) => byCheck(a, b) || byFile(a, b) || byLine(a, b));
  else if (state.rowSort === 'line') copy.sort((a, b) => byLine(a, b) || byFile(a, b) || byCheck(a, b));
  return copy;
}
function rowsView(main) {
  const rows = visible();
  const sortCtrl = rows.length > 1 ? h('div.rows-sort',
    h('label', { for: 'row-sort' }, 'Sort'),
    h('select', { id: 'row-sort', 'data-focus': 'row-sort', onchange: e => go({ rowSort: e.target.value }, false) },
      [
        ['default', 'Default'],
        ['file', 'File A–Z'],
        ['check', 'Check'],
        ['line', 'Line'],
      ].map(([v, label]) => h('option', { value: v, selected: state.rowSort === v }, label)))) : null;
  main.append(h('div.rows-bar',
    h('p.count', `${n(rows.length)} ${rows.length === 1 ? 'row' : 'rows'}${rows.length ? ': ' + countText(counts(rows)) : ''}.`),
    sortCtrl));
  if (rows.length) { main.append(...rowsTable(sortedRows(rows))); return; }
  const scope = ROWS.filter(r => (!state.family || CHECK[r.code].family === state.family) && (!state.code || r.code === state.code));
  const readings = D.checks.filter(c => (!state.family || c.family === state.family) && (!state.code || c.code === state.code))
    .flatMap(c => c.kinds).filter(k => k.reading).reduce((a, k) => a + k.faults, 0);
  main.append(h('div.empty', h('p', scope.length
    ? 'Nothing matches. Clear the search, or turn a status back on.'
    : readings ? ['No faults here. This check lists ', n(readings), ' readings instead, in ', h('a', { href: repoUrl('report/readings.csv') }, 'report/readings.csv'), '.']
      : 'No faults here: the theorems prove these lists are empty.')));
}

// ---- Search and filters, shared by every view
function syncSearchUI() {
  const q = document.getElementById('q');
  const clear = document.getElementById('q-clear');
  const kbd = document.getElementById('q-kbd');
  if (!q || !clear || !kbd) return;
  const hasText = q.value.length > 0;
  clear.hidden = !hasText;
  kbd.hidden = hasText || document.activeElement === q;
}
function filterbar() {
  // Built once; syncFilters() updates it in place, so a control keeps focus while it is used.
  const bar = document.getElementById('filterbar');
  const chips = h('div.chips');
  for (const s of ORDER) {
    const input = h('input', { type: 'checkbox', id: `show-${s}` });
    input.addEventListener('change', () => {
      if (input.checked) state.show.add(s); else state.show.delete(s);
      go({}, false);
    });
    chips.append(h('label.chip', { for: `show-${s}`, title: `${STATUS[s].title}: ${STATUS[s].what}` }, input, mark(s), STATUS[s].plural, h('span.n', { id: `n-${s}` })));
  }
  const family = h('select', { id: 'f-family', 'aria-label': 'Family', onchange: e => go({ family: e.target.value, code: '' }, false) },
    h('option', { value: '' }, 'All families'), D.families.map(f => h('option', { value: f.id }, f.name)));
  const check = h('select', { id: 'f-code', 'aria-label': 'Check', onchange: e => go({ code: e.target.value }, false) });
  const reset = h('button.reset', { type: 'button', onclick: () => { go({ q: '', show: new Set(ORDER), family: '', code: '' }, false); document.getElementById('q').focus(); } },
    'Clear search and filters');
  bar.replaceChildren(chips, h('div.selects', family, check), reset);
}
// The filter bar shows the state. Chip counts are what the search, family and check leave.
function syncFilters() {
  const tokens = tokensOf(state.q);
  const scope = ROWS.filter(r => matches(r, tokens) &&
    (!state.family || CHECK[r.code].family === state.family) && (!state.code || r.code === state.code));
  const c = counts(scope), all = counts(ROWS);
  for (const s of ORDER) {
    document.getElementById(`show-${s}`).checked = state.show.has(s);
    document.getElementById(`n-${s}`).textContent = c[s] === all[s] ? n(c[s]) : `${n(c[s])} of ${n(all[s])}`;
  }
  document.getElementById('f-family').value = state.family;
  const check = document.getElementById('f-code');
  const want = ['', ...D.checks.filter(x => !state.family || x.family === state.family).map(x => x.code)];
  if ([...check.options].map(o => o.value).join() !== want.join()) {
    check.replaceChildren(h('option', { value: '' }, 'All checks'),
      ...want.slice(1).map(code => h('option', { value: code }, `${code}: ${CHECK[code].question.replace(/`/g, '')}`)));
  }
  check.value = state.code;
  // The reset link keeps its place (no layout jump) and is only usable when there is something to clear.
  const reset = document.querySelector('.reset');
  reset.style.visibility = filtersChanged() ? 'visible' : 'hidden';
  reset.disabled = !filtersChanged();
}

// ---- At a glance: the whole picture before the search. Built once; it does not follow the filters
// (it is how a reader picks them). Each number and list item opens the matching view below.
function jump(changes) {
  go({ q: '', show: new Set(ORDER), family: '', code: '', file: null, check: null, kind: null, ...changes });
  if (!changes.kind) document.getElementById('explore').scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
}
const fill2 = s => `var(--${s === 'byDesign' ? 'bydesign' : s === 'counterexample' ? 'counter' : 'defect'})`;
function overview() {
  const all = counts(ROWS);
  const files = new Set(ROWS.filter(r => r.page).map(r => r.page));
  const kinds = D.checks.flatMap(c => c.kinds.filter(k => !k.reading));
  const clean = kinds.filter(k => !k.faults).length;
  const readingCheck = D.checks.find(c => c.kinds.some(k => k.reading));
  document.getElementById('ov-sum').replaceChildren(
    `${n(ROWS.length)} faults in ${n(files.size)} files, found by ${D.checks.length} checks. `,
    `${n(clean)} of the ${kinds.length} kinds of problem they look for never occur.`,
    ...(D.totals.readings && readingCheck ? [
      ' ',
      h('button.linkish', { type: 'button', onclick: () => jump({ view: 'checks', check: readingCheck.code }) },
        `${n(D.totals.readings)} informational readings`),
      ' are listed separately.',
    ] : []));

  // The ledger: each status, its count and what it means (the page's legend).
  const cell = (key, num, label, what, onclick) => h('button.cell', { type: 'button', onclick, 'aria-label': `${n(num)} ${label}: ${what}. Show them.` },
    h('span.big', key ? mark(key) : null, n(num)), h('span.lab', label), h('span.what', what));
  document.getElementById('ledger').replaceChildren(
    ...ORDER.map(s => cell(s, all[s], STATUS[s].plural, STATUS[s].what, () => jump({ view: 'rows', show: new Set([s]) }))),
    cell(null, files.size, files.size === 1 ? 'file' : 'files', 'pages, reference files and specs with at least one fault', () => jump({ view: 'pages' })));

  // Three short lists: where the faults are, the pages with most defects, the commonest problems.
  const tip = document.getElementById('tip');
  const bar = (parts, max, label) => {
    const track = h('span.track', { role: 'img', 'aria-label': label });
    for (const [s, v] of parts) {
      if (!v) continue;
      const seg = h('span.segm', { style: `width:${(100 * v / max).toFixed(2)}%;background:${fill2(s)}` });
      seg.addEventListener('pointerenter', () => { tip.textContent = `${n(v)} ${v === 1 ? STATUS[s].label : STATUS[s].plural}`; tip.hidden = false; });
      seg.addEventListener('pointermove', e => { tip.style.left = Math.min(e.clientX + 12, innerWidth - 220) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
      seg.addEventListener('pointerleave', () => { tip.hidden = true; });
      track.append(seg);
    }
    return track;
  };
  const list = (title, note, items) => h('section.ov-list', { 'aria-label': title },
    h('h3', title), h('p.note', note), h('ol', items));
  const item = (label, parts, max, total, onclick, mono = false) => h('li', h('button.ov-item', { type: 'button', onclick },
    h('span.ov-label' + (mono ? '.mono' : ''), mono ? breakable(label) : label), h('span.ov-n', n(total)), bar(parts, max, `${label}: ${countText(Object.fromEntries(parts))}`)));

  const fams = D.families.map(f => ({ f, c: counts(ROWS.filter(r => CHECK[r.code].family === f.id)) }))
    .map(x => ({ ...x, total: x.c.defect + x.c.byDesign + x.c.counterexample }));
  const fmax = Math.max(1, ...fams.map(x => x.total));
  const byArea = list('Where they are', 'All faults by part of the docs.',
    fams.map(({ f, c, total }) => item(f.name, ORDER.map(s => [s, c[s]]), fmax, total, () => jump({ view: 'checks', family: f.id }))));

  const perFile = new Map();
  for (const r of ROWS) if (r.page && r.status === 'defect') perFile.set(r.page, (perFile.get(r.page) || 0) + 1);
  const top = [...perFile].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 7);
  const pmax = Math.max(1, ...top.map(t => t[1]));
  const byPage = list('Files with the most defects', 'Defects only; open a file to see each one.',
    top.map(([page, k]) => item(page, [['defect', k]], pmax, k, () => jump({ view: 'pages', file: page }), true)));

  const perKind = new Map();
  for (const r of ROWS) if (r.status === 'defect') perKind.set(r.kind, { code: r.code, k: (perKind.get(r.kind)?.k || 0) + 1 });
  const common = [...perKind].sort((a, b) => b[1].k - a[1].k).slice(0, 7);
  const kmax = Math.max(1, ...common.map(c => c[1].k));
  const byKind = list('Most common problems', 'Defects by kind of problem.',
    common.map(([kind, { code, k }]) => item(nameOf(kind), [['defect', k]], kmax, k, () => jump({ view: 'checks', check: code, kind }))));

  document.getElementById('ov-grid').replaceChildren(byArea, byPage, byKind);
}
// When the address opens a file, a check or a search, start at the findings rather than the overview.
const deepLinked = () => !!(state.file || state.check || state.q || state.view !== 'pages' || filtersChanged());
function tabs() {
  for (const t of document.querySelectorAll('[role="tab"]')) {
    const on = t.dataset.view === state.view;
    t.setAttribute('aria-selected', on ? 'true' : 'false');
    t.tabIndex = on ? 0 : -1;
  }
}
function render() {
  document.getElementById('tip').hidden = true;
  tabs();
  syncFilters();
  const q = document.getElementById('q');
  if (q.value !== state.q) q.value = state.q;
  syncSearchUI();
  const main = document.getElementById('main');
  main.replaceChildren();
  ({ pages: pagesView, checks: checksView, rows: rowsView })[state.view](main);
  // Screen readers hear the result line after a search or filter change.
  document.getElementById('status').textContent = main.querySelector('.count, .detail .sub')?.textContent || '';
}

// ---- Theme
function themeButton() {
  const btn = document.getElementById('theme');
  const sync = () => {
    const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.title = dark ? 'Switch to the light theme' : 'Switch to the dark theme';
  };
  sync();
  btn.addEventListener('click', () => {
    const next = btn.getAttribute('aria-pressed') === 'true' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
    sync();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', sync);
}

// ---- Start
async function start() {
  themeButton();
  try {
    const res = await fetch('data.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    D = await res.json();
  } catch (e) {
    document.getElementById('ov-sum').textContent = '';
    document.getElementById('main').replaceChildren(h('div.empty', h('p',
      `The findings could not be loaded (${e.message}). Reload the page. The same rows are in report/faults.csv in the repository.`)));
    return;
  }
  for (const c of D.checks) CHECK[c.code] = c;
  CODE_AT = Object.fromEntries(D.checks.map((c, i) => [c.code, i]));
  const familyName = Object.fromEntries(D.families.map(f => [f.id, f.name]));
  ROWS = D.rows.map(([code, kind, file, line, entity, target, st, theorem, thmAt]) => {
    const page = file ? pageOf(file) : null;
    const shown = target ? target.replace(/^content\/en-us\//, '') : target;
    const row = { code, kind, file, line, entity, target: shown, status: D.statuses[st], theorem, thmAt, page };
    const e = D.explain[kind];
    row.hay = [
      page || 'rule model rule models',
      line != null ? String(line) : null,
      entity, target, kind, words(kind), e.name,
      fillText(foundTemplate(row), row),
      fillText(e.expected, row),
      fillText(e.fix, row),
      code, CHECK[code].question.replace(/`/g, ''),
      familyName[CHECK[code].family],
      theorem,
    ].filter(Boolean).join(' ').toLowerCase();
    return row;
  });
  // Check order, then status, then file and line (numerically).
  ROWS.sort((a, b) => CODE_AT[a.code] - CODE_AT[b.code] || ORDER.indexOf(a.status) - ORDER.indexOf(b.status) ||
    (a.page || '').localeCompare(b.page || '') || (a.line ?? 0) - (b.line ?? 0));

  document.getElementById('lede').replaceChildren('What the Lean kernel proves about Roblox\'s open-source documentation, at commit ',
    h('a', { href: `https://github.com/Roblox/creator-docs/tree/${D.creatorDocsCommit}` }, h('code', D.creatorDocsCommit.slice(0, 7))), '.');
  document.getElementById('foot-links').replaceChildren(
    h('a', { href: D.repo }, 'Source and proofs on GitHub'), '. ',
    h('a', { href: repoUrl('docs/how-it-works.md') }, 'How it works'), '. ',
    h('a', { href: repoUrl('docs/checks.md') }, 'The checks in Lean'), '. ',
    h('a', { href: repoUrl('report/faults.csv') }, 'All rows as CSV'), '. ',
    h('a', { href: repoUrl('report/readings.csv') }, 'Readings as CSV'), '.');
  readURL();
  filterbar();
  overview();
  render();
  if (state.view === 'checks' && state.check && state.kind) {
    document.getElementById('kind-' + state.kind)?.scrollIntoView({ block: 'start' });
  } else if (deepLinked()) {
    document.getElementById('explore').scrollIntoView({ block: 'start' });
  }

  let timer = null;
  const qInput = document.getElementById('q');
  const clearBtn = document.getElementById('q-clear');
  qInput.addEventListener('input', e => {
    syncSearchUI();
    clearTimeout(timer);
    timer = setTimeout(() => {
      const tokens = tokensOf(e.target.value);
      const keep = state.file && ROWS.some(x => (state.file === MODEL_KEY ? !x.page : x.page === state.file) && matches(x, tokens));
      go({ q: e.target.value, file: keep ? state.file : null }, false);
    }, 150);
  });
  qInput.addEventListener('focus', syncSearchUI);
  qInput.addEventListener('blur', syncSearchUI);
  qInput.addEventListener('keydown', e => {
    if (e.key === 'Escape' && (qInput.value || state.q)) {
      e.preventDefault();
      clearTimeout(timer);
      qInput.value = '';
      syncSearchUI();
      go({ q: '' }, false);
    }
  });
  clearBtn.addEventListener('click', () => {
    clearTimeout(timer);
    qInput.value = '';
    syncSearchUI();
    go({ q: '' }, false);
    qInput.focus();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    e.preventDefault();
    qInput.focus();
    qInput.select();
  });

  const toTop = document.getElementById('to-top');
  const syncTop = () => { toTop.hidden = window.scrollY < 480; };
  syncTop();
  addEventListener('scroll', syncTop, { passive: true });
  toTop.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
    document.getElementById('ov-title')?.focus({ preventScroll: true });
  });

  for (const t of document.querySelectorAll('[role="tab"]')) {
    t.addEventListener('click', () => go({ view: t.dataset.view }));
    t.addEventListener('keydown', e => {
      const all = [...document.querySelectorAll('[role="tab"]')];
      const i = all.indexOf(t);
      const j = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i + all.length - 1) % all.length : -1;
      if (j < 0) return;
      e.preventDefault();
      go({ view: all[j].dataset.view });
      all[j].focus();
    });
  }
  addEventListener('popstate', () => { readURL(); render(); });
  // Redraw when the layout crosses the narrow breakpoint (the tree's disclosure depends on it).
  let wasNarrow = narrow();
  const relayout = () => { if (narrow() !== wasNarrow) { wasNarrow = narrow(); render(); } };
  NARROW.addEventListener('change', relayout);
  addEventListener('resize', relayout);
}
start();
