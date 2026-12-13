import Lean.Data.Json
import CreatorDocs.Checks.Api
import CreatorDocs.Checks.Pages
import CreatorDocs.Checks.Site
import CreatorDocs.Checks.Cloud
import CreatorDocs.Checks.Facts
import CreatorDocs.Checks.Models
import Gen.Facts.Bindings

/-!
# `lake exe compute`

**Untrusted.** Runs the compiled checks of `CreatorDocs.Checks` on `build/facts/facts.json`
(the same facts the extractor emitted to `Gen/`) and writes `Results/**`:

* `Results/Api/Bitmaps.lean`, `Results/Api/Types/<Kind>/<Shard>.lean`, `Results/Api/Corpus.lean`:
  Engine API checks A1–A14 over `Gen/Api/**`;
* `Results/Pages/<Shard>.lean` and `Results/Pages/Corpus.lean`:
  page and code checks P1–P7 over `Gen/Pages/**`;
* `Results/Site/Bitmaps.lean`, `Results/Site/Files/<Shard>.lean`, `Results/Nav/<Shard>.lean`,
  `Results/Site/Corpus.lean`:
  site structure checks S1–S9 over `Gen/Site/**` and `Gen/Nav/**`, plus O7 over site files;
* `Results/Cloud/Bitmaps.lean`, `Results/Cloud/<Spec>.lean`, `Results/Cloud/Corpus.lean`:
  Open Cloud checks O0–O6 over `Gen/Cloud/**`;
* `Results/Facts/{Mentions,Relations,Quotes,Apis,Models}.lean` and `Results/Facts/Corpus.lean`:
  numeric fact checks F1–F2 and rule-model checks R0–R7 over `Gen/Facts/**` and `CreatorDocs.Models`.

The kernel re-evaluates every check on the `Gen` data during `lake build`; a wrong list here is
a failed build, never a wrong result.

Usage: `lake exe compute [repoRoot=.]`
-/
open Lean CreatorDocs CreatorDocs.Api CreatorDocs.Pages CreatorDocs.Site CreatorDocs.Cloud

namespace Compute

/-- Abort with an `IO.userError` (prefixed with `"compute: "` by `main`). -/
def fail {α} (msg : String) : IO α := throw (IO.userError msg)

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

/-! ### Open Cloud & Facts -/

def int (j : Json) : IO Int := do
  let s ← str j
  let some i := s.toInt? | fail s!"not an integer: {s}"
  return i

def dec (j : Json) : IO Dec := return ⟨← int (← at! j 0), ← int (← at! j 1)⟩
def optDec (j : Json) : IO (Option Dec) := if j.isNull then pure none else some <$> dec j

def mention (j : Json) : IO Facts.Mention :=
  return ⟨← nat (← at! j 0), ← nat (← at! j 1), ← nat (← at! j 2), ← dec (← at! j 3), ← optNat (← at! j 4)⟩
def relation (j : Json) : IO Facts.Relation :=
  return ⟨← nat (← at! j 0), ← nat (← at! j 1), ← nat (← at! j 2), ← (← arr (← at! j 3)).mapM optDec⟩
def quote (j : Json) : IO Facts.Quote := return ⟨← nat (← at! j 0), ← nat (← at! j 1), ← nat (← at! j 2)⟩
def apiReq (j : Json) : IO Facts.ApiReq := return ⟨← nat (← at! j 0), ← nats (← at! j 1), ← nats (← at! j 2)⟩
def natPair (j : Json) : IO (Nat × Nat) := return (← nat (← at! j 0), ← nat (← at! j 1))

def scalar (j : Json) : IO Scalar := do
  match ← str (← at! j 0) with
  | "null" => return .null
  | "bool" => return .bool (← bool (← at! j 1))
  | "num" => return .num ⟨← int (← at! j 1), ← int (← at! j 2)⟩
  | "str" => return .str (← nat (← at! j 1))
  | t => fail s!"unknown scalar {t}"

partial def jval (j : Json) : IO JVal := do
  match ← str (← at! j 0) with
  | "arr" => return .arr (← (← arr (← at! j 1)).mapM jval)
  | "obj" => return .obj (← (← arr (← at! j 1)).mapM fun kv => do return (← nat (← at! kv 0), ← jval (← at! kv 1)))
  | _ => return .scalar (← scalar j)

def named (j : Json) : IO Named := return ⟨← nat (← at! j 0), ← nat (← at! j 1)⟩

def specRec (j : Json) : IO SpecRec := do
  let f := field j
  return {
    file := ← nat (← f "file"), pages := ← nats (← f "pages"), version := ← named (← f "version"),
    refs := ← (← arr (← f "refs")).mapM fun r => do
      return ⟨← nat (← at! r 0), ← nat (← at! r 1), ← nat (← at! r 2), ← nat (← at! r 3)⟩,
    components := ← nats (← f "components"),
    ops := ← (← arr (← f "ops")).mapM fun o => do
      let g := field o
      return {
        line := ← nat (← g "line"), key := ← nat (← g "key"), opId := ← optNat (← g "opId"),
        method := ← nat (← g "method"), segs := ← nats (← g "segs"), tmpl := ← nats (← g "tmpl"),
        decl := ← (← arr (← g "decl")).mapM named,
        security := ← (← arr (← g "security")).mapM fun r => do
          return ⟨← nat (← at! r 0), ← nat (← at! r 1), ← nats (← at! r 2)⟩,
        responses := ← (← arr (← g "responses")).mapM named, tags := ← nats (← g "tags"),
        name := ← optNat (← g "name"), anchors := ← nats (← g "anchors") },
    schemes := ← (← arr (← f "schemes")).mapM fun x => do return ⟨← nat (← at! x 0), ← bool (← at! x 1), ← nats (← at! x 2)⟩,
    tags := ← (← arr (← f "tags")).mapM fun x => do return ⟨← nat (← at! x 0), ← nat (← at! x 1), ← nats (← at! x 2)⟩,
    examples := ← (← arr (← f "examples")).mapM fun x => do
      return ⟨← nat (← at! x 0), ← nat (← at! x 1), ← nat (← at! x 2), ← jval (← at! x 3)⟩,
    nodes := ← (← arr (← f "nodes")).mapM fun n => do
      let g := field n
      return {
        types := ← nats (← g "types"), nullable := ← bool (← g "nullable"), hasEnum := ← bool (← g "hasEnum"),
        enum := ← (← arr (← g "enum")).mapM scalar,
        props := ← (← arr (← g "props")).mapM fun p => do return (← nat (← at! p 0), ← nat (← at! p 1)),
        required := ← nats (← g "required"), closed := ← bool (← g "closed"),
        addl := ← optNat (← g "addl"), items := ← optNat (← g "items"),
        minimum := ← optDec (← g "minimum"), maximum := ← optDec (← g "maximum"),
        allOf := ← nats (← g "allOf"), anyOf := ← nats (← g "anyOf"), oneOf := ← nats (← g "oneOf") } }

/-- A named shard of records (pages, site files, nav files, or OpenAPI specs). -/
structure NamedShard (α : Type) where
  name : String
  records : List α

/-- An engine API shard, grouped by kind (`Class`, `Datatype`, `Enum`, `Global`, `Library`). -/
structure ApiShard where
  kind : String
  name : String
  records : List TypeRec

/-! ## Lean literals -/

def natLit (n : Nat) : String := s!"nat_lit {n}"
def refLit (r : Ref) : String := s!"⟨{natLit r.src}, {natLit r.tgt}⟩"
def typeFaultLit (f : TypeFault) : String := s!"⟨{natLit f.src}, ⟨{f.tok.enumQual}, {natLit f.tok.name}⟩⟩"
def valueFaultLit (f : ValueFault) : String := s!"⟨{natLit f.src}, ⟨{natLit f.val.node}, {natLit f.val.value}⟩⟩"
def locLit (l : Loc) : String := s!"⟨{natLit l.page}, {natLit l.line}, {natLit l.key}⟩"
def intLit : Int → String
  | .ofNat n => s!"Int.ofNat (nat_lit {n})"
  | .negSucc n => s!"Int.negSucc (nat_lit {n})"
def decLit (d : Dec) : String := s!"⟨{intLit d.m}, {intLit d.e}⟩"
def factAtLit (a : Facts.FactAt) : String :=
  s!"⟨{natLit a.file}, {natLit a.line}, {natLit a.id}, {match a.value with | none => "none" | some d => s!"some {decLit d}"}⟩"
def apiFaultLit (f : Facts.ApiFault) : String := s!"⟨{natLit f.key}, {natLit f.problem}, {natLit f.field}⟩"
def atLit (a : At) : String := s!"⟨{natLit a.file}, {natLit a.line}, {natLit a.target}⟩"

def maturityLevelLit : Models.Maturity.Level → String
  | .minimal => "CreatorDocs.Models.Maturity.Level.minimal"
  | .mild => "CreatorDocs.Models.Maturity.Level.mild"
  | .moderate => "CreatorDocs.Models.Maturity.Level.moderate"
  | .restricted => "CreatorDocs.Models.Maturity.Level.restricted"

def maturityAudienceLit (p : Models.Maturity.Level × Models.Maturity.Level × Nat) : String :=
  s!"({maturityLevelLit p.1}, {maturityLevelLit p.2.1}, {natLit p.2.2})"

def policyItemLit : Models.Policy.Item → String
  | .baseballCap => "CreatorDocs.Models.Policy.Item.baseballCap"
  | .beanieWithHair => "CreatorDocs.Models.Policy.Item.beanieWithHair"
  | .mohawkWithHeadphones => "CreatorDocs.Models.Policy.Item.mohawkWithHeadphones"
  | .bangs => "CreatorDocs.Models.Policy.Item.bangs"
  | .fullHairstyle => "CreatorDocs.Models.Policy.Item.fullHairstyle"
  | .mustache => "CreatorDocs.Models.Policy.Item.mustache"
  | .eyeshadow => "CreatorDocs.Models.Policy.Item.eyeshadow"
  | .shoulderPet => "CreatorDocs.Models.Policy.Item.shoulderPet"
  | .tShirt => "CreatorDocs.Models.Policy.Item.tShirt"
  | .shorts => "CreatorDocs.Models.Policy.Item.shorts"

def policyCategoryLit : Models.Policy.Category → String
  | .hair => "CreatorDocs.Models.Policy.Category.hair"
  | .hat => "CreatorDocs.Models.Policy.Category.hat"
  | .face => "CreatorDocs.Models.Policy.Category.face"
  | .shoulder => "CreatorDocs.Models.Policy.Category.shoulder"
  | .tops => "CreatorDocs.Models.Policy.Category.tops"
  | .bottoms => "CreatorDocs.Models.Policy.Category.bottoms"
  | .other => "CreatorDocs.Models.Policy.Category.other"

def policyConflictLit (p : Models.Policy.Item × Option Models.Policy.Category) : String :=
  let cat := match p.2 with | none => "none" | some c => s!"some {policyCategoryLit c}"
  s!"({policyItemLit p.1}, {cat})"

def ageGateLit : Models.Age.Gate → String
  | .socialHangout => "CreatorDocs.Models.Age.Gate.socialHangout"
  | .freeFormCreation => "CreatorDocs.Models.Age.Gate.freeFormCreation"
  | .sensitiveIssue => "CreatorDocs.Models.Age.Gate.sensitiveIssue"
  | .mediaSharing => "CreatorDocs.Models.Age.Gate.mediaSharing"
  | .unplayableGambling => "CreatorDocs.Models.Age.Gate.unplayableGambling"
  | .crossExperience => "CreatorDocs.Models.Age.Gate.crossExperience"
  | .voiceChat => "CreatorDocs.Models.Age.Gate.voiceChat"
  | .notifications => "CreatorDocs.Models.Age.Gate.notifications"
  | .socialMediaLinks => "CreatorDocs.Models.Age.Gate.socialMediaLinks"

def ageGateOffBracketLit (p : Models.Age.Gate × Nat) : String :=
  s!"({ageGateLit p.1}, {natLit p.2})"

/-- A list literal, one element per line. -/
def listLit (xs : List String) : String :=
  if xs.isEmpty then "[]" else "[\n" ++ ",\n".intercalate (xs.map ("    " ++ ·)) ++ "\n  ]"

def recDepth (n : Nat) : Nat := max 512 (64 + 8 * n)

/-! ## Per-family environments and checks -/

/-- Engine API bitmaps, constants, and class list (used by API, Pages, and R3 checks). -/
structure ApiEnv where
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

/-- Site structure bitmaps, constants, and lookup env (plus O7 targets/anchors). -/
structure SiteEnv where
  definedTarget : Nat
  sourceFile : Nat
  definedAnchor : Nat
  navTarget : Nat
  fmKnown : Nat
  fmAllowed : List Nat
  titleKey : Nat
  descriptionKey : Nat
  typeString : Nat
  siteEnv : List SeqRec
  opTarget : Nat
  opAnchor : Nat

/-- Open Cloud bitmaps and operation index. -/
structure CloudEnv where
  supportedVersion : Nat
  validCode : Nat
  successCode : Nat
  definedComponent : Nat
  opTarget : Nat
  opAnchor : Nat
  opIndex : List OpKey

/-- A check over engine API shards. -/
structure ApiCheck where
  code : String
  name : String
  args : String
  classOnly : Bool
  run : ApiEnv → List TypeRec → List String

/-- A check over a named shard of type `α` using environment `ε`. -/
structure ShardCheck (ε α : Type) where
  code : String
  name : String
  args : String
  run : ε → List α → List String

def B := "Gen.Api.Bitmaps."
def C := "Gen.Api.Consts."
def E := "Gen.Api.Types.classEnv"

def apiChecks : List ApiCheck := [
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

def pageChecks : List (ShardCheck ApiEnv PageRec) := [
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

def SB := "Gen.Site.Bitmaps."
def SC := "Gen.Site.Consts."

def siteChecks : List (ShardCheck SiteEnv SiteRec) := [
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
    fun e d => (Checks.fmTypeInvalid e.fmKnown e.fmAllowed d).map atLit⟩,
  ⟨"O7", "opAnchorUnresolved", s!"{SB}definedTarget Gen.Cloud.Bitmaps.opTarget Gen.Cloud.Bitmaps.opAnchor",
    fun e d => (Checks.opAnchorUnresolved e.definedTarget e.opTarget e.opAnchor d).map atLit⟩
]

def CB := "Gen.Cloud.Bitmaps."

def cloudChecks : List (ShardCheck CloudEnv SpecRec) := [
  ⟨"O0", "specVersionUnsupported", CB ++ "supportedVersion",
    fun e d => (Checks.specVersionUnsupported e.supportedVersion d).map atLit⟩,
  ⟨"O1", "specRefUnresolved", CB ++ "definedComponent", fun e d => (Checks.specRefUnresolved e.definedComponent d).map atLit⟩,
  ⟨"O1", "specRefKindMismatch", "", fun _ d => (Checks.specRefKindMismatch d).map atLit⟩,
  ⟨"O2", "operationIdDuplicate", "", fun _ d => (Checks.operationIdDuplicate d).map atLit⟩,
  ⟨"O2", "operationIdConflict", "Gen.Cloud.Env.ops", fun e d => (Checks.operationIdConflict e.opIndex d).map atLit⟩,
  ⟨"O2", "tagOrderingMismatch", "", fun _ d => (Checks.tagOrderingMismatch d).map atLit⟩,
  ⟨"O3", "pathParamUndeclared", "", fun _ d => (Checks.pathParamUndeclared d).map atLit⟩,
  ⟨"O3", "pathParamUnused", "", fun _ d => (Checks.pathParamUnused d).map atLit⟩,
  ⟨"O4", "securitySchemeUndefined", "", fun _ d => (Checks.securitySchemeUndefined d).map atLit⟩,
  ⟨"O4", "securityScopeInvalid", "", fun _ d => (Checks.securityScopeInvalid d).map atLit⟩,
  ⟨"O4", "securityScopeUndeclared", "", fun _ d => (Checks.securityScopeUndeclared d).map atLit⟩,
  ⟨"O5", "responseCodeInvalid", CB ++ "validCode", fun e d => (Checks.responseCodeInvalid e.validCode d).map atLit⟩,
  ⟨"O5", "successResponseMissing", CB ++ "successCode",
    fun e d => (Checks.successResponseMissing e.successCode d).map atLit⟩,
  ⟨"O6", "exampleInvalid", "", fun _ d => (Checks.exampleInvalid d).map atLit⟩
]

def navChecks : List (ShardCheck SiteEnv NavRec) := [
  ⟨"S5", "navPathMissing", SB ++ "definedTarget", fun e d => (Checks.navPathMissing e.definedTarget d).map atLit⟩,
  ⟨"S5", "navSourceMissing", SB ++ "definedTarget", fun e d => (Checks.navSourceMissing e.definedTarget d).map atLit⟩,
  ⟨"S5", "navFileMissing", SB ++ "definedTarget", fun e d => (Checks.navFileMissing e.definedTarget d).map atLit⟩,
  ⟨"S9", "navTitleDuplicate", "", fun _ d => (Checks.navTitleDuplicate d).map atLit⟩
]

/-! ## Output helpers -/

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

/-- Normalize a path string to `/` separators without trailing `/`. -/
def normBase (p : System.FilePath) : String :=
  let s := p.toString.replace "\\" "/"
  if s.endsWith "/" then (s.dropEnd 1).toString else s

/-- Every `.lean` file under `dir`, relative to `root` with `/` separators. -/
partial def leanFiles (root dir : System.FilePath) : IO (List String) := do
  if !(← dir.pathExists) then return []
  let pfx := normBase root ++ "/"
  let rec go (d : System.FilePath) : IO (List String) := do
    let mut out := []
    for e in ← d.readDir do
      if ← e.path.isDir then out := out ++ (← go e.path)
      else if e.path.extension == some "lean" then
        let s := e.path.toString.replace "\\" "/"
        let rel := if s.startsWith pfx then (s.drop pfx.length).toString else s
        out := rel :: out
    return out
  go dir

def app (f args : String) : String := if args.isEmpty then f else s!"{f} {args}"

/-- Format a corpus theorem assembling shard theorems by rewriting (no recomputation). -/
def corpusThm {ε α} (c : ShardCheck ε α) (total : List String) (data ns : String)
    (names : List String) (n : Nat) : String := s!"\
/-- {c.code} `{c.name}` over all {n} records. -/
theorem {c.name}_all :
    Checks.{app c.name c.args} {data} =
  {listLit total} := by
  simp only [{data}, Checks.{c.name}_append, {", ".intercalate (names.map fun s => s!"{ns}.{c.name}_{s}")},
    List.append_assoc, List.nil_append, List.cons_append, List.append_nil] <;> rfl
"

/-! ## Per-family emitters -/

/-- Emit `Results/Api/**`, returning `(apiEnv, shardCount, modules, summaryLines)`. -/
def runApi (root : System.FilePath) (hdr : String) (facts : Json) :
    IO (ApiEnv × Nat × Array String × List String) := do
  let api ← field facts "api"
  let shards ← (← arr (← field api "shards")).mapM fun s => do
    return ({ kind := ← str (← field s "kind"), name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM typeRec } : ApiShard)
  let defd ← field api "defined"
  let consts ← field api "consts"
  let bm (k : String) : IO Nat := do return Bitmap.ofList (← nats (← field defd k))
  let env : ApiEnv := {
    definedClass := ← bm "class", definedDatatype := ← bm "datatype", definedEnum := ← bm "enum",
    primitiveType := ← bm "primitive", definedKey := ← bm "key", deprecatedKey := ← bm "deprecatedKey",
    serviceKey := ← bm "serviceKey", notCreatableKey := ← bm "notCreatableKey",
    allowed := ← (← arr (← field api "allowed")).mapM fun a => do return Bitmap.ofList (← nats a),
    rootClass := ← nat (← field consts "rootClass"), tagDeprecated := ← nat (← field consts "tagDeprecated"),
    tagService := ← nat (← field consts "tagService"), tagNotCreatable := ← nat (← field consts "tagNotCreatable"),
    classes := (shards.filter (·.kind == "Class")).flatMap (·.records) }
  let mut modules : Array String := #[]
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
  let mut totals : Array (List String) := apiChecks.toArray.map fun _ => []
  for s in shards do
    let mut thms : Array String := #[]
    let mut depth := 0
    for (c, i) in apiChecks.zipIdx do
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
  let mut corpus : Array String := #[]
  let mut depth := 0
  for (c, i) in apiChecks.zipIdx do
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
  let clean : List String := (apiChecks.zip totals.toList).filterMap fun (c, t) => if t.isEmpty then some c.name else none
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
  let summary := apiChecks.zipIdx.map fun (c, i) => s!"{c.code} {c.name}={totals[i]!.length}"
  return (env, shards.length, modules, summary)

/-- Emit `Results/Pages/**`, returning `(modules, summaryLines)`. -/
def runPages (root : System.FilePath) (hdr : String) (facts : Json) (env : ApiEnv) :
    IO (Array String × List String) := do
  let pshards ← (← arr (← field (← field facts "pages") "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM pageRec } : NamedShard PageRec)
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
  let nPages := pshards.foldl (· + ·.records.length) 0
  for (c, i) in pageChecks.zipIdx do
    let total := ptotals[i]!
    pdepth := max pdepth total.length
    let lemmas := pshards.map fun s => s!"{c.name}_{s.name}"
    pcorpus := pcorpus.push s!"\
/-- {c.code} `{c.name}` over all {nPages} sources. -/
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
  let summary := pageChecks.zipIdx.map fun (c, i) => s!"{c.code} {c.name}={ptotals[i]!.length}"
  return (pmods.push "Results.Pages.Corpus", summary)

/-- Load Open Cloud shards and build `CloudEnv` (needed by both Site O7 and Cloud O0–O6). -/
def loadCloud (facts : Json) : IO (CloudEnv × List (NamedShard SpecRec)) := do
  let cloud ← field facts "cloud"
  let cshards ← (← arr (← field cloud "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM specRec } : NamedShard SpecRec)
  let cloudAll := cshards.flatMap (·.records)
  let cbm (k : String) : IO Nat := do return Bitmap.ofList (← nats (← field cloud k))
  let env : CloudEnv := {
    supportedVersion := ← cbm "supportedVersion",
    validCode := ← cbm "validCode",
    successCode := ← cbm "successCode",
    definedComponent := Bitmap.ofList (cloudAll.flatMap (·.components)),
    opTarget := Bitmap.ofList (cloudAll.flatMap fun s => s.file :: s.pages),
    opAnchor := Bitmap.ofList (cloudAll.flatMap fun s => s.ops.flatMap (·.anchors)),
    opIndex := cloudAll.flatMap SpecRec.opKeys }
  return (env, cshards)

/-- Emit `Results/Site/**` and `Results/Nav/**`, returning `(modules, summaryLines)`. -/
def runSite (root : System.FilePath) (hdr : String) (facts : Json) (cenv : CloudEnv) :
    IO (Array String × List String) := do
  let site ← field facts "site"
  let sshards ← (← arr (← field site "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM siteRec } : NamedShard SiteRec)
  let nshards ← (← arr (← field (← field facts "nav") "shards")).mapM fun s => do
    return ({ name := ← str (← field s "name"),
              records := ← (← arr (← field s "records")).mapM navRec } : NamedShard NavRec)
  let sconsts ← field site "consts"
  let siteAll := sshards.flatMap (·.records)
  let navAll := nshards.flatMap (·.records)
  let definedTarget := Bitmap.ofList (← nats (← field site "targets"))
  let senv : SiteEnv := {
    definedTarget,
    sourceFile := Bitmap.ofList ((siteAll.filter (·.kind != 3)).map (·.file)),
    definedAnchor := Bitmap.ofList (siteAll.flatMap (·.anchors)),
    navTarget := Bitmap.ofList (Checks.navTargets definedTarget navAll),
    fmKnown := Bitmap.ofList (← nats (← field site "fmKnown")),
    fmAllowed := ← (← arr (← field site "fmAllowed")).mapM fun a => do return Bitmap.ofList (← nats a),
    titleKey := ← nat (← field sconsts "titleKey"),
    descriptionKey := ← nat (← field sconsts "descriptionKey"),
    typeString := ← nat (← field sconsts "typeString"),
    siteEnv := siteAll.map SiteRec.seq,
    opTarget := cenv.opTarget,
    opAnchor := cenv.opAnchor }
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

/-- The source files are exactly the files of the site records other than OpenAPI documents. -/
theorem sourceFile_eq : Bitmaps.sourceFile = Bitmap.ofList ((Gen.Site.all.filter (·.kind != 3)).map SiteRec.file) := by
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
  let shardFile {α} (dir gen : String) (imports : List String) (opens : String)
      (cs : List (ShardCheck SiteEnv α)) (name : String) (records : List α)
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
    let impLines := "\n".intercalate (imports.map ("import " ++ ·))
    write root s!"Results/{dir}/{name}.lean" <| hdr ++ s!"\
{impLines}

set_option maxRecDepth {recDepth sdepth}

namespace {ns}
open {opens}

" ++ "\n".intercalate thms.toList ++ s!"\nend {ns}\n"
    return totals
  let mut stotals : Array (List String) := siteChecks.toArray.map fun _ => []
  let mut smods : Array String := #[]
  for s in sshards do
    let imps := [
      "Gen.Site.Bitmaps", "Gen.Site.Consts", "Gen.Site.Schema", "Gen.Site.Env",
      "Gen.Cloud.Bitmaps", s!"Gen.Site.Files.{s.name}",
      "CreatorDocs.Checks.Site", "CreatorDocs.Checks.Cloud"]
    stotals ← shardFile "Site/Files" "Gen.Site.Files" imps "CreatorDocs CreatorDocs.Site CreatorDocs.Cloud"
      siteChecks s.name s.records stotals
    smods := smods.push s!"Results.Site.Files.{s.name}"
  let mut ntotals : Array (List String) := navChecks.toArray.map fun _ => []
  for s in nshards do
    let imps := ["Gen.Site.Bitmaps", s!"Gen.Nav.{s.name}", "CreatorDocs.Checks.Site"]
    ntotals ← shardFile "Nav" "Gen.Nav" imps "CreatorDocs CreatorDocs.Site"
      navChecks s.name s.records ntotals
    smods := smods.push s!"Results.Nav.{s.name}"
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
  let modules := (#["Results.Site.Bitmaps"] ++ smods).push "Results.Site.Corpus"
  let summary := siteChecks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={stotals[i]!.length}") ++
    navChecks.zipIdx.map (fun (c, i) => s!"{c.code} {c.name}={ntotals[i]!.length}")
  return (modules, summary)

/-- Emit `Results/Cloud/**`, returning `(modules, summaryLines)`. -/
def runCloud (root : System.FilePath) (hdr : String) (cenv : CloudEnv) (cshards : List (NamedShard SpecRec)) :
    IO (Array String × List String) := do
  let cloudAll := cshards.flatMap (·.records)
  write root "Results/Cloud/Bitmaps.lean" <| hdr ++ "\
import Gen.Cloud.Bitmaps
import Gen.Cloud.Env
import Gen.Cloud
import CreatorDocs.Checks.Cloud

namespace Results.Cloud
open CreatorDocs CreatorDocs.Cloud Gen.Cloud

/-- The defined components are exactly those of the document records. -/
theorem definedComponent_eq : Bitmaps.definedComponent = Bitmap.ofList (Gen.Cloud.all.flatMap SpecRec.components) := by
  decide +kernel

/-- The Open Cloud pages are exactly the documents and the pages generated from them. -/
theorem opTarget_eq : Bitmaps.opTarget = Bitmap.ofList (Gen.Cloud.all.flatMap fun s => s.file :: s.pages) := by
  decide +kernel

/-- The operation anchors are exactly those of the operation records. -/
theorem opAnchor_eq : Bitmaps.opAnchor = Bitmap.ofList (Gen.Cloud.all.flatMap fun s => s.ops.flatMap OpRec.anchors) := by
  decide +kernel

/-- The O2 index is exactly the operations with an `operationId` of the records. -/
theorem ops_eq : Env.ops = Gen.Cloud.all.flatMap SpecRec.opKeys := by
  decide +kernel

end Results.Cloud
"
  let mut ctotals : Array (List String) := cloudChecks.toArray.map fun _ => []
  let mut cmods : Array String := #[]
  for s in cshards do
    let mut thms : Array String := #[]
    let mut cdepth := 0
    for (c, i) in cloudChecks.zipIdx do
      let faults := c.run cenv s.records
      ctotals := ctotals.modify i (· ++ faults)
      cdepth := max cdepth faults.length
      thms := thms.push s!"\
/-- {c.code} `{c.name}` on `Cloud/{s.name}`: the exact fault list. -/
theorem {c.name}_{s.name} :
    Checks.{app c.name c.args} Gen.Cloud.Specs.{s.name}.records =
  {listLit faults} := by
  decide +kernel
"
    write root s!"Results/Cloud/{s.name}.lean" <| hdr ++ s!"\
import Gen.Cloud.Bitmaps
import Gen.Cloud.Env
import Gen.Cloud.Specs.{s.name}
import CreatorDocs.Checks.Cloud

set_option maxRecDepth {recDepth cdepth}

namespace Results.Cloud
open CreatorDocs CreatorDocs.Site CreatorDocs.Cloud

" ++ "\n".intercalate thms.toList ++ "\nend Results.Cloud\n"
    cmods := cmods.push s!"Results.Cloud.{s.name}"
  let mut ccorpus : Array String := #[]
  let mut cdepth := 0
  for (c, i) in cloudChecks.zipIdx do
    cdepth := max cdepth ctotals[i]!.length
    ccorpus := ccorpus.push (corpusThm c ctotals[i]! "Gen.Cloud.all" "Results.Cloud" (cshards.map (·.name)) cloudAll.length)
  let cclean : List String := (cloudChecks.zip ctotals.toList).filterMap fun (c, t) => if t.isEmpty then some c.name else none
  if cclean.contains "specRefUnresolved" then ccorpus := ccorpus.push "\
/-- O1, meaning: every `$ref` of every OpenAPI document names a component it defines. -/
theorem refs_resolve :
    ∀ s ∈ Gen.Cloud.all, ∀ r ∈ s.refs, Bitmap.mem (Bitmap.ofList (Gen.Cloud.all.flatMap SpecRec.components)) r.key = true := by
  rw [← definedComponent_eq]; exact Checks.specRefUnresolved_nil specRefUnresolved_all
"
  if cclean.contains "pathParamUndeclared" && cclean.contains "pathParamUnused" then ccorpus := ccorpus.push "\
/-- O3, meaning: every path's template parameters are exactly its declared path parameters. -/
theorem path_params_match :
    ∀ s ∈ Gen.Cloud.all, ∀ o ∈ s.ops, ∀ x, x ∈ o.tmpl ↔ x ∈ o.decl.map (·.name) :=
  Checks.pathParams_match pathParamUndeclared_all pathParamUnused_all
"
  write root "Results/Cloud/Corpus.lean" <| hdr ++
    "\n".intercalate ((cmods.toList ++ ["Results.Cloud.Bitmaps", "Gen.Cloud"]).map ("import " ++ ·)) ++ s!"

set_option maxRecDepth {recDepth cdepth}
-- Which of the generic simp lemmas fire depends on the data.
set_option linter.unusedSimpArgs false

namespace Results.Cloud
open CreatorDocs CreatorDocs.Site CreatorDocs.Cloud

" ++ "\n".intercalate ccorpus.toList ++ "\nend Results.Cloud\n"
  let modules := (#["Results.Cloud.Bitmaps"] ++ cmods).push "Results.Cloud.Corpus"
  let summary := cloudChecks.zipIdx.map fun (c, i) => s!"{c.code} {c.name}={ctotals[i]!.length}"
  return (modules, summary)

/-- Emit `Results/Facts/**`, returning `(modules, summaryLines)`. -/
def runFacts (root : System.FilePath) (hdr : String) (facts : Json) (env : ApiEnv) :
    IO (Array String × List String) := do
  let ff ← field facts "facts"
  let mentions ← (← arr (← field ff "mentions")).mapM mention
  let relations ← (← arr (← field ff "relations")).mapM relation
  let quotes ← (← arr (← field ff "quotes")).mapM quote
  let apis ← (← arr (← field ff "apis")).mapM apiReq
  let sources ← (← arr (← field ff "sources")).mapM natPair
  let refs := Checks.references sources mentions
  let bindings := Gen.Facts.Bindings.bindings
  let preds := Gen.Facts.Bindings.predicates
  let BB := "Gen.Facts.Bindings."
  let factRuns : List (String × String × String × String × String × List String) := [
    ("F1", "mentionUnclassified", "", "Gen.Facts.Mentions", "Mentions", (Checks.mentionUnclassified mentions).map factAtLit),
    ("F2", "factDisagree", "Gen.Facts.Env.references", "Gen.Facts.Mentions", "Mentions", (Checks.factDisagree refs mentions).map factAtLit),
    ("R1", "marketplaceValue", BB ++ "bindings", "Gen.Facts.Mentions", "Mentions", (Checks.marketplaceValue bindings mentions).map factAtLit),
    ("R2", "devexValue", BB ++ "bindings", "Gen.Facts.Mentions", "Mentions", (Checks.devexValue bindings mentions).map factAtLit),
    ("R3", "paidRandomValue", BB ++ "bindings", "Gen.Facts.Mentions", "Mentions", (Checks.paidRandomValue bindings mentions).map factAtLit),
    ("R5", "accessValue", BB ++ "bindings", "Gen.Facts.Mentions", "Mentions", (Checks.accessValue bindings mentions).map factAtLit),
    ("R7", "ageValue", BB ++ "bindings", "Gen.Facts.Mentions", "Mentions", (Checks.ageValue bindings mentions).map factAtLit),
    ("R1", "marketplaceExample", BB ++ "predicates", "Gen.Facts.Relations", "Relations", (Checks.marketplaceExample preds relations).map factAtLit),
    ("R2", "devexExample", BB ++ "predicates", "Gen.Facts.Relations", "Relations", (Checks.devexExample preds relations).map factAtLit),
    ("R3", "paidRandomExample", BB ++ "predicates", "Gen.Facts.Relations", "Relations", (Checks.paidRandomExample preds relations).map factAtLit),
    ("R5", "accessExample", BB ++ "predicates", "Gen.Facts.Relations", "Relations", (Checks.accessExample preds relations).map factAtLit),
    ("R0", "quoteMissing", "", "Gen.Facts.Quotes", "Quotes", (Checks.quoteMissing quotes).map factAtLit),
    ("R3", "paidRandomApi", "Gen.Api.Bitmaps.definedKey Gen.Api.Bitmaps.deprecatedKey", "Gen.Facts.Apis", "Apis",
      (Checks.paidRandomApi env.definedKey env.deprecatedKey apis).map apiFaultLit),
    ("R4", "maturityAudience", "", "CreatorDocs.Models.Maturity", "Models",
      (Checks.maturityAudience Models.Maturity.records).map maturityAudienceLit),
    ("R6", "policyConflict", "", "CreatorDocs.Models.Policy", "Models",
      (Checks.policyConflict Models.Policy.records).map policyConflictLit),
    ("R7", "ageGateOffBracket", "", "CreatorDocs.Models.Age", "Models",
      (Checks.ageGateOffBracket Models.Age.records).map ageGateOffBracketLit) ]
  let mut fthms : Std.HashMap String (Array String) := {}
  let mut fdepth : Std.HashMap String Nat := {}
  let mut fcorpus : Array String := #[]
  for (code, name, args, data, m, faults) in factRuns do
    let shardName := (data.splitOn ".").getLast!
    fthms := fthms.insert m ((fthms.getD m #[]).push s!"\
/-- {code} `{name}` on `{shardName}`: the exact list. -/
theorem {name}_{shardName} :
    Checks.{app name args} {data}.records =
  {listLit faults} := by
  decide +kernel
")
    fdepth := fdepth.insert m (max (fdepth.getD m 0) faults.length)
    fcorpus := fcorpus.push s!"\
/-- {code} `{name}` over the whole corpus. -/
theorem {name}_all :
    Checks.{app name args} {data}.all =
  {listLit faults} := by
  exact Results.Facts.{name}_{shardName}
"
  let factModules : List (String × List String) := [
    ("Mentions", ["Gen.Facts.Mentions", "Gen.Facts.Env", "Gen.Facts.Bindings", "CreatorDocs.Checks.Facts"]),
    ("Relations", ["Gen.Facts.Relations", "Gen.Facts.Bindings", "CreatorDocs.Checks.Facts"]),
    ("Quotes", ["Gen.Facts.Quotes", "CreatorDocs.Checks.Facts"]),
    ("Apis", ["Gen.Facts.Apis", "Gen.Api.Bitmaps", "CreatorDocs.Checks.Facts"]),
    ("Models", ["CreatorDocs.Checks.Models"]) ]
  for (m, imps) in factModules do
    let impLines := "\n".intercalate (imps.map ("import " ++ ·))
    let openLine := if m == "Models" then "open CreatorDocs" else "open CreatorDocs CreatorDocs.Facts"
    write root s!"Results/Facts/{m}.lean" <| hdr ++ s!"\
{impLines}

set_option maxRecDepth {recDepth (fdepth.getD m 0)}

namespace Results.Facts
{openLine}

" ++ "\n".intercalate (fthms.getD m #[]).toList ++ "\nend Results.Facts\n"
  let fmods := factModules.map (·.1)
  write root "Results/Facts/Corpus.lean" <| hdr ++
    "\n".intercalate ((fmods.map fun m => s!"Results.Facts.{m}") ++ ["Gen.Facts.Subjects"] |>.map ("import " ++ ·)) ++ s!"

set_option maxRecDepth {recDepth (fdepth.fold (fun a _ v => max a v) 0)}

namespace Results.Facts
open CreatorDocs CreatorDocs.Facts

/-- The F2 reference values are the first mention of each subject in its source page. -/
theorem references_eq :
    Gen.Facts.Env.references = Checks.references Gen.Facts.Subjects.sources Gen.Facts.Mentions.records := by
  decide +kernel

" ++ "\n".intercalate fcorpus.toList ++
    (if (Checks.factDisagree refs mentions).isEmpty then "
/-- F2, meaning: every mention of a subject without a model has its subject's reference value. -/
theorem facts_agree {m : Mention} (hm : m ∈ Gen.Facts.Mentions.records) {s : Nat} (hs : m.subject = some s)
    {v : Dec} (hv : Checks.lookupRef s Gen.Facts.Env.references = some v) :
    Dec.eqv v m.value = true :=
  Checks.factDisagree_nil factDisagree_Mentions hm hs hv
" else "") ++ "\nend Results.Facts\n"
  let modules := (fmods.map fun m => s!"Results.Facts.{m}").toArray.push "Results.Facts.Corpus"
  let summary := factRuns.map fun (code, name, _, _, _, faults) => s!"{code} {name}={faults.length}"
  return (modules, summary)

/-- Entry point: read `build/facts/facts.json` and emit all `Results/**` modules. -/
def run (root : System.FilePath) : IO Unit := do
  let facts ← ok (Json.parse (← IO.FS.readFile (root / "build" / "facts" / "facts.json")))
  let info ← field facts "meta"
  let hdr := header (← str (← field info "commit")) (← str (← field info "extractor"))
  let before ← leanFiles root (root / "Results")
  let (apiEnv, apiShardCount, apiMods, apiSummary) ← runApi root hdr facts
  let (pageMods, pageSummary) ← runPages root hdr facts apiEnv
  let (cloudEnv, cloudShards) ← loadCloud facts
  let (siteMods, siteSummary) ← runSite root hdr facts cloudEnv
  let (cloudMods, cloudSummary) ← runCloud root hdr cloudEnv cloudShards
  let (factMods, factSummary) ← runFacts root hdr facts apiEnv
  let modules := apiMods ++ pageMods ++ siteMods ++ cloudMods ++ factMods
  -- Remove Results files that were not written this time (e.g. a shard that disappeared).
  let keep := modules.toList.map fun m => (m.replace "." "/") ++ ".lean"
  for f in before do
    unless keep.contains f do IO.FS.removeFile (root / f)
  write root "Results.lean" <| hdr ++ "\n".intercalate (modules.toList.map ("import " ++ ·)) ++ "\n"
  let summary := apiSummary ++ pageSummary ++ siteSummary ++ cloudSummary ++ factSummary
  IO.println s!"compute: {apiShardCount} shards, {modules.size} Results modules\n  {"\n  ".intercalate summary}"

end Compute

def main (args : List String) : IO UInt32 := do
  try
    Compute.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"compute: {e}"
    return 1
