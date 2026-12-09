import CreatorDocs.Kernel.Bitmap

/-!
# Kernel self-test

A miniature of the production pattern (MILESTONE.md D7–D9), built on every `lake build`:
`noncomputable` data with `nat_lit` literals, a bitmap of defined ids, a computable check, an
exact fault list proved by `decide +kernel`, and the bitmap tied to its id list so the check
means list membership (`Bitmap.mem_ofList`). If any of this regresses, the build fails.
-/
namespace CreatorDocs.SelfTest

structure Ref where
  src : Nat
  tgt : Nat
  deriving DecidableEq, Repr

/-- Ids 0, 1, 2, 4 are defined; 3 is referenced but undefined. -/
noncomputable def definedIds : List Nat := [nat_lit 0, nat_lit 1, nat_lit 2, nat_lit 4]
noncomputable def defined : Nat := 0x17
noncomputable def refs : List Ref :=
  [⟨nat_lit 0, nat_lit 1⟩, ⟨nat_lit 1, nat_lit 3⟩, ⟨nat_lit 2, nat_lit 4⟩, ⟨nat_lit 4, nat_lit 3⟩]

/-- The check: references whose target is not defined. -/
def missing (bm : Nat) (rs : List Ref) : List Ref := rs.filter (fun r => !Bitmap.mem bm r.tgt)

theorem defined_eq : defined = Bitmap.ofList definedIds := by decide +kernel

theorem missing_exact : missing defined refs = [⟨1, 3⟩, ⟨4, 3⟩] := by decide +kernel

/-- What the exact list means: every reported ref really targets an id outside `definedIds`. -/
theorem missing_sound (r : Ref) (h : r ∈ missing defined refs) : r.tgt ∉ definedIds := by
  rw [defined_eq] at h
  simp only [missing, List.mem_filter, Bool.not_eq_true'] at h
  exact (Bitmap.mem_ofList_false _ _).1 h.2

end CreatorDocs.SelfTest
