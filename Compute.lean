import Lean.Data.Json
import CreatorDocs.Checks.Api
import CreatorDocs.Checks.Pages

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

The kernel re-evaluates every check on the `Gen` data during `lake build`; a wrong list here is
a failed build, never a wrong result.

Usage: `lake exe compute [repoRoot=.]`
-/
open Lean CreatorDocs CreatorDocs.Api CreatorDocs.Pages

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

  -- Remove Results files that were not written this time (e.g. a shard that disappeared).
  let keep := modules.toList.map fun m => (m.replace "." "/") ++ ".lean"
  for f in before do
    unless keep.contains f do IO.FS.removeFile (root / f)
  write root "Results.lean" <| hdr ++ "\n".intercalate (modules.toList.map ("import " ++ ·)) ++ "\n"
  let summary := checks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={totals[i]!.length}") ++
    pageChecks.zipIdx.map fun (c, i) => s!"{c.code} {c.name}={ptotals[i]!.length}"
  IO.println s!"compute: {shards.length} shards, {modules.size} Results modules\n  {"\n  ".intercalate summary}"

end Compute

def main (args : List String) : IO UInt32 := do
  try
    Compute.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln e
    return 1
