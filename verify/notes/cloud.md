# Independent verification: family `cloud` (O0–O7)

Code: `verify/cloud.js` (checker) and `verify/cloud-json.js` (own JSON tokenizer/parser that keeps the
1-based line of every value and numbers as exact decimals `m·10^e`; checked equal to `JSON.parse` on
all 22 JSON files under `content/`). YAML (navigation only) via the `yaml` package. Inputs: the
pinned submodule, `spec/cloud.json`. Written from MILESTONE.md (D32, D33, D36, §5 M7) and
report/SCHEMA.md; nothing under tools/, CreatorDocs/, Gen/, Results/, scripts/, research/, build/ was read.

## Method

- **Documents (O0):** every git-tracked `content/**.json` whose top-level object has an `openapi` key
  (13). O0: the `openapi` value is in `spec/cloud.json` `versions`.
- **Structural walk:** root → paths → path items → operations (8 HTTP methods) → parameters,
  requestBody, responses, headers, media types, examples, schemas (properties, items,
  additionalProperties, allOf/anyOf/oneOf, not), components (schemas, parameters, responses,
  requestBodies, headers, securitySchemes). Each `$ref` is recorded with the component type its
  position expects; `$ref`s inside `x-` extensions (137, all under `x-roblox-docs.resource`) are
  checked for resolution only (OAS gives an extension no expected type). Totals match summary.json:
  5,053 `$ref`s, 1,196 operations, 934 examples/defaults, 107 operation ids shared across documents.
- **O1:** a `$ref` must be `#/components/<type>/<name>` naming a defined component; its type must be
  the one expected. Target `<doc>#<ref pointer>`.
- **O2:** duplicates of an `operationId` within a document; across documents, every pair of
  occurrences must have the same method and one path must end with the other after `{…}` → `{}`.
  Tag ordering: the set of `x-roblox-tag-info.ordering` vs the set of anchors of the tag's operations
  (anchor = fragment of `externalDocs.url`, else `operationId`), both directions.
- **O3:** template names `{x}` of the path key vs declared `in: path` parameters (operation's, then
  path item's not overridden; `$ref` parameters dereferenced). Undeclared → operation line;
  unused → parameter line (deduplicated per parameter location).
- **O4:** every security requirement (root and operation); location = line of the scheme's array.
  Undefined scheme; scopes on a non-`oauth2` scheme (invalid); `oauth2` scope not declared in any of
  the scheme's flows (conjecture).
- **O5:** response keys ∈ `responseCodes`; operation without a key in `successCodes` (conjecture),
  target `<METHOD> <path>`.
- **O6:** each schema `example`/`default` (against its own schema; next to a `$ref`, against the
  referenced schema), parameter/header/media `example` and `examples.*.value` (against the
  `schema`). Subset: `type` (integral number is also `integer`), `nullable` (null allowed only with
  `nullable: true` when `type` is set), `enum` (deep equality, exact decimals), `properties`,
  `required`, `additionalProperties` (bool or schema), `items`, `minimum`/`maximum`,
  `allOf`/`anyOf`/`oneOf` (exactly one), `$ref` followed. In the schemas reached from examples, no keyword outside the subset occurs
  besides `pattern`/`format` and annotations. Key `<doc>#<RFC 6901 pointer>`.
- **O7:** routes from navigation entries `type: cloudfeature` (per tag `x-roblox-tag-info.path` →
  `route:<path>/<tagPath>`) and `type: clouddomain` (per server host subdomain); anchors = the
  anchors of the operations on that route; each document defines its own operations' anchors.
  Links: markdown inline links (not images), reference definitions and `href` in all 1,039 `.md`
  files and the 1,228 engine YAML files (front matter, fences, HTML/JSX comments and inline code
  excluded), plus `description`/`summary` text, `externalDocs.url` and `documentationUrl` in the 13
  documents (example values excluded). Resolution: `create.roblox.com/docs[/<locale>]` → site path;
  root-relative against `content/en-us`, relative against the file; candidates base, `.md`,
  `/index.md`, `.yaml`, else `route:<site path>`. A fragment-only link in a document's text resolves
  to the page it renders on (tag → its feature page; inside an operation → first tag's feature page;
  else the document), only for documents a navigation entry renders (`openapi.json`).
  A link with a fragment whose target is an Open Cloud route or document and whose fragment is not an
  anchor there is a fault. 2,280 site files scanned (= summary `subjects`).

## Before the first pass (no report rows seen)

Two changes were made after comparing my own totals with summary.json M7 counts (not with any row):
`$ref` total was 4,916 (extension `$ref`s not walked) and examples 933 (the `$ref`-sibling `example`
at `assets/v1.json:224` skipped). Both fixed as described above (V-type, principled).

## First pass

`node verify/compare.js . --family cloud --show 30 --json verify/notes/cloud.first.json`

| code | kind | report | missing | extra |
|---|---|---|---|---|
| O7 | opAnchorUnresolved | 7 | 0 | 0 |
| O0 | specVersionUnsupported | 0 | 0 | 0 |
| O1 | specRefUnresolved | 0 | 0 | 0 |
| O1 | specRefKindMismatch | 0 | 0 | 0 |
| O2 | operationIdDuplicate | 0 | 0 | 0 |
| O2 | operationIdConflict | 0 | 0 | 0 |
| O2 | tagOrderingMismatch | 0 | 0 | 0 |
| O3 | pathParamUndeclared | 3 | 0 | 0 |
| O3 | pathParamUnused | 1 | 0 | 0 |
| O4 | securitySchemeUndefined | 0 | 0 | 0 |
| O4 | securityScopeInvalid | 34 | 0 | 0 |
| O4 | securityScopeUndeclared | 241 | 0 | 0 |
| O5 | responseCodeInvalid | 0 | 0 | 0 |
| O5 | successResponseMissing | 4 | 0 | 0 |
| O6 | exampleInvalid | 29 | 0 | 0 |

`compare: 15/15 kinds agree; 0 rows missing, 0 extra`

## Mismatches

None. No P or S items.

Spec readings worth stating (they did not produce differences):
- `$ref` siblings (OAS 3.0 "ignored"): D33 says every `example` is checked and `$ref` is followed with
  siblings ignored; I read that as checking a sibling `example` against the referenced schema (this
  yields the `assets/v1.json:224` defect, an object example written as a JSON string). The other
  reading (the sibling example is itself ignored) would drop that row.
- `$ref`s inside extensions: counted (5,053) but no expected type; all resolve to schemas.

## Final

`compare: 15/15 kinds agree; 0 rows missing, 0 extra` (identical to the first pass).

## Precision sample (re-read in the raw files, vendor/creator-docs/content/en-us/reference/cloud unless stated)

| row | verdict | reason |
|---|---|---|
| O3 pathParamUndeclared `openapi.json:64580` packageId | true | path `/v1/packages/{packageId}/assets`, only path parameter is `packageID` (line 64586) |
| O3 pathParamUnused `openapi.json:64584` packageID | true | same operation; `packageID` is not in the template (case differs) |
| O3 pathParamUndeclared `openapi.json:67335` filterType | true | `/v1/resize/…/{filterType}` declares `filterType` `in: query`, not path |
| O3 pathParamUndeclared `openapi.json:67678` filterType | true | `/v1/secureresize/…/{filterType}`, same: `in: query` |
| O4 securityScopeInvalid `assets/v1.json:75` asset:read | true | `"roblox-api-key": ["asset:read", "asset:write"]`, scheme `type: apiKey`; OAS 3.0 requires an empty array |
| O4 securityScopeUndeclared `openapi.json:110` ad.campaign:read | true (counterexample) | `roblox-oauth2` flow `authorizationCode` has `"scopes": {}` |
| O5 successResponseMissing `openapi.json:52418` GET …/sso/oauth/callback | true (counterexample) | responses `{302}` only |
| O6 exampleInvalid `assets/v1.json:224` | true | example is a JSON string; `#/components/schemas/Operation` is an object |
| O6 exampleInvalid `openapi.json:20146` | true | `example` is a string holding JSON, schema `type: object` |
| O6 exampleInvalid `openapi.json:54900` | true | `type: boolean` with `default: "false"` (a string) |
| O6 exampleInvalid `openapi.json:137053` | true | `type: array` of strings, example `"fr-fr, vi-vn, ja-jp"` is one string |
| O7 `audio/assets.md:78` → `assets/v1.json#POST-v1-assets` | true | assets/v1.json operations have ids `Assets_CreateAsset`…, no externalDocs; no such anchor |
| O7 `cloud/guides/usage-assets.md:254` → `#PATCH-v1-assets-_asset_` | true | same document, no such anchor |
| O7 `engine/classes/DataModel.yaml:1058` → `features/universes#Restarts_LaunchRestart` | true | `Restarts_LaunchRestart` is tagged `Observability` only (externalDocs points to `features/observability`) |
| O7 `openapi.json:140118` → `features/friends#friends_post_v1_users__requesterUserId__decline_friend_request` | true | no operation with that anchor exists in openapi.json |

15 of 15 sampled rows are true faults (or genuine conjecture counterexamples); 0 false positives.
