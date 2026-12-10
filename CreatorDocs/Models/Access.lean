import CreatorDocs.Models.Arith

/-!
# R5: Paid Access, subscriptions, regional pricing, creator payouts

Transcribed from `production/monetization/{paid-access-robux, paid-access-local-currency,
subscriptions, regional-pricing, managed-pricing, roblox-plus, robux-transfers}.md`,
`creator-rewards.md` and `get-started/monetization.md`. The Engagement-Based Payouts program is
deprecated on its page (replaced by Creator Rewards) and states no numbers; Creator Rewards are
modelled instead.
-/
namespace CreatorDocs.Models.Access
open CreatorDocs.Cloud (Dec)

/-! ## Passes and developer products -/

def experienceCreatorPct : Nat := 70
def experienceRobloxPct : Nat := 30
theorem experience_split : experienceCreatorPct + experienceRobloxPct = 100 := rfl

/-! ## Paid Access -/

/-- "anywhere from 25 to 1000 Robux". -/
def paidAccessMin : Nat := 25
def paidAccessMax : Nat := 1000
theorem paidAccess_range : paidAccessMin ≤ paidAccessMax := by decide

/-- Local currency: computer & web price → developer share (percent). -/
def localShare : List (Dec × Nat) := [(⟨999, -2⟩, 50), (⟨2999, -2⟩, 60), (⟨4999, -2⟩, 70)]

/-- A higher price point pays a higher share. -/
theorem localShare_monotone : (localShare.zip localShare.tail).all (fun (p, q) => Dec.le p.1 q.1 && p.2 < q.2) = true := by
  decide

def localShareRow : List (Option Dec) → Bool
  | [some price, some pct] => localShare.any fun p => Dec.eqv p.1 price && Dec.eqv (Dec.ofNat p.2) pct
  | _ => false

/-! ## Subscriptions -/

def subscriptionMinRobux : Nat := 49
/-- Robux-priced: "70% of subscription earnings each month". -/
def subscriptionRobuxPct : Nat := 70
/-- Local currency: "70% in the first month, then 100% in subsequent months". -/
def subscriptionLocalFirstPct : Nat := 70
def subscriptionLocalLaterPct : Nat := 100
/-- "US $0.01 to 1 Robux". -/
def subscriptionUsdPerRobux : Dec := ⟨1, -2⟩
/-- The local-currency prices a subscription may have. -/
def localSubscriptionPriceList : List Dec := [⟨299, -2⟩, ⟨499, -2⟩, ⟨799, -2⟩, ⟨999, -2⟩, ⟨1499, -2⟩]

/-- Robux earned in month `k` (1-based) of a subscription worth `v` Robux. -/
def subscriptionEarning (inLocal : Bool) (v k : Nat) : Nat :=
  if inLocal then (if k ≤ 1 then v * subscriptionLocalFirstPct / 100 else v * subscriptionLocalLaterPct / 100)
  else v * subscriptionRobuxPct / 100

/-- From the second month on, a local-currency subscription earns at least as much as a
Robux-priced one of the same value; in the first month they earn the same. -/
theorem subscription_local_ge (v k : Nat) :
    subscriptionEarning false v k ≤ subscriptionEarning true v k := by
  unfold subscriptionEarning subscriptionRobuxPct subscriptionLocalFirstPct subscriptionLocalLaterPct
  simp only [Bool.false_eq_true, ite_false, ite_true]
  split <;> omega

def localSubscriptionPrices : List (Option Dec) → Bool
  | ps => ps.length == localSubscriptionPriceList.length &&
      (ps.zip localSubscriptionPriceList).all fun (p, q) => p.any (Dec.eqv · q)

/-- An example price must be one a subscription can have. -/
def localSubscriptionPrice : List (Option Dec) → Bool
  | [some p] => localSubscriptionPriceList.any (Dec.eqv · p)
  | _ => false

/-! ## Regional pricing -/

/-- "never be discounted by more than 70% of your default price". -/
def regionalMaxDiscountPct : Nat := 70
/-- "Regional prices are bound between 30% and 100% of the default price." -/
def regionalFloorPct : Nat := 100 - regionalMaxDiscountPct
def regionalCeilingPct : Nat := 100

/-- The lowest and highest regional price for a default price. -/
def regionalBounds (d : Nat) : Nat × Nat := (d * regionalFloorPct / 100, d * regionalCeilingPct / 100)

theorem regionalBounds_le (d : Nat) : (regionalBounds d).1 ≤ (regionalBounds d).2 ∧ (regionalBounds d).2 = d := by
  unfold regionalBounds regionalFloorPct regionalCeilingPct regionalMaxDiscountPct
  refine ⟨Nat.div_le_div_right (Nat.mul_le_mul_left d (by decide)), ?_⟩
  simp

/-- "default price of D Robux, the lowest … is L Robux and the highest is H Robux". -/
def regionalExample : List (Option Dec) → Bool
  | [some d, some lo, some hi] =>
    Dec.eqv (Dec.pctOf (Dec.ofNat regionalFloorPct) d) lo && Dec.eqv (Dec.pctOf (Dec.ofNat regionalCeilingPct) d) hi
  | _ => false

/-- A price level (1–1000) is the per-mille of the full price: "price level 500, which represents
50%". -/
def priceLevelPct : List (Option Dec) → Bool
  | [some level, some pct] => Dec.eqv level (Dec.mul pct (Dec.ofNat 10))
  | _ => false

/-! ## Creator Rewards -/

def dailyEngagementRobux : Nat := 5
def dailyEngagementMinutes : Nat := 10
def activeSpenderUsd : Dec := ⟨999, -2⟩
def audienceExpansionPct : Nat := 35
def audienceExpansionCapUsd : Nat := 100

/-- Audience expansion pays 35% of qualifying purchases up to the first $100: at most $35. -/
def audienceExpansion (purchasesUsd : Nat) : Nat := min purchasesUsd audienceExpansionCapUsd * audienceExpansionPct / 100

theorem audienceExpansion_le (x : Nat) : audienceExpansion x ≤ 35 := by
  unfold audienceExpansion audienceExpansionCapUsd audienceExpansionPct
  have : min x 100 * 35 ≤ 100 * 35 := Nat.mul_le_mul_right 35 (Nat.min_le_right x 100)
  exact Nat.div_le_of_le_mul (by omega)

/-! ## Roblox Plus -/

def transferPct : Nat := 10
def transferMin : Nat := 10
def transferMax : Nat := 500
def privateServerCap : Nat := 100
def privateServerMinutes : Nat := 60
def privateServerPct : Nat := 70
def signupMonthlyRobux : Nat := 250
/-- "250 Robux per month for their first three consecutive months, with up to 750 Robux". -/
def signupTotalRobux : Nat := 3 * signupMonthlyRobux

/-- The private-server payout: 70% of the server price, capped. -/
def privateServerPayout (price : Nat) : Nat := min (price * privateServerPct / 100) privateServerCap

theorem privateServerPayout_mono {p q : Nat} (h : p ≤ q) : privateServerPayout p ≤ privateServerPayout q := by
  unfold privateServerPayout
  have := Nat.div_le_div_right (c := 100) (Nat.mul_le_mul_right privateServerPct h)
  omega

/-- A row "P Robux (70% revenue share on a S Robux server price[, capped at C Robux])". -/
def privateServerExample : List (Option Dec) → Bool
  | [some payout, some pct, some price] =>
    match Dec.toInt? payout, Dec.toInt? price with
    | some p, some s => Dec.eqv pct (Dec.ofNat privateServerPct) && p.toNat == privateServerPayout s.toNat
    | _, _ => false
  | _ => false

/-- "earns 10% of the Robux sent and the recipient receives the remaining 90%. For example, a T
Robux transfer pays R Robux to the recipient and G Robux to your game." -/
def transferExample : List (Option Dec) → Bool
  | [some p, some rest, some t, some r, some g] =>
    Dec.eqv p (Dec.ofNat transferPct) && Dec.eqv rest (Dec.ofNat (100 - transferPct)) &&
      Dec.eqv (Dec.pctOf rest t) r && Dec.eqv (Dec.pctOf p t) g
  | _ => false

/-- "you receive 10% of the transfer amount. … transfers T Robux …, the recipient receives R Robux
(q%) and your game receives G Robux (p%)". -/
def transferExamplePlus : List (Option Dec) → Bool
  | [some p, some t, some r, some q, some g, some p'] =>
    Dec.eqv p (Dec.ofNat transferPct) && Dec.eqv p' p && Dec.eqv q (Dec.ofNat (100 - transferPct)) &&
      Dec.eqv (Dec.pctOf q t) r && Dec.eqv (Dec.pctOf p t) g
  | _ => false

end CreatorDocs.Models.Access
