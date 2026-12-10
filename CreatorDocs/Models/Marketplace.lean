import CreatorDocs.Models.Arith

/-!
# R1: Marketplace fees and commissions

Transcribed from `marketplace/marketplace-fees-and-commissions.md` (quotes `marketplace.*` in
spec/facts.json are checked to occur there). Every page's numbers are compared with these
constants (`marketplaceValue`), and the page's worked examples and tables with these functions
(`marketplaceExample`).
-/
namespace CreatorDocs.Models.Marketplace
open CreatorDocs.Cloud (Dec)

/-! ## Upload fees (Robux) -/

def uploadFeeStandard : Nat := 80
def uploadFeeEmissive : Nat := 500
def uploadFeeBackground : Nat := 200
/-- The highest upload fee (marketplace-policy.md states the range "80-500"). -/
def uploadFeeMax : Nat := max uploadFeeStandard (max uploadFeeEmissive uploadFeeBackground)

theorem uploadFee_range : uploadFeeStandard ≤ uploadFeeBackground ∧ uploadFeeBackground ≤ uploadFeeMax := by decide

/-! ## Revenue splits (percent of the price) -/

/-- Who receives what share of a sale. -/
structure Split where
  creator : Nat
  affiliate : Nat
  roblox : Nat
  reseller : Nat
  deriving DecidableEq, Repr

def Split.total (s : Split) : Nat := s.creator + s.affiliate + s.roblox + s.reseller

/-- "Creator receives 30%" for a Marketplace purchase; Roblox keeps the rest. -/
def marketplacePurchase : Split := ⟨30, 0, 70, 0⟩
/-- In-game: "Creator receives 30%, Game owner receives 40%", platform commission 30%. -/
def inGamePurchase : Split := ⟨30, 40, 30, 0⟩
/-- Community-created Limited resales: "50% to reseller, 10% to creator, 10% to seller/affiliate,
30% to Roblox". -/
def resale : Split := ⟨10, 10, 30, 50⟩

/-- Every split distributes exactly the price. -/
theorem splits_total : marketplacePurchase.total = 100 ∧ inGamePurchase.total = 100 ∧ resale.total = 100 := by
  decide

def creatorPct : Nat := inGamePurchase.creator
def affiliatePct : Nat := inGamePurchase.affiliate
def robloxPct : Nat := inGamePurchase.roblox
/-- Selling your own item in your own game: creator and seller share. -/
def ownGameCreatorPct : Nat := inGamePurchase.creator + inGamePurchase.affiliate
def resaleResellerPct : Nat := resale.reseller
def resaleCreatorPct : Nat := resale.creator
def resaleAffiliatePct : Nat := resale.affiliate
def resaleRobloxPct : Nat := resale.roblox

/-- The creator's base share is the same in the Marketplace and in games. -/
theorem creator_base : marketplacePurchase.creator = inGamePurchase.creator := rfl

/-! ## Payouts -/

/-- The Robux a share of `pct` percent of `price` pays (rounded down). -/
def payout (price pct : Nat) : Nat := price * pct / 100

theorem payout_mono_price {p q : Nat} (pct : Nat) (h : p ≤ q) : payout p pct ≤ payout q pct :=
  Nat.div_le_div_right (Nat.mul_le_mul_right pct h)

theorem payout_mono_pct (price : Nat) {s t : Nat} (h : s ≤ t) : payout price s ≤ payout price t :=
  Nat.div_le_div_right (Nat.mul_le_mul_left price h)

/-- A share of at most 100% pays at most the price. -/
theorem payout_le (price : Nat) {pct : Nat} (h : pct ≤ 100) : payout price pct ≤ price := by
  unfold payout
  have : price * pct ≤ price * 100 := Nat.mul_le_mul_left price h
  exact Nat.div_le_of_le_mul (by rw [Nat.mul_comm 100]; exact this)

/-- `a/100 + b/100 ≤ (a+b)/100`. -/
theorem div_add_div_le (a b : Nat) : a / 100 + b / 100 ≤ (a + b) / 100 :=
  (Nat.le_div_iff_mul_le (by decide)).2 <| by
    rw [Nat.add_mul]; exact Nat.add_le_add (Nat.div_mul_le_self a 100) (Nat.div_mul_le_self b 100)

/-- The parties of a split together receive at most the price. -/
theorem split_payouts_le (price : Nat) (s : Split) (h : s.total = 100) :
    payout price s.creator + payout price s.affiliate + payout price s.roblox + payout price s.reseller ≤ price := by
  have key : ∀ a b : Nat, payout price a + payout price b ≤ payout price (a + b) := by
    intro a b
    unfold payout
    rw [Nat.mul_add]
    exact div_add_div_le _ _
  calc payout price s.creator + payout price s.affiliate + payout price s.roblox + payout price s.reseller
      ≤ payout price (s.creator + s.affiliate) + payout price s.roblox + payout price s.reseller :=
        Nat.add_le_add_right (Nat.add_le_add_right (key _ _) _) _
    _ ≤ payout price (s.creator + s.affiliate + s.roblox) + payout price s.reseller :=
        Nat.add_le_add_right (key _ _) _
    _ ≤ payout price s.total := key _ _
    _ ≤ price := payout_le price (by omega)

/-! ## Progressive revenue share -/

/-- "Price floor multiple" → "Total creator revenue share" (percent), the page's table. -/
def progressive : List (Dec × Nat) :=
  [(⟨1, 0⟩, 30), (⟨13, -1⟩, 37), (⟨15, -1⟩, 41), (⟨2, 0⟩, 50), (⟨25, -1⟩, 57), (⟨3, 0⟩, 62),
   (⟨35, -1⟩, 65), (⟨4, 0⟩, 67), (⟨5, 0⟩, 69), (⟨6, 0⟩, 70), (⟨8, 0⟩, 70), (⟨1, 1⟩, 70)]

/-- The share at a listed multiple. -/
def progressiveShare (m : Dec) : Option Nat :=
  (progressive.find? fun p => Dec.eqv p.1 m).map (·.2)

/-- Pairwise order of consecutive entries. -/
def sortedBy {α : Type} (r : α → α → Bool) : List α → Bool
  | a :: b :: l => r a b && sortedBy r (b :: l)
  | _ => true

/-- "The more an item is priced above its asset type's price floor, the greater the share": the
table's multiples increase, its shares never decrease, start at the base 30% and stay at most 70%. -/
theorem progressive_monotone :
    sortedBy (fun p q => Dec.le p.1 q.1 && !Dec.eqv p.1 q.1) progressive = true ∧
    sortedBy (fun p q => p.2 ≤ q.2) progressive = true ∧
    progressive.all (fun p => creatorPct ≤ p.2 && p.2 ≤ 70) = true ∧
    progressiveShare ⟨1, 0⟩ = some creatorPct := by
  decide

/-- A row of the multiple → share table agrees with `progressive`. -/
def progressiveRow : List (Option Dec) → Bool
  | [some m, some s] => progressiveShare m == (Dec.toInt? s).map Int.toNat
  | _ => false

/-- A row of the example (price floor 100): price, share %, creator share. The share is the
table's at `price / 100`; the creator share is `price × share %`, rounded half to even. -/
def progressiveExampleRow : List (Option Dec) → Bool
  | [some price, some pct, some share] =>
    match Dec.toInt? price, Dec.toInt? pct, Dec.toInt? share with
    | some p, some s, some c =>
      progressiveShare ⟨price.m, price.e - 2⟩ == some s.toNat &&
        roundHalfEven (p.toNat * s.toNat) 100 == c.toNat
    | _, _, _ => false
  | _ => false

/-! ## Publishing advance -/

/-- The example: an advance of 1000 Robux, an item sold in a game at 400 Robux. -/
def advance : Nat := 1000
def advancePrice : Nat := 400

/-- Rebate paid on the `n`-th sale (from the platform commission, until the advance is repaid). -/
def rebate (n : Nat) : Nat := min (payout advancePrice robloxPct) (advance - min advance (payout advancePrice robloxPct * (n - 1)))

/-- A row of the example table: unit, creator commission, rebate, Roblox's remainder (empty while
all of it is "given to creator"), affiliate commission. The header row has no unit. -/
def advanceExampleRow : List (Option Dec) → Bool
  | [none, _, _, _, _] => true
  | [some n, some c, some r, roblox, some a] =>
    match Dec.toInt? n with
    | some n =>
      let rb := rebate n.toNat
      Dec.eqv c (Dec.ofNat (payout advancePrice creatorPct)) && Dec.eqv r (Dec.ofNat rb) &&
        Dec.eqv a (Dec.ofNat (payout advancePrice affiliatePct)) &&
        (match roblox with
         | none => rb == payout advancePrice robloxPct
         | some x => Dec.eqv x (Dec.ofNat (payout advancePrice robloxPct - rb)))
    | none => false
  | _ => false

/-! ## IP licensing and group splits -/

/-- "From the T Robux: the license owner receives a (p%) … the rest, or b (q%)". -/
def licenseSplit : List (Option Dec) → Bool
  | [some t, some a, some p, some b, some q] =>
    Dec.eqv (Dec.pctOf p t) a && Dec.eqv (Dec.pctOf q t) b &&
      Dec.eqv ⟨a.m * 10 ^ (a.e - min a.e b.e).toNat + b.m * 10 ^ (b.e - min a.e b.e).toNat, min a.e b.e⟩ t
  | _ => false

/-- "earns T Robux, the three members receive x, y, and z Robux respectively (p%–q%–r%)". -/
def groupSplit : List (Option Dec) → Bool
  | [some t, some x, some y, some z, some p, some q, some r] =>
    Dec.eqv (Dec.pctOf p t) x && Dec.eqv (Dec.pctOf q t) y && Dec.eqv (Dec.pctOf r t) z
  | _ => false

end CreatorDocs.Models.Marketplace
