/-!
# Page and code records (the shape of `Gen/Pages/**`)

One `PageRec` per *source*: a documentation page (`content/en-us/**/*.md`), or an engine YAML
file whose text holds Luau code blocks. Every field is an interned id (`Gen.Names.*`), a line
number, a flag or a small code. Codes:

* code use kind (`CodeUse.kind`): 0 `:GetService("X")`/`:FindService("X")`, 1 `Instance.new("X")`,
  2 `Enum.A`/`Enum.A.B`, 3 a member of a receiver of known type (`R:M(` with `R` bound to a
  service or a global of class type, `D.m` for a datatype or library `D`), 4 a call of a global
  function `f(`.
-/
namespace CreatorDocs.Pages

/-- An inline API reference in a page, outside code blocks (P1, P2). -/
structure PageRef where
  line : Nat
  /-- Its paragraph (or table row) mentions deprecation: P2 does not report it. -/
  ctx : Bool
  /-- `apiKey` ids: the literal target first, then the same member on each ancestor class. -/
  cands : List Nat
  deriving DecidableEq, Repr

/-- A use of the API found lexically in a Luau code block (P3–P7). -/
structure CodeUse where
  line : Nat
  kind : Nat
  /-- `apiKey` ids it may denote, in resolution order (as for `PageRef.cands`). -/
  cands : List Nat
  deriving DecidableEq, Repr

/-- A Luau code block. -/
structure CodeBlock where
  /-- `apiKey` ids of the entity whose reference text holds the block (its member, then its
  type); empty for a page. -/
  owner : List Nat
  uses : List CodeUse
  deriving DecidableEq, Repr

structure PageRec where
  /-- `page` id: the path in vendor/creator-docs. -/
  page : Nat
  refs : List PageRef
  blocks : List CodeBlock
  deriving Repr

/-- Result element: at `page`, `line`, the API key `key`. -/
structure Loc where
  page : Nat
  line : Nat
  key : Nat
  deriving DecidableEq, Repr

end CreatorDocs.Pages
