/-!
# Typed faults

A fault is produced by a named check over one shard. Its *family* groups checks by source
area; its *kind* says which rule was broken. `Status` is assigned in triage: a `defect` is an
error in creator-docs; `byDesign` must cite a justification in `Allow.lean`; a `counterexample`
refutes a conjecture, which is not a rule Roblox states. Extractor bugs are fixed and re-run,
never recorded.
-/
namespace CreatorDocs

/-- The check families, grouping checks by source area. -/
inductive Family where
  | api | pages | code | site | cloud | facts | models
  deriving DecidableEq, Repr

/-- One constructor per check output kind. Each is computed by the `CreatorDocs.Checks`
definition of the same name. -/
inductive FaultKind where
  | inheritsMissing          -- A1: an `inherits` target is not a defined class
  | multiParent              -- A2: a class has more than one parent
  | rankViolation            -- A2: a parent edge that could close a cycle
  | extraRoot                -- A2: a parentless class other than the root
  | descendantNotChild       -- A3: `descendants` lists a class that does not inherit from it
  | childNotListed           -- A3: a direct child missing from `descendants`
  | typeUnresolved           -- A4: a type name that is no class, datatype, enum or primitive
  | deprecatedNoMessage      -- A5: tagged `Deprecated` without a deprecation message
  | messageNotDeprecated     -- A5: a deprecation message without the `Deprecated` tag
  | memberPrefix             -- A6: a member name without its owner prefix
  | duplicateMember          -- A7: a member name defined twice in one type
  | memberOverride           -- A7 listing, as a conjecture: a class member that redefines an ancestor's member
  | duplicateItemName        -- A8: an enum item name repeated in its enum
  | duplicateItemValue       -- A8: an enum item value repeated in its enum
  | emptySummary             -- A9: an empty summary
  | fileNameMismatch         -- A10: file name ≠ declared name
  | schemaValueInvalid       -- A11: a value outside its schema enum
  | deprecationRefUnresolved -- A12: a reference in a deprecation message that resolves to nothing
  | deprecationRefDeprecated -- A12: a deprecation message that points to another deprecated API
  | refUnresolved            -- A13: a reference in a summary or description that resolves to nothing
  | serviceCreatable         -- A14 conjecture: a `Service` that is not `NotCreatable`
  | serviceSubclassed        -- A14 conjecture: a class that inherits from a `Service`
  | deprecatedTypeLiveMember -- A14 conjecture: a member of a deprecated type that is not deprecated
  | pageRefUnresolved        -- P1: an inline API reference in a page that resolves to nothing
  | pageRefDeprecated        -- P2: a page reference to a deprecated API outside a deprecation context
  | getServiceNotService     -- P3: `GetService("X")` where X is not a class tagged `Service`
  | instanceNewNotCreatable  -- P4: `Instance.new("X")` where X is undefined or `NotCreatable`
  | enumUnresolved           -- P5: `Enum.A` / `Enum.A.B` in code that resolves to nothing
  | codeMemberUnresolved     -- P6: a member of a receiver of known type that resolves to nothing
  | codeDeprecated           -- P7: code that uses a deprecated API
  | linkUnresolved           -- S1: a link that resolves to no file and no route
  | anchorUnresolved         -- S2: a link to an anchor its target page does not define
  | assetMissing             -- S3: an image or media file that does not exist
  | importMissing            -- S4: an MDX import of a file that does not exist
  | importCycle              -- S4: an import edge that could close a cycle
  | navPathMissing           -- S5: a navigation route that resolves to nothing
  | navSourceMissing         -- S5: a navigation `source:` file that does not exist
  | navFileMissing           -- S5: a reference to a navigation file that does not exist
  | orphanPage               -- S6 conjecture: a page that no navigation entry reaches
  | prevNextMissing          -- S7: a `prev`/`next` route that resolves to nothing
  | prevNextNotMutual        -- S7 conjecture: `A.next = B` without `B.prev = A` (or the converse)
  | sequenceCycle            -- S7: a reading-order edge that could close a cycle
  | titleMissing             -- S8: a page without a title
  | descriptionMissing       -- S8: a page without a description
  | fmKeyUnknown             -- S8: a front-matter key outside the schema
  | fmTypeInvalid            -- S8: a front-matter value of a type its key does not allow
  | navTitleDuplicate        -- S9 conjecture: a navigation title repeated among siblings
  | specVersionUnsupported   -- O0: an OpenAPI document of an unsupported version
  | specRefUnresolved        -- O1: a `$ref` to no defined component
  | specRefKindMismatch      -- O1: a `$ref` to a component of the wrong type for its position
  | operationIdDuplicate     -- O2: an `operationId` repeated in one document
  | operationIdConflict      -- O2: an `operationId` another document gives to a different operation
  | tagOrderingMismatch      -- O2: a tag ordering that lists a foreign operation or misses one
  | pathParamUndeclared      -- O3: a path template parameter with no declared path parameter
  | pathParamUnused          -- O3: a declared path parameter absent from the path template
  | securitySchemeUndefined  -- O4: a security requirement naming an undefined scheme
  | securityScopeInvalid     -- O4: scopes required of a scheme that is not OAuth 2
  | securityScopeUndeclared  -- O4 conjecture: an OAuth 2 scope its scheme's flows do not declare
  | responseCodeInvalid      -- O5: a response code that is no HTTP status, range or `default`
  | successResponseMissing   -- O5 conjecture: an operation with no 2xx response
  | exampleInvalid           -- O6: an example or default that does not conform to its schema
  | opAnchorUnresolved       -- O7: a link to an operation anchor that does not exist
  | mentionUnclassified      -- F1: a numeric mention no subject rule classifies (listed as a reading)
  | factDisagree             -- F2: a mention whose value differs from its subject's first mention in the source page
  | quoteMissing             -- R0: a sentence a rule model transcribes that its page no longer states
  | marketplaceValue         -- R1: a page states a Marketplace fee or share the model does not
  | marketplaceExample       -- R1: a Marketplace worked example or table row the model rejects
  | devexValue               -- R2: a page states a DevEx rate or threshold the model does not
  | devexExample             -- R2: a DevEx worked example the model rejects
  | paidRandomValue          -- R3: a page states a paid-random-items number the model does not
  | paidRandomExample        -- R3: a paid-random-items worked example the model rejects
  | paidRandomApi            -- R3: the PolicyService member the policy requires is missing, deprecated, or lacks a field
  | maturityAudience         -- R4 conjecture: a more mature rating reaching an age a less mature one does not
  | accessValue              -- R5: a page states a Paid Access, subscription, pricing or payout number the model does not
  | accessExample            -- R5: a Paid Access, subscription, pricing or payout example the model rejects
  | policyConflict           -- R6: an item a category rule permits into a category the other rules forbid, or into none
  | ageValue                 -- R7: a page states an age bracket or age gate the model does not
  | ageGateOffBracket        -- R7 conjecture: an age gate that is no account-type boundary
  deriving DecidableEq, Repr

/-- The family that owns a fault kind (exhaustive: adding a constructor must assign its family). -/
def FaultKind.family : FaultKind → Family
  | .inheritsMissing | .multiParent | .rankViolation | .extraRoot
  | .descendantNotChild | .childNotListed | .typeUnresolved
  | .deprecatedNoMessage | .messageNotDeprecated | .memberPrefix
  | .duplicateMember | .memberOverride | .duplicateItemName | .duplicateItemValue
  | .emptySummary | .fileNameMismatch | .schemaValueInvalid
  | .deprecationRefUnresolved | .deprecationRefDeprecated | .refUnresolved
  | .serviceCreatable | .serviceSubclassed | .deprecatedTypeLiveMember => .api
  | .pageRefUnresolved | .pageRefDeprecated => .pages
  | .getServiceNotService | .instanceNewNotCreatable | .enumUnresolved | .codeMemberUnresolved
  | .codeDeprecated => .code
  | .linkUnresolved | .anchorUnresolved | .assetMissing | .importMissing | .importCycle
  | .navPathMissing | .navSourceMissing | .navFileMissing | .orphanPage | .prevNextMissing
  | .prevNextNotMutual | .sequenceCycle | .titleMissing | .descriptionMissing | .fmKeyUnknown
  | .fmTypeInvalid | .navTitleDuplicate => .site
  | .specVersionUnsupported | .specRefUnresolved | .specRefKindMismatch | .operationIdDuplicate
  | .operationIdConflict | .tagOrderingMismatch | .pathParamUndeclared | .pathParamUnused
  | .securitySchemeUndefined | .securityScopeInvalid | .securityScopeUndeclared
  | .responseCodeInvalid | .successResponseMissing | .exampleInvalid | .opAnchorUnresolved => .cloud
  | .mentionUnclassified | .factDisagree => .facts
  | .quoteMissing | .marketplaceValue | .marketplaceExample | .devexValue | .devexExample
  | .paidRandomValue | .paidRandomExample | .paidRandomApi | .maturityAudience
  | .accessValue | .accessExample | .policyConflict | .ageValue | .ageGateOffBracket => .models

def FaultKind.code : FaultKind → String
  | .inheritsMissing => "A1"
  | .multiParent | .rankViolation | .extraRoot => "A2"
  | .descendantNotChild | .childNotListed => "A3"
  | .typeUnresolved => "A4"
  | .deprecatedNoMessage | .messageNotDeprecated => "A5"
  | .memberPrefix => "A6"
  | .duplicateMember | .memberOverride => "A7"
  | .duplicateItemName | .duplicateItemValue => "A8"
  | .emptySummary => "A9"
  | .fileNameMismatch => "A10"
  | .schemaValueInvalid => "A11"
  | .deprecationRefUnresolved | .deprecationRefDeprecated => "A12"
  | .refUnresolved => "A13"
  | .serviceCreatable | .serviceSubclassed | .deprecatedTypeLiveMember => "A14"
  | .pageRefUnresolved => "P1" | .pageRefDeprecated => "P2" | .getServiceNotService => "P3"
  | .instanceNewNotCreatable => "P4" | .enumUnresolved => "P5" | .codeMemberUnresolved => "P6"
  | .codeDeprecated => "P7"
  | .linkUnresolved => "S1" | .anchorUnresolved => "S2" | .assetMissing => "S3"
  | .importMissing | .importCycle => "S4"
  | .navPathMissing | .navSourceMissing | .navFileMissing => "S5" | .orphanPage => "S6"
  | .prevNextMissing | .prevNextNotMutual | .sequenceCycle => "S7"
  | .titleMissing | .descriptionMissing | .fmKeyUnknown | .fmTypeInvalid => "S8"
  | .navTitleDuplicate => "S9"
  | .specVersionUnsupported => "O0" | .specRefUnresolved | .specRefKindMismatch => "O1"
  | .operationIdDuplicate | .operationIdConflict | .tagOrderingMismatch => "O2"
  | .pathParamUndeclared | .pathParamUnused => "O3"
  | .securitySchemeUndefined | .securityScopeInvalid | .securityScopeUndeclared => "O4"
  | .responseCodeInvalid | .successResponseMissing => "O5" | .exampleInvalid => "O6"
  | .opAnchorUnresolved => "O7"
  | .mentionUnclassified => "F1"
  | .factDisagree => "F2"
  | .quoteMissing => "R0"
  | .marketplaceValue => "R1"
  | .marketplaceExample => "R1"
  | .devexValue => "R2"
  | .devexExample => "R2"
  | .paidRandomValue => "R3"
  | .paidRandomExample => "R3"
  | .paidRandomApi => "R3"
  | .maturityAudience => "R4"
  | .accessValue => "R5"
  | .accessExample => "R5"
  | .policyConflict => "R6"
  | .ageValue => "R7"
  | .ageGateOffBracket => "R7"

/-- Listings (F1): their rows are readings, published apart from faults (report/readings.*). -/
def FaultKind.reading : FaultKind → Bool
  | .mentionUnclassified => true
  | _ => false

/-- Conjectures (D22): their faults are counterexamples, not defects. -/
def FaultKind.conjecture : FaultKind → Bool
  | .memberOverride | .serviceCreatable | .serviceSubclassed | .deprecatedTypeLiveMember => true
  | .orphanPage | .prevNextNotMutual | .navTitleDuplicate => true
  | .securityScopeUndeclared | .successResponseMissing => true
  | .maturityAudience | .ageGateOffBracket => true
  | _ => false

def FaultKind.label : FaultKind → String
  | .inheritsMissing => "inheritsMissing" | .multiParent => "multiParent"
  | .rankViolation => "rankViolation" | .extraRoot => "extraRoot"
  | .descendantNotChild => "descendantNotChild" | .childNotListed => "childNotListed"
  | .typeUnresolved => "typeUnresolved" | .deprecatedNoMessage => "deprecatedNoMessage"
  | .messageNotDeprecated => "messageNotDeprecated" | .memberPrefix => "memberPrefix"
  | .duplicateMember => "duplicateMember" | .memberOverride => "memberOverride"
  | .duplicateItemName => "duplicateItemName" | .duplicateItemValue => "duplicateItemValue"
  | .emptySummary => "emptySummary" | .fileNameMismatch => "fileNameMismatch"
  | .schemaValueInvalid => "schemaValueInvalid"
  | .deprecationRefUnresolved => "deprecationRefUnresolved"
  | .deprecationRefDeprecated => "deprecationRefDeprecated"
  | .refUnresolved => "refUnresolved" | .serviceCreatable => "serviceCreatable"
  | .serviceSubclassed => "serviceSubclassed" | .deprecatedTypeLiveMember => "deprecatedTypeLiveMember"
  | .pageRefUnresolved => "pageRefUnresolved" | .pageRefDeprecated => "pageRefDeprecated"
  | .getServiceNotService => "getServiceNotService" | .instanceNewNotCreatable => "instanceNewNotCreatable"
  | .enumUnresolved => "enumUnresolved" | .codeMemberUnresolved => "codeMemberUnresolved"
  | .codeDeprecated => "codeDeprecated"
  | .linkUnresolved => "linkUnresolved" | .anchorUnresolved => "anchorUnresolved"
  | .assetMissing => "assetMissing" | .importMissing => "importMissing" | .importCycle => "importCycle"
  | .navPathMissing => "navPathMissing" | .navSourceMissing => "navSourceMissing"
  | .navFileMissing => "navFileMissing" | .orphanPage => "orphanPage"
  | .prevNextMissing => "prevNextMissing" | .prevNextNotMutual => "prevNextNotMutual"
  | .sequenceCycle => "sequenceCycle" | .titleMissing => "titleMissing"
  | .descriptionMissing => "descriptionMissing" | .fmKeyUnknown => "fmKeyUnknown"
  | .fmTypeInvalid => "fmTypeInvalid" | .navTitleDuplicate => "navTitleDuplicate"
  | .specVersionUnsupported => "specVersionUnsupported" | .specRefUnresolved => "specRefUnresolved"
  | .specRefKindMismatch => "specRefKindMismatch" | .operationIdDuplicate => "operationIdDuplicate"
  | .operationIdConflict => "operationIdConflict" | .tagOrderingMismatch => "tagOrderingMismatch"
  | .pathParamUndeclared => "pathParamUndeclared" | .pathParamUnused => "pathParamUnused"
  | .securitySchemeUndefined => "securitySchemeUndefined" | .securityScopeInvalid => "securityScopeInvalid"
  | .securityScopeUndeclared => "securityScopeUndeclared" | .responseCodeInvalid => "responseCodeInvalid"
  | .successResponseMissing => "successResponseMissing" | .exampleInvalid => "exampleInvalid"
  | .opAnchorUnresolved => "opAnchorUnresolved"
  | .mentionUnclassified => "mentionUnclassified"
  | .factDisagree => "factDisagree"
  | .quoteMissing => "quoteMissing"
  | .marketplaceValue => "marketplaceValue"
  | .marketplaceExample => "marketplaceExample"
  | .devexValue => "devexValue"
  | .devexExample => "devexExample"
  | .paidRandomValue => "paidRandomValue"
  | .paidRandomExample => "paidRandomExample"
  | .paidRandomApi => "paidRandomApi"
  | .maturityAudience => "maturityAudience"
  | .accessValue => "accessValue"
  | .accessExample => "accessExample"
  | .policyConflict => "policyConflict"
  | .ageValue => "ageValue"
  | .ageGateOffBracket => "ageGateOffBracket"

inductive Status where
  | untriaged
  | defect
  | byDesign (justification : String)
  | counterexample
  deriving DecidableEq, Repr

def Status.label : Status → String
  | .untriaged => "untriaged"
  | .defect => "defect"
  | .byDesign _ => "byDesign"
  | .counterexample => "counterexample"

/-- What a fault points at, by name. Built by `lake exe report` from the ids in a theorem's
right-hand side and the `Gen.Names` tables, so it is exactly what the kernel checked.
`target` is empty when the fault concerns `subject` alone. -/
structure Evidence where
  subject : String
  target : String := ""
  deriving DecidableEq, Repr

/-- One row of `report/faults.*`. -/
structure Fault where
  kind : FaultKind
  /-- The `Gen` shard the fault was proved on, e.g. `Api/Types/Class/P`. -/
  shard : String
  /-- The theorem that proves it, e.g. `Results.Api.typeUnresolved_Class_P`. -/
  theorem_ : String
  evidence : Evidence
  status : Status := .untriaged
  deriving DecidableEq, Repr

/-- Short string name of a family, used in `report/faults.*` and `report/summary.json`. -/
def Family.label : Family → String
  | .api => "api" | .pages => "pages" | .code => "code" | .site => "site"
  | .cloud => "cloud" | .facts => "facts" | .models => "models"

/-- Every fault kind in canonical report order. -/
def FaultKind.all : List FaultKind := [
  .inheritsMissing, .multiParent, .rankViolation, .extraRoot,
  .descendantNotChild, .childNotListed, .typeUnresolved,
  .deprecatedNoMessage, .messageNotDeprecated, .memberPrefix,
  .duplicateMember, .memberOverride, .duplicateItemName, .duplicateItemValue,
  .emptySummary, .fileNameMismatch, .schemaValueInvalid,
  .deprecationRefUnresolved, .deprecationRefDeprecated, .refUnresolved,
  .serviceCreatable, .serviceSubclassed, .deprecatedTypeLiveMember,
  .pageRefUnresolved, .pageRefDeprecated,
  .getServiceNotService, .instanceNewNotCreatable, .enumUnresolved,
  .codeMemberUnresolved, .codeDeprecated,
  .linkUnresolved, .anchorUnresolved, .assetMissing, .importMissing, .importCycle,
  .navPathMissing, .navSourceMissing, .navFileMissing, .orphanPage,
  .prevNextMissing, .prevNextNotMutual, .sequenceCycle,
  .titleMissing, .descriptionMissing, .fmKeyUnknown, .fmTypeInvalid,
  .navTitleDuplicate, .opAnchorUnresolved,
  .specVersionUnsupported, .specRefUnresolved, .specRefKindMismatch,
  .operationIdDuplicate, .operationIdConflict, .tagOrderingMismatch,
  .pathParamUndeclared, .pathParamUnused,
  .securitySchemeUndefined, .securityScopeInvalid, .securityScopeUndeclared,
  .responseCodeInvalid, .successResponseMissing, .exampleInvalid,
  .mentionUnclassified, .factDisagree,
  .quoteMissing, .marketplaceValue, .marketplaceExample,
  .devexValue, .devexExample, .paidRandomValue, .paidRandomExample, .paidRandomApi,
  .maturityAudience, .accessValue, .accessExample, .policyConflict,
  .ageValue, .ageGateOffBracket
]

/-- `FaultKind.all` contains every `FaultKind` constructor. -/
theorem FaultKind.mem_all (k : FaultKind) : k ∈ FaultKind.all := by cases k <;> decide

end CreatorDocs
