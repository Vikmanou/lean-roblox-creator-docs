import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Records

/-!
# Engine API checks (MILESTONE.md M3–M4)

Each check is a computable, structurally recursive function (D10). `lake exe compute` runs it
compiled to write the expected lists; the kernel re-evaluates it in every `Results` theorem.
Each check comes with a lemma stating what its output *means*, so the theorems in `Results`
are statements about the source, not about an implementation.
-/
namespace CreatorDocs.Checks

/-- The `inherits` references of one class whose target is not a defined class. -/
def inheritsMissingOf (defined : Nat) (c : ClassRec) : List Ref :=
  (c.inherits.filter fun t => !Bitmap.mem defined t).map fun t => ⟨c.id, t⟩

/-- **A1.** Every `inherits` target is a defined class. Returns the violations. -/
def inheritsMissing (defined : Nat) : List ClassRec → List Ref
  | [] => []
  | c :: cs => inheritsMissingOf defined c ++ inheritsMissing defined cs

theorem inheritsMissing_append (defined : Nat) (as bs : List ClassRec) :
    inheritsMissing defined (as ++ bs) = inheritsMissing defined as ++ inheritsMissing defined bs := by
  induction as with
  | nil => rfl
  | cons a as ih => simp [inheritsMissing, ih]

/-- Meaning of A1: a reference is reported iff some class lists it in `inherits` and its
target is not in the bitmap. -/
theorem mem_inheritsMissing (defined : Nat) (cs : List ClassRec) (r : Ref) :
    r ∈ inheritsMissing defined cs ↔
      ∃ c ∈ cs, r.src = c.id ∧ r.tgt ∈ c.inherits ∧ Bitmap.mem defined r.tgt = false := by
  induction cs with
  | nil => simp [inheritsMissing]
  | cons c cs ih =>
    simp only [inheritsMissing, List.mem_append, ih, inheritsMissingOf, List.mem_map,
      List.mem_filter, Bool.not_eq_true', List.mem_cons, exists_eq_or_imp]
    constructor
    · rintro (⟨t, ⟨ht, hm⟩, rfl⟩ | h)
      · exact Or.inl ⟨rfl, ht, hm⟩
      · exact Or.inr h
    · rintro (⟨hs, ht, hm⟩ | h)
      · exact Or.inl ⟨r.tgt, ⟨ht, hm⟩, by cases r; simp_all⟩
      · exact Or.inr h

/-- With the bitmap tied to the list of defined ids (proved per pin in `Results`), A1 means
list non-membership. -/
theorem mem_inheritsMissing_ofList (ids : List Nat) (cs : List ClassRec) (r : Ref) :
    r ∈ inheritsMissing (Bitmap.ofList ids) cs ↔
      ∃ c ∈ cs, r.src = c.id ∧ r.tgt ∈ c.inherits ∧ r.tgt ∉ ids := by
  rw [mem_inheritsMissing]; simp only [Bitmap.mem_ofList_false]

/-- An empty A1 result means every `inherits` target is defined. -/
theorem inheritsMissing_nil (ids : List Nat) (cs : List ClassRec)
    (h : inheritsMissing (Bitmap.ofList ids) cs = []) :
    ∀ c ∈ cs, ∀ t ∈ c.inherits, t ∈ ids := by
  intro c hc t ht
  apply Decidable.byContradiction; intro hn
  have := (mem_inheritsMissing_ofList ids cs ⟨c.id, t⟩).2 ⟨c, hc, rfl, ht, hn⟩
  simp [h] at this

end CreatorDocs.Checks
