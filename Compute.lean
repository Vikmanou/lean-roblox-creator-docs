import Lean.Data.Json
import CreatorDocs.Checks.Api
import CreatorDocs.Checks.Pages
import CreatorDocs.Checks.Site

/-!
# `lake exe compute` (MILESTONE.md §3 step 2)

**Untrusted.** Runs the compiled checks of `CreatorDocs.Checks` on `build/facts/facts.json`
(the same facts the extractor emitted to `Gen/`) and writes `Results/**`:

* `Results/Api/Bitmaps.lean`: every bitmap derived from the records equals the bitmap of the
  ids it claims to encode;
* `Results/Api/Types/<Kind>/<Shard>.lean`: one theorem per (check, shard) whose right-hand
  side is the list computed here;
* `Results/Api/Corpus.lean`: one theorem per check over the whole corpus, assembled from the
  shard theorems, and the meaning corollaries that hold.
* `Results/Pages/<Shard>.lean` and `Results/Pages/Corpus.lean`: the same for the page and code
  checks P1–P7 over `Gen/Pages/**` (M5).
* `Results/Site/Bitmaps.lean`, `Results/Site/Files/<Shard>.lean`, `Results/Nav/<Shard>.lean` and
  `Results/Site/Corpus.lean`: the same for the site structure checks S1–S9 over `Gen/Site/**`
  and `Gen/Nav/**` (M6).

The kernel re-evaluates every check on the `Gen` data during `lake build`; a wrong list here is
a failed build, never a wrong result.

Usage: `lake exe compute [repoRoot=.]`
-/
open Lean CreatorDocs CreatorDocs.Api CreatorDocs.Pages CreatorDocs.Site

namespace Compute

def fail {α} (msg : String) : IO α := throw (IO.userError s!"compute: {msg}")

def ok {α} : Except String α → IO α
  | .ok a => pure a
  | .error e => fail e

def field (j : Json) (k : String) : IO Json := ok (j.getObjVal? k)
def arr (j : Json) : IO (List Json) := return (← ok j.getArr?).toList
def nat (j : Json) : IO Nat := ok j.getNat?
def str (j : Json) : IO String := ok j.getStr?
def bool (j : Json) : IO Bool := ok j.getBool?
def nats (j : Json) : IO (List Nat) := do (← arr j).mapM nat
def optNat (j : Json) : IO (Option Nat) := if j.isNull then pure none else some <$> nat j
def at! (j : Json) (i : Nat) : IO Json := do
  let some x := (← arr j)[i]? | fail s!"index {i} out of range"
  return x

/-! ## Facts → records -/

def schemaVal (j : Json) : IO SchemaVal := return ⟨← nat (← at! j 0), ← nat (← at! j 1)⟩
def refRec (j : Json) : IO RefRec := return ⟨← nat (← at! j 0), ← nats (← at! j 1)⟩
def typeTok (j : Json) : IO TypeTok := return ⟨← bool (← at! j 0), ← nat (← at! j 1)⟩

def memberRec (j : Json) : IO MemberRec := do
  let f := field j
  return {
    mkind := ← nat (← f "mkind"), key := ← nat (← f "key"), qual := ← optNat (← f "qual"),
    sep := ← nat (← f "sep"), short := ← nat (← f "short"), tags := ← nats (← f "tags"),
    depLen := ← nat (← f "depLen"), summaryLen := ← nat (← f "summaryLen"),
    types := ← (← arr (← f "types")).mapM typeTok, values := ← (← arr (← f "values")).mapM schemaVal,
    refs := ← (← arr (← f "refs")).mapM refRec, overrides := ← nats (← f "overrides"),
    value := ← optNat (← f "value") }

def typeRec (j : Json) : IO TypeRec := do
  let f := field j
  return {
    kind := ← nat (← f "kind"), id := ← nat (← f "id"), key := ← nat (← f "key"), file := ← nat (← f "file"),
    inherits := ← nats (← f "inherits"), descendants := ← nats (← f "descendants"), rank := ← nat (← f "rank"),
    tags := ← nats (← f "tags"), depLen := ← nat (← f "depLen"), summaryLen := ← nat (← f "summaryLen"),
    values := ← (← arr (← f "values")).mapM schemaVal, refs := ← (← arr (← f "refs")).mapM refRec,
    members := ← (← arr (← f "members")).mapM memberRec }

def pageRec (j : Json) : IO PageRec := do
  let f := field j
  return {
    page := ← nat (← f "page"),
    refs := ← (← arr (← f "refs")).mapM fun r => do
      return ⟨← nat (← at! r 0), ← bool (← at! r 1), ← nats (← at! r 2)⟩,
    blocks := ← (← arr (← f "blocks")).mapM fun b => do
      return ⟨← nats (← field b "owner"), ← (← arr (← field b "uses")).mapM fun u => do
        return ⟨← nat (← at! u 0), ← nat (← at! u 1), ← nats (← at! u 2)⟩⟩ }

def linkRec (j : Json) : IO Link := return ⟨← nat (← at! j 0), ← nats (← at! j 1), ← nats (← at! j 2)⟩
def links (j : Json) : IO (List Link) := do (← arr j).mapM linkRec

def siteRec (j : Json) : IO SiteRec := do
  let f := field j
  return {
    file := ← nat (← f "file"), kind := ← nat (← f "kind"), anchors := ← nats (← f "anchors"),
    links := ← links (← f "links"), assets := ← links (← f "assets"), imports := ← links (← f "imports"),
    rank := ← nat (← f "rank"),
    fm := ← (← arr (← f "fm")).mapM fun e => do
      return ⟨← nat (← at! e 0), ← nat (← at! e 1), ← nat (← at! e 2), ← nat (← at! e 3)⟩,
    prev := ← links (← f "prev"), next := ← links (← f "next"), seqRank := ← nat (← f "seqRank") }

def navRec (j : Json) : IO NavRec := do
  let f := field j
  return {
    file := ← nat (← f "file"), paths := ← links (← f "paths"), sources := ← links (← f "sources"),
    refs := ← links (← f "refs"),
    sections := ← (← arr (← f "sections")).mapM fun s => do
      (← arr s).mapM fun e => do return ⟨← nat (← at! e 0), ← nat (← at! e 1)⟩ }

structure SiteShard where
  name : String
  records : List SiteRec

structure NavShard where
  name : String
  records : List NavRec

structure PageShard where
  name : String
  records : List PageRec

structure Shard where
  kind : String
  name : String
  records : List TypeRec

/-! ## Lean literals -/

def natLit (n : Nat) : String := s!"nat_lit {n}"
def refLit (r : Ref) : String := s!"⟨{natLit r.src}, {natLit r.tgt}⟩"
def typeFaultLit (f : TypeFault) : String := s!"⟨{natLit f.src}, ⟨{f.tok.enumQual}, {natLit f.tok.name}⟩⟩"
def valueFaultLit (f : ValueFault) : String := s!"⟨{natLit f.src}, ⟨{natLit f.val.node}, {natLit f.val.value}⟩⟩"
def locLit (l : Loc) : String := s!"⟨{natLit l.page}, {natLit l.line}, {natLit l.key}⟩"
def atLit (a : At) : String := s!"⟨{natLit a.file}, {natLit a.line}, {natLit a.target}⟩"

/-- A list literal, one element per line. -/
def listLit (xs : List String) : String :=
  if xs.isEmpty then "[]" else "[\n" ++ ",\n".intercalate (xs.map ("    " ++ ·)) ++ "\n  ]"

def recDepth (n : Nat) : Nat := max 512 (64 + 8 * n)

/-! ## The checks -/

/-- Values of the `Gen` constants the checks take, computed from the facts. -/
structure Env where
  definedClass : Nat
  definedDatatype : Nat
  definedEnum : Nat
  primitiveType : Nat
  definedKey : Nat
  deprecatedKey : Nat
  serviceKey : Nat
  notCreatableKey : Nat
  allowed : List Nat
  rootClass : Nat
  tagDeprecated : Nat
  tagService : Nat
  tagNotCreatable : Nat
  classes : List TypeRec
  definedTarget : Nat := 0
  sourceFile : Nat := 0
  definedAnchor : Nat := 0
  navTarget : Nat := 0
  fmKnown : Nat := 0
  fmAllowed : List Nat := []
  titleKey : Nat := 0
  descriptionKey : Nat := 0
  typeString : Nat := 0
  siteEnv : List SeqRec := []

structure Check where
  /-- MILESTONE.md code. -/
  code : String
  /-- The `CreatorDocs.Checks` definition, also the theorem-name prefix. -/
  name : String
  /-- Lean source of the arguments before the data. -/
  args : String
  /-- Runs on class shards only. -/
  classOnly : Bool
  /-- The fault list of one shard, as element literals. -/
  run : Env → List TypeRec → List String

def B := "Gen.Api.Bitmaps."
def C := "Gen.Api.Consts."
def E := "Gen.Api.Types.classEnv"

def checks : List Check := [
  ⟨"A1", "inheritsMissing", B ++ "definedClass", true,
    fun e d => (Checks.inheritsMissing e.definedClass d).map refLit⟩,
  ⟨"A2", "multiParent", "", true, fun _ d => (Checks.multiParent d).map natLit⟩,
  ⟨"A2", "rankViolation", E, true, fun e d => (Checks.rankViolation e.classes d).map refLit⟩,
  ⟨"A2", "extraRoot", C ++ "rootClass", true, fun e d => (Checks.extraRoot e.rootClass d).map natLit⟩,
  ⟨"A3", "descendantNotChild", E, true, fun e d => (Checks.descendantNotChild e.classes d).map refLit⟩,
  ⟨"A3", "childNotListed", E, true, fun e d => (Checks.childNotListed e.classes d).map refLit⟩,
  ⟨"A4", "typeUnresolved",
    s!"{B}definedClass {B}definedDatatype {B}definedEnum {B}primitiveType", false,
    fun e d => (Checks.typeUnresolved e.definedClass e.definedDatatype e.definedEnum e.primitiveType d).map typeFaultLit⟩,
  ⟨"A5", "deprecatedNoMessage", C ++ "tagDeprecated", false,
    fun e d => (Checks.deprecatedNoMessage e.tagDeprecated d).map natLit⟩,
  ⟨"A5", "messageNotDeprecated", C ++ "tagDeprecated", false,
    fun e d => (Checks.messageNotDeprecated e.tagDeprecated d).map natLit⟩,
  ⟨"A6", "memberPrefix", "", false, fun _ d => (Checks.memberPrefix d).map natLit⟩,
  ⟨"A7", "duplicateMember", "", false, fun _ d => (Checks.duplicateMember d).map natLit⟩,
  ⟨"A7", "memberOverride", B ++ "definedKey", false,
    fun e d => (Checks.memberOverride e.definedKey d).map refLit⟩,
  ⟨"A8", "duplicateItemName", "", false, fun _ d => (Checks.duplicateItemName d).map natLit⟩,
  ⟨"A8", "duplicateItemValue", "", false, fun _ d => (Checks.duplicateItemValue d).map refLit⟩,
  ⟨"A9", "emptySummary", "", false, fun _ d => (Checks.emptySummary d).map natLit⟩,
  ⟨"A10", "fileNameMismatch", "", false, fun _ d => (Checks.fileNameMismatch d).map refLit⟩,
  ⟨"A11", "schemaValueInvalid", "Gen.Api.Schema.allowed", false,
    fun e d => (Checks.schemaValueInvalid e.allowed d).map valueFaultLit⟩,
  ⟨"A12", "deprecationRefUnresolved", B ++ "definedKey", false,
    fun e d => (Checks.deprecationRefUnresolved e.definedKey d).map refLit⟩,
  ⟨"A12", "deprecationRefDeprecated", s!"{B}definedKey {B}deprecatedKey", false,
    fun e d => (Checks.deprecationRefDeprecated e.definedKey e.deprecatedKey d).map refLit⟩,
  ⟨"A13", "refUnresolved", B ++ "definedKey", false,
    fun e d => (Checks.refUnresolved e.definedKey d).map refLit⟩,
  ⟨"A14", "serviceCreatable", s!"{C}tagService {C}tagNotCreatable", true,
    fun e d => (Checks.serviceCreatable e.tagService e.tagNotCreatable d).map natLit⟩,
  ⟨"A14", "serviceSubclassed", s!"{C}tagService {E}", true,
    fun e d => (Checks.serviceSubclassed e.tagService e.classes d).map refLit⟩,
  ⟨"A14", "deprecatedTypeLiveMember", C ++ "tagDeprecated", false,
    fun e d => (Checks.deprecatedTypeLiveMember e.tagDeprecated d).map refLit⟩
]

/-- A check over page shards (M5). -/
structure PageCheck where
  code : String
  name : String
  args : String
  run : Env → List PageRec → List String

def pageChecks : List PageCheck := [
  ⟨"P1", "pageRefUnresolved", B ++ "definedKey", fun e d => (Checks.pageRefUnresolved e.definedKey d).map locLit⟩,
  ⟨"P2", "pageRefDeprecated", s!"{B}definedKey {B}deprecatedKey",
    fun e d => (Checks.pageRefDeprecated e.definedKey e.deprecatedKey d).map locLit⟩,
  ⟨"P3", "getServiceNotService", B ++ "serviceKey",
    fun e d => (Checks.getServiceNotService e.serviceKey d).map locLit⟩,
  ⟨"P4", "instanceNewNotCreatable", s!"{B}definedKey {B}notCreatableKey",
    fun e d => (Checks.instanceNewNotCreatable e.definedKey e.notCreatableKey d).map locLit⟩,
  ⟨"P5", "enumUnresolved", B ++ "definedKey", fun e d => (Checks.enumUnresolved e.definedKey d).map locLit⟩,
  ⟨"P6", "codeMemberUnresolved", B ++ "definedKey",
    fun e d => (Checks.codeMemberUnresolved e.definedKey d).map locLit⟩,
  ⟨"P7", "codeDeprecated", s!"{B}definedKey {B}deprecatedKey",
    fun e d => (Checks.codeDeprecated e.definedKey e.deprecatedKey d).map locLit⟩
]

/-- A check over site shards or navigation files (M6). -/
structure SiteCheck (α : Type) where
  code : String
  name : String
  args : String
  run : Env → List α → List String

def SB := "Gen.Site.Bitmaps."
def SC := "Gen.Site.Consts."

def siteChecks : List (SiteCheck SiteRec) := [
  ⟨"S1", "linkUnresolved", SB ++ "definedTarget", fun e d => (Checks.linkUnresolved e.definedTarget d).map atLit⟩,
  ⟨"S2", "anchorUnresolved", s!"{SB}definedTarget {SB}sourceFile {SB}definedAnchor",
    fun e d => (Checks.anchorUnresolved e.definedTarget e.sourceFile e.definedAnchor d).map atLit⟩,
  ⟨"S3", "assetMissing", SB ++ "definedTarget", fun e d => (Checks.assetMissing e.definedTarget d).map atLit⟩,
  ⟨"S4", "importMissing", SB ++ "definedTarget", fun e d => (Checks.importMissing e.definedTarget d).map atLit⟩,
  ⟨"S4", "importCycle", s!"{SB}definedTarget Gen.Site.Env.env",
    fun e d => (Checks.importCycle e.definedTarget e.siteEnv d).map atLit⟩,
  ⟨"S6", "orphanPage", SB ++ "navTarget", fun e d => (Checks.orphanPage e.navTarget d).map natLit⟩,
  ⟨"S7", "prevNextMissing", SB ++ "definedTarget", fun e d => (Checks.prevNextMissing e.definedTarget d).map atLit⟩,
  ⟨"S7", "prevNextNotMutual", s!"{SB}definedTarget Gen.Site.Env.env",
    fun e d => (Checks.prevNextNotMutual e.definedTarget e.siteEnv d).map atLit⟩,
  ⟨"S7", "sequenceCycle", s!"{SB}definedTarget Gen.Site.Env.env",
    fun e d => (Checks.sequenceCycle e.definedTarget e.siteEnv d).map atLit⟩,
  ⟨"S8", "titleMissing", s!"{SC}titleKey {SC}typeString",
    fun e d => (Checks.titleMissing e.titleKey e.typeString d).map natLit⟩,
  ⟨"S8", "descriptionMissing", s!"{SC}descriptionKey {SC}typeString",
    fun e d => (Checks.descriptionMissing e.descriptionKey e.typeString d).map natLit⟩,
  ⟨"S8", "fmKeyUnknown", SB ++ "fmKnown", fun e d => (Checks.fmKeyUnknown e.fmKnown d).map atLit⟩,
  ⟨"S8", "fmTypeInvalid", s!"{SB}fmKnown Gen.Site.Schema.allowed",
    fun e d => (Checks.fmTypeInvalid e.fmKnown e.fmAllowed d).map atLit⟩
]

def navChecks : List (SiteCheck NavRec) := [
  ⟨"S5", "navPathMissing", SB ++ "definedTarget", fun e d => (Checks.navPathMissing e.definedTarget d).map atLit⟩,
  ⟨"S5", "navSourceMissing", SB ++ "definedTarget", fun e d => (Checks.navSourceMissing e.definedTarget d).map atLit⟩,
  ⟨"S5", "navFileMissing", SB ++ "definedTarget", fun e d => (Checks.navFileMissing e.definedTarget d).map atLit⟩,
  ⟨"S9", "navTitleDuplicate", "", fun _ d => (Checks.navTitleDuplicate d).map atLit⟩
]

/-! ## Output -/

def header (commit extractor : String) : String :=
  s!"-- GENERATED by lake exe compute from build/facts/facts.json " ++
  s!"(tools/extract@{extractor}, creator-docs@{commit}). Do not edit.\n"

/-- Write `content` unless the file already holds it (rewriting identical files would make
up-to-date builds look stale to `CreatorDocs.Tooling.loadEnv`, which compares modification times). -/
def write (root : System.FilePath) (rel : String) (content : String) : IO Unit := do
  let p := root / rel
  if ← p.pathExists then
    if (← IO.FS.readFile p) == content then return
  if let some d := p.parent then IO.FS.createDirAll d
  IO.FS.writeFile p content

/-- Every `.lean` file under `dir`, relative to `root` with `/` separators. -/
partial def leanFiles (root dir : System.FilePath) : IO (List String) := do
  if !(← dir.pathExists) then return []
  let mut out := []
  for e in ← dir.readDir do
    if ← e.path.isDir then out := out ++ (← leanFiles root e.path)
    else if e.path.extension == some "lean" then
      out := (e.path.toString.drop (root.toString.length + 1)).toString.replace "\\" "/" :: out
  return out

def app (f args : String) : String := if args.isEmpty then f else s!"{f} {args}"

def run (root : System.FilePath) : IO Unit := do
  let facts ← ok (Json.parse (← IO.FS.readFile (root / "build" / "facts" / "facts.json")))
  let info ← field facts "meta"
  let hdr := header (← str (← field info "commit")) (← str (← field info "extractor"))
  let api ← field facts "api"
  let shards ← (← arr (← field api "shards")).mapM fun s => do
    return ({ kind := ← str (← field s "kind"), name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM typeRec } : Shard)
  let defd ← field api "defined"
  let consts ← field api "consts"
  let bm (k : String) : IO Nat := do return Bitmap.ofList (← nats (← field defd k))
  let env : Env := {
    definedClass := ← bm "class", definedDatatype := ← bm "datatype", definedEnum := ← bm "enum",
    primitiveType := ← bm "primitive", definedKey := ← bm "key", deprecatedKey := ← bm "deprecatedKey",
    serviceKey := ← bm "serviceKey", notCreatableKey := ← bm "notCreatableKey",
    allowed := ← (← arr (← field api "allowed")).mapM fun a => do return Bitmap.ofList (← nats a),
    rootClass := ← nat (← field consts "rootClass"), tagDeprecated := ← nat (← field consts "tagDeprecated"),
    tagService := ← nat (← field consts "tagService"), tagNotCreatable := ← nat (← field consts "tagNotCreatable"),
    classes := (shards.filter (·.kind == "Class")).flatMap (·.records) }
  let before ← leanFiles root (root / "Results")
  let mut modules : Array String := #[]

  -- Bitmaps derived from the records.
  write root "Results/Api/Bitmaps.lean" <| hdr ++ "\
import Gen.Api.Bitmaps
import Gen.Api.Consts
import Gen.Api.Types
import CreatorDocs.Kernel.Bitmap

namespace Results.Api
open CreatorDocs CreatorDocs.Api Gen.Api

/-- The defined classes are exactly the ids of the class records. -/
theorem definedClass_eq : Bitmaps.definedClass = Bitmap.ofList (Types.classes.map TypeRec.id) := by
  decide +kernel

/-- The defined datatypes are exactly the ids of the datatype records. -/
theorem definedDatatype_eq :
    Bitmaps.definedDatatype = Bitmap.ofList ((Types.all.filter (·.kind == 1)).map TypeRec.id) := by
  decide +kernel

/-- The defined enums are exactly the ids of the enum records. -/
theorem definedEnum_eq :
    Bitmaps.definedEnum = Bitmap.ofList ((Types.all.filter (·.kind == 2)).map TypeRec.id) := by
  decide +kernel

/-- The defined keys are exactly the keys of the type and member records. -/
theorem definedKey_eq :
    Bitmaps.definedKey = Bitmap.ofList (Types.all.flatMap fun t => t.key :: t.members.map (·.key)) := by
  decide +kernel

/-- The deprecated keys are exactly the keys of the records tagged `Deprecated`. -/
theorem deprecatedKey_eq :
    Bitmaps.deprecatedKey = Bitmap.ofList (Types.all.flatMap fun t =>
      (if t.tags.contains Consts.tagDeprecated then [t.key] else []) ++
        (t.members.filter (·.tags.contains Consts.tagDeprecated)).map (·.key)) := by
  decide +kernel

/-- The service keys are exactly the keys of the classes tagged `Service` (P3). -/
theorem serviceKey_eq :
    Bitmaps.serviceKey =
      Bitmap.ofList ((Types.classes.filter (·.tags.contains Consts.tagService)).map (·.key)) := by
  decide +kernel

/-- The not-creatable keys are exactly the keys of the classes tagged `NotCreatable` (P4). -/
theorem notCreatableKey_eq :
    Bitmaps.notCreatableKey =
      Bitmap.ofList ((Types.classes.filter (·.tags.contains Consts.tagNotCreatable)).map (·.key)) := by
  decide +kernel

end Results.Api
"
  modules := modules.push "Results.Api.Bitmaps"

  -- One file per shard, one theorem per applicable check.
  let mut totals : Array (List String) := checks.toArray.map fun _ => []
  for s in shards do
    let mut thms : Array String := #[]
    let mut depth := 0
    for (c, i) in checks.zipIdx do
      if c.classOnly && s.kind != "Class" then continue
      let faults := c.run env s.records
      totals := totals.modify i (· ++ faults)
      depth := max depth faults.length
      let data := s!"Gen.Api.Types.{s.kind}.{s.name}.records"
      thms := thms.push s!"\
/-- {c.code} `{c.name}` on `{s.kind}/{s.name}`: the exact fault list. -/
theorem {c.name}_{s.kind}_{s.name} :
    Checks.{app c.name c.args} {data} =
  {listLit faults} := by
  decide +kernel
"
    let mod := s!"Results.Api.Types.{s.kind}.{s.name}"
    -- Only class shards need every class (`classEnv`); the others import just their own shard,
    -- so a change to one shard rebuilds few modules.
    let dataImport := if s.kind == "Class" then "Gen.Api.Types" else s!"Gen.Api.Types.{s.kind}.{s.name}"
    write root s!"Results/Api/Types/{s.kind}/{s.name}.lean" <| hdr ++ s!"\
import Gen.Api.Bitmaps
import Gen.Api.Consts
import Gen.Api.Schema
import {dataImport}
import CreatorDocs.Checks.Api

set_option maxRecDepth {recDepth depth}

namespace Results.Api
open CreatorDocs CreatorDocs.Api

" ++ "\n".intercalate thms.toList ++ "\nend Results.Api\n"
    modules := modules.push mod

  -- Corpus theorems, assembled from the shard theorems by rewriting (no recomputation).
  let mut corpus : Array String := #[]
  let mut depth := 0
  for (c, i) in checks.zipIdx do
    let ss := if c.classOnly then shards.filter (·.kind == "Class") else shards
    let total := totals[i]!
    depth := max depth total.length
    let data := if c.classOnly then "Gen.Api.Types.classes" else "Gen.Api.Types.all"
    let lemmas := ss.map fun s => s!"{c.name}_{s.kind}_{s.name}"
    corpus := corpus.push s!"\
/-- {c.code} `{c.name}` over the corpus ({ss.foldl (· + ·.records.length) 0} types). -/
theorem {c.name}_all :
    Checks.{app c.name c.args} {data} =
  {listLit total} := by
  simp only [{data}, Checks.{c.name}_append, {", ".intercalate lemmas},
    List.append_assoc, List.nil_append, List.cons_append, List.append_nil] <;> rfl
"
  let clean : List String := (checks.zip totals.toList).filterMap fun (c, t) => if t.isEmpty then some c.name else none
  if clean.contains "inheritsMissing" then corpus := corpus.push "\
/-- A1, meaning: every `inherits` target of every class is a defined class. -/
theorem inherits_defined :
    ∀ c ∈ Gen.Api.Types.classes, ∀ t ∈ c.inherits, t ∈ Gen.Api.Types.classes.map TypeRec.id := by
  apply Checks.inheritsMissing_nil
  rw [← definedClass_eq]
  exact inheritsMissing_all
"
  if clean.contains "rankViolation" then corpus := corpus.push "\
/-- A2, meaning: no class is its own (transitive) defined ancestor. -/
theorem classes_acyclic :
    ∀ x, ¬ Relation.TransGen (Checks.Parent Gen.Api.Types.classEnv) x x := by
  apply Checks.acyclic_of_rankViolation_nil
  exact rankViolation_all
"
  write root "Results/Api/Corpus.lean" <| hdr ++
    "\n".intercalate (modules.toList.map ("import " ++ ·)) ++ s!"

set_option maxRecDepth {recDepth depth}
-- Which of the generic simp lemmas fire depends on the data.
set_option linter.unusedSimpArgs false

namespace Results.Api
open CreatorDocs CreatorDocs.Api

" ++ "\n".intercalate corpus.toList ++ "\nend Results.Api\n"
  modules := modules.push "Results.Api.Corpus"

  -- Pages and code (M5): one file per page shard, one theorem per check; corpus theorems.
  let pshards ← (← arr (← field (← field facts "pages") "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM pageRec } : PageShard)
  let mut ptotals : Array (List String) := pageChecks.toArray.map fun _ => []
  let mut pmods : Array String := #[]
  for s in pshards do
    let mut thms : Array String := #[]
    let mut sdepth := 0
    for (c, i) in pageChecks.zipIdx do
      let faults := c.run env s.records
      ptotals := ptotals.modify i (· ++ faults)
      sdepth := max sdepth faults.length
      thms := thms.push s!"\
/-- {c.code} `{c.name}` on `Pages/{s.name}`: the exact fault list. -/
theorem {c.name}_{s.name} :
    Checks.{app c.name c.args} Gen.Pages.{s.name}.records =
  {listLit faults} := by
  decide +kernel
"
    write root s!"Results/Pages/{s.name}.lean" <| hdr ++ s!"\
import Gen.Api.Bitmaps
import Gen.Pages.{s.name}
import CreatorDocs.Checks.Pages

set_option maxRecDepth {recDepth sdepth}

namespace Results.Pages
open CreatorDocs CreatorDocs.Pages

" ++ "\n".intercalate thms.toList ++ "\nend Results.Pages\n"
    pmods := pmods.push s!"Results.Pages.{s.name}"
  let mut pcorpus : Array String := #[]
  let mut pdepth := 0
  for (c, i) in pageChecks.zipIdx do
    let total := ptotals[i]!
    pdepth := max pdepth total.length
    let lemmas := pshards.map fun s => s!"{c.name}_{s.name}"
    pcorpus := pcorpus.push s!"\
/-- {c.code} `{c.name}` over every source ({pshards.foldl (· + ·.records.length) 0}). -/
theorem {c.name}_all :
    Checks.{app c.name c.args} Gen.Pages.all =
  {listLit total} := by
  simp only [Gen.Pages.all, Checks.{c.name}_append, {", ".intercalate lemmas},
    List.append_assoc, List.nil_append, List.cons_append, List.append_nil] <;> rfl
"
  write root "Results/Pages/Corpus.lean" <| hdr ++
    "\n".intercalate ((pmods.toList ++ ["Gen.Pages"]).map ("import " ++ ·)) ++ s!"

set_option maxRecDepth {recDepth pdepth}
-- Which of the generic simp lemmas fire depends on the data.
set_option linter.unusedSimpArgs false

namespace Results.Pages
open CreatorDocs CreatorDocs.Pages

" ++ "\n".intercalate pcorpus.toList ++ "\nend Results.Pages\n"
  modules := (modules ++ pmods).push "Results.Pages.Corpus"

  -- Site structure (M6): bitmap ties, one file per site shard and per navigation file, corpus.
  let site ← field facts "site"
  let sshards ← (← arr (← field site "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"), records := ← (← arr (← field s "records")).mapM siteRec } : SiteShard)
  let nshards ← (← arr (← field (← field facts "nav") "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"), records := ← (← arr (← field s "records")).mapM navRec } : NavShard)
  let sconsts ← field site "consts"
  let siteAll := sshards.flatMap (·.records)
  let navAll := nshards.flatMap (·.records)
  let definedTarget := Bitmap.ofList (← nats (← field site "targets"))
  let senv : Env := { env with
    definedTarget, sourceFile := Bitmap.ofList (siteAll.map (·.file)),
    definedAnchor := Bitmap.ofList (siteAll.flatMap (·.anchors)),
    navTarget := Bitmap.ofList (Checks.navTargets definedTarget navAll),
    fmKnown := Bitmap.ofList (← nats (← field site "fmKnown")),
    fmAllowed := ← (← arr (← field site "fmAllowed")).mapM fun a => do return Bitmap.ofList (← nats a),
    titleKey := ← nat (← field sconsts "titleKey"), descriptionKey := ← nat (← field sconsts "descriptionKey"),
    typeString := ← nat (← field sconsts "typeString"), siteEnv := siteAll.map SiteRec.seq }
  write root "Results/Site/Bitmaps.lean" <| hdr ++ "\
import Gen.Site.Bitmaps
import Gen.Site.Schema
import Gen.Site.Targets
import Gen.Site.Env
import Gen.Site
import Gen.Nav
import CreatorDocs.Checks.Site

namespace Results.Site
open CreatorDocs CreatorDocs.Site Gen.Site

/-- The defined targets are exactly the files under content/ and the generated routes. -/
theorem definedTarget_eq : Bitmaps.definedTarget = Bitmap.ofList Targets.targets := by
  decide +kernel

/-- The source files are exactly the files of the site records. -/
theorem sourceFile_eq : Bitmaps.sourceFile = Bitmap.ofList (Gen.Site.all.map SiteRec.file) := by
  decide +kernel

/-- The defined anchors are exactly the anchors of the site records. -/
theorem definedAnchor_eq : Bitmaps.definedAnchor = Bitmap.ofList (Gen.Site.all.flatMap SiteRec.anchors) := by
  decide +kernel

/-- The navigation targets are exactly what the navigation entries resolve to. -/
theorem navTarget_eq :
    Bitmaps.navTarget = Bitmap.ofList (Checks.navTargets Bitmaps.definedTarget Gen.Nav.all) := by
  decide +kernel

/-- The lookup environment of S4 and S7 is exactly what the records say about each file. -/
theorem env_eq : Env.env = Gen.Site.all.map SiteRec.seq := by
  decide +kernel

/-- The known front-matter keys are exactly those of spec/site.json. -/
theorem fmKnown_eq : Bitmaps.fmKnown = Bitmap.ofList Schema.known := by
  decide +kernel

end Results.Site
"
  modules := modules.push "Results.Site.Bitmaps"
  -- Shard files: `dir` is `Site/Files` or `Nav`, `gen` the data module prefix.
  let shardFile {α} (dir gen : String) (cs : List (SiteCheck α)) (name : String) (records : List α)
      (totals : Array (List String)) : IO (Array (List String)) := do
    let mut thms : Array String := #[]
    let mut sdepth := 0
    let mut totals := totals
    for (c, i) in cs.zipIdx do
      let faults := c.run senv records
      totals := totals.modify i (· ++ faults)
      sdepth := max sdepth faults.length
      thms := thms.push s!"\
/-- {c.code} `{c.name}` on `{dir}/{name}`: the exact fault list. -/
theorem {c.name}_{name} :
    Checks.{app c.name c.args} {gen}.{name}.records =
  {listLit faults} := by
  decide +kernel
"
    let ns := "Results." ++ dir.replace "/" "."
    write root s!"Results/{dir}/{name}.lean" <| hdr ++ s!"\
import Gen.Site.Bitmaps
import Gen.Site.Consts
import Gen.Site.Schema
import Gen.Site.Env
import {gen}.{name}
import CreatorDocs.Checks.Site

set_option maxRecDepth {recDepth sdepth}

namespace {ns}
open CreatorDocs CreatorDocs.Site

" ++ "\n".intercalate thms.toList ++ s!"\nend {ns}\n"
    return totals
  let mut stotals : Array (List String) := siteChecks.toArray.map fun _ => []
  let mut smods : Array String := #[]
  for s in sshards do
    stotals ← shardFile "Site/Files" "Gen.Site.Files" siteChecks s.name s.records stotals
    smods := smods.push s!"Results.Site.Files.{s.name}"
  let mut ntotals : Array (List String) := navChecks.toArray.map fun _ => []
  for s in nshards do
    ntotals ← shardFile "Nav" "Gen.Nav" navChecks s.name s.records ntotals
    smods := smods.push s!"Results.Nav.{s.name}"
  let corpusThm {α} (c : SiteCheck α) (total : List String) (data : String) (ns : String) (names : List String)
      (n : Nat) : String := s!"\
/-- {c.code} `{c.name}` over every {n} records. -/
theorem {c.name}_all :
    Checks.{app c.name c.args} {data} =
  {listLit total} := by
  simp only [{data}, Checks.{c.name}_append, {", ".intercalate (names.map fun s => s!"{ns}.{c.name}_{s}")},
    List.append_assoc, List.nil_append, List.cons_append, List.append_nil] <;> rfl
"
  let mut scorpus : Array String := #[]
  let mut sdepth := 0
  for (c, i) in siteChecks.zipIdx do
    sdepth := max sdepth stotals[i]!.length
    scorpus := scorpus.push (corpusThm c stotals[i]! "Gen.Site.all" "Results.Site.Files" (sshards.map (·.name)) siteAll.length)
  for (c, i) in navChecks.zipIdx do
    sdepth := max sdepth ntotals[i]!.length
    scorpus := scorpus.push (corpusThm c ntotals[i]! "Gen.Nav.all" "Results.Nav" (nshards.map (·.name)) navAll.length)
  let sclean : List String := (siteChecks.zip stotals.toList).filterMap fun (c, t) => if t.isEmpty then some c.name else none
  if sclean.contains "importCycle" then scorpus := scorpus.push "\
/-- S4, meaning: no file imports itself, directly or through other files. -/
theorem imports_acyclic :
    ∀ r, ¬ Relation.TransGen (Checks.Imports Gen.Site.Bitmaps.definedTarget Gen.Site.Env.env) r r := by
  rw [env_eq]; exact Checks.imports_acyclic (by rw [← env_eq]; exact importCycle_all)
"
  if sclean.contains "sequenceCycle" then scorpus := scorpus.push "\
/-- S7, meaning: the reading order of `prev`/`next` has no cycle. -/
theorem sequence_acyclic :
    ∀ r, ¬ Relation.TransGen (Checks.Before Gen.Site.Bitmaps.definedTarget Gen.Site.Env.env) r r := by
  rw [env_eq]; exact Checks.sequence_acyclic (by rw [← env_eq]; exact sequenceCycle_all)
"
  write root "Results/Site/Corpus.lean" <| hdr ++
    "\n".intercalate ((smods.toList ++ ["Results.Site.Bitmaps", "Gen.Site", "Gen.Nav"]).map ("import " ++ ·)) ++ s!"

set_option maxRecDepth {recDepth sdepth}
-- Which of the generic simp lemmas fire depends on the data.
set_option linter.unusedSimpArgs false

namespace Results.Site
open CreatorDocs CreatorDocs.Site

" ++ "\n".intercalate scorpus.toList ++ "\nend Results.Site\n"
  modules := (modules ++ smods).push "Results.Site.Corpus"

  -- Remove Results files that were not written this time (e.g. a shard that disappeared).
  let keep := modules.toList.map fun m => (m.replace "." "/") ++ ".lean"
  for f in before do
    unless keep.contains f do IO.FS.removeFile (root / f)
  write root "Results.lean" <| hdr ++ "\n".intercalate (modules.toList.map ("import " ++ ·)) ++ "\n"
  let summary := checks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={totals[i]!.length}") ++
    pageChecks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={ptotals[i]!.length}") ++
    siteChecks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={stotals[i]!.length}") ++
    navChecks.zipIdx.map fun (c, i) => s!"{c.code} {c.name}={ntotals[i]!.length}"
  IO.println s!"compute: {shards.length} shards, {modules.size} Results modules\n  {"\n  ".intercalate summary}"

end Compute

def main (args : List String) : IO UInt32 := do
  try
    Compute.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln e
    return 1
