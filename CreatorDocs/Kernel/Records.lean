/-!
# Shared record types

Records shared across check families. Family-specific records live in
`CreatorDocs/{Api,Pages,Site,Cloud,Facts}/Records.lean`.
-/
namespace CreatorDocs

/-- A reference from one id to another, the evidence of a missing-target fault. -/
structure Ref where
  src : Nat
  tgt : Nat
  deriving DecidableEq, Repr

end CreatorDocs
