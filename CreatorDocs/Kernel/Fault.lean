/-!
# Typed faults

A fault is produced by a named check over one shard. Its *family* groups checks by source
area; its *kind* says which rule was broken. `Status` is assigned in triage (MILESTONE.md M9):
a `defect` is an error in creator-docs; `byDesign` must cite a justification in `Allow.lean`.
Extractor bugs are fixed and re-run, never recorded.
-/
namespace CreatorDocs

inductive Family where
  | api | pages | code | site | cloud | schema | facts | models
  deriving DecidableEq, Repr

/-- One constructor per rule (MILESTONE.md §5). Grows as checks are added. -/
inductive FaultKind where
  | inheritsMissing          -- A1: an `inherits` target is not a defined class
  deriving DecidableEq, Repr

def FaultKind.family : FaultKind → Family
  | .inheritsMissing => .api

def FaultKind.code : FaultKind → String
  | .inheritsMissing => "A1"

inductive Status where
  | untriaged
  | defect
  | byDesign (justification : String)
  deriving DecidableEq, Repr

def Status.label : Status → String
  | .untriaged => "untriaged"
  | .defect => "defect"
  | .byDesign _ => "byDesign"

/-- What a fault points at, by name. Built by `lake exe report` from the ids in a theorem's
right-hand side and the `Gen.Names` tables, so it is exactly what the kernel checked. -/
inductive Evidence where
  /-- `subject` refers to `target`, which is not defined. -/
  | missingTarget (subject target : String)
  deriving DecidableEq, Repr

def Evidence.subject : Evidence → String
  | .missingTarget s _ => s

def Evidence.target : Evidence → String
  | .missingTarget _ t => t

/-- One row of `report/faults.*`. -/
structure Fault where
  kind : FaultKind
  /-- The `Gen` shard the fault was proved on, e.g. `Api/Classes/P`. -/
  shard : String
  evidence : Evidence
  status : Status := .untriaged
  deriving DecidableEq, Repr

def Family.label : Family → String
  | .api => "api" | .pages => "pages" | .code => "code" | .site => "site"
  | .cloud => "cloud" | .schema => "schema" | .facts => "facts" | .models => "models"

def FaultKind.label : FaultKind → String
  | .inheritsMissing => "inheritsMissing"

end CreatorDocs
