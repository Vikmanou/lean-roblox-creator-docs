import Lean
import CreatorDocs
import Results

/-!
Axiom audit (MILESTONE.md D14), run by `scripts/audit.sh` with `lake env lean scripts/Axioms.lean`.
Collects the axioms of **every** theorem in `CreatorDocs` and `Results` and fails if any is
outside the standard three, or if a theorem depends on `sorryAx`. Reports the count per family
(the first two components of the module name, e.g. `Results.Api`, `CreatorDocs.Models`; M10).
-/
open Lean Meta Elab Command

def allowed : List Name := [``propext, ``Quot.sound, ``Classical.choice]

run_cmd do
  let env ← getEnv
  let mut checked : Nat := 0
  let mut used : Std.HashMap Name Nat := {}
  let mut fam : Std.HashMap String (Nat × List Name) := {}
  for (m, idx) in env.header.moduleNames.zipIdx do
    unless m.getRoot == `CreatorDocs || m.getRoot == `Results do continue
    for n in env.header.moduleData[idx]!.constNames do
      let some (.thmInfo _) := env.find? n | continue
      let axs ← liftCoreM (collectAxioms n)
      for a in axs do
        used := used.insert a (used.getD a 0 + 1)
        unless allowed.contains a do throwError "{n} depends on forbidden axiom {a}"
      let key := match m.components with
        | r :: f :: _ :: _ => s!"{r}.{f}"
        | _ => toString m
      let (k, as) := fam.getD key (0, [])
      fam := fam.insert key (k + 1, axs.foldl (fun l a => if l.contains a then l else l ++ [a]) as)
      checked := checked + 1
  let summary := used.toList.map (fun (a, k) => s!"{a}×{k}") |>.toArray.qsort (· < ·)
  let fams := fam.toList.toArray.qsort (fun a b => a.1 < b.1)
  for (f, k, as) in fams do
    let names := (as.map toString).toArray.qsort (· < ·)
    logInfo s!"axioms {f}: {k} theorems; {names.toList}"
  logInfo s!"axioms: {checked} theorems checked; used: {summary.toList}"
