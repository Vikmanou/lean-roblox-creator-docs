/-!
# Bitmaps: kernel-fast id sets

A set of dense `Nat` ids is encoded as one `Nat` whose bit `i` is set iff `i` is in the set.
Membership is `Nat.testBit`, which the kernel evaluates with GMP-accelerated arithmetic
(measured: 10k lookups against a 10k-id set in about 1 s of kernel time; see MILESTONE.md §1.5).

The generator emits each bitmap as a literal. `mem_ofList` connects a literal to the list of
ids it claims to encode, so a shard can prove `bitmap = ofList ids` once and every
`testBit` check becomes a statement about list membership.
-/
namespace CreatorDocs.Bitmap

/-- `i ∈ bm` as a kernel-cheap boolean. -/
@[inline] def mem (bm : Nat) (i : Nat) : Bool := bm.testBit i

/-- The bitmap with exactly the bits in `ids` set. -/
def ofList : List Nat → Nat
  | [] => 0
  | i :: is => ofList is ||| 2 ^ i

theorem mem_ofList (ids : List Nat) (i : Nat) : mem (ofList ids) i = true ↔ i ∈ ids := by
  induction ids with
  | nil => simp [mem, ofList]
  | cons j js ih =>
    simp only [mem, ofList, Nat.testBit_or, Nat.testBit_two_pow, Bool.or_eq_true,
      decide_eq_true_eq, List.mem_cons] at *
    rw [ih, eq_comm, Or.comm]

theorem mem_ofList_false (ids : List Nat) (i : Nat) : mem (ofList ids) i = false ↔ i ∉ ids := by
  rw [← mem_ofList]; simp

/-- The first id in `ids` whose bit is set in `bm`. -/
def findFirst (bm : Nat) (ids : List Nat) : Option Nat := ids.find? (mem bm ·)

/-- A found id is a member of `ids` and has its bit set in `bm`. -/
theorem findFirst_some {bm : Nat} {ids : List Nat} {k : Nat} (h : findFirst bm ids = some k) :
    k ∈ ids ∧ mem bm k = true := by
  simp only [findFirst] at h
  exact ⟨List.mem_of_find?_eq_some h, by simpa using List.find?_some h⟩

/-- When no id is found, no member of `ids` has its bit set in `bm`. -/
theorem findFirst_none {bm : Nat} {ids : List Nat} (h : findFirst bm ids = none) :
    ∀ k ∈ ids, mem bm k = false := by
  intro k hk
  simp only [findFirst, List.find?_eq_none] at h
  simpa using h k hk

end CreatorDocs.Bitmap
