import Lean
import CreatorDocs.Tooling.Env

/-!
# `lake exe roundtrip` (MILESTONE.md D5, §3 step 4)

Reads the generated data **from the Lean environment** (the elaborated `Gen` definitions, not
compiled code) and prints it as canonical JSON with every id replaced by its name. CI diffs
this against `tools/independent`, which extracts the same facts from the source by a different
parser path. A zero diff means the data the kernel reasons about is the data in creator-docs.

Canonical JSON (mirrored byte for byte by `tools/independent/index.js`): no whitespace,
object keys in the order written here, strings escaped as in `jsonStr`, types ordered by
(kind, `apiType` id), ties by serialisation; pages, site files and navigation files by path; the
links of a file by (line, serialisation), navigation sections by their first line. The rank
witnesses (A2, S4, S7) are not part of it: the kernel checks them.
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

/-- A name table, possibly an append of chunk constants. -/
def table (env : Environment) (t : Name) : IO (Array String) := do
  let v := zeta (← value env t)
  let parts ← appended v
  let mut out := #[]
  for p in parts do
    for s in ← list (← value env p) do out := out.push (← str s)
  return out

def lookup (tbl : Array String) (what : String) (i : Nat) : IO String := do
  let some n := tbl[i]? | fail s!"{what} id {i} has no name"
  return n

def bool (e : Expr) : IO Bool := match e.consumeMData with
  | .const ``Bool.true _ => pure true
  | .const ``Bool.false _ => pure false
  | e => fail s!"not a Bool literal: {e}"

def optNat (e : Expr) : IO (Option Nat) := do
  let e := e.consumeMData
  if e.isAppOfArity ``Option.none 1 then return none
  if e.isAppOfArity ``Option.some 2 then return some (← nat (e.getArg! 1))
  fail s!"not an Option literal: {e}"

/-- The ids whose bit is set, in increasing order. -/
def bits (bm : Nat) (bound : Nat) : IO (List Nat) := do
  if bm >>> bound != 0 then fail "bitmap has bits beyond its name table"
  return (List.range bound).filter (bm.testBit ·)

def run (root : System.FilePath) : IO Unit := do
  let env ← loadEnv root #[`Gen] [`Gen, `CreatorDocs]
  let commit ← str (← value env `Gen.Manifest.commit)
  let counts ← (← list (← value env `Gen.Manifest.counts)).mapM fun p => do
    let a ← ctor ``Prod.mk 4 p
    return jsonArr [jsonStr (← str a[2]!), toString (← nat a[3]!)]
  let ty ← table env `Gen.Names.apiType
  let mem ← table env `Gen.Names.apiMember
  let key ← table env `Gen.Names.apiKey
  let node ← table env `Gen.Names.schemaNode
  let val ← table env `Gen.Names.schemaValue
  let pg ← table env `Gen.Names.page
  let T (e : Expr) : IO String := do return jsonStr (← lookup ty "apiType" (← nat e))
  let K (e : Expr) : IO String := do return jsonStr (← lookup key "apiKey" (← nat e))
  let V (e : Expr) : IO String := do return jsonStr (← lookup val "schemaValue" (← nat e))
  let N (e : Expr) : IO String := do return jsonStr (← lookup node "schemaNode" (← nat e))
  let arrOf (f : Expr → IO String) (e : Expr) : IO String := do return jsonArr (← (← list e).mapM f)
  let values := arrOf fun e => do
    let a ← ctor `CreatorDocs.Api.SchemaVal.mk 2 e
    return jsonArr [← N a[0]!, ← V a[1]!]
  let refs := arrOf fun e => do
    let a ← ctor `CreatorDocs.Api.RefRec.mk 2 e
    return jsonArr [toString (← nat a[0]!), ← arrOf K a[1]!]
  let member (e : Expr) : IO String := do
    let a ← ctor `CreatorDocs.Api.MemberRec.mk 13 e
    let qual ← match ← optNat a[2]! with
      | none => pure "null"
      | some i => pure (jsonStr (← lookup ty "apiType" i))
    let types ← arrOf (fun e => do
      let t ← ctor `CreatorDocs.Api.TypeTok.mk 2 e
      return jsonArr [toString (← bool t[0]!), ← T t[1]!]) a[8]!
    let value ← match ← optNat a[12]! with
      | none => pure "null"
      | some v => pure (toString v)
    return jsonObj [("mkind", toString (← nat a[0]!)), ("key", ← K a[1]!), ("qual", qual),
      ("sep", toString (← nat a[3]!)), ("short", jsonStr (← lookup mem "apiMember" (← nat a[4]!))),
      ("tags", ← arrOf V a[5]!), ("depLen", toString (← nat a[6]!)), ("summaryLen", toString (← nat a[7]!)),
      ("types", types), ("values", ← values a[9]!), ("refs", ← refs a[10]!),
      ("overrides", ← arrOf K a[11]!), ("value", value)]
  let mut types : Array (Nat × Nat × String) := #[]
  for shard in ← appended (← value env `Gen.Api.Types.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.Api.TypeRec.mk 13 r
      let kind ← nat a[0]!
      let id ← nat a[1]!
      let json := jsonObj [("kind", toString kind), ("name", ← T a[1]!), ("file", ← T a[3]!),
        ("key", ← K a[2]!), ("inherits", ← arrOf T a[4]!), ("descendants", ← arrOf T a[5]!),
        ("tags", ← arrOf V a[7]!), ("depLen", toString (← nat a[8]!)), ("summaryLen", toString (← nat a[9]!)),
        ("values", ← values a[10]!), ("refs", ← refs a[11]!), ("members", ← arrOf member a[12]!)]
      types := types.push (kind, id, json)
  let sorted := types.qsort fun a b => a.1 < b.1 || (a.1 == b.1 && (a.2.1 < b.2.1 || (a.2.1 == b.2.1 && a.2.2 < b.2.2)))
  let set (n : Name) (tbl : Array String) : IO String := do
    return jsonArr ((← bits (← nat (← value env n)) tbl.size).map fun i => jsonStr tbl[i]!)
  let bm := `Gen.Api.Bitmaps
  let consts ← [`rootClass, `tagDeprecated, `tagService, `tagNotCreatable].mapM fun c => do
    let tbl := if c == `rootClass then ty else val
    return (c.toString, jsonStr (← lookup tbl c.toString (← nat (← value env (`Gen.Api.Consts ++ c)))))
  let allowed ← (← list (← value env `Gen.Api.Schema.allowed)).zipIdx.mapM fun (e, i) => do
    let vs ← bits (← nat e) val.size
    return jsonArr [jsonStr (← lookup node "schemaNode" i), jsonArr (vs.map fun v => jsonStr val[v]!)]
  if allowed.length != node.size then fail "Schema.allowed and schemaNode differ in length"
  -- Pages and code (M5), ordered by path.
  let mut pages : Array (String × String) := #[]
  for shard in ← appended (← value env `Gen.Pages.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.Pages.PageRec.mk 3 r
      let path ← lookup pg "page" (← nat a[0]!)
      let refs ← arrOf (fun e => do
        let x ← ctor `CreatorDocs.Pages.PageRef.mk 3 e
        return jsonArr [toString (← nat x[0]!), toString (← bool x[1]!), ← arrOf K x[2]!]) a[1]!
      let blocks ← arrOf (fun e => do
        let b ← ctor `CreatorDocs.Pages.CodeBlock.mk 2 e
        let uses ← arrOf (fun u => do
          let x ← ctor `CreatorDocs.Pages.CodeUse.mk 3 u
          return jsonArr [toString (← nat x[0]!), toString (← nat x[1]!), ← arrOf K x[2]!]) b[1]!
        return jsonObj [("owner", ← arrOf K b[0]!), ("uses", uses)]) a[2]!
      pages := pages.push (path, jsonObj [("page", jsonStr path), ("refs", refs), ("blocks", blocks)])
  let pagesSorted := pages.qsort (·.1 < ·.1)
  -- Site structure (M6), ordered by path; links by (line, serialisation).
  let tg ← table env `Gen.Names.target
  let an ← table env `Gen.Names.anchor
  let fk ← table env `Gen.Names.fmKey
  let nt ← table env `Gen.Names.navTitle
  let TG (e : Expr) : IO String := do return jsonStr (← lookup tg "target" (← nat e))
  let AN (e : Expr) : IO String := do return jsonStr (← lookup an "anchor" (← nat e))
  let sortedArr (xs : List (Nat × String)) : String :=
    jsonArr ((xs.toArray.qsort fun a b => a.1 < b.1 || (a.1 == b.1 && a.2 < b.2)).toList.map (·.2))
  let linksOf (e : Expr) : IO String := do
    let ls ← (← list e).mapM fun l => do
      let x ← ctor `CreatorDocs.Site.Link.mk 3 l
      let line ← nat x[0]!
      return (line, jsonArr [toString line, ← arrOf TG x[1]!, ← arrOf AN x[2]!])
    return sortedArr ls
  let mut site : Array (String × String) := #[]
  for shard in ← appended (← value env `Gen.Site.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.Site.SiteRec.mk 11 r
      let path ← lookup tg "target" (← nat a[0]!)
      let fm ← (← list a[7]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Site.FmEntry.mk 4 e
        let line ← nat x[0]!
        return (line, jsonArr [toString line, jsonStr (← lookup fk "fmKey" (← nat x[1]!)), toString (← nat x[2]!),
          toString (← nat x[3]!)])
      site := site.push (path, jsonObj [("file", jsonStr path), ("kind", toString (← nat a[1]!)),
        ("anchors", ← arrOf AN a[2]!), ("links", ← linksOf a[3]!), ("assets", ← linksOf a[4]!),
        ("imports", ← linksOf a[5]!), ("fm", sortedArr fm), ("prev", ← linksOf a[8]!), ("next", ← linksOf a[9]!)])
  let mut navs : Array (String × String) := #[]
  for shard in ← appended (← value env `Gen.Nav.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.Site.NavRec.mk 5 r
      let path ← lookup tg "target" (← nat a[0]!)
      let sections ← (← list a[4]!).mapM fun sec => do
        let ts ← (← list sec).mapM fun e => do
          let x ← ctor `CreatorDocs.Site.NavTitle.mk 2 e
          return (← nat x[0]!, jsonArr [toString (← nat x[0]!), jsonStr (← lookup nt "navTitle" (← nat x[1]!))])
        return ((ts.headD (0, "")).1, jsonArr (ts.map (·.2)))
      navs := navs.push (path, jsonObj [("file", jsonStr path), ("paths", ← linksOf a[1]!),
        ("sources", ← linksOf a[2]!), ("refs", ← linksOf a[3]!), ("sections", sortedArr sections)])
  let sb := `Gen.Site.Bitmaps
  let siteConsts := jsonObj [
    ("titleKey", jsonStr (← lookup fk "fmKey" (← nat (← value env `Gen.Site.Consts.titleKey)))),
    ("descriptionKey", jsonStr (← lookup fk "fmKey" (← nat (← value env `Gen.Site.Consts.descriptionKey)))),
    ("typeString", toString (← nat (← value env `Gen.Site.Consts.typeString)))]
  let fmAllowed ← (← list (← value env `Gen.Site.Schema.allowed)).zipIdx.mapM fun (e, i) => do
    return jsonArr [jsonStr (← lookup fk "fmKey" i), jsonArr ((← bits (← nat e) 32).map toString)]
  if fmAllowed.length != fk.size then fail "Site.Schema.allowed and fmKey differ in length"
  let mut targets : Array String := #[]
  for p in ← appended (zeta (← value env `Gen.Site.Targets.targets)) do
    for x in ← list (← value env p) do targets := targets.push (← TG x)
  let names (tbl : Array String) := jsonArr (tbl.toList.map jsonStr)
  IO.println <| jsonObj [
    ("commit", jsonStr commit),
    ("counts", jsonArr counts),
    ("names", jsonObj [("apiType", names ty), ("apiMember", names mem), ("apiKey", names key),
      ("schemaNode", names node), ("schemaValue", names val), ("page", names pg), ("target", names tg),
      ("anchor", names an), ("fmKey", names fk), ("navTitle", names nt)]),
    ("consts", jsonObj consts),
    ("sets", jsonObj [("definedClass", ← set (bm ++ `definedClass) ty),
      ("definedDatatype", ← set (bm ++ `definedDatatype) ty), ("definedEnum", ← set (bm ++ `definedEnum) ty),
      ("primitiveType", ← set (bm ++ `primitiveType) ty), ("definedKey", ← set (bm ++ `definedKey) key),
      ("deprecatedKey", ← set (bm ++ `deprecatedKey) key), ("serviceKey", ← set (bm ++ `serviceKey) key),
      ("notCreatableKey", ← set (bm ++ `notCreatableKey) key)]),
    ("allowed", jsonArr allowed),
    ("types", jsonArr (sorted.toList.map (·.2.2))),
    ("pages", jsonArr (pagesSorted.toList.map (·.2))),
    ("siteConsts", siteConsts),
    ("siteSets", jsonObj [("definedTarget", ← set (sb ++ `definedTarget) tg), ("sourceFile", ← set (sb ++ `sourceFile) tg),
      ("definedAnchor", ← set (sb ++ `definedAnchor) an), ("navTarget", ← set (sb ++ `navTarget) tg),
      ("fmKnown", ← set (sb ++ `fmKnown) fk)]),
    ("fmAllowed", jsonArr fmAllowed),
    ("targets", jsonArr targets.toList),
    ("site", jsonArr ((site.qsort (·.1 < ·.1)).toList.map (·.2))),
    ("nav", jsonArr ((navs.qsort (·.1 < ·.1)).toList.map (·.2)))]

end Roundtrip

def main (args : List String) : IO UInt32 := do
  try
    Roundtrip.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"roundtrip: {e}"
    return 1
