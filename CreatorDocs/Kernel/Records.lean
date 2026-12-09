/-!
# Record types of the generated data

Records shared by all check families. Engine API records are in `CreatorDocs/Api/Records.lean`.
-/
namespace CreatorDocs

/-- A reference from one id to another, the evidence of a missing-target fault. -/
structure Ref where
  src : Nat
  tgt : Nat
  deriving DecidableEq, Repr

end CreatorDocs
