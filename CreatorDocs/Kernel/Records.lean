/-!
# Record types of the generated data

`Gen/**` holds lists of these records, written by `tools/extract` with `nat_lit` literals.
All fields are interned ids (`Kernel/Ids.lean`) or other `Nat`s: no strings reach the kernel.
-/
namespace CreatorDocs

/-- An engine class (`content/en-us/reference/engine/classes/<Name>.yaml`). -/
structure ClassRec where
  /-- `apiClass` id of `name`. -/
  id : Nat
  /-- `apiClass` ids of the `inherits` entries, in source order. -/
  inherits : List Nat
  deriving DecidableEq, Repr

/-- A reference from one id to another, the evidence of a missing-target fault. -/
structure Ref where
  src : Nat
  tgt : Nat
  deriving DecidableEq, Repr

end CreatorDocs
