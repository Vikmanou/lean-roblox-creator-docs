import CreatorDocs.Kernel.Bitmap
import CreatorDocs.Kernel.Scan
import CreatorDocs.Cloud.Records
import CreatorDocs.Site.Records
import CreatorDocs.Checks.Site

/-!
# Open Cloud checks (MILESTONE.md M7: O0–O7)

Each check is `scan` of a per-record function over the `SpecRec`s of one OpenAPI document
(D10); O7 runs over the site records (M6), whose links include those of the documents' text.
Every result element is an `At ⟨file, line, id⟩`. Bitmap parameters come from spec/cloud.json
(`supportedVersion`, `validCode`, `successCode`) or are tied to the records by the theorems of
`Results.Cloud.Bitmaps` (`definedComponent`, `opTarget`, `opAnchor`, and the O2 index
`Gen.Cloud.Env.ops`).
-/
namespace CreatorDocs.Checks
open CreatorDocs.Site CreatorDocs.Cloud

/-! ## O0: versions -/

/-- O0: documents whose `openapi` version is not one spec/cloud.json supports. -/
def specVersionUnsupportedOf (supported : Nat) (s : SpecRec) : List At :=
  if Bitmap.mem supported s.version.name then [] else [⟨s.file, s.version.line, s.version.name⟩]
def specVersionUnsupported (supported : Nat) := scan (specVersionUnsupportedOf supported)
theorem specVersionUnsupported_append (v as bs) :
    specVersionUnsupported v (as ++ bs) = specVersionUnsupported v as ++ specVersionUnsupported v bs :=
  scan_append ..

/-! ## O1: `$ref`s -/

/-- O1: `$ref`s to no component the document defines. -/
def specRefUnresolvedOf (defined : Nat) (s : SpecRec) : List At :=
  (s.refs.filter fun r => !Bitmap.mem defined r.key).map fun r => ⟨s.file, r.line, r.key⟩
def specRefUnresolved (defined : Nat) := scan (specRefUnresolvedOf defined)
theorem specRefUnresolved_append (d as bs) :
    specRefUnresolved d (as ++ bs) = specRefUnresolved d as ++ specRefUnresolved d bs := scan_append ..

/-- O1: `$ref`s in a position that expects one component type (a schema, a parameter, …) that
point to another. -/
def specRefKindMismatchOf (s : SpecRec) : List At :=
  (s.refs.filter fun r => r.want != 9 && r.want != r.got).map fun r => ⟨s.file, r.line, r.key⟩
def specRefKindMismatch := scan specRefKindMismatchOf
theorem specRefKindMismatch_append (as bs) :
    specRefKindMismatch (as ++ bs) = specRefKindMismatch as ++ specRefKindMismatch bs := scan_append ..

/-! ## O2: operation identity -/

/-- The operations whose `operationId` an earlier operation of the list already has. -/
def repeatedIds (seen : List Nat) : List OpRec → List OpRec
  | [] => []
  | o :: os => match o.opId with
    | some i => if seen.contains i then o :: repeatedIds seen os else repeatedIds (i :: seen) os
    | none => repeatedIds seen os

/-- O2: an `operationId` repeated within one document. -/
def operationIdDuplicateOf (s : SpecRec) : List At :=
  (repeatedIds [] s.ops).map fun o => ⟨s.file, o.line, o.opId.getD 0⟩
def operationIdDuplicate := scan operationIdDuplicateOf
theorem operationIdDuplicate_append (as bs) :
    operationIdDuplicate (as ++ bs) = operationIdDuplicate as ++ operationIdDuplicate bs := scan_append ..

/-- `xs` ends with `ys`. -/
def endsWith (xs ys : List Nat) : Bool := ys.reverse.isPrefixOf xs.reverse

/-- Two operations of different documents with one `operationId` are the same operation: the
same method, and one path ends with the other (a per-API document omits the aggregate's prefix). -/
def sameOp (a b : OpKey) : Bool := a.method == b.method && (endsWith a.segs b.segs || endsWith b.segs a.segs)

/-- O2: an `operationId` that another document gives to a different operation. -/
def operationIdConflictOf (index : List OpKey) (s : SpecRec) : List At :=
  s.opKeys.filterMap fun k =>
    if index.any (fun j => j.opId == k.opId && j.file != k.file && !sameOp j k) then
      some ⟨s.file, (s.ops.find? (·.key == k.key)).elim 0 (·.line), k.opId⟩ else none
def operationIdConflict (index : List OpKey) := scan (operationIdConflictOf index)
theorem operationIdConflict_append (i as bs) :
    operationIdConflict i (as ++ bs) = operationIdConflict i as ++ operationIdConflict i bs := scan_append ..

/-- The anchor names of the operations with tag `t`. -/
def tagOps (s : SpecRec) (t : Nat) : List Nat := s.ops.filterMap fun o => if o.tags.contains t then o.name else none

/-- O2: a tag's `x-roblox-tag-info.ordering` lists an operation the tag does not have, or misses
one it has. -/
def tagOrderingMismatchOf (s : SpecRec) : List At :=
  s.tags.flatMap fun t =>
    let ops := tagOps s t.name
    ((t.ordering.filter fun n => !ops.contains n).map fun n => ⟨s.file, t.line, n⟩) ++
      ((ops.filter fun n => !t.ordering.contains n).map fun n => ⟨s.file, t.line, n⟩)
def tagOrderingMismatch := scan tagOrderingMismatchOf
theorem tagOrderingMismatch_append (as bs) :
    tagOrderingMismatch (as ++ bs) = tagOrderingMismatch as ++ tagOrderingMismatch bs := scan_append ..

/-! ## O3: path parameters -/

/-- O3: a `{x}` of a path with no declared `in: path` parameter `x`. -/
def pathParamUndeclaredOf (s : SpecRec) : List At :=
  s.ops.flatMap fun o => (o.tmpl.filter fun x => !o.decl.any (·.name == x)).map fun x => ⟨s.file, o.line, x⟩
def pathParamUndeclared := scan pathParamUndeclaredOf
theorem pathParamUndeclared_append (as bs) :
    pathParamUndeclared (as ++ bs) = pathParamUndeclared as ++ pathParamUndeclared bs := scan_append ..

/-- O3: a declared `in: path` parameter that the path has no `{x}` for. -/
def pathParamUnusedOf (s : SpecRec) : List At :=
  s.ops.flatMap fun o => (o.decl.filter fun d => !o.tmpl.contains d.name).map fun d => ⟨s.file, d.line, d.name⟩
def pathParamUnused := scan pathParamUnusedOf
theorem pathParamUnused_append (as bs) :
    pathParamUnused (as ++ bs) = pathParamUnused as ++ pathParamUnused bs := scan_append ..

/-! ## O4: security -/

def schemeOf (s : SpecRec) (n : Nat) : Option SchemeRec := s.schemes.find? (·.name == n)

def securityReqs (s : SpecRec) : List SecReq := s.ops.flatMap (·.security)

/-- O4: a security requirement naming a scheme the document does not define. -/
def securitySchemeUndefinedOf (s : SpecRec) : List At :=
  ((securityReqs s).filter fun r => (schemeOf s r.scheme).isNone).map fun r => ⟨s.file, r.line, r.scheme⟩
def securitySchemeUndefined := scan securitySchemeUndefinedOf
theorem securitySchemeUndefined_append (as bs) :
    securitySchemeUndefined (as ++ bs) = securitySchemeUndefined as ++ securitySchemeUndefined bs :=
  scan_append ..

/-- O4: scopes in a requirement for a scheme that is not OAuth 2 (OpenAPI 3.0: "For other
security scheme types, the array MUST be empty"). -/
def securityScopeInvalidOf (s : SpecRec) : List At :=
  (securityReqs s).flatMap fun r => match schemeOf s r.scheme with
    | some sc => if sc.oauth2 then [] else r.scopes.map fun x => ⟨s.file, r.line, x⟩
    | none => []
def securityScopeInvalid := scan securityScopeInvalidOf
theorem securityScopeInvalid_append (as bs) :
    securityScopeInvalid (as ++ bs) = securityScopeInvalid as ++ securityScopeInvalid bs := scan_append ..

/-- O4: an OAuth 2 scope that the scheme's flows do not declare. -/
def securityScopeUndeclaredOf (s : SpecRec) : List At :=
  (securityReqs s).flatMap fun r => match schemeOf s r.scheme with
    | some sc => if sc.oauth2 then (r.scopes.filter fun x => !sc.scopes.contains x).map fun x => ⟨s.file, r.line, x⟩ else []
    | none => []
def securityScopeUndeclared := scan securityScopeUndeclaredOf
theorem securityScopeUndeclared_append (as bs) :
    securityScopeUndeclared (as ++ bs) = securityScopeUndeclared as ++ securityScopeUndeclared bs :=
  scan_append ..

/-! ## O5: responses -/

/-- O5: a response code that is neither a registered HTTP status, a range `1XX`–`5XX` nor
`default` (spec/cloud.json). -/
def responseCodeInvalidOf (valid : Nat) (s : SpecRec) : List At :=
  s.ops.flatMap fun o => (o.responses.filter fun r => !Bitmap.mem valid r.name).map fun r => ⟨s.file, r.line, r.name⟩
def responseCodeInvalid (valid : Nat) := scan (responseCodeInvalidOf valid)
theorem responseCodeInvalid_append (v as bs) :
    responseCodeInvalid v (as ++ bs) = responseCodeInvalid v as ++ responseCodeInvalid v bs := scan_append ..

/-- O5 (conjecture, D22): an operation that declares no success (`2xx`) response. -/
def successResponseMissingOf (success : Nat) (s : SpecRec) : List At :=
  (s.ops.filter fun o => !o.responses.any (Bitmap.mem success ·.name)).map fun o => ⟨s.file, o.line, o.key⟩
def successResponseMissing (success : Nat) := scan (successResponseMissingOf success)
theorem successResponseMissing_append (v as bs) :
    successResponseMissing v (as ++ bs) = successResponseMissing v as ++ successResponseMissing v bs :=
  scan_append ..

/-! ## O6: examples -/

/-- `a ≤ b` for decimals. -/
def _root_.CreatorDocs.Cloud.Dec.le (a b : Dec) : Bool :=
  let e := min a.e b.e
  a.m * 10 ^ (a.e - e).toNat ≤ b.m * 10 ^ (b.e - e).toNat

/-- The type codes a value has: an integral number is both `number` and `integer`. -/
def _root_.CreatorDocs.Cloud.JVal.typeCodes : JVal → List Nat
  | .scalar .null => []
  | .scalar (.bool _) => [3]
  | .scalar (.num d) => if 0 ≤ d.e then [1, 2] else [1]
  | .scalar (.str _) => [0]
  | .arr _ => [4]
  | .obj _ => [5]

def schemaTypeOk (s : Schema) (v : JVal) : Bool := s.types.isEmpty || s.types.any v.typeCodes.contains

/-- `v` conforms to schema node `i` (a JSON Schema subset, D33), within `fuel` nested steps. -/
def conforms (nodes : List Schema) : Nat → Nat → JVal → Bool
  | 0, _, _ => false
  | fuel + 1, i, v =>
    let s := nodes.getD i default
    (s.allOf.all fun j => conforms nodes fuel j v) &&
    (s.anyOf.isEmpty || s.anyOf.any fun j => conforms nodes fuel j v) &&
    (s.oneOf.isEmpty || (s.oneOf.filter fun j => conforms nodes fuel j v).length == 1) &&
    match v with
    | .scalar .null => (s.nullable || s.types.isEmpty) && (!s.hasEnum || s.nullable || s.enum.contains .null)
    | .scalar x =>
      schemaTypeOk s v && (!s.hasEnum || s.enum.contains x) &&
      match x with
      | .num d => (s.minimum.all fun lo => lo.le d) && (s.maximum.all fun hi => d.le hi)
      | _ => true
    | .arr xs => schemaTypeOk s v && !s.hasEnum && s.items.all fun j => xs.all fun w => conforms nodes fuel j w
    | .obj kvs =>
      schemaTypeOk s v && !s.hasEnum && (s.required.all fun k => kvs.any (·.1 == k)) &&
      kvs.all fun (k, w) => match s.props.lookup k with
        | some j => conforms nodes fuel j w
        | none => !s.closed && s.addl.all fun j => conforms nodes fuel j w

/-- Nesting bound for `conforms` (the extractor rejects examples nested deeper than 60). -/
def exampleFuel : Nat := 64

/-- O6: an example or default value that does not conform to its schema. -/
def exampleInvalidOf (s : SpecRec) : List At :=
  (s.examples.filter fun x => !conforms s.nodes exampleFuel x.node x.value).map fun x => ⟨s.file, x.line, x.key⟩
def exampleInvalid := scan exampleInvalidOf
theorem exampleInvalid_append (as bs) :
    exampleInvalid (as ++ bs) = exampleInvalid as ++ exampleInvalid bs := scan_append ..

/-! ## O7: operation anchors -/

/-- O7: links with a fragment that resolve to an Open Cloud reference page or OpenAPI document
(`opTarget`) whose operations have no such anchor (`opAnchor`). -/
def opAnchorUnresolvedOf (defined opTarget opAnchor : Nat) (r : SiteRec) : List At :=
  r.links.filterMap fun l => match anchorOf defined l with
    | some (t, a) => if Bitmap.mem opTarget t && !Bitmap.mem opAnchor a then some ⟨r.file, l.line, a⟩ else none
    | none => none
def opAnchorUnresolved (defined opTarget opAnchor : Nat) := scan (opAnchorUnresolvedOf defined opTarget opAnchor)
theorem opAnchorUnresolved_append (d t a as bs) :
    opAnchorUnresolved d t a (as ++ bs) = opAnchorUnresolved d t a as ++ opAnchorUnresolved d t a bs :=
  scan_append ..

/-! ## Meaning -/

/-- **O1, meaning.** With no unresolved `$ref`, every `$ref` of every document names a defined
component. -/
theorem specRefUnresolved_nil {defined : Nat} {ss : List SpecRec} (h : specRefUnresolved defined ss = []) :
    ∀ s ∈ ss, ∀ r ∈ s.refs, Bitmap.mem defined r.key = true := by
  intro s hs r hr
  have h' := scan_eq_nil h s hs
  simp only [specRefUnresolvedOf, List.map_eq_nil_iff, List.filter_eq_nil_iff] at h'
  simpa using h' r hr

/-- **O3, meaning.** With neither O3 fault, the template parameters of every path are exactly
its declared path parameters (as sets). -/
theorem pathParams_match {ss : List SpecRec} (h₁ : pathParamUndeclared ss = []) (h₂ : pathParamUnused ss = []) :
    ∀ s ∈ ss, ∀ o ∈ s.ops, ∀ x, x ∈ o.tmpl ↔ x ∈ o.decl.map (·.name) := by
  intro s hs o ho x
  have a := scan_eq_nil h₁ s hs
  have b := scan_eq_nil h₂ s hs
  simp only [pathParamUndeclaredOf, pathParamUnusedOf, List.flatMap_eq_nil_iff, List.map_eq_nil_iff,
    List.filter_eq_nil_iff] at a b
  constructor
  · intro hx
    have := a o ho x hx
    simp only [Bool.not_eq_eq_eq_not, Bool.not_true, Bool.not_eq_false, List.any_eq_true, beq_iff_eq] at this
    obtain ⟨d, hd, rfl⟩ := this
    exact List.mem_map.2 ⟨d, hd, rfl⟩
  · intro hx
    obtain ⟨d, hd, rfl⟩ := List.mem_map.1 hx
    simpa using b o ho d hd

end CreatorDocs.Checks
