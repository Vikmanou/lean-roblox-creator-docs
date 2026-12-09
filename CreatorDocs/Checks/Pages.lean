import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Scan
import CreatorDocs.Pages.Records

/-!
# Page and code checks (MILESTONE.md M5: P1–P7)

Each check is `scan` of a per-source function over the `PageRec`s of one shard (D10). The
parameters before the data are bitmaps of `Gen.Api.Bitmaps`, tied to the engine records by the
theorems of `Results.Api.Bitmaps`. A reference or use *resolves* to its first candidate key
that is defined (the literal key, then the same member on each ancestor class).

Result elements are `Loc ⟨page, line, key⟩`: for unresolved references the key as written, for
deprecated ones the key it resolves to.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Pages

/-- The first defined candidate: the entity a reference or use resolves to. -/
def resolveKeys (defined : Nat) (cs : List Nat) : Option Nat := cs.find? (Bitmap.mem defined ·)

/-- A use of kind `k` whose candidate keys satisfy `bad`, reported with its literal key. -/
def usesWhere (k : Nat) (bad : List Nat → Bool) (p : PageRec) : List Loc :=
  p.blocks.flatMap fun b =>
    (b.uses.filter fun u => u.kind == k && bad u.cands).map fun u => ⟨p.page, u.line, u.cands.headD 0⟩

/-! ## P1, P2: inline API references in pages -/

/-- P1: references that resolve to nothing. -/
def pageRefUnresolvedOf (defined : Nat) (p : PageRec) : List Loc :=
  (p.refs.filter fun r => (resolveKeys defined r.cands).isNone).map fun r => ⟨p.page, r.line, r.cands.headD 0⟩
def pageRefUnresolved (defined : Nat) := scan (pageRefUnresolvedOf defined)
theorem pageRefUnresolved_append (d as bs) :
    pageRefUnresolved d (as ++ bs) = pageRefUnresolved d as ++ pageRefUnresolved d bs := scan_append ..

/-- P2: references that resolve to a deprecated entity, outside paragraphs that mention
deprecation. -/
def pageRefDeprecatedOf (defined dep : Nat) (p : PageRec) : List Loc :=
  p.refs.filterMap fun r =>
    if r.ctx then none
    else match resolveKeys defined r.cands with
      | some k => if Bitmap.mem dep k then some ⟨p.page, r.line, k⟩ else none
      | none => none
def pageRefDeprecated (defined dep : Nat) := scan (pageRefDeprecatedOf defined dep)
theorem pageRefDeprecated_append (d e as bs) :
    pageRefDeprecated d e (as ++ bs) = pageRefDeprecated d e as ++ pageRefDeprecated d e bs :=
  scan_append ..

/-! ## P3–P7: Luau code blocks -/

/-- P3: `GetService("X")` where `X` is not a class tagged `Service`. -/
def getServiceNotServiceOf (svc : Nat) := usesWhere 0 fun cs => !Bitmap.mem svc (cs.headD 0)
def getServiceNotService (svc : Nat) := scan (getServiceNotServiceOf svc)
theorem getServiceNotService_append (s as bs) :
    getServiceNotService s (as ++ bs) = getServiceNotService s as ++ getServiceNotService s bs :=
  scan_append ..

/-- P4: `Instance.new("X")` where `X` is not a defined class, or is tagged `NotCreatable`. -/
def instanceNewNotCreatableOf (defined nc : Nat) :=
  usesWhere 1 fun cs => !Bitmap.mem defined (cs.headD 0) || Bitmap.mem nc (cs.headD 0)
def instanceNewNotCreatable (defined nc : Nat) := scan (instanceNewNotCreatableOf defined nc)
theorem instanceNewNotCreatable_append (d n as bs) :
    instanceNewNotCreatable d n (as ++ bs) = instanceNewNotCreatable d n as ++ instanceNewNotCreatable d n bs :=
  scan_append ..

/-- P5: `Enum.A` / `Enum.A.B` that resolves to nothing. -/
def enumUnresolvedOf (defined : Nat) := usesWhere 2 fun cs => (resolveKeys defined cs).isNone
def enumUnresolved (defined : Nat) := scan (enumUnresolvedOf defined)
theorem enumUnresolved_append (d as bs) :
    enumUnresolved d (as ++ bs) = enumUnresolved d as ++ enumUnresolved d bs := scan_append ..

/-- P6: a member of a receiver of known type that resolves to nothing. -/
def codeMemberUnresolvedOf (defined : Nat) := usesWhere 3 fun cs => (resolveKeys defined cs).isNone
def codeMemberUnresolved (defined : Nat) := scan (codeMemberUnresolvedOf defined)
theorem codeMemberUnresolved_append (d as bs) :
    codeMemberUnresolved d (as ++ bs) = codeMemberUnresolved d as ++ codeMemberUnresolved d bs :=
  scan_append ..

/-- P7: a use of any kind that resolves to a deprecated entity, other than the entity whose
reference text holds the block (its own example). -/
def codeDeprecatedOf (defined dep : Nat) (p : PageRec) : List Loc :=
  p.blocks.flatMap fun b => b.uses.filterMap fun u =>
    match resolveKeys defined u.cands with
    | some k => if Bitmap.mem dep k && !b.owner.contains k then some ⟨p.page, u.line, k⟩ else none
    | none => none
def codeDeprecated (defined dep : Nat) := scan (codeDeprecatedOf defined dep)
theorem codeDeprecated_append (d e as bs) :
    codeDeprecated d e (as ++ bs) = codeDeprecated d e as ++ codeDeprecated d e bs := scan_append ..

/-! ## Meaning -/

/-- An unresolved reference or use has no defined candidate. -/
theorem resolveKeys_none {defined : Nat} {cs : List Nat} (h : resolveKeys defined cs = none) :
    ∀ k ∈ cs, Bitmap.mem defined k = false := by
  intro k hk
  simp only [resolveKeys, List.find?_eq_none] at h
  simpa using h k hk

/-- A resolved key is a defined candidate. -/
theorem resolveKeys_some {defined : Nat} {cs : List Nat} {k : Nat} (h : resolveKeys defined cs = some k) :
    k ∈ cs ∧ Bitmap.mem defined k = true := by
  simp only [resolveKeys] at h
  exact ⟨List.mem_of_find?_eq_some h, by simpa using List.find?_some h⟩

/-- **P1, meaning.** Every reported location is a reference of that page and line none of
whose candidates is defined. -/
theorem mem_pageRefUnresolved {defined : Nat} {ps : List PageRec} {l : Loc}
    (h : l ∈ pageRefUnresolved defined ps) :
    ∃ p ∈ ps, ∃ r ∈ p.refs, l = ⟨p.page, r.line, r.cands.headD 0⟩ ∧ ∀ k ∈ r.cands, Bitmap.mem defined k = false := by
  obtain ⟨p, hp, hl⟩ := mem_scan.1 h
  simp only [pageRefUnresolvedOf, List.mem_map, List.mem_filter, Option.isNone_iff_eq_none] at hl
  obtain ⟨r, ⟨hr, hn⟩, rfl⟩ := hl
  exact ⟨p, hp, r, hr, rfl, resolveKeys_none hn⟩

/-- An empty P1 result means every inline reference of every page resolves. -/
theorem pageRefUnresolved_nil {defined : Nat} {ps : List PageRec} (h : pageRefUnresolved defined ps = []) :
    ∀ p ∈ ps, ∀ r ∈ p.refs, (resolveKeys defined r.cands).isSome := by
  intro p hp r hr
  have hp' := scan_eq_nil h p hp
  cases hc : resolveKeys defined r.cands with
  | some _ => rfl
  | none =>
    have : (⟨p.page, r.line, r.cands.headD 0⟩ : Loc) ∈ pageRefUnresolvedOf defined p := by
      simp only [pageRefUnresolvedOf, List.mem_map, List.mem_filter]
      exact ⟨r, ⟨hr, by simp [hc]⟩, rfl⟩
    simp [hp'] at this

end CreatorDocs.Checks
