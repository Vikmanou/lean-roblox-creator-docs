import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Scan
import CreatorDocs.Site.Records

/-!
# Site structure checks (MILESTONE.md M6: S1–S9)

Each check is `scan` of a per-record function over the `SiteRec`s of one shard, or over the
`NavRec`s of one navigation file (D10). A link *resolves* to its first candidate that is a
defined target (`Gen.Site.Bitmaps.definedTarget`: the files under `content/` and the generated
routes). The bitmap parameters are tied to the records by the theorems of `Results.Site.Bitmaps`.
Checks that look at another file (S4 import ranks, S7 `prev`/`next`) take the lookup
environment `Gen.Site.Env.env` (`SeqRec`s, tied to the records by `Results.Site.env_eq`) and
find the file by `target` id.
-/
namespace CreatorDocs.Checks
open CreatorDocs.Site

/-- The target a link resolves to: its first candidate that is defined. -/
def resolveLink (defined : Nat) (l : Link) : Option Nat := l.cands.find? (Bitmap.mem defined ·)

/-- The links of `ls` that resolve to nothing, reported with their first candidate. -/
def unresolvedIn (defined file : Nat) (ls : List Link) : List At :=
  (ls.filter fun l => (resolveLink defined l).isNone).map fun l => ⟨file, l.line, l.cands.headD 0⟩

/-- The record of a file. -/
def lookupFile (env : List SeqRec) (t : Nat) : Option SeqRec := env.find? (·.file == t)

/-! ## S1, S2: links and anchors -/

/-- S1: links that resolve to no file and no route. -/
def linkUnresolvedOf (defined : Nat) (r : SiteRec) : List At := unresolvedIn defined r.file r.links
def linkUnresolved (defined : Nat) := scan (linkUnresolvedOf defined)
theorem linkUnresolved_append (d as bs) :
    linkUnresolved d (as ++ bs) = linkUnresolved d as ++ linkUnresolved d bs := scan_append ..

/-- The target a link with a fragment resolves to, with the anchor it then names. -/
def anchorOf (defined : Nat) (l : Link) : Option (Nat × Nat) :=
  (l.cands.zip l.anchors).find? (Bitmap.mem defined ·.1)

/-- S2: links with a fragment that resolve to a source file (a page or an engine reference page,
whose anchors are known) that does not define the anchor. -/
def anchorUnresolvedOf (defined source anchors : Nat) (r : SiteRec) : List At :=
  r.links.filterMap fun l => match anchorOf defined l with
    | some (t, a) => if Bitmap.mem source t && !Bitmap.mem anchors a then some ⟨r.file, l.line, a⟩ else none
    | none => none
def anchorUnresolved (defined source anchors : Nat) := scan (anchorUnresolvedOf defined source anchors)
theorem anchorUnresolved_append (d s a as bs) :
    anchorUnresolved d s a (as ++ bs) = anchorUnresolved d s a as ++ anchorUnresolved d s a bs :=
  scan_append ..

/-! ## S3: assets -/

/-- S3: images and media files that do not exist. -/
def assetMissingOf (defined : Nat) (r : SiteRec) : List At := unresolvedIn defined r.file r.assets
def assetMissing (defined : Nat) := scan (assetMissingOf defined)
theorem assetMissing_append (d as bs) :
    assetMissing d (as ++ bs) = assetMissing d as ++ assetMissing d bs := scan_append ..

/-! ## S4: imports -/

/-- S4: imports of files that do not exist. -/
def importMissingOf (defined : Nat) (r : SiteRec) : List At := unresolvedIn defined r.file r.imports
def importMissing (defined : Nat) := scan (importMissingOf defined)
theorem importMissing_append (d as bs) :
    importMissing d (as ++ bs) = importMissing d as ++ importMissing d bs := scan_append ..

/-- S4: imports whose rank witness does not decrease (an edge of an import cycle is always one). -/
def importCycleIn (defined : Nat) (env : List SeqRec) (r : SeqRec) : List At :=
  r.imports.filterMap fun l => match resolveLink defined l with
    | some t => match lookupFile env t with
      | some g => if r.rank ≤ g.rank then some ⟨r.file, l.line, t⟩ else none
      | none => none
    | none => none
def importCycleOf (defined : Nat) (env : List SeqRec) (r : SiteRec) : List At := importCycleIn defined env r.seq
def importCycle (defined : Nat) (env : List SeqRec) := scan (importCycleOf defined env)
theorem importCycle_append (d e as bs) :
    importCycle d e (as ++ bs) = importCycle d e as ++ importCycle d e bs := scan_append ..

/-! ## S5, S6: navigation -/

/-- S5: entry routes (`path:`) that resolve to no file and no route. -/
def navPathMissingOf (defined : Nat) (n : NavRec) : List At := unresolvedIn defined n.file n.paths
def navPathMissing (defined : Nat) := scan (navPathMissingOf defined)
theorem navPathMissing_append (d as bs) :
    navPathMissing d (as ++ bs) = navPathMissing d as ++ navPathMissing d bs := scan_append ..

/-- S5: entry `source:` files that do not exist. -/
def navSourceMissingOf (defined : Nat) (n : NavRec) : List At := unresolvedIn defined n.file n.sources
def navSourceMissing (defined : Nat) := scan (navSourceMissingOf defined)
theorem navSourceMissing_append (d as bs) :
    navSourceMissing d (as ++ bs) = navSourceMissing d as ++ navSourceMissing d bs := scan_append ..

/-- S5: `navigation:`/`include:` references to navigation files that do not exist. -/
def navFileMissingOf (defined : Nat) (n : NavRec) : List At := unresolvedIn defined n.file n.refs
def navFileMissing (defined : Nat) := scan (navFileMissingOf defined)
theorem navFileMissing_append (d as bs) :
    navFileMissing d (as ++ bs) = navFileMissing d as ++ navFileMissing d bs := scan_append ..

/-- The targets that navigation entries resolve to (`path:` and `source:`). -/
def navTargets (defined : Nat) (navs : List NavRec) : List Nat :=
  navs.flatMap fun n => (n.paths ++ n.sources).filterMap (resolveLink defined)

/-- S6 (conjecture, D22): pages and engine reference pages that no navigation entry reaches. -/
def orphanPageOf (navTarget : Nat) (r : SiteRec) : List Nat :=
  if (r.kind == 0 || r.kind == 2) && !Bitmap.mem navTarget r.file then [r.file] else []
def orphanPage (navTarget : Nat) := scan (orphanPageOf navTarget)
theorem orphanPage_append (n as bs) : orphanPage n (as ++ bs) = orphanPage n as ++ orphanPage n bs :=
  scan_append ..

/-! ## S7: `prev` and `next` -/

/-- S7: `prev`/`next` routes that resolve to nothing. -/
def prevNextMissingOf (defined : Nat) (r : SiteRec) : List At := unresolvedIn defined r.file (r.prev ++ r.next)
def prevNextMissing (defined : Nat) := scan (prevNextMissingOf defined)
theorem prevNextMissing_append (d as bs) :
    prevNextMissing d (as ++ bs) = prevNextMissing d as ++ prevNextMissing d bs := scan_append ..

/-- Where the `prev` (or `next`) of the file `t` resolves to. -/
def backOf (defined : Nat) (env : List SeqRec) (sel : SeqRec → List Link) (t : Nat) : Option Nat :=
  match lookupFile env t with
  | some b => match sel b with
    | l :: _ => resolveLink defined l
    | [] => none
  | none => none

/-- The links of `ls` that resolve to a file `t` whose `sel` link does not lead back to `file`. -/
def notBackIn (defined : Nat) (env : List SeqRec) (sel : SeqRec → List Link) (file : Nat)
    (ls : List Link) : List At :=
  ls.filterMap fun l => match resolveLink defined l with
    | some t => if backOf defined env sel t == some file then none else some ⟨file, l.line, t⟩
    | none => none

/-- S7 (conjecture, D22): `A.next = B` without `B.prev = A`, and `A.prev = B` without `B.next = A`. -/
def prevNextNotMutualOf (defined : Nat) (env : List SeqRec) (r : SiteRec) : List At :=
  notBackIn defined env SeqRec.prev r.file r.next ++ notBackIn defined env SeqRec.next r.file r.prev
def prevNextNotMutual (defined : Nat) (env : List SeqRec) := scan (prevNextNotMutualOf defined env)
theorem prevNextNotMutual_append (d e as bs) :
    prevNextNotMutual d e (as ++ bs) = prevNextNotMutual d e as ++ prevNextNotMutual d e bs :=
  scan_append ..

/-- S7: reading-order edges (`A → A.next`, `A.prev → A`) whose `seqRank` witness does not grow
(an edge of a cycle is always one). The generator ranks strongly connected components, so the
pages of a cycle share a rank and the list is exactly the edges that lie on a cycle (M10). -/
def sequenceCycleIn (defined : Nat) (env : List SeqRec) (r : SeqRec) : List At :=
  (r.next.filterMap fun l => match resolveLink defined l with
    | some t => match lookupFile env t with
      | some b => if b.seqRank ≤ r.seqRank then some ⟨r.file, l.line, t⟩ else none
      | none => none
    | none => none) ++
  (r.prev.filterMap fun l => match resolveLink defined l with
    | some t => match lookupFile env t with
      | some b => if r.seqRank ≤ b.seqRank then some ⟨r.file, l.line, t⟩ else none
      | none => none
    | none => none)
def sequenceCycleOf (defined : Nat) (env : List SeqRec) (r : SiteRec) : List At := sequenceCycleIn defined env r.seq
def sequenceCycle (defined : Nat) (env : List SeqRec) := scan (sequenceCycleOf defined env)
theorem sequenceCycle_append (d e as bs) :
    sequenceCycle d e (as ++ bs) = sequenceCycle d e as ++ sequenceCycle d e bs := scan_append ..

/-! ## S8: front matter -/

/-- The page has the key with a non-empty string value. -/
def hasText (key str : Nat) (r : SiteRec) : Bool :=
  r.fm.any fun e => e.key == key && e.type == str && 0 < e.len

/-- S8: pages without a non-empty `title`. -/
def titleMissingOf (titleKey str : Nat) (r : SiteRec) : List Nat :=
  if r.kind == 0 && !hasText titleKey str r then [r.file] else []
def titleMissing (titleKey str : Nat) := scan (titleMissingOf titleKey str)
theorem titleMissing_append (k s as bs) :
    titleMissing k s (as ++ bs) = titleMissing k s as ++ titleMissing k s bs := scan_append ..

/-- S8: pages without a non-empty `description`. -/
def descriptionMissingOf (descriptionKey str : Nat) (r : SiteRec) : List Nat :=
  if r.kind == 0 && !hasText descriptionKey str r then [r.file] else []
def descriptionMissing (descriptionKey str : Nat) := scan (descriptionMissingOf descriptionKey str)
theorem descriptionMissing_append (k s as bs) :
    descriptionMissing k s (as ++ bs) = descriptionMissing k s as ++ descriptionMissing k s bs :=
  scan_append ..

/-- S8: front-matter keys outside the schema of spec/site.json. -/
def fmKeyUnknownOf (known : Nat) (r : SiteRec) : List At :=
  (r.fm.filter fun e => !Bitmap.mem known e.key).map fun e => ⟨r.file, e.line, e.key⟩
def fmKeyUnknown (known : Nat) := scan (fmKeyUnknownOf known)
theorem fmKeyUnknown_append (k as bs) :
    fmKeyUnknown k (as ++ bs) = fmKeyUnknown k as ++ fmKeyUnknown k bs := scan_append ..

/-- S8: values of a known key whose type the schema does not allow (`allowed`: per `fmKey` id,
the bitmap of allowed type codes). -/
def fmTypeInvalidOf (known : Nat) (allowed : List Nat) (r : SiteRec) : List At :=
  (r.fm.filter fun e => Bitmap.mem known e.key && !Bitmap.mem (allowed.getD e.key 0) e.type).map
    fun e => ⟨r.file, e.line, e.key⟩
def fmTypeInvalid (known : Nat) (allowed : List Nat) := scan (fmTypeInvalidOf known allowed)
theorem fmTypeInvalid_append (k a as bs) :
    fmTypeInvalid k a (as ++ bs) = fmTypeInvalid k a as ++ fmTypeInvalid k a bs := scan_append ..

/-! ## S9: titles within a navigation section -/

/-- The entries whose title is in `seen` or on an earlier entry. -/
def repeated (seen : List Nat) : List NavTitle → List NavTitle
  | [] => []
  | e :: es => if seen.contains e.title then e :: repeated seen es else repeated (e.title :: seen) es

/-- S9 (conjecture, D22): an entry whose title repeats an earlier sibling's. -/
def navTitleDuplicateOf (n : NavRec) : List At :=
  n.sections.flatMap fun s => (repeated [] s).map fun e => ⟨n.file, e.line, e.title⟩
def navTitleDuplicate := scan navTitleDuplicateOf
theorem navTitleDuplicate_append (as bs) :
    navTitleDuplicate (as ++ bs) = navTitleDuplicate as ++ navTitleDuplicate bs := scan_append ..

/-! ## Meaning -/

/-- A resolved target is a defined candidate. -/
theorem resolveLink_some {defined : Nat} {l : Link} {t : Nat} (h : resolveLink defined l = some t) :
    t ∈ l.cands ∧ Bitmap.mem defined t = true := by
  simp only [resolveLink] at h
  exact ⟨List.mem_of_find?_eq_some h, by simpa using List.find?_some h⟩

/-- An unresolved link has no defined candidate. -/
theorem resolveLink_none {defined : Nat} {l : Link} (h : resolveLink defined l = none) :
    ∀ t ∈ l.cands, Bitmap.mem defined t = false := by
  intro t ht
  simp only [resolveLink, List.find?_eq_none] at h
  simpa using h t ht

/-- **S1, meaning.** Every reported location is a link of that file and line none of whose
candidates is defined. -/
theorem mem_linkUnresolved {defined : Nat} {rs : List SiteRec} {x : At}
    (h : x ∈ linkUnresolved defined rs) :
    ∃ r ∈ rs, ∃ l ∈ r.links, x = ⟨r.file, l.line, l.cands.headD 0⟩ ∧
      ∀ t ∈ l.cands, Bitmap.mem defined t = false := by
  obtain ⟨r, hr, hx⟩ := mem_scan.1 h
  simp only [linkUnresolvedOf, unresolvedIn, List.mem_map, List.mem_filter, Option.isNone_iff_eq_none] at hx
  obtain ⟨l, ⟨hl, hn⟩, rfl⟩ := hx
  exact ⟨r, hr, l, hl, rfl, resolveLink_none hn⟩

/-- An empty S1 result means every link of every file resolves. -/
theorem linkUnresolved_nil {defined : Nat} {rs : List SiteRec} (h : linkUnresolved defined rs = []) :
    ∀ r ∈ rs, ∀ l ∈ r.links, (resolveLink defined l).isSome := by
  intro r hr l hl
  have hr' := scan_eq_nil h r hr
  cases hc : resolveLink defined l with
  | some _ => rfl
  | none =>
    have : (⟨r.file, l.line, l.cands.headD 0⟩ : At) ∈ linkUnresolvedOf defined r := by
      simp only [linkUnresolvedOf, unresolvedIn, List.mem_map, List.mem_filter]
      exact ⟨l, ⟨hl, by simp [hc]⟩, rfl⟩
    simp [hr'] at this

/-- `r` imports `g`: an import of `r` resolves to the file of the entry `g`. -/
def Imports (defined : Nat) (env : List SeqRec) (r g : SeqRec) : Prop :=
  r ∈ env ∧ ∃ l ∈ r.imports, ∃ t, resolveLink defined l = some t ∧ lookupFile env t = some g

/-- A check over the records is empty on every entry of the environment they map to. -/
theorem nil_on_env {defined : Nat} {rs : List SiteRec} {f : Nat → List SeqRec → SeqRec → List At}
    (h : scan (fun r => f defined (rs.map SiteRec.seq) r.seq) rs = []) :
    ∀ a ∈ rs.map SiteRec.seq, f defined (rs.map SiteRec.seq) a = [] := by
  intro a ha
  obtain ⟨r, hr, rfl⟩ := List.mem_map.1 ha
  exact scan_eq_nil h r hr

theorem imports_rank {defined : Nat} {env : List SeqRec} (h : ∀ a ∈ env, importCycleIn defined env a = [])
    {r g : SeqRec} (hi : Imports defined env r g) : g.rank < r.rank := by
  obtain ⟨hr, l, hl, t, ht, hg⟩ := hi
  apply Decidable.byContradiction; intro hlt
  have : (⟨r.file, l.line, t⟩ : At) ∈ importCycleIn defined env r := by
    simp only [importCycleIn, List.mem_filterMap]
    exact ⟨l, hl, by simp [ht, hg, Nat.not_lt.1 hlt]⟩
  simp [h r hr] at this

/-- **S4, meaning.** With no rank violation, no file imports itself, directly or through other
files. -/
theorem imports_acyclic {defined : Nat} {rs : List SiteRec}
    (h : importCycle defined (rs.map SiteRec.seq) rs = []) :
    ∀ r, ¬ Relation.TransGen (Imports defined (rs.map SiteRec.seq)) r r := by
  have h' := nil_on_env (f := importCycleIn) h
  have key : ∀ {a b}, Relation.TransGen (Imports defined (rs.map SiteRec.seq)) a b → b.rank < a.rank := by
    intro a b hab
    induction hab with
    | single hi => exact imports_rank h' hi
    | tail _ hi ih => exact Nat.lt_trans (imports_rank h' hi) ih
  intro r hr
  exact Nat.lt_irrefl _ (key hr)

/-- `a` comes right before `b` in reading order: `a.next` is `b`, or `b.prev` is `a`. -/
def Before (defined : Nat) (env : List SeqRec) (a b : SeqRec) : Prop :=
  (a ∈ env ∧ ∃ l ∈ a.next, ∃ t, resolveLink defined l = some t ∧ lookupFile env t = some b) ∨
  (b ∈ env ∧ ∃ l ∈ b.prev, ∃ t, resolveLink defined l = some t ∧ lookupFile env t = some a)

theorem before_rank {defined : Nat} {env : List SeqRec} (h : ∀ a ∈ env, sequenceCycleIn defined env a = [])
    {a b : SeqRec} (hb : Before defined env a b) : a.seqRank < b.seqRank := by
  apply Decidable.byContradiction; intro hlt
  rcases hb with ⟨ha, l, hl, t, ht, hg⟩ | ⟨hb, l, hl, t, ht, hg⟩
  · have : (⟨a.file, l.line, t⟩ : At) ∈ sequenceCycleIn defined env a := by
      simp only [sequenceCycleIn, List.mem_append, List.mem_filterMap]
      exact Or.inl ⟨l, hl, by simp [ht, hg, Nat.not_lt.1 hlt]⟩
    simp [h a ha] at this
  · have : (⟨b.file, l.line, t⟩ : At) ∈ sequenceCycleIn defined env b := by
      simp only [sequenceCycleIn, List.mem_append, List.mem_filterMap]
      exact Or.inr ⟨l, hl, by simp [ht, hg, Nat.not_lt.1 hlt]⟩
    simp [h b hb] at this

/-- **S7, meaning.** With no rank violation, the reading order has no cycle. -/
theorem sequence_acyclic {defined : Nat} {rs : List SiteRec}
    (h : sequenceCycle defined (rs.map SiteRec.seq) rs = []) :
    ∀ r, ¬ Relation.TransGen (Before defined (rs.map SiteRec.seq)) r r := by
  have h' := nil_on_env (f := sequenceCycleIn) h
  have key : ∀ {a b}, Relation.TransGen (Before defined (rs.map SiteRec.seq)) a b → a.seqRank < b.seqRank := by
    intro a b hab
    induction hab with
    | single hb => exact before_rank h' hb
    | tail _ hb ih => exact Nat.lt_trans ih (before_rank h' hb)
  intro r hr
  exact Nat.lt_irrefl _ (key hr)

end CreatorDocs.Checks
