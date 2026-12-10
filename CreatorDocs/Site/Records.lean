/-!
# Site structure records (the shape of `Gen/Site/**` and `Gen/Nav/**`)

One `SiteRec` per source file: every documentation page (`content/en-us/**/*.md`, includes
among them) and every engine reference file (`content/en-us/reference/engine/**/*.yaml`); one
`NavRec` per navigation file (`content/common/navigation/**/*.yaml`). Every field is an interned
id (`Gen.Names.*`), a line number or a small code. The extraction rules are MILESTONE.md D32.

Codes:
* `SiteRec.kind`: 0 a page, 1 an include (`content/en-us/includes/`), 2 an engine reference page,
  3 an OpenAPI document (M7: the links of its rendered text; its anchors are O7's).
* `FmEntry.type`: the index of the value's type in `spec/site.json` `types` (0 string,
  1 boolean, 2 number, 3 null, 4 list of strings, 5 other list, 6 object, 7 date).
-/
namespace CreatorDocs.Site

/-- A reference from a file to a target: a link, an asset, an import, `prev`/`next`, or a
navigation entry. -/
structure Link where
  line : Nat
  /-- `target` ids in resolution order, up to and including the first one that exists. -/
  cands : List Nat
  /-- `anchor` ids `<candidate>#<fragment>`, one per candidate; empty without a fragment. -/
  anchors : List Nat
  deriving DecidableEq, Repr

/-- A top-level front-matter key of a page. -/
structure FmEntry where
  line : Nat
  /-- `fmKey` id. -/
  key : Nat
  type : Nat
  /-- Length of a string value (code points, trimmed) or of a list; 0 otherwise. -/
  len : Nat
  deriving DecidableEq, Repr

structure SiteRec where
  /-- `target` id: the path in vendor/creator-docs. -/
  file : Nat
  kind : Nat
  /-- `anchor` ids of the anchors the file defines (with those of the files it imports). -/
  anchors : List Nat
  /-- Links (S1, S2). -/
  links : List Link
  /-- Images and other media (S3). -/
  assets : List Link
  /-- MDX imports (S4). -/
  imports : List Link
  /-- S4 witness: greater than the `rank` of every file this one imports. -/
  rank : Nat
  /-- Front matter (S8). -/
  fm : List FmEntry
  /-- `prev` and `next` (S7): zero or one link each. -/
  prev : List Link
  next : List Link
  /-- S7 witness: grows along the reading order (`next`, and `prev` backwards). -/
  seqRank : Nat
  deriving Repr

/-- What other files need to know about a file (S4, S7): the lookup environment
`Gen.Site.Env.env`, tied to the records by `Results.Site.env_eq`. -/
structure SeqRec where
  file : Nat
  imports : List Link
  rank : Nat
  prev : List Link
  next : List Link
  seqRank : Nat
  deriving DecidableEq, Repr

def SiteRec.seq (r : SiteRec) : SeqRec := ⟨r.file, r.imports, r.rank, r.prev, r.next, r.seqRank⟩

/-- The title of a navigation entry. -/
structure NavTitle where
  line : Nat
  /-- `navTitle` id. -/
  title : Nat
  deriving DecidableEq, Repr

structure NavRec where
  /-- `target` id of the navigation file. -/
  file : Nat
  /-- `path:` routes of entries (S5, S6). -/
  paths : List Link
  /-- `source:` files of entries (S5, S6). -/
  sources : List Link
  /-- `navigation:` and `include:` navigation files (S5). -/
  refs : List Link
  /-- The titles of each list of sibling entries (S9). -/
  sections : List (List NavTitle)
  deriving Repr

/-- Result element: in file `file` at line `line`, the id `target` (a `target`, `anchor`,
`fmKey` or `navTitle` id, depending on the check). -/
structure At where
  file : Nat
  line : Nat
  target : Nat
  deriving DecidableEq, Repr

end CreatorDocs.Site
