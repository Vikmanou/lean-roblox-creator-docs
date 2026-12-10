import CreatorDocs.Models.Maturity
import CreatorDocs.Models.Policy
import CreatorDocs.Kernel.Scan

/-!
# Checks over the rule models themselves (R4, R6, R7)

Their data is hand-transcribed (`CreatorDocs.Models.*.records`, grounded by quotes); the checks
and their exact results are proved like any other.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Models

/-- R4 conjecture: for ratings `a` less mature than `b`, the youngest age `b` admits and `a` does
not (an audience should shrink as the rating rises). -/
def maturityAudienceOf (p : Maturity.Level × Maturity.Level) : List (Maturity.Level × Maturity.Level × Nat) :=
  match (List.range 100).find? (fun a => Maturity.admits p.2 a && !Maturity.admits p.1 a) with
  | some a => [(p.1, p.2, a)]
  | none => []
def maturityAudience := scan maturityAudienceOf
theorem maturityAudience_append (as bs) :
    maturityAudience (as ++ bs) = maturityAudience as ++ maturityAudience bs := scan_append ..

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
