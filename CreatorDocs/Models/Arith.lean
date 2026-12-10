import CreatorDocs.Cloud.Records

/-!
# Exact decimal arithmetic for the rule models (M8)

Values on the pages are decimals `m·10^e` (`CreatorDocs.Cloud.Dec`). Models compare them exactly:
products are exact, and an equation with a division is checked multiplied out. Everything is
structural, so the kernel evaluates it.
-/
namespace CreatorDocs.Models
open CreatorDocs.Cloud (Dec)

/-- A model constant as a decimal (bindings in `Gen.Facts.Bindings` use it for any type). -/
class ToDec (α : Type) where
  toDec : α → Dec

instance : ToDec Nat := ⟨fun n => ⟨n, 0⟩⟩
instance : ToDec Dec := ⟨id⟩

namespace Dec

/-- Both values scaled to the smaller exponent: `(a.m·10^(a.e-e), b.m·10^(b.e-e))`. -/
def align (a b : Dec) : Int × Int :=
  let e := min a.e b.e
  (a.m * 10 ^ (a.e - e).toNat, b.m * 10 ^ (b.e - e).toNat)

/-- Numeric equality (`30 = 30.0`). -/
def eqv (a b : Dec) : Bool := let p := align a b; p.1 == p.2
/-- Numeric order. -/
def le (a b : Dec) : Bool := let p := align a b; p.1 ≤ p.2
def mul (a b : Dec) : Dec := ⟨a.m * b.m, a.e + b.e⟩
def ofNat (n : Nat) : Dec := ⟨n, 0⟩
/-- `p % of x`, as a decimal: `x·p·10^-2`. -/
def pctOf (p x : Dec) : Dec := ⟨x.m * p.m, x.e + p.e - 2⟩
/-- The value as an integer, if it is one. -/
def toInt? (a : Dec) : Option Int :=
  if 0 ≤ a.e then some (a.m * 10 ^ a.e.toNat)
  else if a.m % 10 ^ (-a.e).toNat == 0 then some (a.m / 10 ^ (-a.e).toNat) else none

end Dec

/-- `n / d` rounded half to even (`61.5 → 62`, `142.5 → 142`), for `d > 0`. -/
def roundHalfEven (n d : Nat) : Nat :=
  let q := n / d
  let r := n % d
  if 2 * r < d then q else if d < 2 * r then q + 1 else if q % 2 == 0 then q else q + 1

namespace Arith

/-- A worked product `a * b = c` (e.g. `` `500 * 0.7 = 350` ``, `100 Robux per-unit × 200 = 20,000`). -/
def product : List (Option Dec) → Bool
  | [some a, some b, some c] => Dec.eqv (Dec.mul a b) c
  | _ => false

/-- `p %` of the 100-Robux sale of the example is `x` Robux (ip-licensing/creators.md). -/
def pctOfHundred : List (Option Dec) → Bool
  | [some p, some x] => Dec.eqv (Dec.pctOf p (Dec.ofNat 100)) x
  | _ => false

end Arith
end CreatorDocs.Models
