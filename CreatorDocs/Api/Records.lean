/-!
# Engine API records (the shape of `Gen/Api/Types/**`)

One `TypeRec` per file of `content/en-us/reference/engine/<kind>/<File>.yaml`, holding its
members. Every field is an interned id (`Gen.Names.*`, MILESTONE.md D6), a length, a small
code, or a list of those; no strings reach the kernel. Codes:

* type kind (`TypeRec.kind`): 0 class, 1 datatype, 2 enum, 3 global, 4 library;
* member kind (`MemberRec.mkind`): 0 property, 1 method, 2 event, 3 callback, 4 function,
  5 constructor, 6 constant, 7 math operation, 8 enum item;
* separator (`MemberRec.sep`): 0 none, 1 `.`, 2 `:`;
* reference field (`RefRec.field`): 0 summary (including parameter and return summaries),
  1 description, 2 deprecation message.
-/
namespace CreatorDocs.Api

/-- A name mentioned by a type string; `enumQual` when written `Enum.<name>`. -/
structure TypeTok where
  enumQual : Bool
  /-- `apiType` id. -/
  name : Nat
  deriving DecidableEq, Repr

/-- A string value at a schema node with a closed `enum` (A11). -/
structure SchemaVal where
  /-- `schemaNode` id. -/
  node : Nat
  /-- `schemaValue` id. -/
  value : Nat
  deriving DecidableEq, Repr

/-- An inline API reference such as `` `Class.Part.Size` `` (A12, A13). -/
structure RefRec where
  field : Nat
  /-- `apiKey` ids: the literal target first, then for a member of a defined class the same
  member on each ancestor, nearest first. The reference resolves iff one of them is defined. -/
  cands : List Nat
  deriving DecidableEq, Repr

structure MemberRec where
  mkind : Nat
  /-- `apiKey` id of `<kind>:<File>.<short>`. -/
  key : Nat
  /-- `apiType` id of the owner prefix of the declared name, if it has one. -/
  qual : Option Nat
  sep : Nat
  /-- `apiMember` id of the name without its prefix. -/
  short : Nat
  /-- `schemaValue` ids of `tags`. -/
  tags : List Nat
  /-- Trimmed length of `deprecation_message` (0 if absent). -/
  depLen : Nat
  /-- Trimmed length of `summary` (0 if absent). -/
  summaryLen : Nat
  /-- Names mentioned by the member's type strings (A4). -/
  types : List TypeTok
  values : List SchemaVal
  refs : List RefRec
  /-- For class members: `apiKey` ids of the same name on each proper ancestor, nearest first. -/
  overrides : List Nat
  /-- Enum items: `value`. -/
  value : Option Nat
  deriving DecidableEq, Repr

structure TypeRec where
  kind : Nat
  /-- `apiType` id of the declared `name`. -/
  id : Nat
  /-- `apiKey` id of `<kind>:<File>`. -/
  key : Nat
  /-- `apiType` id of the file's base name (A10). -/
  file : Nat
  /-- `apiType` ids of `inherits` (classes). -/
  inherits : List Nat
  /-- `apiType` ids of `descendants` (classes). -/
  descendants : List Nat
  /-- A2 witness: for classes, a rank strictly larger than that of every defined parent. -/
  rank : Nat
  tags : List Nat
  depLen : Nat
  summaryLen : Nat
  values : List SchemaVal
  refs : List RefRec
  members : List MemberRec
  deriving Repr

end CreatorDocs.Api

namespace CreatorDocs.Api

/-! ## Result elements of the checks -/

/-- A4: member `src` (`apiKey`) mentions a type name that does not resolve. -/
structure TypeFault where
  src : Nat
  tok : TypeTok
  deriving DecidableEq, Repr

/-- A11: entity `src` (`apiKey`) has a value outside its schema enum. -/
structure ValueFault where
  src : Nat
  val : SchemaVal
  deriving DecidableEq, Repr

end CreatorDocs.Api
