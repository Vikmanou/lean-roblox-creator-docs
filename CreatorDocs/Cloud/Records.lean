/-!
# Open Cloud records (the shape of `Gen/Cloud/**`)

One `SpecRec` per OpenAPI document (`content/**/*.json` with a top-level `openapi` key). Every
name is an interned id: `cloudName` for operation ids, parameter, scheme, scope and tag names,
response codes, versions, path segments and the strings of example values; `cloudKey` for
`$ref` targets, component keys, operation keys `<METHOD> <path>` and example locations; `target`
and `anchor` (the site tables, M6) for files, routes and operation anchors. The extraction rules
are MILESTONE.md D33.

Codes:
* component types (`SpecRef.want`, `SpecRef.got`): the order of the OpenAPI 3.0 Components Object
  (0 schemas, 1 responses, 2 parameters, 3 examples, 4 requestBodies, 5 headers,
  6 securitySchemes, 7 links, 8 callbacks); 9 none expected / not a component.
* `OpRec.method`: 0 get, 1 put, 2 post, 3 delete, 4 options, 5 head, 6 patch, 7 trace.
* `Schema.types`: 0 string, 1 number, 2 integer, 3 boolean, 4 array, 5 object, 6 other.
-/
namespace CreatorDocs.Cloud

/-- A JSON number `m · 10^e`, canonical (no trailing zeros in `m`; `e = 0` for zero). -/
structure Dec where
  m : Int
  e : Int
  deriving DecidableEq, Repr

/-- A JSON scalar; strings by `cloudName` id. -/
inductive Scalar where
  | null
  | bool (b : Bool)
  | num (d : Dec)
  | str (s : Nat)
  deriving DecidableEq, Repr

/-- A JSON value; object keys by `cloudName` id, in document order, unique. -/
inductive JVal where
  | scalar (s : Scalar)
  | arr (xs : List JVal)
  | obj (kvs : List (Nat × JVal))
  deriving Repr

/-- A schema object an example must conform to (the JSON Schema subset of O6). Children are
indices into the spec's `nodes`; `$ref`s are already followed. -/
structure Schema where
  /-- Allowed type codes; empty: any type. -/
  types : List Nat
  nullable : Bool
  /-- `enum` is present. -/
  hasEnum : Bool
  enum : List Scalar
  props : List (Nat × Nat)
  required : List Nat
  /-- `additionalProperties: false`. -/
  closed : Bool
  addl : Option Nat
  items : Option Nat
  minimum : Option Dec
  maximum : Option Dec
  allOf : List Nat
  anyOf : List Nat
  oneOf : List Nat
  deriving Repr, Inhabited

/-- An `example`, `default` or `examples.*.value` and the schema node it must conform to. -/
structure Example where
  line : Nat
  /-- `cloudKey` id: `<file>#<JSON pointer>` of the value. -/
  key : Nat
  node : Nat
  value : JVal
  deriving Repr

/-- A `$ref`: its target (`cloudKey`), the component type its position expects and the one its
pointer names. -/
structure SpecRef where
  line : Nat
  key : Nat
  want : Nat
  got : Nat
  deriving DecidableEq, Repr

/-- A named thing at a line (a declared path parameter, a response code). -/
structure Named where
  line : Nat
  name : Nat
  deriving DecidableEq, Repr

/-- A security requirement entry: scheme and scopes (`cloudName`). -/
structure SecReq where
  line : Nat
  scheme : Nat
  scopes : List Nat
  deriving DecidableEq, Repr

structure OpRec where
  line : Nat
  /-- `cloudKey` id `<METHOD> <path>`. -/
  key : Nat
  opId : Option Nat
  method : Nat
  /-- Path segments (`cloudName`) with template parameter names erased (`{}`) and without a `#…`
  disambiguator: the operation's shape, compared across documents (O2). -/
  segs : List Nat
  /-- Template parameters `{x}` of the path, in order. -/
  tmpl : List Nat
  /-- Declared `in: path` parameters (operation and path item). -/
  decl : List Named
  security : List SecReq
  /-- Response codes (`cloudName`, e.g. `200`, `default`, `2XX`). -/
  responses : List Named
  tags : List Nat
  /-- The operation's anchor name (`cloudName`): the fragment of `externalDocs.url`, else the
  `operationId`. -/
  name : Option Nat
  /-- `anchor` ids `<page>#<name>` of the pages that render it (feature and domain routes, the
  document itself). -/
  anchors : List Nat
  deriving DecidableEq, Repr

structure SchemeRec where
  name : Nat
  oauth2 : Bool
  /-- Scopes its flows declare. -/
  scopes : List Nat
  deriving DecidableEq, Repr

/-- A tag with an `x-roblox-tag-info.ordering` (anchor names, `cloudName`). -/
structure TagRec where
  line : Nat
  name : Nat
  ordering : List Nat
  deriving DecidableEq, Repr

structure SpecRec where
  /-- `target` id of the document. -/
  file : Nat
  /-- `target` ids of the reference pages generated from it (navigation `cloudfeature` and
  `clouddomain` routes, MILESTONE.md D32). -/
  pages : List Nat
  version : Named
  refs : List SpecRef
  /-- `cloudKey` ids of the components the document defines (`<file>#/components/<type>/<name>`). -/
  components : List Nat
  ops : List OpRec
  schemes : List SchemeRec
  tags : List TagRec
  examples : List Example
  nodes : List Schema
  deriving Repr

/-- What O2 compares across documents: one entry per operation with an `operationId`. -/
structure OpKey where
  file : Nat
  opId : Nat
  key : Nat
  method : Nat
  segs : List Nat
  deriving DecidableEq, Repr

def SpecRec.opKeys (s : SpecRec) : List OpKey :=
  s.ops.filterMap fun o => o.opId.map fun i => ⟨s.file, i, o.key, o.method, o.segs⟩

end CreatorDocs.Cloud
