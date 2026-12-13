# Verification

An independent verifier re-derived every fault list of `report/` from the raw files of
[Roblox/creator-docs](https://github.com/Roblox/creator-docs) at the pinned commit, without
using any of this project's extraction or checking code. This file
records how, how well the first attempt agreed, what was fixed, and the final state.

## Method

- **Who:** five separate agents, one per family (`api`; `pages` and `code`; `site`; `cloud`;
  `facts` and `models`), working in parallel, each writing its own program in `verify/`.
- **Isolation:** the agents could not read `tools/` (the extractor and the second parser of the
  fidelity roundtrip), `CreatorDocs/` (the Lean checks and kernel), `Gen/`, `Results/`, `scripts/`
  or the `report/` fault lists. Their specification was the written rule descriptions (now
  published in [`docs/checks.md`](checks.md)), [`report/SCHEMA.md`](../report/SCHEMA.md) (row
  formats), `report/summary.json` (counts only) and `spec/*.json`, plus the raw files. One
  exception, stated in advance: the `facts`/`models` verifier could read `CreatorDocs/Models/*.lean`
  for the models' constants, constructor names and the meaning of each predicate (`spec/facts.json`
  names those constants); it re-implemented every check in JavaScript (`verify/facts-models.js`)
  and derived the R4/R6/R7 lists itself.
- **Own parsers:** a Luau type tokenizer, CommonMark code-span and link scanners, a Lua lexer and
  receiver binding, GitHub heading slugs, a navigation walker, a JSON parser that keeps line
  numbers (`verify/cloud-json.js`, `verify/site-json.js`), a JSON Schema subset, a prose splitter
  and unit grammar. The one shared dependency is the `yaml` package (2.9.1) for YAML syntax.
- **First pass:** each verifier was run once against `report/` with `verify/compare.js`, which
  compares, for every one of the 77 fault kinds, the multiset of (subject, target) pairs. That
  run is kept as `verify/notes/<family>.first.json`. Status and shard are not compared: the
  verifier decides what is a fault, not its triage.
- **Root causes:** every differing row was traced in the raw files and classed as a verifier
  bug (fixed in `verify/`), a pipeline error (fixed in `tools/`, the verifier left as it was),
  or a gap in the specification (settled and documented in [`report/SCHEMA.md`](../report/SCHEMA.md)).
- **In CI:** `scripts/ci.sh` step 5 runs all five verifiers and `verify/compare.js`; any
  difference fails the build.

Per-family notes, with the evidence for every item below, are in `verify/notes/<family>.md`.

## First-pass agreement

**71 of 77 kinds** agreed exactly on the first pass; 7 report rows were missing from the
verifiers' lists and 49 verifier rows were not in the report.

| family | kinds agreeing | rows missing | rows extra | kinds that differed |
|---|---:|---:|---:|---|
| api (A1–A14) | 22 / 23 | 1 | 10 | A13 `refUnresolved` |
| pages, code (P1–P7) | 6 / 7 | 1 | 3 | P1 `pageRefUnresolved` |
| site (S1–S9) | 14 / 17 | 1 | 32 | S1 `linkUnresolved`, S2 `anchorUnresolved`, S7 `sequenceCycle` |
| cloud (O0–O7) | 15 / 15 | 0 | 0 | |
| facts, models (F2, R0–R7) | 14 / 15 | 4 | 4 | R4 `maturityAudience` |

## Fixes

### Pipeline errors (fixed in `tools/extract` and `tools/independent`)

1. **Reference code spans (P1, +2 rows).** `resources/the-mystery-of-duvall-drive/supporting-systems.md:30`
   writes ``` ` Class.UserInputService.InputEnded``:Connect ` ```. In CommonMark this is one code
   span (padded with a space, holding a doubled backtick), a reference that resolves to nothing.
   The extractor's regex required a reference to start right after a backtick, so it missed both
   references on the line. References are now read from CommonMark code spans (`codeSpans` in
   `tools/extract/lib/refs.js`; `spansOf` in `tools/independent/index.js`).
2. **Links across a line break (S1 +2, S2 +2 rows).** OpenAPI descriptions in `openapi.json` and
   `cloud.docs.json` contain `[usage\nguide](…/cloud/open-cloud/usage-assets)` and
   `[Data\nstores](…/cloud-services/data-stores#snapshots)`; links were scanned line by line. A
   link whose text runs over a line break within a paragraph is now found, at its first line.
3. **Parentheses in a link destination (S1, 1 target).** `safety.md:47`,
   `[Creator Dashboard]([create.roblox.com](https://create.roblox.com))`: CommonMark allows
   balanced parentheses in a destination, so the target ends with `)`. The fault was reported, with
   a truncated target.
4. **Sequence cycles (S7, 8 → 30 rows).** The check lists reading-order edges whose rank witness
   does not grow. The extractor's ranks came from a depth-first search, so which edges of a cycle
   were listed depended on the search order. A page's rank is now the longest-chain rank of its
   strongly connected component, so pages on one cycle share a rank and the list is exactly the
   edges that lie on a cycle (6 components, 30 edges). The Lean check and its meaning lemma
   `sequence_acyclic` are unchanged.
5. **Table-cell facts (F1 readings 1,857 → 1,854; no fault changed).** Rules anchored with `^`
   or `$` in `spec/facts.json` never matched an indented `<td>…</td>` line, because tags were
   blanked but the line was not trimmed; 3 mentions (`subscriptions.md:68`, `:69`,
   `creator-rewards.md:73`) stayed unclassified. Fact lines are now trimmed. The 3 mentions agree
   with their models.

### Gaps in the specification (settled in `report/SCHEMA.md`)

1. **Repeated references in one field (A13, 9 rows).** The report wrote one row per distinct
   unresolved reference per engine-reference text field. The verifier wrote one per occurrence. The
   specification was silent; we kept the report's reading (documented in `report/SCHEMA.md`), and
   the verifier offers the other (`--per-occurrence`).
2. **Malformed reference targets (P1, 1 row).** `` `Class.CollectionService: RemoveTag()` ``:
   the report kept the target whole (`class:CollectionService: RemoveTag`), the verifier split
   it at the first separator. The specification now states that a target other than `Type` or
   `Type<.|:>Member` is kept whole, as written.
3. **Which edges of a cycle are faults (S7).** Settled by pipeline fix 4: all of them.

### Verifier errors (fixed in `verify/`)

- `api`: a `:` inside a member path was rewritten to `.` (`class:RunService.Heartbeat:Wait`).
- `site`: backticks in a JS regex literal were read as a template string, which produced a fake
  link; the `<ScopeTable>` anchors of `scopes.md` missed the `x-roblox-scopes` names.
- `facts`: the R4 target was written `moderate 16`, not `moderate, 16`.
- Before their first pass, the verifiers also fixed bugs found against the counts in
  `summary.json` (for example, `cloud` had skipped `$ref`s inside `x-roblox-docs` extensions).

## Final state

- `node verify/compare.js .`: **77 of 77 kinds agree, 0 rows missing, 0 extra**, over 2,018
  fault rows (1,348 defects, 64 by design, 606 conjecture counterexamples).
- The fidelity roundtrip (`lake exe roundtrip` against `tools/independent`) is byte-identical
  after the extractor fixes; every fault row has a raw-file witness (`tools/independent/witness.js`).
- **Precision sample:** the verifiers re-read 70 report rows in the raw files (api 17, pages and
  code 12, site 15, cloud 15, facts and models 11, at least 10 per family where that many
  faults exist; all 11 fact/model faults). All 70 are true faults, or genuine counterexamples to
  their conjecture; none is a false positive.
- **Axioms:** `scripts/Axioms.lean` reports per family; all 6,021 theorems use only `propext`,
  `Quot.sound` and `Classical.choice` (the kernel and check libraries `CreatorDocs.Kernel`,
  `CreatorDocs.Checks` and every `Results.<Family>`), and no source contains a forbidden construct.
- **Mutation run:** all **91** mutants of `scripts/mutate.sh` (75 data mutants covering every
  non-model-only check, plus 16 source mutants of the check logic, bitmaps, models and the pin)
  break the build in the expected module; none survives. The full `scripts/ci.sh` run that
  recorded this also rebuilt everything from clean in 60 s at a peak of 12.6 GB.

## Limits

- The verifiers read the same specification as the pipeline. Where both could misread the
  documentation in the same way, agreement proves nothing; the precision sample and the witnesses
  are the check on that.
- The `facts`/`models` verifier used the Lean models' constants (the models are the formal reading
  of the policy pages); it checked that every classified mention agrees with them on the page.
- Counts that are not fault lists were compared only loosely: the `facts` verifier finds 2,209
  numeric mentions (the pipeline 2,095) and 71 relation instances (70). These feed only F1
  readings, which are not compared; every mention either verifier classifies agrees with its model.
