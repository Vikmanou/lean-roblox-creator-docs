# lean-roblox-creator-docs

Machine-checked validation of [Roblox/creator-docs](https://github.com/Roblox/creator-docs), the
open-source Roblox Creator Hub documentation, in Lean 4. It covers the engine API reference, the
documentation pages, the API references and code snippets in them, the site's links and navigation,
the Open Cloud OpenAPI specs, and the numbers and rules the policy pages state.

Every result is a theorem the Lean kernel checked. Each theorem states the **exact list of
faults** one check finds in one shard of the data: an empty list is a proved invariant, and a
non-empty list is a certified finding. Every number below is generated from
[`report/summary.json`](report/summary.json), which is itself decoded from the proved theorems.

This project is not affiliated with, endorsed by or sponsored by Roblox Corporation.

## Results

<!-- gen:headline -->
At the pinned creator-docs commit `a98a0b134b52`, 48 checks (77 fault kinds) are proved in 2,558 shard theorems. They list **2,018 faults**: 1,348 defects, 64 by design and 606 counterexamples to conjectures, with 0 untriaged. A further 1,854 numeric mentions that no rule classifies are listed as readings.
<!-- /gen:headline -->

<!-- gen:families -->
| family | checks | fault kinds | faults | defects | by design | counterexamples |
|---|---|---:|---:|---:|---:|---:|
| Engine API reference | A1–A14 | 23 | 1,110 | 946 | 20 | 144 |
| Inline API references on pages | P1, P2 | 2 | 167 | 149 | 18 | 0 |
| Code snippets | P3–P7 | 5 | 18 | 17 | 1 | 0 |
| Site structure | S1–S9 | 17 | 393 | 161 | 23 | 209 |
| Open Cloud specs | O0–O7 | 15 | 319 | 74 | 0 | 245 |
| Facts | F1, F2 | 1 | 0 | 0 | 0 | 0 |
| Rule models | R0–R7 | 14 | 11 | 1 | 2 | 8 |
| **all** | | **77** | **2,018** | **1,348** | **64** | **606** |
<!-- /gen:families -->

- [`FINDINGS.md`](FINDINGS.md) lists every defect with its file, line and the theorem that
  proves it.
- [`report/`](report/) holds every fault and reading as CSV and JSON Lines;
  [`report/SCHEMA.md`](report/SCHEMA.md) explains the columns.
- [`docs/VERIFICATION.md`](docs/VERIFICATION.md) describes the independent re-derivation of every fault
  list, and [`docs/CORRECTIONS.md`](docs/CORRECTIONS.md) lists the numbers that were wrong before it.

A *defect* breaks a rule the documentation states or its format requires. It points at the
documentation, not necessarily at a bug in Roblox. *By design* faults are real exceptions, each
justified in [`CreatorDocs/Allow.lean`](CreatorDocs/Allow.lean). A *counterexample* refutes a
conjecture: a property that seemed likely but that the docs do not promise. The kernel lists
counterexamples, and they are not counted as defects.

<details>
<summary>Every check</summary>

Records are what a check runs over: engine types or classes, pages and engine files with code, site files, navigation files, OpenAPI documents, numeric mentions, worked examples, quotes and model entries ([`report/SCHEMA.md`](report/SCHEMA.md), `subjects`). When the kinds of one check run over different records, each count is shown.

<!-- gen:checks -->
| code | question | records checked | faults | defects | by design | counterexamples |
|---|---|---:|---:|---:|---:|---:|
| A1 | Does every class's superclass exist? | 647 | 0 | 0 | 0 | 0 |
| A2 | Is the class hierarchy a tree with a single root? | 647 | 0 | 0 | 0 | 0 |
| A3 | Does `descendants` list exactly the direct subclasses? | 647 | 0 | 0 | 0 | 0 |
| A4 | Does every type a member uses exist? | 1,228 | 252 | 252 | 0 | 0 |
| A5 | Do the `Deprecated` tag and the deprecation message go together? | 1,228 | 388 | 388 | 0 | 0 |
| A6 | Do member names carry their owner's prefix? | 1,228 | 0 | 0 | 0 | 0 |
| A7 | Are member names unique per type, and does any class redefine an inherited member? | 1,228 | 22 | 2 | 0 | 20 |
| A8 | Are enum items unique? | 1,228 | 0 | 0 | 0 | 0 |
| A9 | Does every type and member have a summary? | 1,228 | 166 | 166 | 0 | 0 |
| A10 | Is each file named after the type it declares? | 1,228 | 2 | 0 | 2 | 0 |
| A11 | Do tags, security levels and other enumerated values lie in Roblox's own JSON schemas? | 1,228 | 0 | 0 | 0 | 0 |
| A12 | Do deprecation messages point to APIs that exist and are not deprecated themselves? | 1,228 | 42 | 24 | 18 | 0 |
| A13 | Do inline API references in the engine reference resolve? | 1,228 | 114 | 114 | 0 | 0 |
| A14 | Do services and deprecated types behave as one would expect? (conjectures) | 647 / 1,228 | 124 | 0 | 0 | 124 |
| P1 | Do inline API references on pages resolve? | 1,123 | 122 | 121 | 1 | 0 |
| P2 | Do pages mention deprecated APIs only where they discuss deprecation? | 1,123 | 45 | 28 | 17 | 0 |
| P3 | Does `GetService("X")` name a service? | 1,123 | 0 | 0 | 0 | 0 |
| P4 | Does `Instance.new("X")` name a class that can be created? | 1,123 | 0 | 0 | 0 | 0 |
| P5 | Do enums used in code exist? | 1,123 | 1 | 1 | 0 | 0 |
| P6 | Do members used in code exist on their receiver's type? | 1,123 | 1 | 1 | 0 | 0 |
| P7 | Does code avoid deprecated APIs? | 1,123 | 16 | 15 | 1 | 0 |
| S1 | Do links resolve? | 2,280 | 39 | 35 | 4 | 0 |
| S2 | Do link anchors resolve? | 2,280 | 87 | 83 | 4 | 0 |
| S3 | Do images and other assets exist? | 2,280 | 13 | 10 | 3 | 0 |
| S4 | Do imports resolve, without cycles? | 2,280 | 0 | 0 | 0 | 0 |
| S5 | Do navigation entries resolve? | 31 | 8 | 0 | 8 | 0 |
| S6 | Is every page in the navigation? (conjecture) | 2,280 | 139 | 0 | 0 | 139 |
| S7 | Do `prev`/`next` links exist, match each other and avoid loops? | 2,280 | 91 | 31 | 0 | 60 |
| S8 | Is the front matter present, known and well typed? | 2,280 | 6 | 2 | 4 | 0 |
| S9 | Are sibling navigation titles unique? (conjecture) | 31 | 10 | 0 | 0 | 10 |
| O0 | Are the OpenAPI versions supported? | 13 | 0 | 0 | 0 | 0 |
| O1 | Do `$ref`s resolve to the right kind of component? | 13 | 0 | 0 | 0 | 0 |
| O2 | Are operation ids unique and consistent, and do tag orderings match? | 13 | 0 | 0 | 0 | 0 |
| O3 | Are a path's template parameters exactly its declared path parameters? | 13 | 4 | 4 | 0 | 0 |
| O4 | Are security schemes and scopes defined and declared? | 13 | 275 | 34 | 0 | 241 |
| O5 | Are response codes valid, and does every operation have a success response? | 13 | 4 | 0 | 0 | 4 |
| O6 | Do examples and defaults conform to their schemas? | 13 | 29 | 29 | 0 | 0 |
| O7 | Do links to Open Cloud operations resolve? | 2,280 | 7 | 7 | 0 | 0 |
| F1 | Is every number on the pages classified by a rule, or listed? | 2,095 | 1,854 readings | 0 | 0 | 0 |
| F2 | Does a repeated fact have one value across a page? | 2,095 | 0 | 0 | 0 | 0 |
| R0 | Is each sentence a model transcribes still on its page? | 23 | 0 | 0 | 0 | 0 |
| R1 | Do the pages agree with the Marketplace fee and commission model? | 2,095 / 70 | 0 | 0 | 0 | 0 |
| R2 | Do the pages agree with the Developer Exchange model? | 2,095 / 70 | 0 | 0 | 0 | 0 |
| R3 | Do the pages and the API agree with the paid random items policy? | 2,095 / 70 / 1 | 0 | 0 | 0 | 0 |
| R4 | Is the content-maturity rating consistent with the ages each rating reaches? | 6 | 4 | 0 | 0 | 4 |
| R5 | Do the pages agree with the Paid Access, subscription and payout models? | 2,095 / 70 | 1 | 1 | 0 | 0 |
| R6 | Does the Marketplace category policy give each item exactly one category? | 10 | 2 | 0 | 2 | 0 |
| R7 | Do the pages agree with the age-gate model? | 2,095 / 9 | 4 | 0 | 0 | 4 |
<!-- /gen:checks -->

</details>

## What is validated

| | kind | example |
|---|---|---|
| V1 | referential integrity | an inline `` `Class.Players:GetHumanoidDescriptionFromUserId()` `` names a real member; a navigation entry names a real page |
| V2 | consistency of redundant data | `descendants` lists exactly the subclasses; the `Deprecated` tag goes with a deprecation message; `prev`/`next` are mutual |
| V3 | structural laws over the whole data | inheritance is acyclic with one root; enum values are unique; operation ids are unique |
| V4 | agreement of repeated facts | a rate, fee or age threshold has one value wherever a page repeats it |
| V5 | models of the rules | Lean models of the fee splits, Developer Exchange, the content-maturity questionnaire, the Marketplace policy and age gates, with proofs, checked against every page that states their numbers |
| V6 | literal code checks | `GetService("X")` names a service; `Instance.new("X")` a creatable class; `Enum.A.B` exists. These checks are lexical: no Luau semantics |
| V7 | schema conformance | tags, security levels and thread-safety values lie in the enums of Roblox's own JSON schemas |

## Proved and recorded

The fault lists are proved. For each check and shard the kernel evaluates `check data = [ … ]`
over the extracted data (`decide +kernel`). The rule models also come with general theorems,
such as "the shares of every fee split add up to the whole" or "the maturity rating is monotone in
the answers", and the checks with meaning lemmas: an empty list implies the property the check
names, for example that inheritance is acyclic.

Readings are recorded, not proved. They are the numeric mentions on the pages that no rule
classifies, listed in `report/readings.*` so that none is silently dropped. Nothing a person or a
language model judges is counted as proved.

Triage (defect, by design, counterexample) labels a proved row and never changes it.

## How it works

Extraction runs in Node and judgement runs in Lean:

1. `tools/extract` reads the pinned `vendor/creator-docs` and writes the facts as Lean data in
   `Gen/`: interned ids, bitmaps and source positions. It never decides that something is a
   fault.
2. `lake exe compute` runs the compiled checks and writes the expected fault lists to `Results/`
   as theorem statements. It is untrusted.
3. `lake build`: the kernel proves every `Results` theorem against `Gen`.
4. `lake exe roundtrip` reads the `Gen` data back out of Lean. It must equal, byte for byte, a
   second extraction (`tools/independent`) that uses different parsers.
5. `lake exe report` decodes the proved theorem types into `report/`. A row exists only if a
   theorem proves it. `tools/independent/witness.js` then finds each row in its raw source file.
6. `verify/` is a third implementation, written from the specification alone, without the
   extractor or the Lean checks. It must reproduce every fault list exactly.
7. The audit allows only the standard axioms (`propext`, `Quot.sound`, `Classical.choice`) and no
   `sorry`, `native_decide`, custom `axiom` or `implemented_by`. Every check has mutants
   (`scripts/mutate.sh`) that must break the build. A clean build must stay within the build
   budget (MILESTONE decision D25).

`scripts/ci.sh` runs all of this. On GitHub, `ci.yml` runs it without the last two steps;
`mutants.yml` runs the mutants, split over four machines, whenever the Lean code, the data or
the extractor change; the build budget is measured on the development machine.
Both the generated Lean (`Gen/`, `Results/`) and `report/` are committed, and CI regenerates them
and fails on any difference.

## Build and reproduce

You need git, [elan](https://github.com/leanprover/elan) (it installs the Lean version in
`lean-toolchain`), Node.js and bash (Git Bash on Windows).

```bash
GIT_LFS_SKIP_SMUDGE=1 git clone --recurse-submodules https://github.com/Vikmanou/lean-roblox-creator-docs
cd lean-roblox-creator-docs
bash scripts/ci.sh
```

On Windows, add `-c core.longpaths=true` after `git`. A green run reproduces `report/summary.json`
exactly. [`docs/REPRODUCE.md`](docs/REPRODUCE.md) gives the individual steps, the time and memory a build
needs, and how to move the pin to a newer creator-docs commit.

## Limits

- The checks encode a reading of the documentation, written in `MILESTONE.md` and
  `report/SCHEMA.md`. The kernel proves that the data satisfy the checks. It cannot prove that
  the checks capture what Roblox intended.
- Code checks are lexical. Whether a Luau snippet *behaves* as described would need a Luau
  semantics, and that is out of scope.
- Images and videos are stored in Git LFS. Only the presence of their files is checked.
- Code samples referenced by id are not in the repository, so they are not checked.
- Prose quality, and any meaning beyond the extracted facts, are not checked.
- All results are tied to one pinned commit of creator-docs, which changes daily.

## Repository layout

```
CreatorDocs/   hand-written: Kernel/ (ids, bitmaps, faults, soundness), Checks/, Models/, Allow.lean, Pin.lean
Gen/           generated data, extracted from vendor/creator-docs
Results/       generated theorems: one exact fault list per (check, shard)
Exe/           the three executables: compute, roundtrip, report
tools/extract/ · tools/independent/           the extractor and the second parser of the roundtrip
verify/        the independent verifier
spec/          configuration: primitive types, front-matter keys, OpenAPI versions, fact rules
scripts/       ci.sh, audit, mutants, build budget, FINDINGS.md and README generators
report/        faults, readings, summary.json, SCHEMA.md
vendor/creator-docs   the pinned submodule
```

## Attribution and license

The documentation checked here is
[Roblox/creator-docs](https://github.com/Roblox/creator-docs) © Roblox Corporation. Its
documentation is licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) and its
code samples under the MIT License. It is included as an unmodified git submodule at the pinned
commit. `Gen/`, `report/` and `FINDINGS.md` contain names, paths, numbers and short quotes taken
from it; see [`ATTRIBUTION.md`](ATTRIBUTION.md).

This project's own code and documents are released under the [MIT License](LICENSE). That license
does not cover `vendor/creator-docs` or the material derived from it, which keep their own terms.

Roblox is a trademark of Roblox Corporation. This project is not affiliated with, endorsed by or
sponsored by Roblox Corporation.
