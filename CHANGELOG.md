# Changelog

All results are for Roblox/creator-docs at commit `a98a0b134b52249fe64ec156ec6fe849253f5fc7`.
The current numbers are in `report/summary.json` and the README. Numbers quoted below are the ones
each version's `report/summary.json` held; `docs/CORRECTIONS.md` lists the ones that turned out to be
wrong.

## Unreleased

- The explorer explains every fault (M15). Each row says what was found, what was expected and how
  to fix it, in words built from the row itself (`spec/explain.json`: a plain name and three
  sentences for each of the 77 kinds of problem; the build fails if one is missing or names a value
  a row leaves empty). The page now opens with a summary: the count of each status and what it
  means, faults by part of the docs, the files with the most defects and the most common problems.
  Each number and list item opens the matching findings below.
- The explorer is easier to use (M14). It was reviewed against Nielsen's heuristics and the impeccable
  design rubric (24/40 before, 34/40 after). One filter bar now serves every view, and the status
  definitions are always visible. Rows say what is wrong in words. Defects come before
  counterexamples. A check with no faults links to the theorem that proves it. Navigation scrolls
  to what you opened, the file tree shows defects and sorts by them, and on phones the tree folds away.
  Columns that would repeat one value are stated once. The page's design notes are in
  `explorer/DESIGN.md`.

## 1.1.0: 2026-12-10

- The [explorer](https://vikmanou.github.io/lean-roblox-creator-docs/) (M13) searches and filters every fault
  by page, API, check and status. It has a folder tree of the documentation, a view per check, and
  links to the source line and the theorem. GitHub Pages builds it from `report/` on every push.
- Reader-facing structure (M12). `findings/` has one page per documentation file with faults
  and one per check; every row links to its source line at the pinned commit and to its theorem.
  `FINDINGS.md` is now a short overview, and the full tables moved into `findings/`.
  `docs/checks.md` gives each check's question, rules, Lean definition, lemmas and mutants.
  `docs/how-it-works.md` follows one fault from a page line to its theorem. `spec/checks.json`
  holds the plain-language catalogue the generators share, and `scripts/links.js` checks every
  relative link.
- The root is tidier: the executables moved to `Exe/`, and `REPRODUCE.md`, `VERIFICATION.md`,
  `CORRECTIONS.md` and `research/` moved to `docs/`. No result changed.
- GitHub CI fits the free runner. The full run took more than its hour, almost all of it
  the mutants. `ci.yml` now runs steps 0–6 with a cached `.lake`. `mutants.yml` runs the mutants
  split over four machines, and only when Lean, data, extractor or mutant files change.
  The build budget is checked by the local `scripts/ci.sh` only (D44). Locally, `bash scripts/ci.sh`
  still runs every step.

## 1.0.0: 2026-12-10

First release (milestone M11).

- `README.md`, whose numbers `scripts/readme.js` generates from `report/summary.json`. CI
  regenerates it and fails on any difference or on a number typed into the prose.
- `REPRODUCE.md` (now `docs/REPRODUCE.md`), `ATTRIBUTION.md`, `LICENSE` (MIT for this repository's own files) and this
  changelog.
- Golf pass on the hand-written proofs: `Bitmap.mem_ofList` and `Checks.pathParams_match` are
  shorter. No statement changed.

## M10: independent verification (`2fc623d`)

- `verify/`: five independent verifiers with their own parsers reproduce all 77 fault lists
  exactly (71 of 77 on the first pass). See `docs/VERIFICATION.md`.
- Five pipeline errors fixed and two gaps in the specification settled (decision D37). The total
  went from 1,990 to 2,018 faults, and no row was withdrawn; see `docs/CORRECTIONS.md`.
- The axiom audit reports per family.

## M9: triage and findings (`76e3092`)

- Every fault is triaged: defect, by design (justified in `CreatorDocs/Allow.lean`), or
  counterexample to a conjecture.
- `tools/independent/witness.js` finds every fault row in its raw source file.
- `FINDINGS.md`, generated from `report/`.

## M8: facts and rule models (`1262703`)

- F1 and F2: numeric mentions are classified by subject and must agree. Unclassified mentions
  are listed as readings.
- R0–R7: Lean models of Marketplace fees, Developer Exchange, paid random items, the
  content-maturity questionnaire, Paid Access and payouts, the Marketplace category policy and
  age gates. They come with proofs and are checked against every page that states their numbers.

## M7: Open Cloud (`331f21d`)

- O0–O7 over the OpenAPI documents: versions, `$ref`s, operation ids, path parameters, security,
  responses, examples against their schemas, and links to operation anchors.

## M6: site structure (`695c816`)

- S1–S9: links, anchors, assets, imports, navigation, orphan pages, `prev`/`next` reading
  order, front matter and navigation titles.

## M5: pages and code (`ea2dcb7`)

- P1–P7: inline API references on pages, references to deprecated APIs, and lexical checks of
  code snippets (`GetService`, `Instance.new`, `Enum`, member uses, deprecated uses).

## M4: engine API reference (`9323b94`)

- A1–A14 over the engine reference: inheritance, descendants, type references, deprecation,
  member names, enums, summaries, file names, schema enums, inline references, and conjectures
  about services and deprecated types.

## M3: kernel and pipeline (`22a0a65`, `ad10766`)

- The hand-written kernel (interned ids, bitmaps, positional witnesses with soundness lemmas,
  typed faults and readings) and the first end-to-end check, A1.

## M2: scaffold (`56648ee`)

- The Lean project, the extractor, the fidelity roundtrip against an independent extraction,
  and local CI.
