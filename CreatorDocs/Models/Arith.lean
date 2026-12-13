import CreatorDocs.Kernel.Dec

/-!
# Arithmetic helpers for the rule models

Values on the pages are decimals `m·10^e` (`CreatorDocs.Dec`). Models compare them exactly:
products are exact, and an equation with a division is checked multiplied out. Everything is
structural, so the kernel evaluates it.
-/
namespace CreatorDocs.Models

/-- A model constant as a decimal (bindings in `Gen.Facts.Bindings` use it for any type). -/
class ToDec (α : Type) where
  toDec : α → Dec

instance : ToDec Nat := ⟨fun n => ⟨n, 0⟩⟩
instance : ToDec Dec := ⟨id⟩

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
