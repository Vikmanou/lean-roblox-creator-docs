import Lean

/-!
# Reading the elaborated environment (shared by `roundtrip` and `report`)

Both executables load the built `.olean`s at run time (`importModules`), so they see exactly the
terms the kernel checked. Because Lake does not know about that run-time dependency, `loadEnv`
refuses to run on stale builds: every project module it loads must have an `.olean` newer than
its source.

Not imported by `CreatorDocs.lean`: it is tooling, not part of the verified library.
-/
open Lean

namespace CreatorDocs.Tooling

/-- Abort with an `IO.userError`. -/
def fail {α} (msg : String) : IO α := throw (IO.userError msg)

/-- True iff timestamp `a` is strictly later than `b`. -/
def newer (a b : IO.FS.SystemTime) : Bool := a.sec > b.sec || (a.sec == b.sec && a.nsec > b.nsec)

/-- Import `mods` from the build of the project at `root`, failing if any loaded project module
(`roots`) is missing or older than its source. -/
def loadEnv (root : System.FilePath) (mods : Array Name) (roots : List Name) : IO Environment := do
  initSearchPath (← findSysroot)
  let env ← importModules (mods.map ({ module := · })) {} (loadExts := false)
  for m in env.header.moduleNames do
    unless roots.contains m.getRoot do continue
    let rel := System.mkFilePath (m.components.map (·.toString))
    let src := root / rel.addExtension "lean"
    let olean := root / ".lake" / "build" / "lib" / "lean" / rel.addExtension "olean"
    unless ← src.pathExists do continue
    unless ← olean.pathExists do fail s!"{m} is not built; run `lake build`"
    if newer (← src.metadata).modified (← olean.metadata).modified then
      fail s!"{m}: the build is older than {src}; run `lake build` first"
  return env

/-- Look up the elaborated value of constant `n` in `env`. -/
def value (env : Environment) (n : Name) : IO Expr := do
  let some ci := env.find? n | fail s!"unknown constant {n}"
  let some v := ci.value? | fail s!"{n} has no value"
  return v

/-- Decode a `Nat` literal (raw or wrapped in `OfNat.ofNat`). -/
partial def nat (e : Expr) : IO Nat := match e.consumeMData with
  | .lit (.natVal n) => pure n
  | e@(.app ..) =>
    if e.isAppOfArity ``OfNat.ofNat 3 then nat (e.getArg! 1) else fail s!"not a Nat literal: {e}"
  | e => fail s!"not a Nat literal: {e}"

/-- Decode an `Int` literal (`Int.ofNat n` or `Int.negSucc n`). -/
def int (e : Expr) : IO Int := do
  let e := e.consumeMData
  if e.isAppOfArity ``Int.ofNat 1 then return Int.ofNat (← nat (e.getArg! 0))
  if e.isAppOfArity ``Int.negSucc 1 then return Int.negSucc (← nat (e.getArg! 0))
  fail s!"not an Int literal: {e}"

/-- Decode a `String` literal. -/
def str (e : Expr) : IO String := match e.consumeMData with
  | .lit (.strVal s) => pure s
  | e => fail s!"not a String literal: {e}"

/-- Long list literals elaborate into `have y := tail; …` chunks; substitute them back. -/
partial def zeta (e : Expr) : Expr := match e.consumeMData with
  | .letE _ _ v b _ => zeta (b.instantiate1 v)
  | e => if e.isAppOfArity ``letFun 4 then zeta ((e.getArg! 3).bindingBody!.instantiate1 (e.getArg! 2)) else e

/-- Decode a `List` literal into its element expressions. -/
partial def list (e : Expr) : IO (List Expr) := do
  let e := zeta e
  if e.isAppOfArity ``List.nil 1 then return []
  if e.isAppOfArity ``List.cons 3 then return e.getArg! 1 :: (← list (e.getArg! 2))
  fail s!"not a list literal: {e}"

/-- Expect an application of constructor `n` with `arity` arguments and return its arguments. -/
def ctor (n : Name) (arity : Nat) (e : Expr) : IO (Array Expr) := do
  let e := e.consumeMData
  unless e.isAppOfArity n arity do fail s!"expected {n}: {e}"
  return e.getAppArgs

/-- The constants appended together by an aggregator such as `Gen.Api.Classes.all`. -/
partial def appended (e : Expr) : IO (List Name) := do
  let e := e.consumeMData
  if e.isAppOfArity ``HAppend.hAppend 6 then
    return (← appended (e.getArg! 4)) ++ (← appended (e.getArg! 5))
  if let .const n _ := e then return [n]
  fail s!"not an append of constants: {e}"

/-- Decode a string table such as `Gen.Names.apiKey`, whether a single list or an append of
chunk constants. -/
def tableValues (env : Environment) (t : Name) : IO (Array String) := do
  let v := zeta (← value env t)
  let parts ← if v.isAppOfArity ``HAppend.hAppend 6 || v.isConst then appended v else pure []
  let lists ← if parts.isEmpty then pure [v] else parts.mapM (value env)
  let mut out := #[]
  for l in lists do
    for s in ← list l do out := out.push (← str s)
  return out

end CreatorDocs.Tooling
