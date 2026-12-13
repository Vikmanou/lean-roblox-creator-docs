# lean-roblox-creator-docs

**[Explorer](https://vikmanou.github.io/lean-roblox-creator-docs/) · [Findings](FINDINGS.md) · [Find your page](findings/README.md#by-page) · [The checks](docs/checks.md) · [How it works](docs/how-it-works.md) · [Reproduce](docs/REPRODUCE.md)**

Machine-checked validation of [Roblox/creator-docs](https://github.com/Roblox/creator-docs), the
open-source documentation of the Roblox Creator Hub, in Lean 4. Every result is a theorem that
states the exact list of faults one check finds in one part of the documentation, and the Lean
kernel has checked every one of them.

> [!NOTE]
> This project is not affiliated with, endorsed by or sponsored by Roblox Corporation. A fault
> here points at the documentation, not necessarily at a bug in Roblox.

## In one minute

<!-- gen:headline -->
At the pinned creator-docs commit `a98a0b134b52`, 48 checks (77 fault kinds) are proved in 2,558 shard theorems. They list **2,018 faults**: 1,348 defects, 64 by design and 606 counterexamples to conjectures, with 0 untriaged. A further 1,854 numeric mentions that no rule classifies are listed as readings.
<!-- /gen:headline -->

- **Writing Roblox docs?** Search for your page in the [explorer](https://vikmanou.github.io/lean-roblox-creator-docs/), or look it up under [findings by page](findings/README.md#by-page).
  Each row links to the line in the source and says which rule it breaks.
- **Reading Lean?** [The checks](docs/checks.md) gives each rule in words next to its Lean
  definition and lemmas, and [how it works](docs/how-it-works.md) follows one fault from a page
  line to its theorem.
- **Want the data?** [`report/faults.csv`](report/faults.csv) has every row;
  [`report/SCHEMA.md`](report/SCHEMA.md) explains the columns.

## Results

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

A *defect* breaks a rule the documentation states or its format requires. *By design* faults are
real exceptions, each justified in [`CreatorDocs/Allow.lean`](CreatorDocs/Allow.lean). A
*counterexample* refutes a conjecture, a property that seemed likely but that the docs do not
promise. Counterexamples are not counted as defects.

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

## What is checked

| | kind | example |
|---|---|---|
| V1 | references resolve | an inline `` `Class.Players:GetHumanoidDescriptionFromUserId()` `` names a real member; a navigation entry names a real page |
| V2 | redundant data agrees | `descendants` lists exactly the subclasses; the `Deprecated` tag goes with a deprecation message; `prev`/`next` match |
| V3 | laws over the whole data | inheritance is acyclic with one root; enum values are unique; operation ids are unique |
| V4 | repeated facts agree | a rate, fee or age threshold has one value wherever a page repeats it |
| V5 | rules have a model | Lean models of the fee splits, Developer Exchange, the content-maturity questionnaire, the Marketplace policy and age gates, checked against every page that states their numbers |
| V6 | code is literally right | `GetService("X")` names a service; `Instance.new("X")` a creatable class; `Enum.A.B` exists (lexical, no Luau semantics) |
| V7 | schemas are respected | tags, security levels and thread-safety values lie in the enums of Roblox's own JSON schemas |

## What Lean proves, and what it does not

- **Proved:** every fault list, exactly: for each check and each part of the data, the kernel
  evaluates the check and compares the result with the stated list. Meaning lemmas say what an
  empty list implies (for example, that inheritance has no cycle), and the rule models come with
  general theorems (for example, that the shares of every fee split add up to the whole).
- **Recorded, not proved:** *readings*, the numeric mentions on the pages that no rule classifies,
  and the triage label of each row (defect, by design, counterexample).
- **Checked outside Lean:** that the extracted data matches the source. A second extractor must
  agree byte for byte, a script finds every row in its raw file, and an independent verifier,
  written without access to this code, reproduces every fault list
  ([`docs/VERIFICATION.md`](docs/VERIFICATION.md)).
- **Not checked:** whether code snippets *behave* as described, the content of images and videos,
  code samples that are not in the repository, and prose quality. The checks are a written
  reading of the documentation; the kernel cannot prove that they capture what Roblox intended.
  All results are tied to one pinned commit of creator-docs, which changes daily.

## Repository layout

| path | what | |
|---|---|---|
| [`FINDINGS.md`](FINDINGS.md), [`findings/`](findings/README.md) | the findings, by check and by page | generated |
| [`explorer/`](explorer/) | the [explorer](https://vikmanou.github.io/lean-roblox-creator-docs/) page; `scripts/explorer.js` adds the data and `pages.yml` deploys it | hand-written |
| [`report/`](report/) | every fault and reading as CSV and JSON Lines, and `summary.json` | generated |
| [`docs/`](docs/) | [the checks](docs/checks.md) (generated), [how it works](docs/how-it-works.md), [reproduce](docs/REPRODUCE.md), [verification](docs/VERIFICATION.md), [corrections](docs/CORRECTIONS.md), [research probes](docs/research/README.md) | hand-written |
| [`CreatorDocs/`](CreatorDocs/) | the Lean kernel, the checks, the rule models and the by-design allowlist | hand-written |
| [`Gen/`](Gen/) | the documentation's facts as Lean data | generated |
| [`Results/`](Results/) | the theorems: one exact fault list per check and shard | generated |
| [`spec/`](spec/) | configuration: primitive types, front-matter keys, OpenAPI versions, fact rules, the check catalogue and fault explanations (`spec/explain.json`) | hand-written |
| [`Exe/`](Exe/) | `compute`, `roundtrip`, `report` | hand-written |
| [`tools/`](tools/), [`verify/`](verify/), [`scripts/`](scripts/) | the extractor, the second extractor, the independent verifier, CI and generators | hand-written |
| `vendor/creator-docs` | the pinned submodule | upstream |

## Build and reproduce

You need git, [elan](https://github.com/leanprover/elan) (it installs the Lean version in
`lean-toolchain`), Node.js and bash (Git Bash on Windows).

```bash
GIT_LFS_SKIP_SMUDGE=1 git clone --recurse-submodules https://github.com/Vikmanou/lean-roblox-creator-docs
cd lean-roblox-creator-docs
bash scripts/ci.sh
```

On Windows, enable long paths (`git config --global core.longpaths true`, or pass
`-c core.longpaths=true` after `git`), and in PowerShell set the environment variable first:
`$env:GIT_LFS_SKIP_SMUDGE=1; git -c core.longpaths=true clone --recurse-submodules https://github.com/Vikmanou/lean-roblox-creator-docs`.
A green run reproduces `report/summary.json` exactly. [`docs/REPRODUCE.md`](docs/REPRODUCE.md) gives
the individual steps, the time and memory a build needs, how GitHub CI splits the run, and how to
move the pin to a newer creator-docs commit.

## Attribution and license

The documentation checked here is
[Roblox/creator-docs](https://github.com/Roblox/creator-docs) © Roblox Corporation. Its
documentation is licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) and its
code samples under the MIT License. It is included as an unmodified git submodule at the pinned
commit, and `Gen/`, `report/` and `findings/` contain names, paths, numbers and short quotes taken
from it; see [`ATTRIBUTION.md`](ATTRIBUTION.md).

This project's own code and documents are released under the [MIT License](LICENSE). That license
does not cover `vendor/creator-docs` or the material derived from it, which keep their own terms.
Roblox is a trademark of Roblox Corporation.
