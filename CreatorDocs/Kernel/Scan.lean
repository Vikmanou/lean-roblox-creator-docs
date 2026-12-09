/-!
# `scan`: a check as a per-record fault function

Every check is `scan f` for a per-record function `f : α → List β` (the faults of one record).
`scan` is structurally recursive (D10), so the kernel evaluates it directly, and `scan_append`
lets a corpus theorem be assembled from the shard theorems without recomputation (D27).
-/
namespace CreatorDocs

def scan {α β : Type} (f : α → List β) : List α → List β
  | [] => []
  | a :: as => f a ++ scan f as

theorem scan_append {α β : Type} (f : α → List β) (as bs : List α) :
    scan f (as ++ bs) = scan f as ++ scan f bs := by
  induction as with
  | nil => rfl
  | cons a as ih => simp [scan, ih]

/-- What a check's output means: the faults of the records of the list. -/
theorem mem_scan {α β : Type} {f : α → List β} {l : List α} {b : β} :
    b ∈ scan f l ↔ ∃ a ∈ l, b ∈ f a := by
  induction l with
  | nil => simp [scan]
  | cons a as ih => simp [scan, ih]

/-- An empty result means no record has a fault. -/
theorem scan_eq_nil {α β : Type} {f : α → List β} {l : List α} (h : scan f l = []) :
    ∀ a ∈ l, f a = [] := by
  intro a ha
  cases hf : f a with
  | nil => rfl
  | cons b bs =>
    have : b ∈ scan f l := mem_scan.2 ⟨a, ha, by simp [hf]⟩
    simp [h] at this

end CreatorDocs
