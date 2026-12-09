import Lean
import CreatorDocs.Tooling.Env

/-!
# `lake exe roundtrip` (MILESTONE.md D5, §3 step 4)

Reads the generated data **from the Lean environment** (the elaborated `Gen` definitions, not
compiled code) and prints it as canonical JSON. CI diffs this against `tools/independent`,
which extracts the same facts from the source by a different parser path. A zero diff means
the data the kernel reasons about is the data in creator-docs.

Canonical JSON (mirrored byte for byte by `tools/independent/index.js`): no whitespace,
object keys in the order written here, strings escaped as in `jsonStr`.
-/
open Lean CreatorDocs.Tooling

namespace Roundtrip

/-- JSON string: escapes `\`, `"` and control characters; everything else is literal UTF-8. -/
def jsonStr (s : String) : String := Id.run do
  let mut out := "\""
  for c in s.toList do
    if c == '\\' then out := out ++ "\\\\"
    else if c == '"' then out := out ++ "\\\""
    else if c.toNat < 0x20 then
      let h := String.ofList (Nat.toDigits 16 c.toNat)
      out := out ++ "\\u" ++ "".pushn '0' (4 - h.length) ++ h
    else out := out.push c
  return out ++ "\""

def jsonArr (xs : List String) : String := "[" ++ ",".intercalate xs ++ "]"

def jsonObj (kvs : List (String × String)) : String :=
  "{" ++ ",".intercalate (kvs.map fun (k, v) => jsonStr k ++ ":" ++ v) ++ "}"

/-! ## Canonical JSON of the generated data -/

def run (root : System.FilePath) : IO Unit := do
  let env ← loadEnv root #[`Gen] [`Gen, `CreatorDocs]
  let commit ← str (← value env `Gen.Manifest.commit)
  let counts ← (← list (← value env `Gen.Manifest.counts)).mapM fun p => do
    let a ← ctor ``Prod.mk 4 p
    return jsonArr [jsonStr (← str a[2]!), toString (← nat a[3]!)]
  let names ← (← list (← value env `Gen.Names.apiClass)).mapM str
  let nameOf (i : Nat) : IO String := do
    let some n := names[i]? | fail s!"apiClass id {i} has no name"
    return n
  let mut classes : Array (Nat × String) := #[]
  for shard in ← appended (← value env `Gen.Api.Classes.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.ClassRec.mk 2 r
      let id ← nat a[0]!
      let name ← nameOf id
      let inh ← (← list a[1]!).mapM fun t => do return jsonStr (← nameOf (← nat t))
      classes := classes.push (id, jsonObj [("name", jsonStr name), ("inherits", jsonArr inh)])
  -- Id order (= the JS code-unit order of names); duplicates by their serialisation.
  let classJson := classes.qsort (fun a b => a.1 < b.1 || (a.1 == b.1 && a.2 < b.2)) |>.toList.map (·.2)
  let bm ← nat (← value env `Gen.Api.Bitmaps.definedClass)
  if bm >>> names.length != 0 then fail "definedClass has bits beyond the apiClass table"
  let defined := (List.range names.length).filter (bm.testBit ·) |>.filterMap (names[·]?)
  IO.println <| jsonObj [
    ("commit", jsonStr commit),
    ("counts", jsonArr counts),
    ("api", jsonObj [
      ("classNames", jsonArr (names.map jsonStr)),
      ("classes", jsonArr classJson),
      ("definedClasses", jsonArr (defined.map jsonStr))])]

end Roundtrip

def main (args : List String) : IO UInt32 := do
  try
    Roundtrip.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"roundtrip: {e}"
    return 1
