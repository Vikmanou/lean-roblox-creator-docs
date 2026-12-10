# Independent verification: family `api` (A1–A14, 23 kinds)

Verifier: `verify/api.js` (run `node verify/api.js` from the repo root; writes `verify/out/api.json`).
Written from MILESTONE.md §2 (D22, D27–D30, D36) and §5 M4, `report/SCHEMA.md`, `spec/engine.json`
and the raw files in `vendor/creator-docs` only. Nothing under `tools/`, `CreatorDocs/`, `Gen/`,
`Results/`, `scripts/`, `research/`, `build/` was read. The only library is `yaml` 2.9.1.

## Method

- **Loading.** Every `content/en-us/reference/engine/{classes,datatypes,enums,globals,libraries}/*.yaml`
  is parsed with `yaml`. A type's key is `<kind>:<File>` (kind = class/datatype/enum/global/library,
  `<File>` the YAML base name). Member sections and their prefix separator: classes
  `properties` `.`, `methods` `:`, `events` `.`, `callbacks` `.`; datatypes `constructors`,
  `constants`, `properties`, `functions` `.`, `methods` `:`, `math_operations` unprefixed;
  libraries `.`; enum `items` and globals unprefixed. A member's short name is the text after the
  last `.`/`:` of a prefixed name (D30), else the whole name; its key is `<kind>:<File>.<short>`.
  Result: 1,228 types, 8,772 members (the counts in MILESTONE.md).
- **A1** each `inherits` entry is a class file. **A2** `multiParent` (>1 parent), `extraRoot` (no
  parent and not `spec.rootClass` = `Object`), `rankViolation` (an edge class→parent where the
  parent reaches the class again: a cycle). **A3** `descendants` vs the classes whose `inherits`
  names this class (direct children), both directions.
- **A4** own Luau-style type tokenizer over every `type`, `type_a`, `type_b`, `return_type`,
  parameter and return type: identifiers (dotted), punctuation, `->`, string literals; an identifier
  followed by `:` is a field/parameter name, not a type. A type name resolves if it is
  `Enum.<enum file>`, or undotted and a `spec/engine.json` primitive or a class/datatype/enum file.
  One row per occurrence; the target is the name as written.
- **A5** per type and member: tag `Deprecated` with an empty (trimmed) `deprecation_message`, or a
  non-empty message without the tag. **A9** empty (trimmed) `summary`.
- **A6** prefixed sections: name starts with `<declared name><sep>` and has a rest; unprefixed
  sections: no `.`/`:` (math operations exempt). **A7** `duplicateMember`: per non-enum type, a
  repeated short name unless all entries are callables (methods, functions, constructors,
  callbacks, math operations); `memberOverride`: a class member whose short name is defined on an
  ancestor, reported against the nearest such ancestor. **A8** enum item names and values unique.
- **A10** declared `name` ≠ file base name (subject declared name, target base name).
- **A11** own schema walker over `tools/schemas/engine/<dir>.json`: follows `$ref`, `allOf`,
  `anyOf` (branches filtered by `type`), `properties`, `items`; at every `enum` node the YAML value
  must be listed. Node name = the `definitions` name it was reached through. Teeth checked by an
  in-memory mutant (`tags: [Bogus]`, `security.read: Bad` → 2 rows; A1/A6/A8 mutants also fire).
- **Inline references (A12, A13).** Backtick spans (outside fenced code) starting with
  `Class.`, `Datatype.`, `Enum.`, `Global.`, `Library.`; `|display` dropped, one trailing `(...)`
  dropped. Resolution: type file of that kind; member by short name on the type, for classes also
  on every ancestor (D29). Key "as written": `<kind>:<Type>.<rest as written>` (only the separator
  after the type name becomes `.`; e.g. `class:RunService.Heartbeat:Wait`).
  **A13**: summary, description, parameter and return summaries of every type and member.
  **A12**: deprecation messages; unresolved → `deprecationRefUnresolved`; resolved to an entity
  tagged `Deprecated` that is neither the entity itself nor its own type (D30) →
  `deprecationRefDeprecated` with the resolved key.
- **A14** `serviceCreatable`: `Service` without `NotCreatable`; `serviceSubclassed`: (service,
  direct child); `deprecatedTypeLiveMember`: (deprecated type key, each member without the tag).

## First pass (recorded in `verify/notes/api.first.json`)

`compare: 22/23 kinds agree; 1 rows missing, 10 extra`

| code | kind | report | missing | extra |
|---|---|---:|---:|---:|
| A1 | inheritsMissing | 0 | 0 | 0 |
| A2 | multiParent | 0 | 0 | 0 |
| A2 | rankViolation | 0 | 0 | 0 |
| A2 | extraRoot | 0 | 0 | 0 |
| A3 | descendantNotChild | 0 | 0 | 0 |
| A3 | childNotListed | 0 | 0 | 0 |
| A4 | typeUnresolved | 252 | 0 | 0 |
| A5 | deprecatedNoMessage | 210 | 0 | 0 |
| A5 | messageNotDeprecated | 178 | 0 | 0 |
| A6 | memberPrefix | 0 | 0 | 0 |
| A7 | duplicateMember | 2 | 0 | 0 |
| A7 | memberOverride | 20 | 0 | 0 |
| A8 | duplicateItemName | 0 | 0 | 0 |
| A8 | duplicateItemValue | 0 | 0 | 0 |
| A9 | emptySummary | 166 | 0 | 0 |
| A10 | fileNameMismatch | 2 | 0 | 0 |
| A11 | schemaValueInvalid | 0 | 0 | 0 |
| A12 | deprecationRefUnresolved | 0 | 0 | 0 |
| A12 | deprecationRefDeprecated | 42 | 0 | 0 |
| A13 | refUnresolved | 114 | 1 | 10 |
| A14 | serviceCreatable | 5 | 0 | 0 |
| A14 | serviceSubclassed | 4 | 0 | 0 |
| A14 | deprecatedTypeLiveMember | 115 | 0 | 0 |

## Mismatches and causes

1. **V (fixed): key of a reference "as written".** First pass replaced every `:` by `.`, giving
   `library:task.wait | class:RunService.Heartbeat.Wait` instead of the report's
   `class:RunService.Heartbeat:Wait` (libraries/task.yaml, `` `Class.RunService.Heartbeat:Wait()` ``).
   SCHEMA's key form is `<kind>:<File>.<member>` with the member as written, so only the separator
   after the type name is normalised. After the fix: 1 missing / 1 extra removed, and none appeared
   elsewhere (`class:ContentProvider.SetBaseUrl` etc. keep the `.` form).
2. **S: multiplicity of a reference repeated within one text field.** 9 extra rows, all A13:
   - `class:DataModelMesh.Scale | class:SpecialMesh.FileType` — classes/DataModelMesh.yaml lines
     91, 95, 98, 102, 105 (five occurrences in one description); report 1 row, verifier 5.
   - `class:MemStorageConnection | class:MemStorageService` — classes/MemStorageConnection.yaml
     line 9 (summary) and lines 13, 16 (description); report 2, verifier 3.
   - `class:PhysicsSettings.AreContactPointsShown | class:Workspace.PGSPhysicsSolverEnabled` —
     classes/PhysicsSettings.yaml lines 309, 314, 353 (one description); report 1, verifier 3.
   - `class:SocialService.PromptFeedbackSubmissionAsync | enum:FeedbackType.Feedback` — lines 393,
     403 (description) and 488 (parameter summary); report 2, verifier 3.
     `… | enum:FeedbackType.PlayerSupport` — lines 395, 411 (description); report 1, verifier 2.
   (No enum `FeedbackType` exists, so every occurrence is unresolved; the defect itself is real.)

   Reading 1 (verifier default): one row per occurrence, as A4 does in the report itself
   (identical A4 rows are kept, e.g. `class:Plugin.Negate | Instances` ×2) and as SCHEMA's
   "one row per fault … where the reference occurs" suggests. Reading 2 (report): one row per
   distinct reference per text field (summary, description, each parameter/return summary).
   Evidence the report chose reading 2: `PhysicsSettings.AreRegionsShown | Player.SimulationRadius`
   is reported twice (summary line 556 + description line 559) while the three description
   occurrences above give one row. The spec never defines the multiplicity; the A4 precedent
   slightly favours reading 1, while MILESTONE.md's "20,982 inline references" is nearer a
   distinct-per-field count (this scanner: 21,920 distinct per field vs 25,369 occurrences,
   incl. deprecation messages) than an occurrence count. With `--dedup-field` (reading 2) the
   verifier reproduces the report exactly.

No P items: every report row of the family is reproduced by the verifier from the raw files.

## Final compare

- default (reading 1): `compare: 22/23 kinds agree; 0 rows missing, 9 extra` (all 9 are item 2, S)
- `node verify/api.js --dedup-field` (reading 2): `compare: 23/23 kinds agree; 0 rows missing, 0 extra`

## Precision sample (report rows: every 100th api row, plus the first row of each kind not hit)

| # | row | verdict | raw evidence |
|---|---|---|---|
| 0 | A10 `Luau globals` / `LuaGlobals` | true (byDesign) | globals/LuaGlobals.yaml:5 `name: Luau globals` |
| 2 | A12 `class:BasePart.breakJoints` → `class:BasePart.BreakJoints` | true | BasePart.yaml:2486 message names `BasePart:BreakJoints()`, which is tagged Deprecated (2466) |
| 100 | A13 `class:SocialService.PromptFeedbackSubmissionAsync` / `enum:FeedbackType` | true | SocialService.yaml:487 `` `Enum.FeedbackType` ``; no enums/FeedbackType.yaml |
| 200 | A14 `class:FloorWire` / `class:FloorWire.TextureSize` | true | FloorWire.yaml:24 type tag Deprecated; member tags `[]` (125) |
| 273 | A14 serviceCreatable `HeightmapImporterService` | true | tags Service, NotReplicated, no NotCreatable (23–25) |
| 278 | A14 serviceSubclassed `CacheableContentProvider` / `HSRDataContentProvider` | true | parent tagged Service (24–27); child inherits it (20–21) |
| 300 | A4 `class:BasePart.GetJoints` / `Instances` | true | BasePart.yaml:2629 `type: Instances`; no such class/datatype/enum |
| 400 | A4 `class:OpenCloudApiV1.CreateUserNotificationAsync` / `OpenCloudModel` | true | OpenCloudApiV1.yaml:84 `type: OpenCloudModel`; undefined |
| 500 | A4 `class:TextButton.FontFace` / `Datatype.Font` | true | TextButton.yaml:122 `type: Datatype.Font` (prefix is not type syntax) |
| 600 | A5 `class:Studio.UI Theme` deprecatedNoMessage | true | Studio.yaml:3410 `- Deprecated`, 3411 `deprecation_message: ''` |
| 700 | A5 `enum:KeyCode.World81` deprecatedNoMessage | true | KeyCode.yaml:1053–1054 |
| 800 | A5 `class:IntConstrainedValue.MaxValue` messageNotDeprecated | true | tags `[]` (59), message at 60 |
| 900 | A5 `enum:BinType` messageNotDeprecated | true | `tags: []`, message "This deprecated Enum…" |
| 922 | A7 `datatype:CFrame.identity` duplicateMember | true | CFrame.yaml:604 (constants) and 616 (properties) |
| 924 | A7 `class:BinaryStringValue.Changed` → `class:Object.Changed` | true (conjecture counterexample) | BinaryStringValue.yaml:23; ancestor Object.yaml:227 |
| 1000 | A9 `class:InputBinding.PointerIndex` | true | InputBinding.yaml:267 `summary: ''` |
| 1100 | A9 `enum:PeoplePageLayout.List` | true | PeoplePageLayout.yaml:19 `summary: ''` |

17 rows sampled across 12 kinds with faults: 17 true faults (by their rule's definition), 0 false positives.
