import CreatorDocs.Models.Arith

/-!
# R2: Developer Exchange (DevEx)

Transcribed from `production/monetization/developer-exchange.md` and
`production/monetization/18-plus-devex-rate.md`. Rates are USD per Earned Robux.
-/
namespace CreatorDocs.Models.DevEx
open CreatorDocs.Cloud (Dec)

/-- "The standard exchange rate for the DevEx program is `0.0038` per 1 Earned Robux". -/
def standardRate : Dec := ⟨38, -4⟩
/-- "a higher exchange rate of `0.0054`" (U.S. 18+). -/
def us18Rate : Dec := ⟨54, -4⟩
/-- "Before September 5, 2025 … the standard exchange rate was `0.0035`". -/
def legacyRate : Dec := ⟨35, -4⟩
/-- "a minimum of 30,000 Earned Robux". -/
def minimumRobux : Nat := 30000
/-- "Be at least 13 years old". -/
def minAge : Nat := 13
/-- "verified their age as at least 18 years old". -/
def us18Age : Nat := 18
/-- Wallet: "special rate Robux packages that cost 1 Robux for $0.0038". -/
def walletRobuxPrice : Dec := ⟨38, -4⟩

/-- The rates are ordered: legacy < standard < U.S. 18+, and the Wallet sells Robux at the
standard rate. -/
theorem rates_ordered :
    Dec.le legacyRate standardRate && !Dec.eqv legacyRate standardRate &&
      Dec.le standardRate us18Rate && !Dec.eqv standardRate us18Rate &&
      Dec.eqv walletRobuxPrice standardRate = true := by decide

/-- USD for cashing out `robux` Earned Robux at `rate`. -/
def cashOut (rate : Dec) (robux : Nat) : Dec := Dec.mul rate (Dec.ofNat robux)

/-- Who may cash out (the stated thresholds; the other requirements are not numeric). -/
def eligible (age earned : Nat) : Bool := minAge ≤ age && minimumRobux ≤ earned

/-- Eligibility is monotone in age and in Earned Robux. -/
theorem eligible_mono {a b e f : Nat} (ha : a ≤ b) (he : e ≤ f) (h : eligible a e = true) :
    eligible b f = true := by
  simp only [eligible, Bool.and_eq_true, decide_eq_true_eq] at h ⊢
  exact ⟨Nat.le_trans h.1 ha, Nat.le_trans h.2 he⟩

/-- The U.S. 18+ rate applies only to users who could cash out by age anyway. -/
theorem us18_age_eligible : minAge ≤ us18Age := by decide

/-- "rate … which comes out to $X USD for N Earned Robux", at the standard or the legacy rate. -/
def cashOutExample : List (Option Dec) → Bool
  | [some r, some usd, some robux] =>
    (Dec.eqv r standardRate || Dec.eqv r legacyRate) && Dec.eqv (Dec.mul r robux) usd
  | _ => false

/-- "For example, N Robux costs $X." at the Wallet price. -/
def walletExample : List (Option Dec) → Bool
  | [some robux, some usd] => Dec.eqv (Dec.mul walletRobuxPrice robux) usd
  | _ => false

end CreatorDocs.Models.DevEx
