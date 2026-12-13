import CreatorDocs.Kernel.Dec

/-!
# Fact records

What `tools/extract` reads from the pages for F1/F2 and the rule models R1–R7. Names are
interned in the `fact` table (`subject:<id>`, `relation:<id>`, `quote:<id>`, `unit:<name>`,
`field:<name>`); files are `target` ids; numbers are exact decimals `m·10^e` (`CreatorDocs.Dec`).
-/
namespace CreatorDocs.Facts

/-- A number with a unit in the prose of a page: `30%`, `80 Robux`, `$9.99`, `ages 9–15`, `13+`,
`30 days`. `subject` is set when a rule of spec/facts.json classifies it. -/
structure Mention where
  file : Nat
  line : Nat
  unit : Nat
  value : Dec
  subject : Option Nat
  deriving DecidableEq, Repr

/-- One instance of a relation: a worked example in a sentence, or a row of a table; `args` are
its numbers in order (`none` for a table cell without one). -/
structure Relation where
  rel : Nat
  file : Nat
  line : Nat
  args : List (Option Dec)
  deriving DecidableEq, Repr

/-- A sentence a model transcribes; `line` is where the page states it, `0` when it doesn't. -/
structure Quote where
  quote : Nat
  file : Nat
  line : Nat
  deriving DecidableEq, Repr

/-- An engine API member a rule requires (R3), with the dictionary fields the rule names and the
fields the member's reference documents. -/
structure ApiReq where
  key : Nat
  fields : List Nat
  documented : List Nat
  deriving DecidableEq, Repr

/-- A model's value for a subject (`rule` 1–7 is R1–R7). -/
structure Binding where
  subject : Nat
  rule : Nat
  value : Dec

/-- A model's predicate for a relation. -/
structure Predicate where
  rel : Nat
  rule : Nat
  ok : List (Option Dec) → Bool

/-- A fault at a place in a page: `id` names the subject, relation or unit (table `fact`). -/
structure FactAt where
  file : Nat
  line : Nat
  id : Nat
  value : Option Dec
  deriving DecidableEq, Repr

/-- An API requirement fault (R3): `problem` is 0 if the member is not defined, 1 if it is
deprecated, or 2 if its reference does not document `field` (a `fact` id). -/
structure ApiFault where
  key : Nat
  problem : Nat
  field : Nat
  deriving DecidableEq, Repr

end CreatorDocs.Facts
