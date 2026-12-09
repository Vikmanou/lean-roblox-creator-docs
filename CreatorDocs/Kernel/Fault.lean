/-!
# Typed faults

A fault is produced by a named check over one shard. Its *family* groups checks by source
area; its *kind* says which rule was broken. `Status` is assigned in triage (MILESTONE.md M9):
a `defect` is an error in creator-docs; `byDesign` must cite a justification in `Allow.lean`;
a `counterexample` refutes a conjecture (D22), which is not a rule Roblox states.
Extractor bugs are fixed and re-run, never recorded.
-/
namespace CreatorDocs

inductive Family where
  | api | pages | code | site | cloud | schema | facts | models
  deriving DecidableEq, Repr

/-- One constructor per rule (MILESTONE.md §5). Each is computed by the `CreatorDocs.Checks`
definition of the same name. -/
inductive FaultKind where
  | inheritsMissing          -- A1: an `inherits` target is not a defined class
  | multiParent              -- A2: a class has more than one parent
  | rankViolation            -- A2: a parent edge that could close a cycle
  | extraRoot                -- A2: a parentless class other than the root
  | descendantNotChild       -- A3: `descendants` lists a class that does not inherit from it
  | childNotListed           -- A3: a direct child missing from `descendants`
  | typeUnresolved           -- A4: a type name that is no class, datatype, enum or primitive
  | deprecatedNoMessage      -- A5: tagged `Deprecated` without a deprecation message
  | messageNotDeprecated     -- A5: a deprecation message without the `Deprecated` tag
  | memberPrefix             -- A6: a member name without its owner prefix
  | duplicateMember          -- A7: a member name defined twice in one type
  | memberOverride           -- A7 listing, as a conjecture: a class member that redefines an ancestor's member
  | duplicateItemName        -- A8: an enum item name repeated in its enum
  | duplicateItemValue       -- A8: an enum item value repeated in its enum
  | emptySummary             -- A9: an empty summary
  | fileNameMismatch         -- A10: file name ≠ declared name
  | schemaValueInvalid       -- A11: a value outside its schema enum
  | deprecationRefUnresolved -- A12: a reference in a deprecation message that resolves to nothing
  | deprecationRefDeprecated -- A12: a deprecation message that points to another deprecated API
  | refUnresolved            -- A13: a reference in a summary or description that resolves to nothing
  | serviceCreatable         -- A14 conjecture: a `Service` that is not `NotCreatable`
  | serviceSubclassed        -- A14 conjecture: a class that inherits from a `Service`
  | deprecatedTypeLiveMember -- A14 conjecture: a member of a deprecated type that is not deprecated
  | pageRefUnresolved        -- P1: an inline API reference in a page that resolves to nothing
  | pageRefDeprecated        -- P2: a page reference to a deprecated API outside a deprecation context
  | getServiceNotService     -- P3: `GetService("X")` where X is not a class tagged `Service`
  | instanceNewNotCreatable  -- P4: `Instance.new("X")` where X is undefined or `NotCreatable`
  | enumUnresolved           -- P5: `Enum.A` / `Enum.A.B` in code that resolves to nothing
  | codeMemberUnresolved     -- P6: a member of a receiver of known type that resolves to nothing
  | codeDeprecated           -- P7: code that uses a deprecated API
  deriving DecidableEq, Repr

def FaultKind.family : FaultKind → Family
  | .pageRefUnresolved | .pageRefDeprecated => .pages
  | .getServiceNotService | .instanceNewNotCreatable | .enumUnresolved | .codeMemberUnresolved
  | .codeDeprecated => .code
  | _ => .api

def FaultKind.code : FaultKind → String
  | .inheritsMissing => "A1"
  | .multiParent | .rankViolation | .extraRoot => "A2"
  | .descendantNotChild | .childNotListed => "A3"
  | .typeUnresolved => "A4"
  | .deprecatedNoMessage | .messageNotDeprecated => "A5"
  | .memberPrefix => "A6"
  | .duplicateMember | .memberOverride => "A7"
  | .duplicateItemName | .duplicateItemValue => "A8"
  | .emptySummary => "A9"
  | .fileNameMismatch => "A10"
  | .schemaValueInvalid => "A11"
  | .deprecationRefUnresolved | .deprecationRefDeprecated => "A12"
  | .refUnresolved => "A13"
  | .serviceCreatable | .serviceSubclassed | .deprecatedTypeLiveMember => "A14"
  | .pageRefUnresolved => "P1" | .pageRefDeprecated => "P2" | .getServiceNotService => "P3"
  | .instanceNewNotCreatable => "P4" | .enumUnresolved => "P5" | .codeMemberUnresolved => "P6"
  | .codeDeprecated => "P7"

/-- Conjectures (D22): their faults are counterexamples, not defects. -/
def FaultKind.conjecture : FaultKind → Bool
  | .memberOverride | .serviceCreatable | .serviceSubclassed | .deprecatedTypeLiveMember => true
  | _ => false

def FaultKind.label : FaultKind → String
  | .inheritsMissing => "inheritsMissing" | .multiParent => "multiParent"
  | .rankViolation => "rankViolation" | .extraRoot => "extraRoot"
  | .descendantNotChild => "descendantNotChild" | .childNotListed => "childNotListed"
  | .typeUnresolved => "typeUnresolved" | .deprecatedNoMessage => "deprecatedNoMessage"
  | .messageNotDeprecated => "messageNotDeprecated" | .memberPrefix => "memberPrefix"
  | .duplicateMember => "duplicateMember" | .memberOverride => "memberOverride"
  | .duplicateItemName => "duplicateItemName" | .duplicateItemValue => "duplicateItemValue"
  | .emptySummary => "emptySummary" | .fileNameMismatch => "fileNameMismatch"
  | .schemaValueInvalid => "schemaValueInvalid"
  | .deprecationRefUnresolved => "deprecationRefUnresolved"
  | .deprecationRefDeprecated => "deprecationRefDeprecated"
  | .refUnresolved => "refUnresolved" | .serviceCreatable => "serviceCreatable"
  | .serviceSubclassed => "serviceSubclassed" | .deprecatedTypeLiveMember => "deprecatedTypeLiveMember"
  | .pageRefUnresolved => "pageRefUnresolved" | .pageRefDeprecated => "pageRefDeprecated"
  | .getServiceNotService => "getServiceNotService" | .instanceNewNotCreatable => "instanceNewNotCreatable"
  | .enumUnresolved => "enumUnresolved" | .codeMemberUnresolved => "codeMemberUnresolved"
  | .codeDeprecated => "codeDeprecated"

inductive Status where
  | untriaged
  | defect
  | byDesign (justification : String)
  | counterexample
  deriving DecidableEq, Repr

def Status.label : Status → String
  | .untriaged => "untriaged"
  | .defect => "defect"
  | .byDesign _ => "byDesign"
  | .counterexample => "counterexample"

/-- What a fault points at, by name. Built by `lake exe report` from the ids in a theorem's
right-hand side and the `Gen.Names` tables, so it is exactly what the kernel checked.
`target` is empty when the fault concerns `subject` alone. -/
structure Evidence where
  subject : String
  target : String := ""
  deriving DecidableEq, Repr

/-- One row of `report/faults.*`. -/
structure Fault where
  kind : FaultKind
  /-- The `Gen` shard the fault was proved on, e.g. `Api/Types/Class/P`. -/
  shard : String
  /-- The theorem that proves it, e.g. `Results.Api.typeUnresolved_Class_P`. -/
  theorem_ : String
  evidence : Evidence
  status : Status := .untriaged
  deriving DecidableEq, Repr

def Family.label : Family → String
  | .api => "api" | .pages => "pages" | .code => "code" | .site => "site"
  | .cloud => "cloud" | .schema => "schema" | .facts => "facts" | .models => "models"

end CreatorDocs
