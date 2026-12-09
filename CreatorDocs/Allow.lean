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
  { kind := .fileNameMismatch, subject := "Roblox globals", target := "RobloxGlobals", justification := globalsTitle }
]

end CreatorDocs.Allow
