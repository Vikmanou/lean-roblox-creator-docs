# `report/` schema

(Named `report/`, not `results/`, because `Results/` holds the generated theorems and the two
names collide on case-insensitive file systems.)

Everything in this directory is written by `lake exe report`, which decodes the **types of the
proved theorems** in `Results/`. A row exists if and only if the Lean kernel proved that the
check returns it. CI regenerates these files and fails on any difference from the committed copy.

## `faults.csv` / `faults.jsonl`

One row per fault, sorted by (`code`, `kind`, `shard`, `subject`, `target`). Both files hold the
same rows; the JSONL form has the same keys as the CSV header, and every value is a string.

| column | meaning |
|---|---|
| `code` | the check's id in MILESTONE.md §5 (e.g. `A4`) |
| `family` | `api`, `pages`, `code`, `site`, `cloud`, `schema`, `facts`, `models` |
| `kind` | the `FaultKind` constructor, which is also the name of the `CreatorDocs.Checks` function |
| `shard` | the `Gen` module the fault was proved on, without the `Gen/` prefix (e.g. `Api/Types/Class/P`, `Pages/Tutorials`, `Site/Files/Studio`, `Nav/EngineReference`) |
| `subject` | the entity at fault (see below) |
| `target` | what it points at, or empty when the fault concerns the subject alone |
| `status` | `defect`, `byDesign` (justified in `CreatorDocs/Allow.lean`), or `counterexample` (to a conjecture, D22) |
| `theorem` | the Lean theorem that proves the row, e.g. `Results.Api.typeUnresolved_Class_P`, `Results.Pages.codeDeprecated_Studio` |

Subjects and targets are names from the `Gen.Names` tables:
- **type names** (`apiType`), e.g. `Part`;
- **API keys** (`apiKey`): `<kind>:<File>` for a type and `<kind>:<File>.<member>` for a member, e.g. `class:Part.Size` or `enum:Material.Plastic`. `<File>` is the YAML file's base name.
- **locations** (`page` table plus a line): `<path>:<line>`, where `<path>` is the source file in vendor/creator-docs (a page `content/en-us/**/*.md`, or an engine YAML file for code in its descriptions) and `<line>` is 1-based in that file.
- **site locations** (M6, `target` table plus a line): `<path>:<line>` for a page, an engine reference file, a navigation file (`content/common/navigation/**`) or an OpenAPI document (M7, `content/en-us/reference/cloud/**/*.json`; the line of the JSON value).
- **targets** (`target`): a path in vendor/creator-docs, or a generated route `route:<site path>`. For an unresolved link, the target is its first candidate: the path as written, resolved against the file (or the site root).
- **anchors** (`anchor`): `<target>#<fragment>`.
- **Open Cloud names** (M7, `cloudName`): operation ids, parameter, scheme, scope and tag names, response codes, OpenAPI versions.
- **Open Cloud keys** (M7, `cloudKey`): a `$ref` target or example location `<document>#<JSON pointer>`, or an operation `<METHOD> <path>`.
- **fact names** (M8, `fact`): `subject:<id>`, `relation:<id>`, `quote:<id>` (spec/facts.json), `unit:<unit>`, `field:<name>`. A mention's value follows as ` = <decimal>`, written as on the page without thousands separators (`30000`, `0.0038`).
- **model values** (M8, R4/R6/R7): constructor names of `CreatorDocs.Models`, e.g. `minimal`, `beanieWithHair`, `voiceChat`, and numbers.

| kind | subject | target |
|---|---|---|
| `inheritsMissing`, `rankViolation` | class | parent |
| `multiParent`, `extraRoot` | class | |
| `descendantNotChild`, `childNotListed` | class | listed descendant / actual child |
| `typeUnresolved` | member key | the type name as written (`Enum.` kept) |
| `deprecatedNoMessage`, `messageNotDeprecated`, `memberPrefix`, `duplicateMember`, `duplicateItemName`, `emptySummary` | type or member key | |
| `memberOverride` | member key | the ancestor's member key it redefines |
| `duplicateItemValue` | item key | the repeated value |
| `fileNameMismatch` | declared name | file base name |
| `schemaValueInvalid` | type or member key | `<schema node> = <value>` |
| `refUnresolved`, `deprecationRefUnresolved` | where the reference occurs | the reference as written, as a key |
| `deprecationRefDeprecated` | the deprecated entity | the deprecated entity its message points to |
| `serviceCreatable` | class | |
| `serviceSubclassed` | service class | subclass |
| `deprecatedTypeLiveMember` | type key | member key |
| `pageRefUnresolved` | location of the reference | the reference as written, as a key (P1) |
| `pageRefDeprecated` | location of the reference | the deprecated key it resolves to (P2) |
| `getServiceNotService` | location of `GetService("X")` / `FindService("X")` | `class:X` (P3) |
| `instanceNewNotCreatable` | location of `Instance.new("X")` | `class:X` (P4) |
| `enumUnresolved` | location of `Enum.A` / `Enum.A.B` | the key as written (P5) |
| `codeMemberUnresolved` | location of the member use | the key as written on the receiver's type (P6) |
| `codeDeprecated` | location of the use | the deprecated key it resolves to (P7) |
| `linkUnresolved` | location of the link | its first candidate target (S1) |
| `anchorUnresolved` | location of the link | the anchor on the resolved target (S2) |
| `assetMissing` | location of the image or media reference | the file (S3) |
| `importMissing`, `importCycle` | location of the import | the file imported (S4) |
| `navPathMissing`, `navSourceMissing`, `navFileMissing` | location in the navigation file | the route's first candidate / the source file / the navigation file (S5) |
| `orphanPage` | the page or engine reference file | (S6) |
| `prevNextMissing`, `prevNextNotMutual` | location of `prev:`/`next:` | the target page (S7) |
| `sequenceCycle` | location of `prev:`/`next:` | the target page; every reading-order edge that lies on a cycle is listed (S7, D37) |
| `titleMissing`, `descriptionMissing` | the page | (S8) |
| `fmKeyUnknown`, `fmTypeInvalid` | location of the front-matter key | the key (S8) |
| `navTitleDuplicate` | location of the repeated title | the title (S9) |
| `opAnchorUnresolved` | location of the link | the anchor on the Open Cloud page or document (O7) |
| `specVersionUnsupported` | location of `openapi` | the version (O0) |
| `specRefUnresolved`, `specRefKindMismatch` | location of the `$ref` | its target key (O1) |
| `operationIdDuplicate`, `operationIdConflict` | location of the operation | the `operationId` (O2) |
| `tagOrderingMismatch` | location of the tag | the anchor name listed but not on the tag, or on the tag but not listed (O2) |
| `pathParamUndeclared` | location of the operation | the template parameter (O3) |
| `pathParamUnused` | location of the parameter | its name (O3) |
| `securitySchemeUndefined` | location of the requirement | the scheme name (O4) |
| `securityScopeInvalid`, `securityScopeUndeclared` | location of the requirement | the scope (O4) |
| `responseCodeInvalid` | location of the response | the code (O5) |
| `successResponseMissing` | location of the operation | the operation key (O5) |
| `exampleInvalid` | location of the value | its key `<document>#<pointer>` (O6) |
| `factDisagree` | location of the mention | `subject:<id> = <value>`; the value differs from the subject's first mention in its source page (F2) |
| `quoteMissing` | `<page>:0` | the quote a model transcribes (R0) |
| `marketplaceValue`, `devexValue`, `paidRandomValue`, `accessValue`, `ageValue` | location of the mention | `subject:<id> = <value>`; the value differs from the model's (R1, R2, R3, R5, R7) |
| `marketplaceExample`, `devexExample`, `paidRandomExample`, `accessExample` | location of the example or table row | `relation:<id>`; the model's predicate rejects its numbers (R1, R2, R3, R5) |
| `paidRandomApi` | the API key the policy requires | `undefined`, `deprecated` or `undocumented field:<name>` (R3) |
| `maturityAudience` | the less mature rating | the more mature rating and the youngest age only it admits (R4) |
| `policyConflict` | the item | the category a rule permits but the others forbid, or `none` when no category is allowed (R6) |
| `ageGateOffBracket` | the gated feature | its minimum age (R7) |

**Inline references** (A12, A13, P1, P2; D37). A reference is a CommonMark code span (or
`<code>…</code>`) whose content, after the span's padding space is stripped, starts with
`Class.`, `Datatype.`, `Enum.`, `Global.` or `Library.`. Its target is the text up to `|`, without
a trailing argument list. A target of the form `Type` or `Type<.|:>Member` (identifier characters)
becomes the key `<kind>:<Type>[.<Member>]`; any other target is kept whole, as written
(`` `Class.CollectionService: RemoveTag()` `` gives `class:CollectionService: RemoveTag`). In the
engine reference, a text field (a summary, a description, a parameter or return summary) gives one
row per distinct unresolved reference; a page gives one row per occurrence, at its line.

## `readings.csv` / `readings.jsonl`

Listings that are not faults (M8 F1): every numeric mention of the pages that no rule of
spec/facts.json classifies, so that no mention is silently dropped. Columns `code`, `kind`,
`shard`, `subject` (`<page>:<line>`), `target` (`unit:<unit> = <value>`) and `theorem`, sorted
like `faults.csv`. Each row is in the right-hand side of a kernel-proved theorem
(`Results.Facts.mentionUnclassified_Mentions`); judgements by a person or a model are never
recorded here.

## `summary.json`

| key | meaning |
|---|---|
| `creatorDocsCommit` | the pinned Roblox/creator-docs commit the data was extracted from |
| `extractor` | hash of the `tools/extract` sources, `spec/engine.json`, `spec/site.json`, `spec/cloud.json` and `spec/facts.json` that produced `Gen/` |
| `checks[]` | per kind: `code`, `family`, `kind`, `conjecture`, `reading` (rows go to `readings.*`), `shards` (theorems), `subjects` (records checked: types for A-checks, sources for P-checks, site files or navigation files for S-checks and O7, OpenAPI documents for O0–O6, numeric mentions, relation instances, quotes or API requirements for F/R checks over the pages, and model entries for R4, R6, R7), `faults`, and the number of faults per status |
| `totalFaults` | number of rows in `faults.csv` |
| `defects`, `byDesign`, `counterexamples`, `untriaged` | rows per status |
| `readings` | number of rows in `readings.csv` |

For each kind, `faults` is the sum over its shard theorems. `report` cross-checks it against that kind's corpus theorem (e.g. `Results.Api.typeUnresolved_all`, `Results.Pages.codeDeprecated_all`) and fails if the two differ. It also fails if an allowlist entry matches no row.

The log of the last clean build, with timings and peak memory, is `build/build-log.txt`
(`scripts/build-budget.sh`). It depends on the machine, so it is not committed.

## Beyond `report/`

- `FINDINGS.md` and `findings/` (repository root) are generated from `faults.jsonl`,
  `summary.json` and `spec/checks.json` by `scripts/findings.js`: `FINDINGS.md` is the overview,
  `findings/checks/<code>.md` lists every row of a check, `findings/pages/<path>.md` every row of
  one source file, and `findings/README.md` indexes both. Each row gives the file and line (for an
  engine API entity, the line of its `name:` in the pinned YAML), linked to the pinned source,
  and the proving theorem, linked to its line in `Results/`. CI regenerates them and fails on any
  difference.
- `docs/checks.md` is generated by `scripts/catalog.js` from `spec/checks.json`, the report and
  the Lean sources: each check's question, rules, Lean definitions, lemmas, theorems and mutants.
- The [explorer](https://vikmanou.github.io/lean-roblox-creator-docs/) is `explorer/` plus a `data.json` that
  `scripts/explorer.js` builds from `faults.jsonl`, `summary.json` and `spec/checks.json` (each row:
  check, kind, file, line, entity, target, status, theorem and its file and line).
  `.github/workflows/pages.yml` deploys it on every push; no generated HTML is committed.
- `scripts/links.js` fails CI on a relative link in the repository's Markdown that names a
  missing file, heading or line.
- `README.md` is hand-written prose with blocks that `scripts/readme.js` generates from
  `summary.json` (the headline, the per-family and the per-check tables). The script fails on a
  number of two or more digits in the prose outside those blocks, so no result is typed by hand.
  CI regenerates it and fails on any difference.
- `tools/independent/witness.js` re-reads the raw source file behind every row of `faults.jsonl`
  and confirms what the row asserts; CI fails on a row without a witness.
- `verify/` is the independent verifier (M10, D23): its own parsers and checks, written from the
  specification without access to `tools/` or the Lean checks. Each family writes
  `verify/out/<family>.json`; `verify/compare.js` compares the (subject, target) multiset of every
  kind with `faults.jsonl` and CI fails on any difference. `docs/VERIFICATION.md` records the method,
  the first-pass agreement and the fixes.
