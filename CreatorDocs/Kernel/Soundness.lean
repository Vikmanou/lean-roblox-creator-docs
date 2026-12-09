/-!
# Witness soundness

Searching a long list in the kernel is quadratic overall, so the generator stores, with each
reference, the **position** of the record it claims to point at. Checks then inspect one
entry (`l[i]? = some a`). These lemmas, proved once, lift that cheap check to the
specification "the target is in the list", so a stored position can make a check fail but
can never make a false claim pass. (Pattern from lexifina/lean-us-law `Loc.valid_has`.)
-/
namespace CreatorDocs.Witness

/-- The cheap check: position `i` of `l` holds exactly `a`. -/
def at? {α : Type} [DecidableEq α] (l : List α) (i : Nat) (a : α) : Bool :=
  decide (l[i]? = some a)

theorem mem_of_at {α : Type} [DecidableEq α] {l : List α} {i : Nat} {a : α}
    (h : at? l i a = true) : a ∈ l := by
  simp only [at?, decide_eq_true_eq] at h
  exact List.mem_of_getElem? h

/-- A keyed lookup through a witness agrees with the specification of the key being present. -/
theorem exists_of_at {α : Type} [DecidableEq α] {key : α → Nat} {l : List α} {i : Nat} {a : α}
    (h : at? l i a = true) : ∃ b ∈ l, key b = key a :=
  ⟨a, mem_of_at h, rfl⟩

end CreatorDocs.Witness
