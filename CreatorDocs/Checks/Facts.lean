import CreatorDocs.Facts.Records
import CreatorDocs.Models.Arith
import CreatorDocs.Kernel.Scan
import CreatorDocs.Kernel.Bitmap

/-!
# F1, F2 and the agreement of pages with the rule models (M8, D35)

Every check is a `scan` over the mentions, relations, quotes or API requirements of
`Gen.Facts`; `rule` numbers 1–7 select the bindings and predicates of models R1–R7.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Facts
open CreatorDocs.Cloud (Dec)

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

def lookupRef (s : Nat) : List (Nat × Dec) → Option Dec
  | [] => none
  | (t, v) :: l => if t == s then some v else lookupRef s l

/-- A mention of a subject whose value is not the subject's reference value. -/
def factDisagreeOf (refs : List (Nat × Dec)) (m : Mention) : List FactAt :=
  match m.subject with
  | some s => match lookupRef s refs with
    | some r => if Models.Dec.eqv r m.value then [] else [⟨m.file, m.line, s, some m.value⟩]
    | none => []
  | none => []
def factDisagree (refs : List (Nat × Dec)) := scan (factDisagreeOf refs)
theorem factDisagree_append (r as bs) :
    factDisagree r (as ++ bs) = factDisagree r as ++ factDisagree r bs := scan_append ..

/-- What an empty F2 list means: every mention of a referenced subject has its reference value. -/
theorem factDisagree_nil {r : List (Nat × Dec)} {ms : List Mention} (h : factDisagree r ms = [])
    {m : Mention} (hm : m ∈ ms) {s : Nat} (hs : m.subject = some s) {v : Dec} (hv : lookupRef s r = some v) :
    Models.Dec.eqv v m.value = true := by
  have := scan_eq_nil h m hm
  simp only [factDisagreeOf, hs, hv] at this
  revert this; cases Models.Dec.eqv v m.value <;> simp

/-! ## Pages against the models -/

def lookupBinding (s : Nat) : List Binding → Option Binding
  | [] => none
  | b :: l => if b.subject == s then some b else lookupBinding s l

/-- A mention of a subject model `rule` binds, whose value is not the model's. -/
def modelValueOf (rule : Nat) (bs : List Binding) (m : Mention) : List FactAt :=
  match m.subject with
  | some s => match lookupBinding s bs with
    | some b => if b.rule == rule && !Models.Dec.eqv b.value m.value then [⟨m.file, m.line, s, some m.value⟩] else []
    | none => []
  | none => []
def modelValue (rule : Nat) (bs : List Binding) := scan (modelValueOf rule bs)
theorem modelValue_append (r b as bs) :
    modelValue r b (as ++ bs) = modelValue r b as ++ modelValue r b bs := scan_append ..

def lookupPredicate (r : Nat) : List Predicate → Option Predicate
  | [] => none
  | p :: l => if p.rel == r then some p else lookupPredicate r l

/-- An instance of a relation of model `rule` that the model's predicate rejects. -/
def modelExampleOf (rule : Nat) (ps : List Predicate) (x : Relation) : List FactAt :=
  match lookupPredicate x.rel ps with
  | some p => if p.rule == rule && !p.ok x.args then [⟨x.file, x.line, x.rel, none⟩] else []
  | none => []
def modelExample (rule : Nat) (ps : List Predicate) := scan (modelExampleOf rule ps)
theorem modelExample_append (r p as bs) :
    modelExample r p (as ++ bs) = modelExample r p as ++ modelExample r p bs := scan_append ..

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

/-! ## R3: the API the paid-random-items policy relies on -/

/-- `problem`: 0 the member is not defined, 1 it is deprecated, 2 its reference does not document
`field` (a `fact` id). -/
structure ApiFault where
  key : Nat
  problem : Nat
  field : Nat
  deriving DecidableEq, Repr

def paidRandomApiOf (defined deprecated : Nat) (r : ApiReq) : List ApiFault :=
  (if Bitmap.mem defined r.key then [] else [⟨r.key, 0, 0⟩]) ++
  (if Bitmap.mem deprecated r.key then [⟨r.key, 1, 0⟩] else []) ++
  (r.fields.filter (!r.documented.contains ·)).map (⟨r.key, 2, ·⟩)
def paidRandomApi (defined deprecated : Nat) := scan (paidRandomApiOf defined deprecated)
theorem paidRandomApi_append (d e as bs) :
    paidRandomApi d e (as ++ bs) = paidRandomApi d e as ++ paidRandomApi d e bs := scan_append ..

end CreatorDocs.Checks
