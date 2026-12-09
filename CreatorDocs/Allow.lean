import CreatorDocs.Kernel.Fault

/-!
# Allowlist (MILESTONE.md D11)

Faults that are correct by design. Each entry names a fault exactly (kind, subject, target as
they appear in `report/faults.csv`) and carries its justification. `lake exe report` marks a
matching row `byDesign`; an entry that matches no row is an error, so the list cannot go stale.
Every other fault of a rule is a `defect`; every fault of a conjecture (D22) a `counterexample`.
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
  { kind := .codeDeprecated, subject := "content/en-us/reference/engine/classes/DataModel.yaml:774", target := "enum:GearType.MeleeWeapons", justification := ownExample }
]

end CreatorDocs.Allow
