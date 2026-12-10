import CreatorDocs.Models.Age

/-!
# R4: Content maturity questionnaire → rating

`production/promotion/content-ratings.md`: answers describe the content of a game, and the rating
is based on "the most mature or extreme content players can encounter" (quote
`maturity.mostMature`). The answers' levels are model inputs (D22); what each question maps to is
not in the repo. The audience of each rating is transcribed from the page (quotes `maturity.*`).
-/
namespace CreatorDocs.Models.Maturity
open CreatorDocs.Models.Age

/-- The Roblox-specific ratings a questionnaire produces, least mature first. ("Content May
Vary" is what a game without a completed questionnaire gets, not a questionnaire result.) -/
inductive Level where
  | minimal | mild | moderate | restricted
  deriving DecidableEq, Repr

def Level.rank : Level → Nat
  | .minimal => 0 | .mild => 1 | .moderate => 2 | .restricted => 3

def Level.all : List Level := [.minimal, .mild, .moderate, .restricted]

def Level.max (a b : Level) : Level := if a.rank ≤ b.rank then b else a

theorem Level.le_max_left (a b : Level) : a.rank ≤ (a.max b).rank := by
  unfold Level.max; split <;> omega
theorem Level.le_max_right (a b : Level) : b.rank ≤ (a.max b).rank := by
  unfold Level.max; split <;> omega
theorem Level.max_le {a b : Level} {r : Nat} (ha : a.rank ≤ r) (hb : b.rank ≤ r) : (a.max b).rank ≤ r := by
  unfold Level.max; split <;> omega

/-- The rating of a questionnaire: the most mature level among the answers. -/
def rating : List Level → Level
  | [] => .minimal
  | a :: l => a.max (rating l)

/-- The rating is at least as mature as every answer. -/
theorem rating_ge {l : List Level} {a : Level} (h : a ∈ l) : a.rank ≤ (rating l).rank := by
  induction l with
  | nil => cases h
  | cons b l ih =>
    rw [rating]
    rcases List.mem_cons.1 h with rfl | h
    · exact Level.le_max_left _ _
    · exact Nat.le_trans (ih h) (Level.le_max_right _ _)

/-- The rating is no more mature than the most mature answer. -/
theorem rating_le {l : List Level} {r : Nat} (h : ∀ a ∈ l, a.rank ≤ r) : (rating l).rank ≤ r := by
  induction l with
  | nil => exact Nat.zero_le _
  | cons b l ih =>
    rw [rating]
    exact Level.max_le (h b (List.mem_cons_self ..)) (ih fun a ha => h a (List.mem_cons_of_mem _ ha))

/-- Total: every list of answers, including none, has a rating, and it is one of the answers
(or `minimal` for none). -/
theorem rating_attained (l : List Level) : rating l = .minimal ∨ rating l ∈ l := by
  induction l with
  | nil => exact .inl rfl
  | cons b l ih =>
    rw [rating, Level.max]
    split
    · rcases ih with h | h
      · exact .inl h
      · exact .inr (List.mem_cons_of_mem _ h)
    · exact .inr (List.mem_cons_self ..)

/-- Monotone: disclosing more (or more mature) content never lowers the rating. -/
theorem rating_mono {l m : List Level} (h : ∀ a ∈ l, a ∈ m) : (rating l).rank ≤ (rating m).rank :=
  rating_le fun a ha => rating_ge (h a ha)

/-! ## Audiences -/

/-- Who a rating reaches, as the page states it: Minimal or Mild → Roblox Kids (5–8) and Roblox
Select (9–15); Moderate → Roblox Select and standard Roblox (16+); Restricted → age-verified
users 18+. -/
def admits : Level → Nat → Bool
  | .minimal, a | .mild, a => (kidsMin ≤ a && a ≤ kidsMax) || (selectMin ≤ a && a ≤ selectMax)
  | .moderate, a => (selectMin ≤ a && a ≤ selectMax) || standardMin ≤ a
  | .restricted, a => restrictedMin ≤ a

/-- The pairs of ratings the R4 conjecture compares (less mature first). -/
def records : List (Level × Level) :=
  [(.minimal, .mild), (.minimal, .moderate), (.minimal, .restricted), (.mild, .moderate),
   (.mild, .restricted), (.moderate, .restricted)]

/-- `records` is every pair of distinct levels, less mature first. -/
theorem records_spec :
    records = Level.all.flatMap fun a => (Level.all.filter fun b => a.rank < b.rank).map fun b => (a, b) := by
  decide
def all : List (Level × Level) := records

end CreatorDocs.Models.Maturity
