import Lean
import CreatorDocs.Kernel.Fault
import CreatorDocs.Allow
import CreatorDocs.Tooling.Env

/-!
# `lake exe report`

Reads the **types** of the proved theorems in `Results` from the Lean environment and writes
`report/faults.csv`, `report/faults.jsonl`, `report/readings.csv`, `report/readings.jsonl`, and
`report/summary.json`. Every published row is decoded from the right-hand side of a theorem the
kernel checked; nothing is recomputed.

A *shard theorem* has the shape `check <args…> Gen.….records = [ … ]` (or `CreatorDocs.Models.….records`).
Its check is the head constant of the left-hand side and its shard is the module of the data
argument. Corpus theorems (any other data argument, e.g. `Gen.Api.Types.all`) are used only to
cross-check the totals.

Statuses come from `CreatorDocs.Allow` (`byDesign`), the conjecture flag (`counterexample`),
and otherwise `defect`. Readings (`FaultKind.reading`, currently F1) are published separately
in `report/readings.*` and never counted as faults.

Usage: `lake exe report [repoRoot=.]`
-/
open Lean CreatorDocs CreatorDocs.Tooling

namespace Report

/-! ## Decoding result elements -/

/-- id → name, per table. -/
abbrev Names := Name → IO (Nat → IO String)

def apiType := `Gen.Names.apiType
def apiKey := `Gen.Names.apiKey
def schemaNode := `Gen.Names.schemaNode
def schemaValue := `Gen.Names.schemaValue
def page := `Gen.Names.page
def target := `Gen.Names.target
def anchor := `Gen.Names.anchor
def fmKey := `Gen.Names.fmKey
def navTitle := `Gen.Names.navTitle
def cloudName := `Gen.Names.cloudName
def cloudKey := `Gen.Names.cloudKey
def fact := `Gen.Names.fact

/-- A decimal `⟨m, e⟩` as written (`0.0038`, `20000`). -/
def decStr (e : Expr) : IO String := do
  let a ← ctor `CreatorDocs.Dec.mk 2 e
  let m ← int a[0]!
  let x ← int a[1]!
  let digits := (toString m.natAbs).toList
  let sign := if m < 0 then "-" else ""
  if 0 ≤ x then return sign ++ String.ofList (digits ++ List.replicate x.toNat '0')
  let k := (-x).toNat
  let padded := List.replicate (k + 1 - min (k + 1) digits.length) '0' ++ digits
  return sign ++ String.ofList (padded.take (padded.length - k)) ++ "." ++ String.ofList (padded.drop (padded.length - k))

/-- `FactAt ⟨file, line, id, value⟩`: subject `<file>:<line>`, target the `fact` name and
the value stated there. -/
def factAtEv (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Facts.FactAt.mk 4 e
  let v := a[3]!.consumeMData
  let value ← if v.isAppOfArity ``Option.some 2 then (do return " = " ++ (← decStr (v.getArg! 1))) else pure ""
  return { subject := s!"{← (← names target) (← nat a[0]!)}:{← nat a[1]!}",
           target := (← (← names fact) (← nat a[2]!)) ++ value }

/-- `ApiFault ⟨key, problem, field⟩` (R3). -/
def apiFaultEv (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Facts.ApiFault.mk 3 e
  let target ← match ← nat a[1]! with
    | 0 => pure "undefined"
    | 1 => pure "deprecated"
    | _ => do pure ("undocumented " ++ (← (← names fact) (← nat a[2]!)))
  return { subject := ← (← names apiKey) (← nat a[0]!), target }

/-- A model value (R4, R6, R7): constructors by their last name, numbers, pairs and options. -/
partial def render (e : Expr) : IO String := do
  let e := e.consumeMData
  if e.isAppOfArity ``Prod.mk 4 then return s!"{← render (e.getArg! 2)}, {← render (e.getArg! 3)}"
  if e.isAppOfArity ``Option.some 2 then return ← render (e.getArg! 1)
  if e.isAppOfArity ``Option.none 1 then return "none"
  if let .const n _ := e then return n.components.getLast!.toString
  return toString (← nat e)

/-- Faults of a model check: subject the first component, target the rest. -/
def modelEv (_ : Names) (e : Expr) : IO Evidence := do
  let e := e.consumeMData
  if e.isAppOfArity ``Prod.mk 4 then
    return { subject := ← render (e.getArg! 2), target := ← render (e.getArg! 3) }
  return { subject := ← render e }

/-- `Ref ⟨src, tgt⟩`; `tgt` is decoded by `tgt`. -/
def refEv (src : Name) (tgt : Names → Nat → IO String) (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Ref.mk 2 e
  return { subject := ← (← names src) (← nat a[0]!), target := ← tgt names (← nat a[1]!) }

def inTable (t : Name) (names : Names) (i : Nat) : IO String := do (← names t) i

def natEv (t : Name) (names : Names) (e : Expr) : IO Evidence := do
  return { subject := ← (← names t) (← nat e) }

def typeFaultEv (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Api.TypeFault.mk 2 e
  let tok ← ctor `CreatorDocs.Api.TypeTok.mk 2 a[1]!
  let q := match tok[0]!.consumeMData with | .const `Bool.true _ => "Enum." | _ => ""
  return { subject := ← (← names apiKey) (← nat a[0]!), target := q ++ (← (← names apiType) (← nat tok[1]!)) }

def valueFaultEv (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Api.ValueFault.mk 2 e
  let v ← ctor `CreatorDocs.Api.SchemaVal.mk 2 a[1]!
  return { subject := ← (← names apiKey) (← nat a[0]!),
           target := s!"{← (← names schemaNode) (← nat v[0]!)} = {← (← names schemaValue) (← nat v[1]!)}" }

/-- `Loc ⟨page, line, key⟩` (P1–P7): subject `<page>:<line>`, target the API key. -/
def locEv (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Pages.Loc.mk 3 e
  return { subject := s!"{← (← names page) (← nat a[0]!)}:{← nat a[1]!}",
           target := ← (← names apiKey) (← nat a[2]!) }

/-- `At ⟨file, line, id⟩` (S1–S9, O0–O7): subject `<file>:<line>`, target the id in table `t`. -/
def atEv (t : Name) (names : Names) (e : Expr) : IO Evidence := do
  let a ← ctor `CreatorDocs.Site.At.mk 3 e
  return { subject := s!"{← (← names target) (← nat a[0]!)}:{← nat a[1]!}",
           target := ← (← names t) (← nat a[2]!) }

/-- How to turn one element of a check's result list into evidence. -/
structure CheckInfo where
  kind : FaultKind
  evidence : Names → Expr → IO Evidence

/-- Evidence decoder for every `FaultKind` (exhaustive: adding a constructor requires a decoder). -/
def evidenceOf : FaultKind → (Names → Expr → IO Evidence)
  | .inheritsMissing | .rankViolation | .descendantNotChild | .childNotListed
  | .fileNameMismatch | .serviceSubclassed => refEv apiType (inTable apiType)
  | .multiParent | .extraRoot | .serviceCreatable => natEv apiType
  | .typeUnresolved => typeFaultEv
  | .deprecatedNoMessage | .messageNotDeprecated | .memberPrefix
  | .duplicateMember | .duplicateItemName | .emptySummary => natEv apiKey
  | .memberOverride | .deprecationRefUnresolved | .deprecationRefDeprecated
  | .refUnresolved | .deprecatedTypeLiveMember => refEv apiKey (inTable apiKey)
  | .duplicateItemValue => refEv apiKey fun _ n => pure (toString n)
  | .schemaValueInvalid => valueFaultEv
  | .pageRefUnresolved | .pageRefDeprecated | .getServiceNotService
  | .instanceNewNotCreatable | .enumUnresolved | .codeMemberUnresolved
  | .codeDeprecated => locEv
  | .linkUnresolved | .assetMissing | .importMissing | .importCycle
  | .navPathMissing | .navSourceMissing | .navFileMissing
  | .prevNextMissing | .prevNextNotMutual | .sequenceCycle => atEv target
  | .anchorUnresolved | .opAnchorUnresolved => atEv anchor
  | .orphanPage | .titleMissing | .descriptionMissing => natEv target
  | .fmKeyUnknown | .fmTypeInvalid => atEv fmKey
  | .navTitleDuplicate => atEv navTitle
  | .specVersionUnsupported | .operationIdDuplicate | .operationIdConflict
  | .tagOrderingMismatch | .pathParamUndeclared | .pathParamUnused
  | .securitySchemeUndefined | .securityScopeInvalid | .securityScopeUndeclared
  | .responseCodeInvalid => atEv cloudName
  | .specRefUnresolved | .specRefKindMismatch
  | .successResponseMissing | .exampleInvalid => atEv cloudKey
  | .mentionUnclassified | .factDisagree | .quoteMissing
  | .marketplaceValue | .marketplaceExample | .devexValue | .devexExample
  | .paidRandomValue | .paidRandomExample | .accessValue | .accessExample
  | .ageValue => factAtEv
  | .paidRandomApi => apiFaultEv
  | .maturityAudience | .policyConflict | .ageGateOffBracket => modelEv

/-- Every check derived exhaustively from `FaultKind.all`. -/
def checks : List (Name × CheckInfo) :=
  FaultKind.all.map fun k => (Name.mkStr `CreatorDocs.Checks k.label, ⟨k, evidenceOf k⟩)

/-! ## Output -/

def jsonStr (s : String) : String := (Json.str s).compress

def csvField (s : String) : String :=
  if s.any (fun c => c == ',' || c == '"' || c == '\n' || c == '\r') then
    "\"" ++ s.replace "\"" "\"\"" ++ "\"" else s

structure CheckStats where
  kind : FaultKind
  shards : Nat := 0
  subjects : Nat := 0
  faults : Nat := 0
  corpusFaults : Option Nat := none

/-- Read all proved theorems in `Results`, validate totals and `Allow.lean`, and write `report/*`. -/
def run (root : System.FilePath) : IO Unit := do
  let env ← loadEnv root #[`Results, `Gen] [`Results, `Gen, `CreatorDocs]
  let commit ← str (← value env `Gen.Manifest.commit)
  let extractor ← str (← value env `Gen.Manifest.extractor)
  -- id → name tables, decoded once each.
  let tables ← IO.mkRef ({} : Std.HashMap Name (Array String))
  let names : Names := fun t => do
    let arr ← match (← tables.get)[t]? with
      | some a => pure a
      | none => do
        let a ← tableValues env t
        tables.modify (·.insert t a); pure a
    return fun i => match arr[i]? with
      | some n => pure n
      | none => fail s!"{t}: no name for id {i}"
  let mut faults : Array Fault := #[]
  let mut stats : Std.HashMap Name CheckStats := {}
  -- Theorems of the Results modules, in a deterministic order.
  let resultMods := env.header.moduleNames.zipIdx.filter (·.1.getRoot == `Results)
  let mut thms : Array (Name × Expr) := #[]
  for (_, idx) in resultMods do
    for n in env.header.moduleData[idx]!.constNames do
      -- `decide +kernel` adds an auxiliary `…._proof_1_1` with the same type; skip internals.
      if n.isInternal then continue
      if let some (.thmInfo ti) := env.find? n then thms := thms.push (n, ti.type)
  thms := thms.qsort (·.1.toString < ·.1.toString)
  for (thm, ty) in thms do
    let ty := ty.consumeMData
    unless ty.isAppOfArity ``Eq 3 do continue
    let lhs := (ty.getArg! 1).consumeMData
    let some (check, info) := checks.find? (lhs.isAppOf ·.1) | continue
    let .const data _ := lhs.getAppArgs.back!.consumeMData | fail s!"{thm}: data is not a constant"
    let rhs ← list (ty.getArg! 2)
    let st := stats.getD check { kind := info.kind }
    match data with
    | .str pre "records" =>
      let shard := "/".intercalate ((pre.components.drop 1).map (·.toString))
      -- A shard's records may be an append of chunks.
      let v := zeta (← value env data)
      let parts ← if v.isAppOfArity ``HAppend.hAppend 6 || v.isConst then appended v else pure []
      let subjects ← if parts.isEmpty then (do return (← list v).length)
        else parts.foldlM (fun n p => do return n + (← list (← value env p)).length) 0
      for e in rhs do
        faults := faults.push { kind := info.kind, shard, theorem_ := thm.toString,
                                evidence := ← info.evidence names e }
      stats := stats.insert check
        { st with shards := st.shards + 1, subjects := st.subjects + subjects, faults := st.faults + rhs.length }
    | _ =>
      if st.corpusFaults.isSome then fail s!"{check}: two corpus theorems"
      stats := stats.insert check { st with corpusFaults := some rhs.length }
  -- Every known check was found, has at least one shard theorem, and its shard totals equal its corpus theorem.
  for (check, _) in checks do
    let some st := stats[check]? | fail s!"{check}: no theorem found"
    if st.shards == 0 then fail s!"{check}: no shard theorems found"
    if st.corpusFaults != some st.faults then
      fail s!"{check}: shard faults {st.faults} ≠ corpus theorem {st.corpusFaults}"
  -- Guard Allow.lean entries before triage: no readings, no conjectures, no duplicates, >= 40-char justification.
  for (a, i) in Allow.entries.zipIdx do
    if a.kind.reading then
      fail s!"Allow: entry {a.kind.label} {a.subject} {a.target} targets a reading (readings are not faults)"
    if a.kind.conjecture then
      fail s!"Allow: entry {a.kind.label} {a.subject} {a.target} targets a conjecture (counterexamples are not allowlisted)"
    if a.justification.length < 40 then
      fail s!"Allow: entry {a.kind.label} {a.subject} {a.target} justification is too short ({a.justification.length} chars; minimum 40)"
    if Allow.entries.zipIdx.any fun (b, j) => j < i && a.kind == b.kind && a.subject == b.subject && a.target == b.target then
      fail s!"Allow: entry {a.kind.label} {a.subject} {a.target} is listed twice"
  -- Status: allowlist, conjecture, or defect. Every allowlist entry must match a fault.
  let mut used : Array Bool := Allow.entries.toArray.map fun _ => false
  let mut triaged : Array Fault := #[]
  for f in faults do
    let hit := Allow.entries.zipIdx.find? fun (a, _) =>
      a.kind == f.kind && a.subject == f.evidence.subject && a.target == f.evidence.target
    let status := match hit with
      | some (a, _) => .byDesign a.justification
      | none => if f.kind.conjecture then .counterexample else .defect
    if let some (_, i) := hit then used := used.set! i true
    triaged := triaged.push { f with status }
  for ((a, _), u) in Allow.entries.zipIdx.zip used.toList do
    unless u do fail s!"Allow: entry {a.kind.label} {a.subject} {a.target} matches no fault"
  -- Order by (code, kind, shard, subject, target); fields contain no NUL.
  let key (f : Fault) := "\x00".intercalate
    [f.kind.code, f.kind.label, f.shard, f.evidence.subject, f.evidence.target]
  let all := triaged.qsort fun a b => key a < key b
  -- Listings (F1) are readings: published apart, never counted as faults.
  let sorted := all.filter (!·.kind.reading)
  let readings := all.filter (·.kind.reading)
  let dir := root / "report"
  IO.FS.createDirAll dir
  let row (f : Fault) : List String :=
    [f.kind.code, f.kind.family.label, f.kind.label, f.shard, f.evidence.subject, f.evidence.target,
     f.status.label, f.theorem_]
  let cols := ["code", "family", "kind", "shard", "subject", "target", "status", "theorem"]
  IO.FS.writeFile (dir / "faults.csv") <| String.join <|
    (cols :: sorted.toList.map row).map fun r => ",".intercalate (r.map csvField) ++ "\n"
  IO.FS.writeFile (dir / "faults.jsonl") <| String.join <| sorted.toList.map fun f =>
    "{" ++ ",".intercalate ((cols.zip (row f)).map fun (k, v) => jsonStr k ++ ":" ++ jsonStr v) ++ "}\n"
  let rcols := ["code", "kind", "shard", "subject", "target", "theorem"]
  let rrow (f : Fault) : List String :=
    [f.kind.code, f.kind.label, f.shard, f.evidence.subject, f.evidence.target, f.theorem_]
  IO.FS.writeFile (dir / "readings.csv") <| String.join <|
    (rcols :: readings.toList.map rrow).map fun r => ",".intercalate (r.map csvField) ++ "\n"
  IO.FS.writeFile (dir / "readings.jsonl") <| String.join <| readings.toList.map fun f =>
    "{" ++ ",".intercalate ((rcols.zip (rrow f)).map fun (k, v) => jsonStr k ++ ":" ++ jsonStr v) ++ "}\n"
  let order (k : FaultKind) : Nat := (checks.findIdx? (·.2.kind == k)).getD 0
  let checkRows := stats.toList.map (·.2) |>.toArray.qsort (order ·.kind < order ·.kind) |>.toList
  let count (k : FaultKind) (s : String) := sorted.filter (fun f => f.kind == k && f.status.label == s) |>.size
  let checkJson := checkRows.map fun st =>
    s!"\{\"code\":{jsonStr st.kind.code},\"family\":{jsonStr st.kind.family.label}," ++
    s!"\"kind\":{jsonStr st.kind.label},\"conjecture\":{st.kind.conjecture},\"reading\":{st.kind.reading},\"shards\":{st.shards}," ++
    s!"\"subjects\":{st.subjects},\"faults\":{st.faults},\"defect\":{count st.kind "defect"}," ++
    s!"\"byDesign\":{count st.kind "byDesign"},\"counterexample\":{count st.kind "counterexample"}}"
  let total (s : String) := sorted.filter (·.status.label == s) |>.size
  IO.FS.writeFile (dir / "summary.json") <|
    "{\n  \"creatorDocsCommit\": " ++ jsonStr commit ++ ",\n  \"extractor\": " ++ jsonStr extractor ++
    ",\n  \"checks\": [\n    " ++ ",\n    ".intercalate checkJson ++ "\n  ],\n  \"totalFaults\": " ++
    toString sorted.size ++ ",\n  \"defects\": " ++ toString (total "defect") ++
    ",\n  \"byDesign\": " ++ toString (total "byDesign") ++
    ",\n  \"counterexamples\": " ++ toString (total "counterexample") ++
    ",\n  \"untriaged\": " ++ toString (total "untriaged") ++
    ",\n  \"readings\": " ++ toString readings.size ++ "\n}\n"
  IO.println s!"report: {checkRows.length} checks, {sorted.size} faults → report/"

end Report

def main (args : List String) : IO UInt32 := do
  try
    Report.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"report: {e}"
    return 1
