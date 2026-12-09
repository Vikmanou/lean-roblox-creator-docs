import Lean
import CreatorDocs
import Results

/-!
Axiom audit (MILESTONE.md D14), run by `scripts/audit.sh` with `lake env lean scripts/Axioms.lean`.
Collects the axioms of **every** theorem in `CreatorDocs` and `Results` and fails if any is
outside the standard three, or if a theorem depends on `sorryAx`.
-/
open Lean Meta Elab Command

def allowed : List Name := [``propext, ``Quot.sound, ``Classical.choice]

run_cmd do
  let env ← getEnv
  let mut checked : Nat := 0
  let mut used : Std.HashMap Name Nat := {}
  for (m, idx) in env.header.moduleNames.zipIdx do
    unless m.getRoot == `CreatorDocs || m.getRoot == `Results do continue
    for n in env.header.moduleData[idx]!.constNames do
      let some (.thmInfo _) := env.find? n | continue
      let axs ← liftCoreM (collectAxioms n)
      for a in axs do
        used := used.insert a (used.getD a 0 + 1)
        unless allowed.contains a do throwError "{n} depends on forbidden axiom {a}"
      checked := checked + 1
  let summary := used.toList.map (fun (a, k) => s!"{a}×{k}") |>.toArray.qsort (· < ·)
  logInfo s!"axioms: {checked} theorems checked; used: {summary.toList}"
