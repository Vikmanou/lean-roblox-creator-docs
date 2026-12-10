# Independent verification: `pages` and `code` (P1–P7)

Verifier: `verify/pages.js`, written from MILESTONE.md (D28–D31, §5 M5) and report/SCHEMA.md only.
It shares no code with tools/extract or tools/independent and does not read Gen/Results/CreatorDocs.
Libraries: `yaml` 2.9.1 for the engine YAML. The fence scanner, paragraph rule, code-span scanner,
Luau lexer, binding counter and resolver are its own code.

## Method

- **API model.** Each engine YAML file is one type `<kind>:<File>` (file base name). Its members come from the
  sections per kind (class: properties/methods/events/callbacks; datatype: constructors/constants/
  properties/methods/functions/math_operations; enum: items; global/library: properties/functions). Member
  short names split at the last `.`/`:` (D30), and enum items are unprefixed. A member resolves on the class
  or on its `inherits[0]` ancestors, and the resolved key is the defining type's key. "Deprecated" means the
  entity's own `tags` holds `Deprecated` (spec/engine.json).
- **Sources.** All 1,039 `content/en-us/**/*.md` pages, plus the engine YAML files with a `lua`/`luau` fence
  (84 files, found by scanning the raw lines). This gives 1,934 Luau blocks. Fences may be indented and close
  with a run of the same character that is at least as long.
- **P1/P2.** Paragraphs are runs of non-blank lines outside fences, and a table row stands alone. Inline
  references are CommonMark code spans (matching backtick-run lengths, one surrounding space stripped) plus
  `<code>…</code>` outside spans. A reference is text starting `Class.|Datatype.|Enum.|Global.|Library.` cut
  at `|` (`\|` unescaped) and at the first `(`. The type runs to the first `.`/`:`, and the rest is the member.
  The key is `<kind>:<type>[.<member>]`. P1 reports a reference that does not resolve. P2 reports one that
  resolves to a deprecated key when its paragraph doesn't match `/deprecat|superseded|legacy/i`.
- **Lexer and bindings.** The Luau token stream drops comments and short and long strings. Binding
  occurrences are `local` names, `local function f`, `function f` (unqualified), parameters and `for`
  variables.
- **P3.** `<x>:GetService("X")` / `:FindService("X")` is a fault when X is not a class tagged `Service`
  (target `class:X`).
- **P4.** `Instance.new("X")` is a fault when X is not a defined class or is tagged `NotCreatable`.
- **P5.** `Enum.A` / `Enum.A.B` is a fault when it does not resolve (key as written).
- **P6.** `R:M(` on a known receiver is a fault when M does not resolve; datatypes and libraries also accept
  `R.M(`. Known receivers: unbound `game`/`workspace`/`plugin`/`script` (class from their globals `type`),
  unbound datatype and library names, locals bound exactly once by `local V = …:GetService("X")` that end
  the expression, and `game:GetService("X"):M(`.
- **P7.** Any of the uses above, or an unbound call of a global function (`wait(`), that resolves to a
  deprecated key. A use is skipped when its key equals the YAML owner (the n-th `  - ` item of the enclosing
  member section, else the type).

## First pass (`verify/notes/pages.first.json`)

`compare: 6/7 kinds agree; 1 rows missing, 3 extra`

| kind | report | missing | extra |
|---|---|---|---|
| P1 pageRefUnresolved | 120 | 1 | 3 |
| P2 pageRefDeprecated | 45 | 0 | 0 |
| P3 getServiceNotService | 0 | 0 | 0 |
| P4 instanceNewNotCreatable | 0 | 0 | 0 |
| P5 enumUnresolved | 1 | 0 | 0 |
| P6 codeMemberUnresolved | 1 | 0 | 0 |
| P7 codeDeprecated | 16 | 0 | 0 |

No V fixes were needed. The verifier is unchanged since the first pass.

## Mismatches

1. **S: target spelling of a malformed member separator.** `content/en-us/marketplace/validation-system.md:589`
   reads `` `Class.CollectionService: RemoveTag()` `` (a space after `:`).
   - The report has `class:CollectionService: RemoveTag`: the whole text is the type name, so the type is unresolved.
   - The verifier has `class:CollectionService. RemoveTag`: type `CollectionService`, member ` RemoveTag`
     written in the `<File>.<member>` key form that SCHEMA.md gives for API keys.
   - Both readings report the same unresolved reference at the same location; only the target string differs.
     The spec ("the reference as written, as a key"; key format `<kind>:<File>.<member>`) slightly favours the
     verifier's split, since the report's target is not in the documented key format unless the type name
     contains `: `.
2. **P: two references the pipeline misses.** `content/en-us/resources/the-mystery-of-duvall-drive/supporting-systems.md:30`
   reads ``` ` Class.UserInputService.InputEnded``:Connect ` ``` and ``` ` Class.UserInputService.TouchTapInWorld``:Connect ` ```.
   - Under CommonMark, a single-backtick span closes only at a single backtick, so the inner ``` `` ``` is content.
     The spans are `Class.UserInputService.InputEnded``:Connect` and `…TouchTapInWorld``:Connect` (one
     surrounding space stripped). They do not resolve (member ``` InputEnded``:Connect ```).
   - The live page (create.roblox.com/docs/resources/the-mystery-of-duvall-drive/supporting-systems, fetched
     2026-12-10) shows them as plain text with the literal backticks and no link: a broken API reference.
   - Expected rows (missing from the report):
     `P1 … supporting-systems.md:30 | class:UserInputService.InputEnded``:Connect` and
     `P1 … supporting-systems.md:30 | class:UserInputService.TouchTapInWorld``:Connect`.

Final compare: `compare: 6/7 kinds agree; 1 rows missing, 3 extra`. All differences are classified: one S
(1 missing row and 1 extra row are the same fault) and one P (2 extra rows).

## Precision sample (12 report rows, re-read in the raw files)

| row | verdict | reason |
|---|---|---|
| P1 animation/graph-editor-state-machine.md:119 `enum:AnimationNodeWaitFor` | true | `` `Enum.AnimationNodeWaitFor` `` and there is no enums/AnimationNodeWaitFor.yaml |
| P1 avatar-setup/index.md:186 `class:MeshPart.TextureId` | true | the YAML defines `MeshPart.TextureID` (case differs) |
| P1 physics/sleep-system.md:218 `class:HingeConstraint.Responsiveness` | true | only `AngularResponsiveness` is defined on HingeConstraint or its ancestors |
| P1 …/gameplay-scripting/add-rounds.md:92 `class:GuiObjects` | true | `` `Class.GuiObjects` ``; no such class (plural of GuiObject) |
| P2 assistant/guide.md:76 `class:InsertService.GetFreeModels` | true | the member is tagged Deprecated; the paragraph has no deprecation word |
| P2 players/avatar-editor.md:124 `class:AvatarEditorService.SearchCatalog` | true | tagged Deprecated; the paragraph recommends calling it |
| P2 projects/assets/manager.md:223 `class:AudioPlayer.AssetId` | true | tagged Deprecated; a table cell with no deprecation word |
| P5 avatar/in-experience-creation-makeup.md:213 `enum:PromptCreateMakeupResult.Success` | true | lua code; there is no enum file PromptCreateMakeupResult |
| P6 production/monetization/passes.md:310 `class:MarketplaceService.GetPassOwnershipAsync` | true | `MarketplaceService:` is a once-bound service local; the member is absent from the YAML |
| P7 characters/appearance.md:106 `class:Players.GetHumanoidDescriptionFromOutfitId` | true | the member is tagged Deprecated |
| P7 reference/engine/classes/TeleportService.yaml:1072 `global:RobloxGlobals.wait` | true | `wait(5)` in a member's example; `wait` is tagged Deprecated; the owner is not `wait` |
| P7 production/monetization/engagement-based-payouts.md:115 `class:MarketplaceService.PromptPremiumPurchase` | true | tagged Deprecated |

12/12 are true faults, with 0 false positives.
