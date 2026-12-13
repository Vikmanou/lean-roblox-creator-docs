/-!
# Exact decimal arithmetic

A decimal `m · 10^e` with integer mantissa `m` and exponent `e`, used for JSON numbers in OpenAPI
examples/schemas (O6) and for numeric mentions and worked examples in the rule models (F1/F2,
R1–R7). Operations are structural so the kernel evaluates them directly.
-/
namespace CreatorDocs

/-- An exact decimal `m · 10^e`. -/
structure Dec where
  m : Int
  e : Int
  deriving DecidableEq, Repr

namespace Dec

/-- Both values scaled to the smaller exponent: `(a.m · 10^(a.e - e), b.m · 10^(b.e - e))`. -/
def align (a b : Dec) : Int × Int :=
  let e := min a.e b.e
  (a.m * 10 ^ (a.e - e).toNat, b.m * 10 ^ (b.e - e).toNat)

/-- Numeric equality (`30 = 30.0`). -/
def eqv (a b : Dec) : Bool :=
  let p := align a b
  p.1 == p.2

/-- Numeric order (`a ≤ b`). -/
def le (a b : Dec) : Bool :=
  let p := align a b
  p.1 ≤ p.2

/-- Exact sum `a + b`. -/
def add (a b : Dec) : Dec :=
  let p := align a b
  ⟨p.1 + p.2, min a.e b.e⟩

/-- Exact product `a * b`. -/
def mul (a b : Dec) : Dec := ⟨a.m * b.m, a.e + b.e⟩

/-- A natural number as a decimal. -/
def ofNat (n : Nat) : Dec := ⟨n, 0⟩

/-- `p %` of `x`, as a decimal: `x · p · 10^-2`. -/
def pctOf (p x : Dec) : Dec := ⟨x.m * p.m, x.e + p.e - 2⟩

/-- The value as an integer, if it is integral. -/
def toInt? (a : Dec) : Option Int :=
  if 0 ≤ a.e then some (a.m * 10 ^ a.e.toNat)
  else if a.m % 10 ^ (-a.e).toNat == 0 then some (a.m / 10 ^ (-a.e).toNat) else none

/-- The value as a natural number, if it is a non-negative integer. -/
def toNat? (a : Dec) : Option Nat :=
  match a.toInt? with
  | some n => if 0 ≤ n then some n.toNat else none
  | none => none

end Dec

end CreatorDocs
