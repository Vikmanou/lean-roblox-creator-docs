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

end CreatorDocs
