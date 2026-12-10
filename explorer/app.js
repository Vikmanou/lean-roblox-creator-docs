// The findings explorer. Reads data.json (built by scripts/explorer.js from report/) and renders
// three views: Pages (folder tree and one file), Checks (one check) and All rows. The state lives
// in the URL query, so every view can be linked. All text from the data goes in as text nodes.
'use strict';

const STATUS = {
  defect: { label: 'defect', plural: 'defects' },
  byDesign: { label: 'by design', plural: 'by design' },
  counterexample: { label: 'counterexample', plural: 'counterexamples' },
};
const PAGE_SIZE = 200;
const n = x => x.toLocaleString('en-US');

// ---- DOM helper: h('tag.class', {attrs}, ...children). Strings become text nodes.
function h(spec, attrs, ...kids) {
  const [tag, ...cls] = spec.split('.');
  const el = document.createElement(tag);
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}
const mark = s => h('span.mark.' + s, { 'aria-hidden': 'true' });
const statusEl = s => h('span.status', mark(s), STATUS[s].label);

let D = null;          // data.json
let ROWS = [];         // rows as objects
let CHECK = {};        // code -> check
const state = { view: 'pages', q: '', show: new Set(Object.keys(STATUS)), file: null, check: null, family: '', code: '', limit: PAGE_SIZE };

// ---- URL state
function readURL() {
  const p = new URLSearchParams(location.search);
  state.view = ['pages', 'checks', 'rows'].includes(p.get('view')) ? p.get('view') : 'pages';
  state.q = p.get('q') || '';
  const s = p.get('show');
  state.show = new Set(s ? s.split(',').filter(x => STATUS[x]) : Object.keys(STATUS));
  state.file = p.get('file');
  state.check = p.get('check');
  state.family = p.get('family') || '';
  state.code = p.get('code') || '';
  state.limit = PAGE_SIZE;
}
function writeURL(push) {
  const p = new URLSearchParams();
  if (state.view !== 'pages') p.set('view', state.view);
  if (state.q) p.set('q', state.q);
  if (state.show.size !== 3) p.set('show', [...state.show].join(','));
  if (state.view === 'pages' && state.file) p.set('file', state.file);
  if (state.view === 'checks' && state.check) p.set('check', state.check);
  if (state.view === 'rows' && state.family) p.set('family', state.family);
  if (state.view === 'rows' && state.code) p.set('code', state.code);
  const url = location.pathname + (p.toString() ? '?' + p : '');
  history[push ? 'pushState' : 'replaceState'](null, '', url);
}
function go(changes, push = true) {
  Object.assign(state, changes, { limit: PAGE_SIZE });
  writeURL(push);
  render();
  if (push) document.getElementById('main').focus({ preventScroll: true });
}

// ---- Data
const pageOf = file => file.replace(/^content\/en-us\//, '').replace(/^content\//, '');
const sourceUrl = (file, line) => `https://github.com/Roblox/creator-docs/blob/${D.creatorDocsCommit}/${file}` +
  (line ? (file.endsWith('.md') ? '?plain=1' : '') + '#L' + line : '');
const theoremUrl = at => `${D.repo}/blob/${D.sha}/${at}`;
const matches = (r, q) => !q || r.hay.includes(q);
function visible(rows) {
  const q = state.q.trim().toLowerCase();
  return rows.filter(r => state.show.has(r.status) && matches(r, q));
}
function counts(rows) {
  const c = { defect: 0, byDesign: 0, counterexample: 0 };
  for (const r of rows) c[r.status]++;
  return c;
}
const countText = c => Object.keys(STATUS).filter(s => c[s]).map(s => `${n(c[s])} ${c[s] === 1 ? STATUS[s].label : STATUS[s].plural}`).join(', ') || 'none';

// ---- Shared pieces
function rowsTable(rows, { showFile = true, showCheck = true } = {}) {
  const shown = rows.slice(0, state.limit);
  const showEntity = shown.some(r => r.entity);
  const showTarget = shown.some(r => r.target);
  // Each cell carries its column name, which narrow screens show as a label (style.css).
  const td = (label, ...kids) => h(label === 'Line' ? 'td.num' : 'td', { 'data-label': label }, ...kids);
  const head = h('tr',
    showCheck && h('th', { scope: 'col' }, 'Check'),
    showFile && h('th', { scope: 'col' }, 'File'),
    h('th.num', { scope: 'col' }, 'Line'),
    showEntity && h('th', { scope: 'col' }, 'Entity'),
    showTarget && h('th', { scope: 'col' }, 'Points at'),
    h('th', { scope: 'col' }, 'Status'),
    h('th', { scope: 'col' }, 'Proof'));
  const body = h('tbody');
  for (const r of shown) {
    body.append(h('tr',
      showCheck && td('Check', h('button.linkish', { type: 'button', title: CHECK[r.code].question, onclick: () => go({ view: 'checks', check: r.code }) }, r.code)),
      showFile && td('File', r.page
        ? h('button.linkish', { type: 'button', onclick: () => go({ view: 'pages', file: r.page }) }, r.page)
        : h('span', { title: 'A finding about a Lean model, not a line of the documentation' }, '(model)')),
      td('Line', r.file ? h('a', { href: sourceUrl(r.file, r.line), title: 'Open the line in the pinned source' }, r.line ?? 'file') : '–'),
      showEntity && td('Entity', r.entity ? h('span.mono', r.entity) : ''),
      showTarget && td('Points at', r.target ? h('span.mono', r.target) : ''),
      td('Status', statusEl(r.status)),
      td('Proof', h('a', { href: theoremUrl(r.thmAt), title: r.theorem }, 'theorem'))));
  }
  const wrap = [h('div.tablewrap.rowtable', h('table', h('thead', head), body))];
  if (rows.length > state.limit) {
    wrap.push(h('button.more', { type: 'button', onclick: () => { state.limit += PAGE_SIZE * 5; render(); } },
      `Show more (${n(rows.length - state.limit)} left)`));
  }
  return wrap;
}
// A rule's text, with its `code spans` set as code.
const rich = s => s.split(/`([^`]+)`/).map((part, i) => i % 2 ? h('code', part) : part);
const conjLabel = k => k.conjecture && !/conjecture/.test(k.rule) ? ' (conjecture)' : '';
function ruleText(code, kind) {
  const k = CHECK[code].kinds.find(x => x.kind === kind);
  return h('p.rule', h('code', kind), conjLabel(k), ': ', rich(k.rule));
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
function bar(c, max) {
  const el = h('span.bar', { 'aria-hidden': 'true' });
  for (const s of Object.keys(STATUS)) {
    if (!c[s]) continue;
    el.append(h('span', { style: `width:${(100 * c[s] / max).toFixed(2)}%;background:var(--${s === 'byDesign' ? 'bydesign' : s === 'counterexample' ? 'counter' : 'defect'})` }));
  }
  return el;
}
function treeList(node, openAll) {
  const ul = h('ul');
  const items = [...node.dirs.values()].map(d => ({ d })).concat([...node.files.values()].map(f => ({ f })));
  // Each bar is its node's own split by status (the count beside it gives the size).
  items.sort((a, b) => (b.d ? 1 : 0) - (a.d ? 1 : 0) || ((a.d || a.f).name < (b.d || b.f).name ? -1 : 1));
  for (const it of items) {
    const x = it.d || it.f;
    const c = counts(x.rows);
    const label = `${x.name}${it.d ? '/' : ''}`;
    const node = h('span.node', h('span.name', label), h('span.num', n(x.rows.length)), bar(c, x.rows.length));
    if (it.d) {
      const open = openAll || (state.file && state.file.startsWith(x.path + '/'));
      ul.append(h('li', h('details.dir', { open },
        h('summary', { 'aria-label': `${label} ${countText(c)}` }, node), treeList(x, openAll))));
    } else {
      ul.append(h('li', h('button.file-btn', {
        type: 'button', 'aria-current': state.file === x.path ? 'true' : null, 'aria-label': `${x.path}: ${countText(c)}`,
        onclick: () => go({ file: x.path }),
      }, node)));
    }
  }
  return ul;
}
function pagesView(main) {
  const rows = visible(ROWS);
  const tree = buildTree(rows);
  const files = rows.filter(r => r.page).reduce((s, r) => s.add(r.page), new Set());
  main.append(h('p.count', `${n(files.size)} ${files.size === 1 ? 'file' : 'files'} with ${countText(counts(rows))}${state.q ? ` matching “${state.q}”` : ''}.`));
  const left = h('nav.tree', { 'aria-label': 'Documentation files with faults' }, h('h2', 'creator-docs'),
    files.size ? treeList(tree, !!state.q.trim() && files.size <= 60) : h('p', 'No file matches.'));
  const right = h('section.detail', { 'aria-label': 'Selected file' });
  const fileRows = state.file ? rows.filter(r => r.page === state.file) : [];
  if (!state.file && state.q.trim()) {
    right.append(h('h2', `Rows matching “${state.q.trim()}”`),
      h('p.sub', 'Pick a file to see all its findings, grouped by check.'));
    right.append(...(rows.length ? rowsTable(rows) : [h('p.empty', 'No row matches. Try part of a path, an API name or a link target.')]));
  } else if (!state.file) {
    right.append(h('div.empty', h('p', 'Pick a file in the tree, or search for a page path, an API name such as ',
      h('code', 'Players.Kick'), ' or a link target.'),
    h('p', 'Most findings are in the engine API reference (', h('code', 'reference/engine/'), '). Folders are listed first; the bar under each name splits its faults by status.')));
  } else {
    const all = ROWS.filter(r => r.page === state.file);
    const file = all[0]?.file;
    right.append(h('h2.path', state.file));
    right.append(h('p.sub', file ? [countText(counts(all)), ' in ', h('a', { href: sourceUrl(file) }, file), ` at creator-docs ${D.creatorDocsCommit.slice(0, 7)}.`]
      : 'This file has no faults.'));
    if (all.length && !fileRows.length) right.append(h('p.empty', 'The search or the status filter hides every row of this file.'));
    for (const c of D.checks) {
      const cr = fileRows.filter(r => r.code === c.code);
      if (!cr.length) continue;
      right.append(h('h3', h('span.code', c.code), rich(c.question)));
      for (const kind of [...new Set(cr.map(r => r.kind))]) {
        right.append(ruleText(c.code, kind));
        right.append(...rowsTable(cr.filter(r => r.kind === kind), { showFile: false, showCheck: false }));
      }
    }
  }
  main.append(h('div.split', left, right));
}

// ---- Checks view
function checksView(main) {
  const rows = visible(ROWS);
  const list = h('div.checklist', { role: 'list' });
  for (const f of D.families) {
    list.append(h('h2.familyhead', f.name));
    for (const c of D.checks.filter(x => x.family === f.id)) {
      const cr = rows.filter(r => r.code === c.code);
      const reading = c.kinds.find(k => k.reading);
      const meta = reading ? `${n(reading.faults)} readings (listed in report/readings.csv)` : cr.length ? countText(counts(cr)) : 'no faults';
      list.append(h('div', { role: 'listitem' }, h('button.check-btn', {
        type: 'button', 'aria-current': state.check === c.code ? 'true' : null, onclick: () => go({ check: c.code }),
      }, h('span.q', h('span.code', c.code), rich(c.question)), h('span.meta', meta))));
    }
  }
  if (state.check && CHECK[state.check]) {
    const c = CHECK[state.check];
    const cr = rows.filter(r => r.code === c.code);
    const sec = h('section.detail', { 'aria-label': `Check ${c.code}` },
      h('h2', h('span.code', c.code), rich(c.question)),
      h('p.sub', `${countText(counts(cr))}${state.q ? ` matching “${state.q}”` : ''}.`),
      h('ul.kinds', c.kinds.map(k => h('li', h('a', { href: theoremUrl(k.def), title: 'The Lean definition' }, h('code', k.kind)),
        conjLabel(k), ': ', rich(k.rule)))));
    for (const k of c.kinds) {
      const kr = cr.filter(r => r.kind === k.kind);
      if (!kr.length) continue;
      sec.append(h('h3', h('code', k.kind)), ...rowsTable(kr, { showCheck: false }));
    }
    main.append(sec, h('hr', { style: 'border:0;border-top:1px solid var(--rule);margin:2rem 0' }));
  }
  main.append(list);
}

// ---- All rows view
function rowsView(main) {
  let rows = visible(ROWS);
  if (state.family) rows = rows.filter(r => CHECK[r.code].family === state.family);
  if (state.code) rows = rows.filter(r => r.code === state.code);
  const fam = h('select', { id: 'f-family', onchange: e => go({ family: e.target.value, code: '' }, false) },
    h('option', { value: '' }, 'All families'), D.families.map(f => h('option', { value: f.id, selected: state.family === f.id }, f.name)));
  const chk = h('select', { id: 'f-code', onchange: e => go({ code: e.target.value }, false) },
    h('option', { value: '' }, 'All checks'),
    D.checks.filter(c => !state.family || c.family === state.family).map(c => h('option', { value: c.code, selected: state.code === c.code }, `${c.code}: ${c.question}`)));
  main.append(h('div.filters', h('label', { for: 'f-family' }, 'Family', fam), h('label', { for: 'f-code' }, 'Check', chk)));
  main.append(h('p.count', `${n(rows.length)} rows: ${countText(counts(rows))}.`));
  main.append(...(rows.length ? rowsTable(rows) : [h('p.empty', 'No row matches. Clear the search or turn a status back on.')]));
}

// ---- Overview chart: faults per family, stacked by status, with a table view.
function chart() {
  const box = document.getElementById('chart');
  box.replaceChildren();
  const legend = h('ul.legend', Object.keys(STATUS).map(s => h('li', mark(s), STATUS[s].plural)));
  const per = D.families.map(f => ({ f, c: counts(ROWS.filter(r => CHECK[r.code].family === f.id)) }))
    .map(x => ({ ...x, total: x.c.defect + x.c.byDesign + x.c.counterexample }));
  const max = Math.max(...per.map(x => x.total));
  const grid = h('div.chart');
  const tip = document.getElementById('tip');
  for (const { f, c, total } of per) {
    const track = h('div.track', { role: 'img', 'aria-label': `${f.name}: ${countText(c)}` });
    for (const s of Object.keys(STATUS)) {
      if (!c[s]) continue;
      const seg = h('span.seg', { style: `width:${(100 * c[s] / max).toFixed(2)}%;background:var(--${s === 'byDesign' ? 'bydesign' : s === 'counterexample' ? 'counter' : 'defect'})` });
      seg.addEventListener('pointerenter', () => { tip.textContent = `${f.name}: ${n(c[s])} ${c[s] === 1 ? STATUS[s].label : STATUS[s].plural}`; tip.hidden = false; });
      seg.addEventListener('pointermove', e => { tip.style.left = Math.min(e.clientX + 12, innerWidth - 200) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });
      seg.addEventListener('pointerleave', () => { tip.hidden = true; });
      track.append(seg);
    }
    grid.append(
      h('span.label', h('button', { type: 'button', title: `Show the rows of ${f.name}`, onclick: () => go({ view: 'rows', family: f.id, code: '' }) }, f.name)),
      track, h('span.total', total ? n(total) : 'none'));
  }
  const table = h('details.datatable', h('summary', 'Show as a table'), h('div.tablewrap', h('table',
    h('thead', h('tr', h('th', { scope: 'col' }, 'Family'), Object.keys(STATUS).map(s => h('th.num', { scope: 'col' }, STATUS[s].plural)), h('th.num', { scope: 'col' }, 'Total'))),
    h('tbody', per.map(({ f, c, total }) => h('tr', h('td', f.name), Object.keys(STATUS).map(s => h('td.num', n(c[s]))), h('td.num', n(total))))))));
  box.append(legend, grid, table);
}

// ---- Status chips and tabs
function chips() {
  const fs = document.getElementById('statuses');
  for (const el of fs.querySelectorAll('.chip')) el.remove();
  const c = counts(ROWS);
  for (const s of Object.keys(STATUS)) {
    const input = h('input', { type: 'checkbox', checked: state.show.has(s) });
    input.addEventListener('change', () => {
      if (input.checked) state.show.add(s); else state.show.delete(s);
      go({}, false);
    });
    fs.append(h('label.chip', input, mark(s), STATUS[s].plural, h('span.n', n(c[s]))));
  }
}
function tabs() {
  const all = [...document.querySelectorAll('[role="tab"]')];
  for (const t of all) {
    const on = t.dataset.view === state.view;
    t.setAttribute('aria-selected', on ? 'true' : 'false');
    t.tabIndex = on ? 0 : -1;
  }
}
function render() {
  tabs();
  const q = document.getElementById('q');
  if (q.value !== state.q) q.value = state.q;
  for (const el of document.querySelectorAll('.chip input')) el.checked = state.show.has(el.closest('.chip').querySelector('.mark').classList[1]);
  const main = document.getElementById('main');
  main.replaceChildren();
  ({ pages: pagesView, checks: checksView, rows: rowsView })[state.view](main);
}

// ---- Start
async function start() {
  try {
    const res = await fetch('data.json');
    if (!res.ok) throw new Error(`data.json: HTTP ${res.status}`);
    D = await res.json();
  } catch (e) {
    document.getElementById('lede').textContent = `The findings could not be loaded (${e.message}). Reload the page; the same data is in report/faults.csv in the repository.`;
    return;
  }
  for (const c of D.checks) CHECK[c.code] = c;
  ROWS = D.rows.map(([code, kind, file, line, entity, target, st, theorem, thmAt]) => {
    const page = file ? pageOf(file) : null;
    return { code, kind, file, line, entity, target, status: D.statuses[st], theorem, thmAt, page,
      hay: [page, entity, target, kind, code, theorem].filter(Boolean).join(' ').toLowerCase() };
  });
  // Check order, then status, then file and line (numerically).
  const codeAt = Object.fromEntries(D.checks.map((c, i) => [c.code, i]));
  const statusAt = { defect: 0, byDesign: 1, counterexample: 2 };
  ROWS.sort((a, b) => codeAt[a.code] - codeAt[b.code] || statusAt[a.status] - statusAt[b.status] ||
    (a.page || '').localeCompare(b.page || '') || (a.line ?? 0) - (b.line ?? 0));
  const t = D.totals;
  const lede = document.getElementById('lede');
  lede.replaceChildren(
    `The Lean kernel proves ${n(t.faults)} faults in Roblox's open-source documentation at commit `,
    h('a', { href: `https://github.com/Roblox/creator-docs/tree/${D.creatorDocsCommit}` }, h('code', D.creatorDocsCommit.slice(0, 7))), ': ',
    h('strong', `${n(t.defects)} defects`), `, ${n(t.byDesign)} by design and ${n(t.counterexamples)} counterexamples to conjectures. Search for your page, or browse by check.`);
  document.getElementById('foot-links').replaceChildren(
    h('a', { href: D.repo }, 'Source and proofs on GitHub'), ' · ',
    h('a', { href: `${D.repo}/blob/${D.sha}/docs/how-it-works.md` }, 'How it works'), ' · ',
    h('a', { href: `${D.repo}/blob/${D.sha}/docs/checks.md` }, 'The checks in Lean'), ' · ',
    h('a', { href: `${D.repo}/blob/${D.sha}/report/faults.csv` }, 'All rows as CSV'));
  readURL();
  chips();
  chart();
  render();

  let timer = null;
  document.getElementById('q').addEventListener('input', e => {
    clearTimeout(timer);
    timer = setTimeout(() => go({ q: e.target.value }, false), 150);
  });
  for (const t of document.querySelectorAll('[role="tab"]')) {
    t.addEventListener('click', () => go({ view: t.dataset.view }));
    t.addEventListener('keydown', e => {
      const all = [...document.querySelectorAll('[role="tab"]')];
      const i = all.indexOf(t);
      const j = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i + all.length - 1) % all.length : -1;
      if (j < 0) return;
      e.preventDefault();
      all[j].focus();
      go({ view: all[j].dataset.view });
      all[j].focus();
    });
  }
  addEventListener('popstate', () => { readURL(); render(); });
  document.getElementById('theme').addEventListener('click', () => {
    const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark');
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (e) {}
  });
}
start();
