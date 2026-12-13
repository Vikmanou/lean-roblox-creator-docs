---
name: creator-docs findings explorer
description: A lookup tool over the faults the Lean kernel proves in Roblox's creator documentation.
colors:
  paper: "#EEF2F7"
  surface: "#FFFFFF"
  panel: "#F6F8FB"
  ink: "#1B2138"
  ink-muted: "#4A5372"
  rule: "#D3DAE6"
  accent-indigo: "#4F46B8"
  hit: "#E4E2FA"
  status-defect: "#B3261E"
  status-by-design: "#D4A21A"
  status-counterexample: "#1F5FA8"
typography:
  title: { fontFamily: "system sans (Segoe UI Variable, system-ui)", fontSize: 1.5rem, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.01em }
  heading: { fontFamily: "system sans", fontSize: 1.375rem, fontWeight: 700, lineHeight: 1.25 }
  subheading: { fontFamily: "system sans", fontSize: 1.0625rem, fontWeight: 700 }
  body: { fontFamily: "system sans", fontSize: 1rem, fontWeight: 400, lineHeight: 1.5 }
  table: { fontFamily: "system sans", fontSize: 0.9375rem }
  label: { fontFamily: "system sans", fontSize: 0.875rem }
  data: { fontFamily: "ui-monospace (Cascadia Mono, SF Mono, Menlo)", fontSize: 0.875em }
rounded:
  control: 999px
  panel: 8px
  row: 6px
spacing:
  s1: 0.25rem
  s2: 0.5rem
  s3: 0.75rem
  s4: 1rem
  s5: 1.5rem
  s6: 2rem
  s7: 3rem
---

# Design System: creator-docs findings explorer

Not committed to `build/site`: this file is for whoever changes the page. The code is the source
(`style.css` tokens on `:root`, dark values under `prefers-color-scheme` and `[data-theme]`).

## Overview

**North star: the reference desk.** A quiet, exact place to look something up. Mode: *Operate*
(a lookup tool). Two readers: a docs writer asking "what is wrong with my page?", and a Lean reader
asking "what does this check mean, and where is the proof?". The page disappears into those tasks:
the search is the first thing, the data is the content, and the chrome stays out of the way.

Key characteristics: one family of type at a fixed scale; color only for status and for what can be
clicked; data in monospace and prose in sans; every number generated from `report/`.

## Colors

### Neutral
- **Paper** (#EEF2F7): the page. **Surface** (#FFFFFF): tables and inputs. **Panel** (#F6F8FB): the
  file tree, table headers, hovered rows, empty states.
- **Ink** (#1B2138) for text; **Ink muted** (#4A5372) for counts, labels and secondary lines.
- **Rule** (#D3DAE6): borders and dividers, one weight everywhere.

### Primary
- **Accent indigo** (#4F46B8): links, the selected tab and the selected file. Nothing decorative.
- **Hit** (#E4E2FA): hover and focus wash.

### Status (validated with the dataviz palette checks; dark: #E0524F, #BE971C, #5B9BEA)
- **Defect** (#B3261E) diamond, **By design** (#D4A21A) square, **Counterexample** (#1F5FA8) circle.

**The Status Rule.** A status is never color alone: it is always a shape, a color and a word, and
the three never stand for anything else.

All text pairs pass WCAG AA in both themes (lowest: accent on hit, 5.2:1).

## Typography

One system sans for everything (Operate mode permits it); monospace only for data: paths, API keys,
theorem names. A fixed rem scale with a ratio of about 1.2; no fluid type.

### Hierarchy
- **Title** (700, 1.5rem): the page name, one line.
- **Heading** (700, 1.375rem): the selected file (in monospace) or check.
- **Subheading** (700, 1.0625rem): a check within a file.
- **Body** (400, 1rem, 1.5): prose, measure kept under 75ch.
- **Table** (0.9375rem) and **Label** (0.875rem): data rows, counts, chips.

## Layout

A single column up to 76rem: the overview first, then "Every finding" (search, filters, tabs, view); a link that opens a file, check or search starts at the findings. Pages view: the file tree (15–21rem) beside the selected file; below
52rem the tree folds into a "Browse files" disclosure that closes once a file is chosen. Below 40rem
table rows become labeled stacks. Spacing comes from the s1–s7 scale: tight inside groups, wider
between them, more space above a heading than below it.

## Elevation & Depth

Flat. Depth is tone (paper, panel, surface) and one-pixel rules; no shadows except the focus ring
on the search field.

## Shapes

Pills (999px) for controls (chips, selects, buttons); 8px for panels and tables; 6px for tree rows.

## Components

- **At a glance:** a summary line (with a link to the separate informational readings check), then the
  ledger (one bordered strip of four cells: each status with its count and meaning, which is the
  page's legend, and the files count), then three short ranked lists (by family, files by defects,
  problems by defects) with thin bars. One surface with rules, never a card grid. Every cell and
  item is a button that opens the view below; items in "Most common problems" jump directly to the
  targeted kind section. It shows the whole data and does not follow the filters.
- **Search field:** large, full width, first in "Every finding". Tokenized whitespace-AND matching
  over all visible row text (paths, line numbers, API keys, kind names, rendered explanations, check
  questions, and families). Includes an inline Clear (`×`) button when non-empty, `Escape` to clear
  when focused, and a subtle `/` shortcut hint (hidden on narrow screens and while focused).
- **Filter bar:** status chips with counts (persisting `show=none` when all chips are off), family
  and check selects, and "Clear search and filters" only when something is set. One bar filters
  every view.
- **Status chips:** their meaning is in each chip's title and in the ledger above.
- **File tree:** folders with an SVG chevron, a count per node (`◆ 3` when all are defects,
  `◆ 1 of 3` when mixed, `2` when no defects), sort A–Z or by defects; the selected file is filled
  with the accent and scrolled into view. Rule-model findings (`r.page === null`) appear as a
  dedicated `Rule models` entry separated at the bottom of the tree so they never vanish in Pages
  view.
- **Detail header:** file path or check title paired with a `Copy link` pill button that copies the
  current URL and confirms with `"Copied"` and an `aria-live` announcement.
- **Kind block:** the kind's plain name (`spec/explain.json`), what all its rows share (status,
  proof), then Expected and How to fix once for every row; a check's page adds the rule as checked.
  When linked directly via `kind`, the block receives a left accent rule and `--hit` wash.
- **All rows toolbar:** row count paired with a compact Sort select (`Default`, `File A–Z`, `Check`,
  `Line`), persisted in the URL as `rsort`.
- **What's wrong cell:** the sentence of what was found. Where the block above does not name the
  kind (all rows, search results), the cell starts with the kind's name and adds Expected and Fix.
- **Rows table:** columns that repeat one value are left out when the block above states it.
- **Loading & navigation aids:** a quiet `"Loading findings…"` state before `data.json` resolves,
  and a fixed `↑ Overview` pill button that appears once scrolled deep into the page.

## Do's and Don'ts

- Do keep every number generated from the data; never type a count into the page.
- Do state a shared value once above a table rather than in every row.
- Do bring the top of the view into sight after any navigation.
- Don't add decoration without a job: no gradients, glass, shadows, eyebrow labels or icon glyphs.
- Don't color anything with a status color unless it is that status.
- Don't add external requests; the page and `data.json` are the whole site.
