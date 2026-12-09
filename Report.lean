import Lean
import CreatorDocs.Kernel.Fault
import CreatorDocs.Tooling.Env

/-!
# `lake exe report` (MILESTONE.md D13, §3 step 5)

Reads the **types** of the proved theorems in `Results` from the Lean environment and writes
`report/faults.csv`, `report/faults.jsonl` and `report/summary.json`. Every published row is
decoded from the right-hand side of a theorem the kernel checked; nothing is recomputed.

A *shard theorem* has the shape `check <bitmap…> Gen.….records = [ … ]`. Its check is the head
constant of the left-hand side and its shard is the `Gen` module of the data argument.
Corpus theorems (data `….all`) are used only to cross-check the totals.

Usage: `lake exe report [repoRoot=.]`
-/
open Lean CreatorDocs CreatorDocs.Tooling

namespace Report

/-! ## Checks known to the reporter -/

/-- How to turn one element of a check's result list into evidence. -/
structure CheckInfo where
  kind : FaultKind
  evidence : (names : Name → IO (Nat → IO String)) → Expr → IO Evidence

def refEvidence (table : Name) (names : Name → IO (Nat → IO String)) (e : Expr) : IO Evidence := do
  let e := e.consumeMData
  unless e.isAppOfArity `CreatorDocs.Ref.mk 2 do fail s!"expected Ref.mk: {e}"
  let name ← names table
  return .missingTarget (← name (← nat (e.getArg! 0))) (← name (← nat (e.getArg! 1)))

def checks : List (Name × CheckInfo) := [
  (`CreatorDocs.Checks.inheritsMissing, ⟨.inheritsMissing, refEvidence `Gen.Names.apiClass⟩)
]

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

def run (root : System.FilePath) : IO Unit := do
  let env ← loadEnv root #[`Results, `Gen] [`Results, `Gen, `CreatorDocs]
  let commit ← str (← value env `Gen.Manifest.commit)
  let extractor ← str (← value env `Gen.Manifest.extractor)
  -- id → name tables, decoded once each.
  let tables ← IO.mkRef ({} : Std.HashMap Name (Array String))
  let names (t : Name) : IO (Nat → IO String) := do
    let arr ← match (← tables.get)[t]? with
      | some a => pure a
      | none => do
        let a := (← (← list (← value env t)).mapM str).toArray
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
    let .const data _ := lhs.getAppArgs.back!.consumeMData | continue
    let rhs ← list (ty.getArg! 2)
    let st := stats.getD check { kind := info.kind }
    if data.getString! == "records" then
      let shard := "/".intercalate ((data.getPrefix.components.drop 1).map (·.toString))
      let subjects := (← list (← value env data)).length
      for e in rhs do
        faults := faults.push { kind := info.kind, shard, evidence := ← info.evidence names e }
      stats := stats.insert check
        { st with shards := st.shards + 1, subjects := st.subjects + subjects, faults := st.faults + rhs.length }
    else if data.getString! == "all" then
      stats := stats.insert check { st with corpusFaults := some rhs.length }
    else fail s!"{thm}: unrecognised data argument {data}"
  -- Cross-check: shard totals equal the corpus theorem of each check.
  for (check, st) in stats.toList do
    if st.corpusFaults != some st.faults then
      fail s!"{check}: shard faults {st.faults} ≠ corpus theorem {st.corpusFaults}"
  -- Order by (code, shard, subject, target); fields contain no NUL, so joining keeps the order.
  let key (f : Fault) := "\x00".intercalate [f.kind.code, f.shard, f.evidence.subject, f.evidence.target]
  let sorted := faults.qsort fun a b => key a < key b
  let dir := root / "report"
  IO.FS.createDirAll dir
  let row (f : Fault) : List String :=
    [f.kind.code, f.kind.family.label, f.kind.label, f.shard, f.evidence.subject, f.evidence.target,
     f.status.label]
  let cols := ["code", "family", "kind", "shard", "subject", "target", "status"]
  IO.FS.writeFile (dir / "faults.csv") <| String.join <|
    (cols :: sorted.toList.map row).map fun r => ",".intercalate (r.map csvField) ++ "\n"
  IO.FS.writeFile (dir / "faults.jsonl") <| String.join <| sorted.toList.map fun f =>
    "{" ++ ",".intercalate ((cols.zip (row f)).map fun (k, v) => jsonStr k ++ ":" ++ jsonStr v) ++ "}\n"
  let checkRows := stats.toList.map (·.2) |>.toArray.qsort (·.kind.code < ·.kind.code) |>.toList
  let checkJson := checkRows.map fun st =>
    s!"\{\"code\":{jsonStr st.kind.code},\"family\":{jsonStr st.kind.family.label}," ++
    s!"\"kind\":{jsonStr st.kind.label},\"shards\":{st.shards},\"subjects\":{st.subjects}," ++
    s!"\"faults\":{st.faults}}"
  IO.FS.writeFile (dir / "summary.json") <|
    "{\n  \"creatorDocsCommit\": " ++ jsonStr commit ++ ",\n  \"extractor\": " ++ jsonStr extractor ++
    ",\n  \"checks\": [\n    " ++ ",\n    ".intercalate checkJson ++ "\n  ],\n  \"totalFaults\": " ++
    toString sorted.size ++ "\n}\n"
  IO.println s!"report: {checkRows.length} checks, {sorted.size} faults → report/"

end Report

def main (args : List String) : IO UInt32 := do
  try
    Report.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"report: {e}"
    return 1
