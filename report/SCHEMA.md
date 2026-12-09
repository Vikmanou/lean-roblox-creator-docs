# `report/` schema

(Named `report/`, not `results/`, because `Results/` holds the generated theorems and the two
names collide on case-insensitive file systems.)

Everything in this directory is written by `lake exe report`, which
decodes the **types of the proved theorems** in `Results/`. A row exists if and only if the
Lean kernel proved that the check returns it. CI regenerates these files and fails on any
difference from the committed copy.

## `faults.csv` / `faults.jsonl`

One row per fault, sorted by (`code`, `shard`, `subject`, `target`). Both files hold the same
rows; the JSONL form has the same keys as the CSV header, all values are strings.

| column | meaning |
|---|---|
| `code` | check id from MILESTONE.md §5 (e.g. `A1`) |
| `family` | `api`, `pages`, `code`, `site`, `cloud`, `schema`, `facts`, `models` |
| `kind` | the `FaultKind` constructor (e.g. `inheritsMissing`) |
| `shard` | the `Gen` module the fault was proved on, without the `Gen/` prefix (e.g. `Api/Classes/P`) |
| `subject` | the name that holds the faulty reference (e.g. the class whose `inherits` is wrong) |
| `target` | the referenced name that fails the check |
| `status` | `untriaged`, `defect`, or `byDesign` (with a justification in `CreatorDocs/Allow.lean`) |

## `summary.json`

| key | meaning |
|---|---|
| `creatorDocsCommit` | the pinned Roblox/creator-docs commit the data was extracted from |
| `extractor` | hash of the `tools/extract` sources that produced `Gen/` |
| `checks[]` | per check: `code`, `family`, `kind`, `shards` (theorems), `subjects` (records checked), `faults` |
| `totalFaults` | number of rows in `faults.csv` |

Per check, `faults` is the sum over its shard theorems and is cross-checked against the check's
corpus theorem (e.g. `Results.Api.inheritsMissing_all`); `report` fails if they differ.

The log of the last clean build, with timings and peak memory, is `build/build-log.txt`
(`scripts/build-budget.sh`; machine-dependent, so not committed).
