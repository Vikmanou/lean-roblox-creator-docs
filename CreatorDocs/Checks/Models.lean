import CreatorDocs.Models.Maturity
import CreatorDocs.Models.Policy
import CreatorDocs.Models.Age
import CreatorDocs.Kernel.Scan

/-!
# Checks over the rule models themselves (R4, R6, R7)

Their data is hand-transcribed (`CreatorDocs.Models.*.records`, grounded by quotes); the checks
and their exact results are proved like any other.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Models

/-- R4 conjecture: for ratings `a` less mature than `b`, the youngest age `b` admits and `a` does
not (an audience should shrink as the rating rises). `List.range 100` covers all `Nat` by
`Maturity.admits_ge_18`. -/
def maturityAudienceOf (p : Maturity.Level × Maturity.Level) : List (Maturity.Level × Maturity.Level × Nat) :=
  match (List.range 100).find? (fun a => Maturity.admits p.2 a && !Maturity.admits p.1 a) with
  | some a => [(p.1, p.2, a)]
  | none => []
def maturityAudience := scan maturityAudienceOf
theorem maturityAudience_append (as bs) :
    maturityAudience (as ++ bs) = maturityAudience as ++ maturityAudience bs := scan_append ..

/-- **R4, soundness of the finite search.** If `maturityAudienceOf p = []`, then for every age
`a : Nat` (not just `< 100`), `p.2` admitting `a` implies `p.1` admits `a`. -/
theorem maturityAudienceOf_nil {p : Maturity.Level × Maturity.Level} (h : maturityAudienceOf p = []) :
    ∀ a : Nat, Maturity.admits p.2 a = true → Maturity.admits p.1 a = true := by
  have hfind : (List.range 100).find? (fun a => Maturity.admits p.2 a && !Maturity.admits p.1 a) = none := by
    unfold maturityAudienceOf at h
    cases hf : (List.range 100).find? (fun a => Maturity.admits p.2 a && !Maturity.admits p.1 a) with
    | none => rfl
    | some a => simp [hf] at h
  have hall := List.find?_eq_none.1 hfind
  intro a h2
  have check : ∀ n < 100, Maturity.admits p.2 n = true → Maturity.admits p.1 n = true := by
    intro n hn hn2
    have := hall n (List.mem_range.2 hn)
    cases h1 : Maturity.admits p.1 n with
    | true => rfl
    | false => simp [hn2, h1] at this
  by_cases hlt : a < 100
  · exact check a hlt h2
  · have hge : 18 ≤ a := by omega
    rw [Maturity.admits_ge_18 p.2 hge] at h2
    rw [Maturity.admits_ge_18 p.1 hge]
    exact check 18 (by decide) h2

/-- R6: an item with no allowed category (`none`), or a category a `may` rule permits it that the
other rules forbid. -/
def policyConflictOf (i : Policy.Item) : List (Policy.Item × Option Policy.Category) :=
  let allowed := i.allowed
  (if allowed.isEmpty then [(i, none)] else []) ++
  (i.norms.filter (·.modality == .may)).flatMap fun n =>
    (n.cats.filter (!allowed.contains ·)).map fun c => (i, some c)
def policyConflict := scan policyConflictOf
theorem policyConflict_append (as bs) :
    policyConflict (as ++ bs) = policyConflict as ++ policyConflict bs := scan_append ..

/-- R7 conjecture: a gate whose age is not where an account type or restricted content begins. -/
def ageGateOffBracketOf (g : Age.Gate) : List (Age.Gate × Nat) :=
  if Age.boundaries.contains g.age then [] else [(g, g.age)]
def ageGateOffBracket := scan ageGateOffBracketOf
theorem ageGateOffBracket_append (as bs) :
    ageGateOffBracket (as ++ bs) = ageGateOffBracket as ++ ageGateOffBracket bs := scan_append ..

end CreatorDocs.Checks
