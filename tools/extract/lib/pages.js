// Documentation pages (M5: P1, P2) and code blocks (P3–P7). Facts only: inline API references
// with their line and whether their paragraph mentions deprecation, and the Luau code blocks.
'use strict';
const { refsIn } = require('./refs');

// Fenced code blocks of markdown text: [{ lang, line (of the first code line), code }].
// A fence is a line whose content (after indentation) starts with ≥ 3 backticks; it is closed by
// a line holding only ≥ as many backticks. An unclosed fence runs to the end.
function fences(text) {
  const lines = text.split('\n');
  const out = [];
  const inFence = new Array(lines.length).fill(false);
  for (let i = 0; i < lines.length; i++) {
    const m = /^[ \t]*(`{3,})(.*)$/.exec(lines[i].replace(/\r$/, ''));
    if (!m || m[2].includes('`')) continue;
    const len = m[1].length;
    const lang = (m[2].trim().split(/\s+/)[0] || '').toLowerCase();
    let j = i + 1;
    while (j < lines.length) {
      const c = /^[ \t]*(`{3,})[ \t]*$/.exec(lines[j].replace(/\r$/, ''));
      if (c && c[1].length >= len) break;
      j++;
    }
    for (let k = i; k <= Math.min(j, lines.length - 1); k++) inFence[k] = true;
    out.push({ lang, line: i + 2, code: lines.slice(i + 1, j).map(l => l.replace(/\r$/, '')).join('\n') });
    i = j;
  }
  return { blocks: out, inFence };
}

const isLua = lang => lang === 'lua' || lang === 'luau';
// A paragraph mentions deprecation: P2 does not report references there (deprecation context).
const DEPRECATION = /deprecat|superseded|legacy/i;

// Inline references outside code blocks, both `` `Class.X` `` and `<code>Class.X</code>`:
// [{ line, ctx (paragraph mentions deprecation), kind, type, member }].
function pageRefs(text) {
  const lines = text.split('\n').map(l => l.replace(/\r$/, ''));
  const { inFence } = fences(text);
  // Paragraphs: maximal runs of non-blank lines outside fences; a table row is its own paragraph.
  const para = new Array(lines.length).fill(-1);
  let p = 0;
  for (let i = 0; i < lines.length; i++) {
    if (inFence[i] || lines[i].trim() === '') { p++; continue; }
    if (/^\s*\|/.test(lines[i])) { para[i] = ++p; p++; continue; }
    para[i] = p;
  }
  const ctx = new Map();
  lines.forEach((l, i) => { if (para[i] >= 0 && DEPRECATION.test(l)) ctx.set(para[i], true); });
  const out = [];
  lines.forEach((l, i) => {
    if (para[i] < 0) return;
    // `<code>X</code>` is the HTML form of `` `X` ``; `\|` is a `|` escaped inside a table.
    const text = l.replace(/<code>([^<]*)<\/code>/g, '`$1`').replace(/\\\|/g, '|');
    for (const r of refsIn(text)) out.push({ line: i + 1, ctx: ctx.has(para[i]), ...r });
  });
  return out;
}

// Code blocks of an engine YAML file, found in its raw text (block scalars keep the fence lines
// verbatim, indented), so lines are the file's own. Each block's owner is the entity whose
// text holds it: the member whose list entry the block is in (the n-th `  - ` item of a member
// section is the n-th member of the parsed list), else the type.
// -> { blocks: [{ lang, line, code, member: { section, index } | null }], items: section -> count }
function yamlBlocks(text, memberSections) {
  const lines = text.split('\n');
  const owner = [];
  const items = new Map();
  let section = null, index = -1;
  for (const l of lines) {
    const top = /^([A-Za-z_][A-Za-z0-9_]*):/.exec(l);
    if (top) { section = memberSections.includes(top[1]) ? top[1] : null; index = -1; }
    else if (section !== null && /^  - /.test(l)) { index++; items.set(section, index + 1); }
    owner.push(section !== null && index >= 0 ? { section, index } : null);
  }
  return { blocks: fences(text).blocks.map(b => ({ ...b, member: owner[b.line - 2] })), items };
}

module.exports = { fences, isLua, pageRefs, yamlBlocks };
