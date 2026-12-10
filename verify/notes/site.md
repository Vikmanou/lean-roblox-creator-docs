# Independent verification: `site` family (S1–S9)

Verifier: `verify/site.js` with `verify/site-md.js` (markdown/MDX scanner, GitHub slugs) and
`verify/site-json.js` (JSON parser with value lines). The only library is `yaml` 2.9.1. Written from
MILESTONE.md (D32, D33, §5 M6/M7), report/SCHEMA.md and spec/site.json. Nothing under tools/,
CreatorDocs/, Gen/, Results/, scripts/, research/ or build/ was read.
Run: `node verify/site.js` (about 2 s), which writes `verify/out/site.json`.

## Method

- **Inventory.** I walk `vendor/creator-docs` on disk, so LFS pointer files count as existing.
  Sources: 1,039 `content/en-us/**/*.md` pages (with `includes/`), 1,228 engine YAML files
  (`reference/engine/{classes,datatypes,enums,globals,libraries}`), 13 OpenAPI documents (JSON under
  `content/` with a top-level `openapi`) and 31 navigation files.
- **Scanner (pages).** Front matter is parsed with `yaml`, and its lines are offset into the file.
  The body is scanned line by line. Fences (``` or ~~~, indented too) are skipped, and so are
  `<!-- -->` and `{/* */}` comments and inline code spans (blanked, so positions survive). MDX code
  regions are handled separately: `import`/`export` blocks run up to a blank line where brackets
  balance, and top-level `{…}` expressions run until brackets balance. In those regions only these
  count: string-valued `href`/`src`/`image`/`media`/`poster` props and attributes, `id`, and
  markdown links inside string literals. A small JS lexer finds the strings and skips regex
  literals and `//` comments. In prose, the scanner reads markdown links and images (every
  unescaped `](`, with the destination parsed by CommonMark's balanced-parentheses rule), reference
  definitions, `href`/`src`/`poster`/`image`/`media` attributes, `id` attributes and ATX headings.
- **S1 links.** External URLs are skipped. `https://create.roblox.com/docs[/xx-yy]/…` becomes the
  root-relative path. `?query` and `#fragment` are split off. Root-relative paths resolve against
  `content/en-us`, and relative ones against the file. In an `index.md`, links in MDX code are also
  tried against the route directory (the parent of the file's folder). The candidates, in order,
  are `base` (trailing slash stripped), `.md`, `/index.md`, `.yaml`, then `route:<path>`. Routes
  come from navigation entries with `path:` and an existing `source:`. A `cloudfeature` entry adds
  one route per tag `x-roblox-tag-info.path`, and a `clouddomain` entry adds one per first host
  label of the servers (document, path item or operation). Front matter `related:` entries are
  root-relative links. When nothing resolves, the target is the first candidate.
- **S2 anchors.** Page anchors are the GitHub slugs of its ATX headings, plus its `id` attributes.
  To slug a heading, I drop link URLs, HTML tags and backticks, decode entities, lowercase, remove
  everything except letters, marks, digits, `_`, `-` and space, and turn each space into `-`.
  Repeats get `-1`, `-2` and so on. A page also gets the anchors of the pages it imports
  (transitively). With `<ScopeTable>`, it gets the scope names of the imported document
  (`security` requirements, flow `scopes`, `x-roblox-scopes[].name`). Engine pages: member names
  after the last `.`/`:`, plus heading slugs in their text. Cloud routes and document anchors are
  O7 and are not checked here. A route with a source takes its source's anchors. A fragment-only
  link in an include is checked on each page that imports it directly.
- **S3 assets.** Images, `src`/`poster`/`image`/`media`, and front matter `thumbnail` and
  `cover.src` must name an existing file exactly.
- **Engine YAML and OpenAPI text.** I scan every string scalar of the engine YAML (except `name`)
  from its source lines; block scalars have their indentation stripped. In the OpenAPI documents I
  scan every `description`/`summary` string, `externalDocs.url` and `documentationUrl`. Each gets
  the line of its JSON value, and `example`, `examples`, `default` and `enum` subtrees are skipped.
  A fragment-only link in document text points into the page the text renders on. That is the
  tag's feature route for a tag, the first tag's feature route for an operation, or else the
  document (all O7). In a document that no navigation renders, it is not checked.
- **S4.** `import … from '…'` in pages, resolved against the file. A cycle is an edge inside a
  non-trivial strongly connected component (or a self-loop).
- **S5.** Every `path:` (including `backTo`) resolves like a root-relative link. `source:` is an
  exact file under `content/en-us`. `navigation:`/`include:` resolve against
  `content/common/navigation` when they start with `/`, otherwise against the navigation file.
- **S6.** A non-include page or engine file is an orphan unless a navigation `path:` resolves to
  it (a route counts as its source) or a `source:` names it.
- **S7.** `prev`/`next` resolve like links. Mutuality: if A.next = B, then B.prev must resolve to
  A (and the same for prev). Cycle: the edges are `A → next(A)` and `prev(A) → A`, and every edge
  inside a non-trivial strongly connected component is a fault.
- **S8.** Non-include pages need non-empty string `title` and `description`. Every top-level key
  must be in spec/site.json with an allowed type; null is always allowed.
- **S9.** Within each YAML sequence of a navigation file, a non-empty `title` already seen among
  its sibling items is reported at its own line.

## First pass (`verify/notes/site.first.json`)

```
DIFF S1  linkUnresolved      report  37  missing 1  extra  4
DIFF S2  anchorUnresolved    report  85  missing 0  extra  6
DIFF S7  sequenceCycle       report   8  missing 0  extra 22
ok   the other 14 kinds (S3 13, S4 0/0, S5 7/0/1, S6 139, S7 1/60, S8 2/4/0/0, S9 10)
compare: 14/17 kinds agree; 1 rows missing, 32 extra
```

## Differences and causes

| # | Rows | Class | Cause and evidence |
|---|---|---|---|
| 1 | S1 +1 `ai/accelerated-workflows.md:612` → `content/en-us/ai/[^` | **V** (fixed) | My code-region lexer took the backticks inside a JS regex literal (`` /(…\|`[^`]+`\|…\[[^\]]+\]\([^)]+\))/g ``) as a template string and found a fake `](`. The fix: the lexer recognises regex literals (a `/` after an operator or bracket, up to the unescaped `/` outside a character class). The fix is general. |
| 2 | S2 +4 `cloud/guides/experience-icons-and-thumbnails.md:44,45` → `cloud/reference/scopes.md#asset:read` … | **V** (fixed) | The scope table's anchors also include the scopes in `x-roblox-scopes[].name` (e.g. `openapi.json:6435` `"name": "asset:read"`). I had read only `security` and flow scopes. |
| 3 | S1 −1/+1 `safety.md:47` | **P** | Raw line: `[Creator Dashboard]([create.roblox.com](https://create.roblox.com))`. By CommonMark (destinations may hold balanced parentheses) the destination is `[create.roblox.com](https://create.roblox.com)`, so the first candidate is `content/en-us/[create.roblox.com](https:/create.roblox.com)`. The report has the same fault, but its target is truncated before the closing `)` (`…(https:/create.roblox.com`). The fault is real; only the target string is wrong. |
| 4 | S1 +2 `reference/cloud/openapi.json:94795`, `cloud.docs.json:6040` → `content/en-us/cloud/open-cloud/usage-assets` | **P** | The description contains `see the\n[usage\nguide](https://create.roblox.com/docs/en-us/cloud/open-cloud/usage-assets).`, a link whose text spans a line break (valid CommonMark). The self-URL with locale `en-us` names `/cloud/open-cloud/usage-assets`, which has no file (`content/en-us/cloud/open-cloud/` does not exist) and no navigation route. The report has no row, so the pipeline evidently misses links whose text starts on an earlier line of the string. |
| 5 | S2 +2 `openapi.json:12341`, `cloud.docs.json:2739` → `content/en-us/cloud-services/data-stores/index.md#snapshots` | **P** | Same cause: `see the [Data\nstores](https://create.roblox.com/docs/cloud-services/data-stores#snapshots)`. `cloud-services/data-stores/index.md` has no heading or id with slug `snapshots` (its headings: Enable Studio access, Access data stores, Create data, …, Ordered data stores, Read multiple entries; `grep -i snapshot` finds nothing). The report has no row. |
| 6 | S7 sequenceCycle +22 | **S** | The spec says the reading order must be acyclic ("acyclicity by rank witnesses"; M6: "8 defects: pages whose prev and next close a loop"). It does not say which edges of a cycle are the faults. **Reading A (mine):** every `prev`/`next` edge that lies on a cycle (30 edges in 6 strongly connected components). **Reading B (report):** the edges that break the generated rank witness, which is one feedback arc set (8 edges). Checked: all 8 report rows are edges of my graph that lie on a cycle, and removing them leaves the graph acyclic (DFS finds 0 back edges). DFS in path order also gives 8 back edges, but different ones, so the report's choice depends on its untrusted rank witness, not on the spec. The spec favours neither reading exactly. "pages whose prev and next close a loop" fits A's page set better. B's list is valid but not canonical: e.g. `island-of-move/challenge-checkpoint-2.md` (prev `work-with-the-animation-editor`, next `play-your-animation`) lies on the same loop as the reported `challenge-checkpoint.md:5` and is not listed. Both readings agree that the graph is cyclic and on which components. |

## Final state

```
DIFF S1 linkUnresolved   report 37  missing 1  extra  3   (P #3, P #4)
DIFF S2 anchorUnresolved report 85  missing 0  extra  2   (P #5)
DIFF S7 sequenceCycle    report  8  missing 0  extra 22   (S #6)
compare: 14/17 kinds agree; 1 rows missing, 27 extra
```
Every remaining difference is classified P or S. If P #3–#5 were fixed in the pipeline, S1 and S2
would agree exactly (S1 39 rows, S2 87 rows).

## Precision sample (report rows re-read in the raw files)

| Kind | Row | Verdict | Reason |
|---|---|---|---|
| S1 | `ai/accelerated-workflows.md:429` → `avatar-setup/auto-setup` | true | `href: '/avatar-setup/auto-setup'`. `avatar-setup/` holds only `index.md` and `auto-setup-requirements.md`, and there is no route. |
| S1 | `production/promotion/advertise.md:78` → `production/promotion/production/promotion/rewarded-video-ads` | true | `href: "./production/promotion/rewarded-video-ads"` in a non-index page doubles the directory. |
| S2 | `ai/accelerated-workflows.md:441` → `assistant/guide.md#generate-meshes` | true | The headings are "Generate content" and "### Meshes" (slug `meshes`), with no `generate-meshes`. |
| S2 | `reference/engine/classes/HumanoidDescription.yaml:515` → `characters/appearance.md#humanoiddescription` | true | appearance.md has only "Create/Modify/Apply HumanoidDescription" headings. |
| S3 | `education/collaboration/collaboration-best-practices.md:5` → `education/collaboration/None` | true | `thumbnail: None` names no file. |
| S5 | `navigation/engine/reference.yaml:6257` → `navigation/engine/releaseNotes.yaml` (byDesign) | true fault | `include: /engine/releaseNotes.yaml` is absent from the repo (by design: closed source). |
| S5 | `navigation/engine/resources.yaml:4` → `content/en-us/samples` (byDesign) | true fault | `path: /samples/` has no file and no source. |
| S6 | `art/accessories/validation-tool.md` | true | No navigation path or source reaches it. |
| S6 | `education/resources/coding-concept-algorithms.md` | true | Navigation names only `tutorials/fundamentals/coding-6/coding-concept-algorithms`. |
| S7 | `tutorials/fundamentals/coding-4/glow-lights-with-for-loops.md:4` → `…/creating-a-timed-bridge` | true | The file is `create-a-timed-bridge.md`. |
| S7 | `education/adventure-game-series/landing.md:4` → `…/create-an-environment-with-terrain.md` | true | The target's `prev` is `/tutorials/curriculums/core/building/create-a-project`, not the landing page. |
| S7 | `mansion-of-wonder/challenge-checkpoint-3.md:3` → `artist/next-steps.md` (sequenceCycle) | true | `prev` and `next` both name `artist/next-steps`, which closes a 2-cycle. |
| S8 | `production/monetization/devex-portal.md` (descriptionMissing) | true | `description:` is empty. |
| S8 | `reference/engine/README.md` (titleMissing, byDesign) | true fault | There is no front matter at all. |
| S9 | `navigation/analytics.yaml:27` `Overview` | true | Line 3 has `title: Overview` in the same sequence. |

Result: 15 of 15 sampled rows are true faults (byDesign rows are real faults with a justification),
and none are false positives.
