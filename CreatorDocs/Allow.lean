import CreatorDocs.Kernel.Fault

/-!
# Allowlist

Faults that are correct by design. Each entry names a fault exactly (kind, subject, target as
they appear in `report/faults.csv`) and carries its justification. `lake exe report` marks a
matching row `byDesign`; an entry that matches no row (or targets a reading or conjecture) is an
error, so the list cannot go stale. Every other fault of a rule is a `defect`; every fault of a
conjecture is a `counterexample`.
-/
namespace CreatorDocs.Allow

structure Entry where
  kind : FaultKind
  subject : String
  target : String := ""
  justification : String

def globalsTitle : String :=
  "The two globals files are collections, not types: `name` is the page title, while the " ++
  "file name is the identifier that references use (`Global.LuaGlobals.print`)."

/-! R6: the category rule for designs combining an item with hair names these very examples. -/
def combinedHairDesign : String :=
  "\"Designs that combine items with hair designs (e.g. beanie with hair sticking out, mohawk with " ++
  "headphones) can be in the Hat or Hair category\" is an explicit exception to the Hat and above-the-neck " ++
  "rules, read as the more specific rule (lex specialis)."

/-! A12: deprecation messages that name a deprecated API without offering it as a replacement. -/

def customEvent : String :=
  "Names the paired legacy class `CustomEvent` as context; the replacement it gives is `BindableEvent`, which is not deprecated."

def flag : String :=
  "The capture-the-flag classes are deprecated together; each message names its companion classes as context, not as a replacement."

def context : String :=
  "The message names a deprecated API as context (what this item worked with or was deprecated along with), not as its replacement."

/-! M5. P1: a reference written as shorthand for several items. -/

def shorthand : String :=
  "Shorthand for the three items `CustomField01`, `CustomField02`, `CustomField03` (each of which exists), not a reference to one item."

/-! P2: page references to a deprecated API that mention it without recommending it. The
paragraph does not use the words that mark a deprecation context (`tools/extract/lib/pages.js`),
so each is listed here. -/

def profilerTag : String :=
  "Describes what a MicroProfiler tag measures, which includes callbacks of the legacy tween methods; it does not recommend them."
def prohibited : String :=
  "Lists practices that the Creator Store prohibits; the deprecated API is named as something not to do."
def advisedAgainst : String :=
  "Advises against calling `wait()` here (alongside `task.wait()`); it does not recommend it."
def unavailable : String :=
  "States that these functions are unavailable in sandboxed scripts; it does not recommend them."
def replacedBy : String :=
  "Introduces the `task` library function as the optimized replacement of the named legacy global."
def compatTable : String :=
  "A compatibility table that lists every `GuiObject` property and whether styling supports it, deprecated ones included."
def findLegacy : String :=
  "Tells developers to search their code for calls of the legacy API in order to migrate them."

/-! P7: code that uses a deprecated API. -/

def ownExample : String :=
  "The example of the deprecated `DataModel:IsGearTypeAllowed()`, in its own description, passes the deprecated `GearType` items it takes."

/-! M6. S1, S5: routes the live site serves from pages that are not in the open-source repository.
Each was fetched on 2026-12-09 and returned the named page (HTTP 200, not a redirect to another
path); upstream's own link check (tools/checks/utils/links.ts) lists `index/index.md`,
`resources/scripting-libraries.md`, `samples/index.md` and `release-notes/` as closed source. -/

def closedHome : String :=
  "The docs home page (`/`), closed source: upstream's link check lists `content/en-us/index/index.md` as a closed-source file."
def closedSamples : String :=
  "The code samples page (`/samples`, 'Code samples'), closed source: upstream's link check lists `content/en-us/samples/index.md`."
def closedLibraries : String :=
  "The scripting libraries page ('Scripting libraries'), closed source: upstream's link check lists `content/en-us/resources/scripting-libraries.md`."
def closedReleaseNotes : String :=
  "The engine release notes navigation, closed source: upstream's link check treats `content/en-us/release-notes/` as closed source."
def closedMonetize : String :=
  "A monetization landing page served by the live site but not in the repository ('Turn your creativity into income on Roblox', 'Monetize avatar assets', 'Monetize your games'; fetched 2026-12-09)."
def servedOpenApi : String :=
  "The download of the full OpenAPI document (`/docs/cloud/openapi.json`), served by the live site from content/en-us/reference/cloud/openapi.json (fetched 2026-12-09)."
def servedCloudReference : String :=
  "The Open Cloud reference index ('Cloud API reference'), served by the live site and generated from the OpenAPI documents (fetched 2026-12-09)."

/-! S2, S3: placeholders in the education templates, which educators copy and fill in. -/

def templatePlaceholder : String :=
  "An education template (`education/edu-templates/`): the placeholder link or image is for the educator who copies the template to replace."

/-! S8: repository READMEs, not site pages. -/

def readme : String :=
  "A README for contributors to the repository (it explains how the reference files are generated); it has no front matter and is not a page of the site."

def entries : List Entry := [
  { kind := .deprecationRefDeprecated, subject := "class:BevelMesh", target := "class:CylinderMesh", justification := context },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver.EventConnected", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver.EventDisconnected", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver.GetCurrentValue", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver.Source", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:CustomEventReceiver.SourceValueChanged", target := "class:CustomEvent", justification := customEvent },
  { kind := .deprecationRefDeprecated, subject := "class:Dragger", target := "class:Workspace.FilteringEnabled", justification := context },
  { kind := .deprecationRefDeprecated, subject := "class:Flag", target := "class:FlagStand", justification := flag },
  { kind := .deprecationRefDeprecated, subject := "class:FlagStand.FlagCaptured", target := "class:Flag", justification := flag },
  { kind := .deprecationRefDeprecated, subject := "class:FlagStand.TeamColor", target := "class:Flag", justification := flag },
  { kind := .deprecationRefDeprecated, subject := "class:FlagStandService", target := "class:Flag", justification := flag },
  { kind := .deprecationRefDeprecated, subject := "class:FlagStandService", target := "class:FlagStand", justification := flag },
  { kind := .deprecationRefDeprecated, subject := "class:FormFactorPart", target := "class:FormFactorPart.FormFactor", justification := context },
  { kind := .deprecationRefDeprecated, subject := "class:Message.Text", target := "class:Hint", justification := context },
  { kind := .deprecationRefDeprecated, subject := "enum:BinType", target := "class:HopperBin", justification := context },
  { kind := .deprecationRefDeprecated, subject := "enum:CellBlock", target := "class:Terrain.SetCell", justification := context },
  { kind := .deprecationRefDeprecated, subject := "enum:SaveFilter", target := "class:DataModel.SavePlace", justification := context },
  { kind := .fileNameMismatch, subject := "Luau globals", target := "LuaGlobals", justification := globalsTitle },
  { kind := .fileNameMismatch, subject := "Roblox globals", target := "RobloxGlobals", justification := globalsTitle },
  { kind := .pageRefUnresolved, subject := "content/en-us/production/analytics/custom-fields.md:12", target := "enum:AnalyticsCustomFieldKeys.CustomField{01, 02, 03}.Name", justification := shorthand },
  { kind := .pageRefDeprecated, subject := "content/en-us/performance-optimization/microprofiler/tag-table.md:426", target := "class:GuiObject.TweenPosition", justification := profilerTag },
  { kind := .pageRefDeprecated, subject := "content/en-us/performance-optimization/microprofiler/tag-table.md:426", target := "class:GuiObject.TweenSize", justification := profilerTag },
  { kind := .pageRefDeprecated, subject := "content/en-us/performance-optimization/microprofiler/tag-table.md:449", target := "class:GuiObject.TweenPosition", justification := profilerTag },
  { kind := .pageRefDeprecated, subject := "content/en-us/performance-optimization/microprofiler/tag-table.md:449", target := "class:GuiObject.TweenSize", justification := profilerTag },
  { kind := .pageRefDeprecated, subject := "content/en-us/production/creator-store.md:276", target := "global:LuaGlobals.getfenv", justification := prohibited },
  { kind := .pageRefDeprecated, subject := "content/en-us/production/creator-store.md:276", target := "global:LuaGlobals.setfenv", justification := prohibited },
  { kind := .pageRefDeprecated, subject := "content/en-us/production/creator-store.md:277", target := "class:ModuleScript.LinkedSource", justification := prohibited },
  { kind := .pageRefDeprecated, subject := "content/en-us/resources/modules/event-sequencer.md:345", target := "global:RobloxGlobals.wait", justification := advisedAgainst },
  { kind := .pageRefDeprecated, subject := "content/en-us/resources/modules/event-sequencer.md:401", target := "global:RobloxGlobals.wait", justification := advisedAgainst },
  { kind := .pageRefDeprecated, subject := "content/en-us/scripting/capabilities.md:146", target := "global:LuaGlobals.getfenv", justification := unavailable },
  { kind := .pageRefDeprecated, subject := "content/en-us/scripting/capabilities.md:146", target := "global:LuaGlobals.setfenv", justification := unavailable },
  { kind := .pageRefDeprecated, subject := "content/en-us/scripting/scheduler.md:57", target := "global:RobloxGlobals.spawn", justification := replacedBy },
  { kind := .pageRefDeprecated, subject := "content/en-us/scripting/scheduler.md:75", target := "global:RobloxGlobals.delay", justification := replacedBy },
  { kind := .pageRefDeprecated, subject := "content/en-us/scripting/scheduler.md:94", target := "global:RobloxGlobals.wait", justification := replacedBy },
  { kind := .pageRefDeprecated, subject := "content/en-us/ui/styling/compatibility.md:35", target := "class:GuiObject.BackgroundColor", justification := compatTable },
  { kind := .pageRefDeprecated, subject := "content/en-us/ui/styling/compatibility.md:95", target := "class:GuiObject.Transparency", justification := compatTable },
  { kind := .pageRefDeprecated, subject := "content/en-us/ui/temporary-limits.md:66", target := "class:Chat.FilterStringForPlayerAsync", justification := findLegacy },
  { kind := .codeDeprecated, subject := "content/en-us/reference/engine/classes/DataModel.yaml:774", target := "enum:GearType.MeleeWeapons", justification := ownExample },
  { kind := .linkUnresolved, subject := "content/en-us/cloud/reference/openapi.md:14", target := "content/en-us/cloud/openapi.json", justification := servedOpenApi },
  { kind := .linkUnresolved, subject := "content/en-us/reference/cloud/README.md:3", target := "content/en-us/cloud/reference", justification := servedCloudReference },
  { kind := .linkUnresolved, subject := "content/en-us/platform.md:142", target := "content/en-us/monetize", justification := closedMonetize },
  { kind := .linkUnresolved, subject := "content/en-us/studio/index.md:100", target := "content/en-us/studio/monetize", justification := closedMonetize },
  { kind := .navFileMissing, subject := "content/common/navigation/engine/reference.yaml:6257", target := "content/common/navigation/engine/releaseNotes.yaml", justification := closedReleaseNotes },
  { kind := .navPathMissing, subject := "content/common/navigation/avatar/guides.yaml:121", target := "content/en-us/monetize-avatar", justification := closedMonetize },
  { kind := .navPathMissing, subject := "content/common/navigation/documentation.yaml:16", target := "content/en-us/samples", justification := closedSamples },
  { kind := .navPathMissing, subject := "content/common/navigation/documentation.yaml:3", target := "content/en-us", justification := closedHome },
  { kind := .navPathMissing, subject := "content/common/navigation/engine/resources.yaml:4", target := "content/en-us/samples", justification := closedSamples },
  { kind := .navPathMissing, subject := "content/common/navigation/engine/resources.yaml:45", target := "content/en-us/resources/scripting-libraries", justification := closedLibraries },
  { kind := .navPathMissing, subject := "content/common/navigation/get-started.yaml:36", target := "content/en-us/monetize", justification := closedMonetize },
  { kind := .navPathMissing, subject := "content/common/navigation/monetize.yaml:4", target := "content/en-us/monetize-experiences", justification := closedMonetize },
  { kind := .anchorUnresolved, subject := "content/en-us/education/edu-templates/classroom-collection.md:14", target := "content/en-us/education/edu-templates/classroom-collection.md#placeholder-link", justification := templatePlaceholder },
  { kind := .anchorUnresolved, subject := "content/en-us/education/edu-templates/classroom-collection.md:23", target := "content/en-us/education/edu-templates/classroom-collection.md#placeholder-link", justification := templatePlaceholder },
  { kind := .anchorUnresolved, subject := "content/en-us/education/edu-templates/classroom-collection.md:32", target := "content/en-us/education/edu-templates/classroom-collection.md#placeholder-link", justification := templatePlaceholder },
  { kind := .anchorUnresolved, subject := "content/en-us/education/edu-templates/classroom-collection.md:41", target := "content/en-us/education/edu-templates/classroom-collection.md#placeholder-link", justification := templatePlaceholder },
  { kind := .assetMissing, subject := "content/en-us/education/edu-templates/classroom-collection.md:6", target := "content/en-us/education/edu-templates/None", justification := templatePlaceholder },
  { kind := .assetMissing, subject := "content/en-us/education/edu-templates/edu-lesson-plan-template.md:6", target := "content/en-us/assets/misc/Placeholder-1200-275.png", justification := templatePlaceholder },
  { kind := .assetMissing, subject := "content/en-us/education/edu-templates/series-template.md:6", target := "content/en-us/assets/misc/Placeholder-1200-275.png", justification := templatePlaceholder },
  { kind := .titleMissing, subject := "content/en-us/reference/cloud/README.md", target := "", justification := readme },
  { kind := .titleMissing, subject := "content/en-us/reference/engine/README.md", target := "", justification := readme },
  { kind := .descriptionMissing, subject := "content/en-us/reference/cloud/README.md", target := "", justification := readme },
  { kind := .descriptionMissing, subject := "content/en-us/reference/engine/README.md", target := "", justification := readme },
  { kind := .policyConflict, subject := "beanieWithHair", target := "hair", justification := combinedHairDesign },
  { kind := .policyConflict, subject := "mohawkWithHeadphones", target := "hair", justification := combinedHairDesign }
]

end CreatorDocs.Allow
