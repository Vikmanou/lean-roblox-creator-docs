import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Records
import CreatorDocs.Kernel.Scan

/-!
# Kernel self-test

A miniature of the production pattern, built on every `lake build`: `noncomputable` data with
`nat_lit` literals, a bitmap of defined ids, a computable `scan` check, an exact fault list proved
by `decide +kernel`, and the bitmap tied to its id list so the check means list membership
(`Bitmap.mem_ofList`). Exercises `scan`, `scan_append`, `mem_scan`, and `scan_eq_nil`. If any of
this regresses, the build fails.
-/
namespace CreatorDocs.SelfTest

/-- Ids 0, 1, 2, 4 are defined; 3 is referenced but undefined. -/
noncomputable def definedIds : List Nat := [nat_lit 0, nat_lit 1, nat_lit 2, nat_lit 4]
noncomputable def defined : Nat := 0x17
noncomputable def refs : List Ref :=
  [⟨nat_lit 0, nat_lit 1⟩, ⟨nat_lit 1, nat_lit 3⟩, ⟨nat_lit 2, nat_lit 4⟩, ⟨nat_lit 4, nat_lit 3⟩]
noncomputable def cleanRefs : List Ref := [⟨nat_lit 0, nat_lit 1⟩, ⟨nat_lit 2, nat_lit 4⟩]

/-- Per-record check: a reference whose target is not defined. -/
def missingOf (bm : Nat) (r : Ref) : List Ref := if Bitmap.mem bm r.tgt then [] else [r]

/-- The check: references whose target is not defined. -/
def missing (bm : Nat) : List Ref → List Ref := scan (missingOf bm)

theorem missing_append (bm : Nat) (as bs : List Ref) :
    missing bm (as ++ bs) = missing bm as ++ missing bm bs := scan_append ..

theorem defined_eq : defined = Bitmap.ofList definedIds := by decide +kernel

theorem missing_exact : missing defined refs = [⟨1, 3⟩, ⟨4, 3⟩] := by decide +kernel

theorem clean_exact : missing defined cleanRefs = [] := by decide +kernel

/-- What the exact list means: every reported ref really targets an id outside `definedIds`. -/
theorem missing_sound (r : Ref) (h : r ∈ missing defined refs) : r.tgt ∉ definedIds := by
  rw [defined_eq] at h
  obtain ⟨r', _, hr⟩ := mem_scan.1 h
  unfold missingOf at hr
  cases hm : Bitmap.mem (Bitmap.ofList definedIds) r'.tgt with
  | true => simp [hm] at hr
  | false =>
    simp [hm] at hr
    subst hr
    exact (Bitmap.mem_ofList_false _ _).1 hm

/-- An empty check result means every ref targets an id in `definedIds`. -/
theorem clean_sound (r : Ref) (hr : r ∈ cleanRefs) : r.tgt ∈ definedIds := by
  have hclean : missing (Bitmap.ofList definedIds) cleanRefs = [] := by
    rw [← defined_eq]; exact clean_exact
  have h := scan_eq_nil hclean r hr
  unfold missingOf at h
  cases hm : Bitmap.mem (Bitmap.ofList definedIds) r.tgt with
  | true => exact (Bitmap.mem_ofList _ _).1 hm
  | false => simp [hm] at h

end CreatorDocs.SelfTest
