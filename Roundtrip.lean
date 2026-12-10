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
(kind, `apiType` id), ties by serialisation; pages, site files, navigation files and OpenAPI
documents by path; the links of a file by (line, serialisation), navigation sections by their
first line; in a document, `$ref`s by (line, serialisation), operations by line, id lists that are
sets (components, anchors, pages) by id. The rank witnesses (A2, S4, S7) are not part of it: the
kernel checks them.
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

/-- A list that may be an append of constants (the chunked fields of `Gen.Cloud.Specs.*`). -/
partial def elems (env : Environment) (e : Expr) : IO (List Expr) := do
  let e := zeta e.consumeMData
  if e.isAppOfArity ``HAppend.hAppend 6 then return (← elems env (e.getArg! 4)) ++ (← elems env (e.getArg! 5))
  if let .const n _ := e then return ← elems env (← value env n)
  list e

def int (e : Expr) : IO Int := do
  let e := e.consumeMData
  if e.isAppOfArity ``Int.ofNat 1 then return Int.ofNat (← nat (e.getArg! 0))
  if e.isAppOfArity ``Int.negSucc 1 then return Int.negSucc (← nat (e.getArg! 0))
  fail s!"not an Int literal: {e}"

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
  -- Open Cloud (M7), documents by path.
  let cn ← table env `Gen.Names.cloudName
  let ck ← table env `Gen.Names.cloudKey
  let CN (e : Expr) : IO String := do return jsonStr (← lookup cn "cloudName" (← nat e))
  let CK (e : Expr) : IO String := do return jsonStr (← lookup ck "cloudKey" (← nat e))
  let NS (e : Expr) : IO String := do return toString (← nat e)
  let optJ (f : Expr → IO String) (e : Expr) : IO String := do
    let e := e.consumeMData
    if e.isAppOfArity ``Option.none 1 then return "null"
    if e.isAppOfArity ``Option.some 2 then return ← f (e.getArg! 1)
    fail s!"not an Option literal: {e}"
  let byId (tblN : Array String) (what : String) (e : Expr) : IO String := do
    let ids ← (← elems env e).mapM nat
    return jsonArr ((ids.toArray.qsort (· < ·)).toList.map fun i => jsonStr (tblN.getD i s!"?{what}"))
  let decJ (e : Expr) : IO String := do
    let d ← ctor `CreatorDocs.Cloud.Dec.mk 2 e
    return jsonArr [jsonStr (toString (← int d[0]!)), jsonStr (toString (← int d[1]!))]
  let scalarJ (e : Expr) : IO String := do
    let e := e.consumeMData
    if e.isConstOf `CreatorDocs.Cloud.Scalar.null then return jsonArr [jsonStr "null"]
    if e.isAppOfArity `CreatorDocs.Cloud.Scalar.bool 1 then return jsonArr [jsonStr "bool", toString (← bool (e.getArg! 0))]
    if e.isAppOfArity `CreatorDocs.Cloud.Scalar.num 1 then
      let d ← ctor `CreatorDocs.Cloud.Dec.mk 2 (e.getArg! 0)
      return jsonArr [jsonStr "num", jsonStr (toString (← int d[0]!)), jsonStr (toString (← int d[1]!))]
    if e.isAppOfArity `CreatorDocs.Cloud.Scalar.str 1 then return jsonArr [jsonStr "str", ← CN (e.getArg! 0)]
    fail s!"not a Scalar: {e}"
  let rec jvalJ (fuel : Nat) (e : Expr) : IO String := do
    match fuel with
    | 0 => fail "JVal nested too deep"
    | fuel + 1 =>
      let e := e.consumeMData
      if e.isAppOfArity `CreatorDocs.Cloud.JVal.scalar 1 then return ← scalarJ (e.getArg! 0)
      if e.isAppOfArity `CreatorDocs.Cloud.JVal.arr 1 then
        return jsonArr [jsonStr "arr", jsonArr (← (← list (e.getArg! 0)).mapM (jvalJ fuel))]
      if e.isAppOfArity `CreatorDocs.Cloud.JVal.obj 1 then
        let kvs ← (← list (e.getArg! 0)).mapM fun kv => do
          let p ← ctor ``Prod.mk 4 kv
          return jsonArr [← CN p[2]!, ← jvalJ fuel p[3]!]
        return jsonArr [jsonStr "obj", jsonArr kvs]
      fail s!"not a JVal: {e}"
  let namedJ (e : Expr) : IO String := do
    let x ← ctor `CreatorDocs.Cloud.Named.mk 2 e
    return jsonArr [toString (← nat x[0]!), ← CN x[1]!]
  let mut specs : Array (String × String) := #[]
  for shard in ← appended (← value env `Gen.Cloud.all) do
    for r in ← list (← value env shard) do
      let a ← ctor `CreatorDocs.Cloud.SpecRec.mk 10 r
      let path ← lookup tg "target" (← nat a[0]!)
      let refs ← (← elems env a[3]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Cloud.SpecRef.mk 4 e
        let line ← nat x[0]!
        return (line, jsonArr [toString line, ← CK x[1]!, ← NS x[2]!, ← NS x[3]!])
      let ops ← (← elems env a[5]!).mapM fun e => do
        let o ← ctor `CreatorDocs.Cloud.OpRec.mk 12 e
        let line ← nat o[0]!
        let sec ← arrOf (fun e => do
          let x ← ctor `CreatorDocs.Cloud.SecReq.mk 3 e
          return jsonArr [toString (← nat x[0]!), ← CN x[1]!, ← arrOf CN x[2]!]) o[7]!
        return (line, jsonObj [("line", toString line), ("key", ← CK o[1]!), ("opId", ← optJ CN o[2]!),
          ("method", ← NS o[3]!), ("segs", ← arrOf CN o[4]!), ("tmpl", ← arrOf CN o[5]!), ("decl", ← arrOf namedJ o[6]!),
          ("security", sec), ("responses", ← arrOf namedJ o[8]!), ("tags", ← arrOf CN o[9]!),
          ("name", ← optJ CN o[10]!), ("anchors", ← byId an "anchor" o[11]!)])
      let schemes ← (← elems env a[6]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Cloud.SchemeRec.mk 3 e
        return jsonArr [← CN x[0]!, toString (← bool x[1]!), ← arrOf CN x[2]!]
      let tags ← (← elems env a[7]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Cloud.TagRec.mk 3 e
        return jsonArr [toString (← nat x[0]!), ← CN x[1]!, ← arrOf CN x[2]!]
      let examples ← (← elems env a[8]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Cloud.Example.mk 4 e
        return jsonArr [toString (← nat x[0]!), ← CK x[1]!, ← NS x[2]!, ← jvalJ 100 x[3]!]
      let nodes ← (← elems env a[9]!).mapM fun e => do
        let x ← ctor `CreatorDocs.Cloud.Schema.mk 14 e
        let props ← (← list x[4]!).mapM fun kv => do
          let p ← ctor ``Prod.mk 4 kv
          return jsonArr [← CN p[2]!, ← NS p[3]!]
        return jsonObj [("types", ← arrOf NS x[0]!), ("nullable", toString (← bool x[1]!)),
          ("hasEnum", toString (← bool x[2]!)), ("enum", ← arrOf scalarJ x[3]!), ("props", jsonArr props),
          ("required", ← arrOf CN x[5]!), ("closed", toString (← bool x[6]!)), ("addl", ← optJ NS x[7]!),
          ("items", ← optJ NS x[8]!), ("minimum", ← optJ decJ x[9]!), ("maximum", ← optJ decJ x[10]!),
          ("allOf", ← arrOf NS x[11]!), ("anyOf", ← arrOf NS x[12]!), ("oneOf", ← arrOf NS x[13]!)]
      specs := specs.push (path, jsonObj [("file", jsonStr path), ("pages", ← byId tg "target" a[1]!),
        ("version", ← namedJ a[2]!), ("refs", sortedArr refs), ("components", ← byId ck "cloudKey" a[4]!),
        ("ops", sortedArr ops), ("schemes", jsonArr schemes), ("tags", jsonArr tags),
        ("examples", jsonArr examples), ("nodes", jsonArr nodes)])
  -- Facts and rule models (M8).
  let fa ← table env `Gen.Names.fact
  let FA (e : Expr) : IO String := do return jsonStr (← lookup fa "fact" (← nat e))
  let optDecJ (e : Expr) : IO String := do
    let e := e.consumeMData
    if e.isAppOfArity ``Option.some 2 then decJ (e.getArg! 1) else pure "null"
  let constName (e : Expr) : IO String := do
    match e.consumeMData.getAppFn with
    | .const n _ =>
      -- `ToDec.toDec c` (bindings) or `c` (predicates): the model constant.
      if n == `CreatorDocs.Models.ToDec.toDec then
        let .const c _ := e.consumeMData.getAppArgs.back!.consumeMData | fail s!"not a constant: {e}"
        return jsonStr c.toString
      return jsonStr n.toString
    | _ => fail s!"not a constant: {e}"
  let mentionsJ ← (← elems env (← value env `Gen.Facts.Mentions.records)).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.Mention.mk 5 e
    let sb := x[4]!.consumeMData
    return jsonArr [← TG x[0]!, toString (← nat x[1]!), ← FA x[2]!, ← decJ x[3]!,
      ← if sb.isAppOfArity ``Option.some 2 then FA (sb.getArg! 1) else pure "null"]
  let relationsJ ← (← elems env (← value env `Gen.Facts.Relations.records)).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.Relation.mk 4 e
    return jsonArr [← FA x[0]!, ← TG x[1]!, toString (← nat x[2]!), ← arrOf optDecJ x[3]!]
  let quotesJ ← (← elems env (← value env `Gen.Facts.Quotes.records)).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.Quote.mk 3 e
    return jsonArr [← FA x[0]!, ← TG x[1]!, toString (← nat x[2]!)]
  let apisJ ← (← elems env (← value env `Gen.Facts.Apis.records)).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.ApiReq.mk 3 e
    return jsonArr [← K x[0]!, ← arrOf FA x[1]!, ← arrOf FA x[2]!]
  let pairs (n : Name) (f g : Expr → IO String) : IO String := do
    return jsonArr (← (← list (zeta (← value env n))).mapM fun e => do
      let p ← ctor ``Prod.mk 4 e
      return jsonArr [← f p[2]!, ← g p[3]!])
  let bindingsJ ← (← list (zeta (← value env `Gen.Facts.Bindings.bindings))).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.Binding.mk 3 e
    return jsonArr [← FA x[0]!, toString (← nat x[1]!), ← constName x[2]!]
  let predicatesJ ← (← list (zeta (← value env `Gen.Facts.Bindings.predicates))).mapM fun e => do
    let x ← ctor `CreatorDocs.Facts.Predicate.mk 3 e
    return jsonArr [← FA x[0]!, toString (← nat x[1]!), ← constName x[2]!]
  let factsJ := jsonObj [("mentions", jsonArr mentionsJ), ("relations", jsonArr relationsJ),
    ("quotes", jsonArr quotesJ), ("apis", jsonArr apisJ),
    ("sources", ← pairs `Gen.Facts.Subjects.sources FA TG), ("references", ← pairs `Gen.Facts.Env.references FA decJ),
    ("bindings", jsonArr bindingsJ), ("predicates", jsonArr predicatesJ)]
  let cb := `Gen.Cloud.Bitmaps
  let names (tbl : Array String) := jsonArr (tbl.toList.map jsonStr)
  IO.println <| jsonObj [
    ("commit", jsonStr commit),
    ("counts", jsonArr counts),
    ("names", jsonObj [("apiType", names ty), ("apiMember", names mem), ("apiKey", names key),
      ("schemaNode", names node), ("schemaValue", names val), ("page", names pg), ("target", names tg),
      ("anchor", names an), ("fmKey", names fk), ("navTitle", names nt), ("cloudName", names cn),
      ("cloudKey", names ck), ("fact", names fa)]),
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
    ("nav", jsonArr ((navs.qsort (·.1 < ·.1)).toList.map (·.2))),
    ("cloudSets", jsonObj [("supportedVersion", ← set (cb ++ `supportedVersion) cn), ("validCode", ← set (cb ++ `validCode) cn),
      ("successCode", ← set (cb ++ `successCode) cn), ("definedComponent", ← set (cb ++ `definedComponent) ck),
      ("opTarget", ← set (cb ++ `opTarget) tg), ("opAnchor", ← set (cb ++ `opAnchor) an)]),
    ("cloudOps", jsonArr (← (← list (zeta (← value env `Gen.Cloud.Env.ops))).mapM fun e => do
      let x ← ctor `CreatorDocs.Cloud.OpKey.mk 5 e
      return jsonArr [← TG x[0]!, ← CN x[1]!, ← CK x[2]!, ← NS x[3]!, ← arrOf CN x[4]!])),
    ("cloud", jsonArr ((specs.qsort (·.1 < ·.1)).toList.map (·.2))),
    ("facts", factsJ)]

end Roundtrip

def main (args : List String) : IO UInt32 := do
  try
    Roundtrip.run (args.headD ".")
    return 0
  catch e =>
    IO.eprintln s!"roundtrip: {e}"
    return 1
