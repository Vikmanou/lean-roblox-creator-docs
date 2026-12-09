/-!
# Interned ids

Every name in the source is interned by the extractor to a dense `Nat`, **per entity kind**
(class and enum names collide in the engine reference, e.g. `Status`, `Platform`).
An id exists for every name that is *defined or referenced*; which ids are *defined* is a
separate bitmap, so a reference to an undefined name is representable and checkable.
Strings never enter kernel checks (measured 15–20× slower, and they pull in classical
axioms); the id → name table in `Gen.Names` is read only by the reporters.
-/
namespace CreatorDocs

/-- The id spaces. Ids are dense within each kind, starting at 0. -/
inductive EntityKind where
  | apiClass | apiEnum | apiDatatype | apiGlobal | apiLibrary
  | apiMember | enumItem
  | page | navEntry | anchor
  | cloudSpec | cloudOperation
  | schemaValue | factSubject
  deriving DecidableEq, Repr

end CreatorDocs
