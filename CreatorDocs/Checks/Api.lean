import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Records
import CreatorDocs.Kernel.Scan
import CreatorDocs.Api.Records

/-!
# Engine API checks (A1–A14)

Each check is `scan` of a per-record function over the type records of one shard.
`lake exe compute` runs it compiled to write the expected lists; the kernel re-evaluates it in
every `Results` theorem. Parameters before the data are bitmaps, constants or the class list,
all from `Gen`. Lemmas below state what the outputs mean.

Result elements: `Ref` (subject, target), `Nat` (subject), `TypeFault`, `ValueFault`; which
name table each id belongs to is listed in `Exe/Report.lean`.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Api

/-! ## Helpers -/

/-- Element of `l` that occurs earlier in `l` (in `seen`, reversed) under `same`. -/
def laterDups {α : Type} (same : α → α → Bool) (out : α → Nat) : List α → List α → List Nat
  | _, [] => []
  | seen, a :: as => (if seen.any (same · a) then [out a] else []) ++ laterDups same out (a :: seen) as

/-- Member kinds whose repeated entries are overloads: methods, functions, constructors,
math operations. -/
def callable (mk : Nat) : Bool := mk == 1 || mk == 4 || mk == 5 || mk == 7

/-- Every inline reference of a type and its members, with the key of where it occurs. -/
def refsOf (t : TypeRec) : List (Nat × RefRec) :=
  t.refs.map (t.key, ·) ++ t.members.flatMap fun m => m.refs.map (m.key, ·)

/-- The reference as written (its first candidate key). -/
def literal (r : RefRec) : Nat := r.cands.headD 0

/-- Classes whose `inherits` contains `i`. -/
def childrenOf (cs : List TypeRec) (i : Nat) : List Nat :=
  (cs.filter fun x => x.inherits.contains i).map (·.id)

def rankOf (cs : List TypeRec) (i : Nat) : Option Nat := (cs.find? (·.id == i)).map (·.rank)

/-! ## A1: every `inherits` target is a defined class -/

def inheritsMissingOf (defined : Nat) (t : TypeRec) : List Ref :=
  (t.inherits.filter fun p => !Bitmap.mem defined p).map fun p => ⟨t.id, p⟩
def inheritsMissing (defined : Nat) := scan (inheritsMissingOf defined)
theorem inheritsMissing_append (d : Nat) (as bs) :
    inheritsMissing d (as ++ bs) = inheritsMissing d as ++ inheritsMissing d bs := scan_append ..

/-- Meaning of A1. -/
theorem mem_inheritsMissing_ofList (ids : List Nat) (cs : List TypeRec) (r : Ref) :
    r ∈ inheritsMissing (Bitmap.ofList ids) cs ↔
      ∃ c ∈ cs, r.src = c.id ∧ r.tgt ∈ c.inherits ∧ r.tgt ∉ ids := by
  simp only [inheritsMissing, mem_scan, inheritsMissingOf, List.mem_map, List.mem_filter,
    Bool.not_eq_true', Bitmap.mem_ofList_false]
  constructor
  · rintro ⟨c, hc, t, ⟨ht, hm⟩, rfl⟩; exact ⟨c, hc, rfl, ht, hm⟩
  · rintro ⟨c, hc, hs, ht, hm⟩; exact ⟨c, hc, r.tgt, ⟨ht, hm⟩, by cases r; simp_all⟩

/-- An empty A1 result means every `inherits` target is defined. -/
theorem inheritsMissing_nil (ids : List Nat) (cs : List TypeRec)
    (h : inheritsMissing (Bitmap.ofList ids) cs = []) :
    ∀ c ∈ cs, ∀ t ∈ c.inherits, t ∈ ids := by
  intro c hc t ht
  apply Decidable.byContradiction; intro hn
  have := (mem_inheritsMissing_ofList ids cs ⟨c.id, t⟩).2 ⟨c, hc, rfl, ht, hn⟩
  simp [h] at this

/-! ## A2: inheritance is acyclic and single-rooted -/

/-- Classes with more than one parent. -/
def multiParentOf (t : TypeRec) : List Nat := if t.inherits.length > 1 then [t.id] else []
def multiParent := scan multiParentOf
theorem multiParent_append (as bs) : multiParent (as ++ bs) = multiParent as ++ multiParent bs :=
  scan_append ..

/-- Parent edges whose rank witness does not decrease (an edge of a cycle is always one). -/
def rankViolationOf (cs : List TypeRec) (t : TypeRec) : List Ref :=
  (t.inherits.filter fun p => match rankOf cs p, rankOf cs t.id with
    | some rp, some rt => !decide (rp < rt)
    | _, _ => false).map fun p => ⟨t.id, p⟩
def rankViolation (cs : List TypeRec) := scan (rankViolationOf cs)
theorem rankViolation_append (cs as bs) :
    rankViolation cs (as ++ bs) = rankViolation cs as ++ rankViolation cs bs := scan_append ..

/-- Parentless classes other than the root of spec/engine.json. -/
def extraRootOf (root : Nat) (t : TypeRec) : List Nat :=
  if t.inherits.isEmpty && t.id != root then [t.id] else []
def extraRoot (root : Nat) := scan (extraRootOf root)
theorem extraRoot_append (r as bs) : extraRoot r (as ++ bs) = extraRoot r as ++ extraRoot r bs :=
  scan_append ..

/-- `a` is a defined parent of `b`. -/
def Parent (cs : List TypeRec) (a b : Nat) : Prop :=
  ∃ t ∈ cs, t.id = b ∧ a ∈ t.inherits ∧ (rankOf cs a).isSome

theorem rankOf_isSome {cs : List TypeRec} {t : TypeRec} (h : t ∈ cs) : (rankOf cs t.id).isSome := by
  simp only [rankOf, Option.isSome_map]
  exact List.find?_isSome.2 ⟨t, h, by simp⟩

theorem parent_rank {cs : List TypeRec} (h : rankViolation cs cs = []) {a b : Nat}
    (hp : Parent cs a b) : ∃ ra rb, rankOf cs a = some ra ∧ rankOf cs b = some rb ∧ ra < rb := by
  obtain ⟨t, ht, rfl, ha, hs⟩ := hp
  obtain ⟨ra, hra⟩ := Option.isSome_iff_exists.1 hs
  obtain ⟨rb, hrb⟩ := Option.isSome_iff_exists.1 (rankOf_isSome ht)
  refine ⟨ra, rb, hra, hrb, ?_⟩
  apply Decidable.byContradiction; intro hlt
  have hv : rankViolationOf cs t = [] := scan_eq_nil h t ht
  have : (⟨t.id, a⟩ : Ref) ∈ rankViolationOf cs t := by
    simp only [rankViolationOf, List.mem_map, List.mem_filter]
    exact ⟨a, ⟨ha, by simp [hra, hrb, hlt]⟩, rfl⟩
  simp [hv] at this

/-- **A2, meaning.** With no rank violation, the defined-parent relation has no cycle. -/
theorem acyclic_of_rankViolation_nil {cs : List TypeRec} (h : rankViolation cs cs = []) :
    ∀ x, ¬ Relation.TransGen (Parent cs) x x := by
  have key : ∀ {a b}, Relation.TransGen (Parent cs) a b →
      ∃ ra rb, rankOf cs a = some ra ∧ rankOf cs b = some rb ∧ ra < rb := by
    intro a b hab
    induction hab with
    | single hp => exact parent_rank h hp
    | tail _ hp ih =>
      obtain ⟨ra, rb, ha, hb, hlt⟩ := ih
      obtain ⟨rb', rc, hb', hc, hlt'⟩ := parent_rank h hp
      rw [hb] at hb'; cases hb'
      exact ⟨ra, rc, ha, hc, Nat.lt_trans hlt hlt'⟩
  intro x hx
  obtain ⟨ra, rb, ha, hb, hlt⟩ := key hx
  rw [ha] at hb; cases hb
  exact Nat.lt_irrefl _ hlt

/-! ## A3: `descendants` lists exactly the direct children -/

def descendantNotChildOf (cs : List TypeRec) (t : TypeRec) : List Ref :=
  let ch := childrenOf cs t.id
  (t.descendants.filter fun d => !ch.contains d).map fun d => ⟨t.id, d⟩
def descendantNotChild (cs : List TypeRec) := scan (descendantNotChildOf cs)
theorem descendantNotChild_append (cs as bs) :
    descendantNotChild cs (as ++ bs) = descendantNotChild cs as ++ descendantNotChild cs bs :=
  scan_append ..

def childNotListedOf (cs : List TypeRec) (t : TypeRec) : List Ref :=
  ((childrenOf cs t.id).filter fun c => !t.descendants.contains c).map fun c => ⟨t.id, c⟩
def childNotListed (cs : List TypeRec) := scan (childNotListedOf cs)
theorem childNotListed_append (cs as bs) :
    childNotListed cs (as ++ bs) = childNotListed cs as ++ childNotListed cs bs := scan_append ..

/-- **A3, meaning.** With no `descendantNotChild` fault, every listed descendant is a direct child. -/
theorem descendantNotChild_nil {cs ts : List TypeRec} (h : descendantNotChild cs ts = []) :
    ∀ t ∈ ts, ∀ d ∈ t.descendants, d ∈ childrenOf cs t.id := by
  intro t ht d hd
  have h' := scan_eq_nil h t ht
  simp only [descendantNotChildOf, List.map_eq_nil_iff, List.filter_eq_nil_iff] at h'
  simpa using h' d hd

/-- **A3, meaning.** With no `childNotListed` fault, every direct child is listed in `descendants`. -/
theorem childNotListed_nil {cs ts : List TypeRec} (h : childNotListed cs ts = []) :
    ∀ t ∈ ts, ∀ c ∈ childrenOf cs t.id, c ∈ t.descendants := by
  intro t ht c hc
  have h' := scan_eq_nil h t ht
  simp only [childNotListedOf, List.map_eq_nil_iff, List.filter_eq_nil_iff] at h'
  simpa using h' c hc

/-- **A3, meaning.** With neither A3 fault, a class's `descendants` are exactly its direct children. -/
theorem descendants_eq_children {cs ts : List TypeRec}
    (h₁ : descendantNotChild cs ts = []) (h₂ : childNotListed cs ts = []) :
    ∀ t ∈ ts, ∀ x, x ∈ t.descendants ↔ x ∈ childrenOf cs t.id :=
  fun t ht x => ⟨descendantNotChild_nil h₁ t ht x, childNotListed_nil h₂ t ht x⟩

/-! ## A4: every type reference resolves -/

/-- A name resolves if it is a defined class, datatype or enum, or a primitive of
spec/engine.json; `Enum.X` only to an enum. -/
def typeOk (cls dt en prim : Nat) (t : TypeTok) : Bool :=
  if t.enumQual then Bitmap.mem en t.name
  else Bitmap.mem cls t.name || Bitmap.mem dt t.name || Bitmap.mem en t.name || Bitmap.mem prim t.name

def typeUnresolvedOf (cls dt en prim : Nat) (t : TypeRec) : List TypeFault :=
  t.members.flatMap fun m => (m.types.filter fun x => !typeOk cls dt en prim x).map fun x => ⟨m.key, x⟩
def typeUnresolved (cls dt en prim : Nat) := scan (typeUnresolvedOf cls dt en prim)
theorem typeUnresolved_append (c d e p as bs) :
    typeUnresolved c d e p (as ++ bs) = typeUnresolved c d e p as ++ typeUnresolved c d e p bs :=
  scan_append ..

/-! ## A5: the `Deprecated` tag iff a deprecation message -/

/-- Keys of the type and its members satisfying `bad tags depLen`. -/
def entitiesWhere (bad : List Nat → Nat → Bool) (t : TypeRec) : List Nat :=
  (if bad t.tags t.depLen then [t.key] else []) ++
    t.members.flatMap fun m => if bad m.tags m.depLen then [m.key] else []

def deprecatedNoMessageOf (dep : Nat) := entitiesWhere fun tags len => tags.contains dep && len == 0
def deprecatedNoMessage (dep : Nat) := scan (deprecatedNoMessageOf dep)
theorem deprecatedNoMessage_append (d as bs) :
    deprecatedNoMessage d (as ++ bs) = deprecatedNoMessage d as ++ deprecatedNoMessage d bs :=
  scan_append ..

def messageNotDeprecatedOf (dep : Nat) := entitiesWhere fun tags len => !tags.contains dep && len != 0
def messageNotDeprecated (dep : Nat) := scan (messageNotDeprecatedOf dep)
theorem messageNotDeprecated_append (d as bs) :
    messageNotDeprecated d (as ++ bs) = messageNotDeprecated d as ++ messageNotDeprecated d bs :=
  scan_append ..

/-! ## A6: member names carry their owner prefix -/

/-- The separator a member's declared name must use after the owner's name, or `none` if the
name must be unprefixed (enum items, globals, datatype math operations). -/
def expectedSep : Nat → Nat → Option Nat
  | 0, 1 => some 2 | 0, _ => some 1          -- classes: `Class:Method`, otherwise `Class.Name`
  | 1, 1 => some 2 | 1, 7 => none | 1, _ => some 1
  | 4, _ => some 1                           -- libraries: `math.floor`
  | _, _ => none

def prefixOk (t : TypeRec) (m : MemberRec) : Bool :=
  match expectedSep t.kind m.mkind with
  | none => m.qual.isNone && m.sep == 0
  | some s => m.qual == some t.id && m.sep == s

def memberPrefixOf (t : TypeRec) : List Nat :=
  (t.members.filter fun m => !prefixOk t m).map (·.key)
def memberPrefix := scan memberPrefixOf
theorem memberPrefix_append (as bs) : memberPrefix (as ++ bs) = memberPrefix as ++ memberPrefix bs :=
  scan_append ..

/-! ## A7: member names are unique per type; overrides are listed -/

/-- Two entries clash if they share a name, unless both are overloads of one callable kind. -/
def clash (a b : MemberRec) : Bool := a.short == b.short && (a.mkind != b.mkind || !callable a.mkind)

def duplicateMemberOf (t : TypeRec) : List Nat :=
  laterDups clash (·.key) [] (t.members.filter (·.mkind != 8))
def duplicateMember := scan duplicateMemberOf
theorem duplicateMember_append (as bs) :
    duplicateMember (as ++ bs) = duplicateMember as ++ duplicateMember bs := scan_append ..

/-- Class members whose name is also defined on an ancestor: (member, nearest ancestor's). -/
def memberOverrideOf (defined : Nat) (t : TypeRec) : List Ref :=
  t.members.flatMap fun m => match Bitmap.findFirst defined m.overrides with
    | some k => [⟨m.key, k⟩]
    | none => []
def memberOverride (defined : Nat) := scan (memberOverrideOf defined)
theorem memberOverride_append (d as bs) :
    memberOverride d (as ++ bs) = memberOverride d as ++ memberOverride d bs := scan_append ..

/-! ## A8: enum items have unique names and values -/

def items (t : TypeRec) : List MemberRec := t.members.filter (·.mkind == 8)

def duplicateItemNameOf (t : TypeRec) : List Nat :=
  laterDups (fun a b => a.short == b.short) (·.key) [] (items t)
def duplicateItemName := scan duplicateItemNameOf
theorem duplicateItemName_append (as bs) :
    duplicateItemName (as ++ bs) = duplicateItemName as ++ duplicateItemName bs := scan_append ..

/-- (item, value) for items whose value an earlier item of the same enum already has. -/
def dupValues : List (Option Nat) → List MemberRec → List Ref
  | _, [] => []
  | seen, m :: ms => (if seen.contains m.value then [⟨m.key, m.value.getD 0⟩] else []) ++
      dupValues (m.value :: seen) ms

def duplicateItemValueOf (t : TypeRec) : List Ref := dupValues [] (items t)
def duplicateItemValue := scan duplicateItemValueOf
theorem duplicateItemValue_append (as bs) :
    duplicateItemValue (as ++ bs) = duplicateItemValue as ++ duplicateItemValue bs := scan_append ..

/-! ## A9: summaries are non-empty -/

def emptySummaryOf (t : TypeRec) : List Nat :=
  (if t.summaryLen == 0 then [t.key] else []) ++
    t.members.flatMap fun m => if m.summaryLen == 0 then [m.key] else []
def emptySummary := scan emptySummaryOf
theorem emptySummary_append (as bs) : emptySummary (as ++ bs) = emptySummary as ++ emptySummary bs :=
  scan_append ..

/-! ## A10: file name = declared name -/

def fileNameMismatchOf (t : TypeRec) : List Ref := if t.file == t.id then [] else [⟨t.id, t.file⟩]
def fileNameMismatch := scan fileNameMismatchOf
theorem fileNameMismatch_append (as bs) :
    fileNameMismatch (as ++ bs) = fileNameMismatch as ++ fileNameMismatch bs := scan_append ..

/-! ## A11 (V7): values of closed schema enums are allowed -/

def badValues (allowed : List Nat) (src : Nat) (vs : List SchemaVal) : List ValueFault :=
  (vs.filter fun v => !Bitmap.mem (allowed.getD v.node 0) v.value).map fun v => ⟨src, v⟩

def schemaValueInvalidOf (allowed : List Nat) (t : TypeRec) : List ValueFault :=
  badValues allowed t.key t.values ++ t.members.flatMap fun m => badValues allowed m.key m.values
def schemaValueInvalid (allowed : List Nat) := scan (schemaValueInvalidOf allowed)
theorem schemaValueInvalid_append (a as bs) :
    schemaValueInvalid a (as ++ bs) = schemaValueInvalid a as ++ schemaValueInvalid a bs :=
  scan_append ..

/-! ## A12, A13: inline references resolve; replacements are not deprecated -/

def unresolvedWhere (inField : Nat → Bool) (defined : Nat) (t : TypeRec) : List Ref :=
  ((refsOf t).filter fun (_, r) => inField r.field && (Bitmap.findFirst defined r.cands).isNone).map
    fun (s, r) => ⟨s, literal r⟩

/-- A13: references in summaries and descriptions that resolve to nothing. -/
def refUnresolvedOf (defined : Nat) := unresolvedWhere (· != 2) defined
def refUnresolved (defined : Nat) := scan (refUnresolvedOf defined)
theorem refUnresolved_append (d as bs) :
    refUnresolved d (as ++ bs) = refUnresolved d as ++ refUnresolved d bs := scan_append ..

/-- A12: references in deprecation messages that resolve to nothing. -/
def deprecationRefUnresolvedOf (defined : Nat) := unresolvedWhere (· == 2) defined
def deprecationRefUnresolved (defined : Nat) := scan (deprecationRefUnresolvedOf defined)
theorem deprecationRefUnresolved_append (d as bs) :
    deprecationRefUnresolved d (as ++ bs) = deprecationRefUnresolved d as ++ deprecationRefUnresolved d bs :=
  scan_append ..

/-- A12: references in deprecation messages that resolve to a deprecated entity other than the
one being deprecated and its own type (a message may name what it deprecates). -/
def deprecationRefDeprecatedOf (defined dep : Nat) (t : TypeRec) : List Ref :=
  (refsOf t).filterMap fun (s, r) =>
    if r.field == 2 then
      match Bitmap.findFirst defined r.cands with
      | some k => if Bitmap.mem dep k && k != s && k != t.key then some ⟨s, k⟩ else none
      | none => none
    else none
def deprecationRefDeprecated (defined dep : Nat) := scan (deprecationRefDeprecatedOf defined dep)
theorem deprecationRefDeprecated_append (d e as bs) :
    deprecationRefDeprecated d e (as ++ bs) = deprecationRefDeprecated d e as ++ deprecationRefDeprecated d e bs :=
  scan_append ..

/-! ## A14: conjectures (reported as holds or counterexamples, never asserted) -/

/-- Conjecture "every `Service` is `NotCreatable`": its counterexamples. -/
def serviceCreatableOf (svc nc : Nat) (t : TypeRec) : List Nat :=
  if t.tags.contains svc && !t.tags.contains nc then [t.id] else []
def serviceCreatable (svc nc : Nat) := scan (serviceCreatableOf svc nc)
theorem serviceCreatable_append (s n as bs) :
    serviceCreatable s n (as ++ bs) = serviceCreatable s n as ++ serviceCreatable s n bs :=
  scan_append ..

/-- Conjecture "no class inherits from a `Service`": (service, subclass). -/
def serviceSubclassedOf (svc : Nat) (cs : List TypeRec) (t : TypeRec) : List Ref :=
  if t.tags.contains svc then (childrenOf cs t.id).map fun c => ⟨t.id, c⟩ else []
def serviceSubclassed (svc : Nat) (cs : List TypeRec) := scan (serviceSubclassedOf svc cs)
theorem serviceSubclassed_append (s cs as bs) :
    serviceSubclassed s cs (as ++ bs) = serviceSubclassed s cs as ++ serviceSubclassed s cs bs :=
  scan_append ..

/-- Conjecture "every member of a deprecated type is deprecated": (type, live member). -/
def deprecatedTypeLiveMemberOf (dep : Nat) (t : TypeRec) : List Ref :=
  if t.tags.contains dep then
    (t.members.filter fun m => !m.tags.contains dep).map fun m => ⟨t.key, m.key⟩
  else []
def deprecatedTypeLiveMember (dep : Nat) := scan (deprecatedTypeLiveMemberOf dep)
theorem deprecatedTypeLiveMember_append (d as bs) :
    deprecatedTypeLiveMember d (as ++ bs) = deprecatedTypeLiveMember d as ++ deprecatedTypeLiveMember d bs :=
  scan_append ..

end CreatorDocs.Checks
