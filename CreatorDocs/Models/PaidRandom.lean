import CreatorDocs.Models.Arith

/-!
# R3: Paid random items

Transcribed from `production/monetization/paid-random-items.md` (quotes `paidRandom.*`). The API
the policy relies on (`PolicyService:GetPolicyInfoForPlayerAsync` and the dictionary fields it
names) is checked against the engine reference by `Checks.paidRandomApi`.
-/
namespace CreatorDocs.Models.PaidRandom
open CreatorDocs.Cloud (Dec)

/-- "the probability percentages of all final outcomes must sum to exactly 100%". -/
def oddsTotalPct : Nat := 100

/-- A disclosure: the percentages of the final outcomes. -/
def disclosed (odds : List Nat) : Bool := odds.foldl (· + ·) 0 == oddsTotalPct

/-- What a user flagged `ArePaidRandomItemsRestricted` can do in a game. -/
structure Access where
  /-- can pay (Robux or currency bought with Robux) for a random outcome -/
  payForRandom : Bool
  /-- can obtain the outcome some other way (earned, fixed order, direct purchase) -/
  obtainOtherwise : Bool
  deriving DecidableEq, Repr

/-- The six treatments of the policy's table for restricted users. -/
inductive Treatment where
  | unpaidEarnablePath | fixedOrder | directPurchase | removeOrHide | blockWithError | removeUser
  deriving DecidableEq, Repr

def Treatment.all : List Treatment :=
  [.unpaidEarnablePath, .fixedOrder, .directPurchase, .removeOrHide, .blockWithError, .removeUser]

/-- The access each treatment leaves a restricted user: an earnable path, a disclosed fixed order
and a direct purchase are not random purchases; the other three take the purchase away. -/
def Treatment.access : Treatment → Access
  | .unpaidEarnablePath => ⟨false, true⟩
  | .fixedOrder => ⟨false, true⟩
  | .directPurchase => ⟨false, true⟩
  | .removeOrHide => ⟨false, false⟩
  | .blockWithError => ⟨false, false⟩
  | .removeUser => ⟨false, false⟩

/-- The restrictions are consistent: every treatment the policy offers satisfies its rule "the user
cannot interact with paid random item generators", and the treatments are not all exclusionary. -/
theorem treatments_comply : Treatment.all.all (fun t => !t.access.payForRandom) = true ∧
    Treatment.all.any (fun t => t.access.obtainOtherwise) = true := by decide

/-- A direct price "based on the expected value of the outcome": `price / odds`. -/
def directPrice (price : Dec) (oddsPct : Dec) (direct : Dec) : Bool :=
  Dec.eqv (Dec.mul direct oddsPct) (Dec.mul price (Dec.ofNat 100))

/-- "If a lootbox for a rare sword is 10 Robux with 5% odds, … priced at 200 Robux". -/
def directPriceExample : List (Option Dec) → Bool
  | [some p, some o, some d] => directPrice p o d
  | _ => false

end CreatorDocs.Models.PaidRandom
