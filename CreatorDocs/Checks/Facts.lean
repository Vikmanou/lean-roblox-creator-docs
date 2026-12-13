import CreatorDocs.Facts.Records
import CreatorDocs.Models.Arith
import CreatorDocs.Kernel.Scan
import CreatorDocs.Kernel.Bitmap

/-!
# F1, F2 and the agreement of pages with the rule models

Every check is a `scan` over the mentions, relations, quotes or API requirements of
`Gen.Facts`; `rule` numbers 1–7 select the bindings and predicates of models R1–R7.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Facts

/-! ## F1: unclassified mentions (a listing, published as readings) -/

def mentionUnclassifiedOf (m : Mention) : List FactAt :=
  if m.subject.isNone then [⟨m.file, m.line, m.unit, some m.value⟩] else []
def mentionUnclassified := scan mentionUnclassifiedOf
theorem mentionUnclassified_append (as bs) :
    mentionUnclassified (as ++ bs) = mentionUnclassified as ++ mentionUnclassified bs := scan_append ..

/-! ## F2: one value per subject -/

/-- The reference value of each subject: its first mention in its source page. -/
def references (sources : List (Nat × Nat)) (ms : List Mention) : List (Nat × Dec) :=
  sources.filterMap fun (s, f) => (ms.find? fun m => m.subject == some s && m.file == f).map (s, ·.value)

/-- Look up the reference value of subject `s`. -/
def lookupRef (s : Nat) (refs : List (Nat × Dec)) : Option Dec :=
  (refs.find? (·.1 == s)).map (·.2)

/-- A mention of a subject whose value is not the subject's reference value. -/
def factDisagreeOf (refs : List (Nat × Dec)) (m : Mention) : List FactAt :=
  match m.subject with
  | some s => match lookupRef s refs with
    | some r => if Dec.eqv r m.value then [] else [⟨m.file, m.line, s, some m.value⟩]
    | none => []
  | none => []
def factDisagree (refs : List (Nat × Dec)) := scan (factDisagreeOf refs)
theorem factDisagree_append (r as bs) :
    factDisagree r (as ++ bs) = factDisagree r as ++ factDisagree r bs := scan_append ..

/-- What an empty F2 list means: every mention of a referenced subject has its reference value. -/
theorem factDisagree_nil {r : List (Nat × Dec)} {ms : List Mention} (h : factDisagree r ms = [])
    {m : Mention} (hm : m ∈ ms) {s : Nat} (hs : m.subject = some s) {v : Dec} (hv : lookupRef s r = some v) :
    Dec.eqv v m.value = true := by
  have := scan_eq_nil h m hm
  simp only [factDisagreeOf, hs, hv] at this
  revert this; cases Dec.eqv v m.value <;> simp

/-! ## Pages against the models -/

/-- Look up the model binding of subject `s`. -/
def lookupBinding (s : Nat) (bs : List Binding) : Option Binding :=
  bs.find? (·.subject == s)

/-- A mention of a subject model `rule` binds, whose value is not the model's. -/
def modelValueOf (rule : Nat) (bs : List Binding) (m : Mention) : List FactAt :=
  match m.subject with
  | some s => match lookupBinding s bs with
    | some b => if b.rule == rule && !Dec.eqv b.value m.value then [⟨m.file, m.line, s, some m.value⟩] else []
    | none => []
  | none => []
def modelValue (rule : Nat) (bs : List Binding) := scan (modelValueOf rule bs)
theorem modelValue_append (r b as bs) :
    modelValue r b (as ++ bs) = modelValue r b as ++ modelValue r b bs := scan_append ..

/-- What an empty `modelValue` list means: every mention of a subject bound by `rule` agrees with the model. -/
theorem modelValue_nil {rule : Nat} {bs : List Binding} {ms : List Mention}
    (h : modelValue rule bs ms = []) {m : Mention} (hm : m ∈ ms)
    {s : Nat} (hs : m.subject = some s) {b : Binding} (hb : lookupBinding s bs = some b)
    (hr : b.rule = rule) : Dec.eqv b.value m.value = true := by
  have := scan_eq_nil h m hm
  simp only [modelValueOf, hs, hb, hr, beq_self_eq_true, Bool.true_and] at this
  revert this; cases Dec.eqv b.value m.value <;> simp

/-- Look up the model predicate of relation `r`. -/
def lookupPredicate (r : Nat) (ps : List Predicate) : Option Predicate :=
  ps.find? (·.rel == r)

/-- An instance of a relation of model `rule` that the model's predicate rejects. -/
def modelExampleOf (rule : Nat) (ps : List Predicate) (x : Relation) : List FactAt :=
  match lookupPredicate x.rel ps with
  | some p => if p.rule == rule && !p.ok x.args then [⟨x.file, x.line, x.rel, none⟩] else []
  | none => []
def modelExample (rule : Nat) (ps : List Predicate) := scan (modelExampleOf rule ps)
theorem modelExample_append (r p as bs) :
    modelExample r p (as ++ bs) = modelExample r p as ++ modelExample r p bs := scan_append ..

/-- What an empty `modelExample` list means: every relation instance of `rule` satisfies its model predicate. -/
theorem modelExample_nil {rule : Nat} {ps : List Predicate} {xs : List Relation}
    (h : modelExample rule ps xs = []) {x : Relation} (hx : x ∈ xs)
    {p : Predicate} (hp : lookupPredicate x.rel ps = some p) (hr : p.rule = rule) :
    p.ok x.args = true := by
  have := scan_eq_nil h x hx
  simp only [modelExampleOf, hp, hr, beq_self_eq_true, Bool.true_and] at this
  revert this; cases p.ok x.args <;> simp

/-! One check per model, so that each has its own kind. -/
def marketplaceValue := modelValue 1
def devexValue := modelValue 2
def paidRandomValue := modelValue 3
def accessValue := modelValue 5
def ageValue := modelValue 7
def marketplaceExample := modelExample 1
def devexExample := modelExample 2
def paidRandomExample := modelExample 3
def accessExample := modelExample 5

/-! ## R0: the models' quotes -/

def quoteMissingOf (q : Quote) : List FactAt := if q.line == 0 then [⟨q.file, 0, q.quote, none⟩] else []
def quoteMissing := scan quoteMissingOf
theorem quoteMissing_append (as bs) : quoteMissing (as ++ bs) = quoteMissing as ++ quoteMissing bs := scan_append ..

/-- What an empty R0 list means: every quote was found on a positive line of its page. -/
theorem quoteMissing_nil {qs : List Quote} (h : quoteMissing qs = []) :
    ∀ q ∈ qs, q.line ≠ 0 := by
  intro q hq h0
  have := scan_eq_nil h q hq
  simp [quoteMissingOf, h0] at this

/-! ## R3: the API the paid-random-items policy relies on -/

def paidRandomApiOf (defined deprecated : Nat) (r : ApiReq) : List ApiFault :=
  (if Bitmap.mem defined r.key then [] else [⟨r.key, 0, 0⟩]) ++
  (if Bitmap.mem deprecated r.key then [⟨r.key, 1, 0⟩] else []) ++
  (r.fields.filter (!r.documented.contains ·)).map (⟨r.key, 2, ·⟩)
def paidRandomApi (defined deprecated : Nat) := scan (paidRandomApiOf defined deprecated)
theorem paidRandomApi_append (d e as bs) :
    paidRandomApi d e (as ++ bs) = paidRandomApi d e as ++ paidRandomApi d e bs := scan_append ..

end CreatorDocs.Checks
