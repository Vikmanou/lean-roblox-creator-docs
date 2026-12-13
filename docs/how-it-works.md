# How it works

This page explains how a sentence in the Roblox documentation becomes a row of the report, and
which parts you have to trust. The numbers are in [`report/summary.json`](../report/summary.json)
and the [README](../README.md); the checks are listed in [`checks.md`](checks.md).

## The pipeline

```mermaid
flowchart LR
  src["vendor/creator-docs<br/>(pinned commit)"] --> ext["tools/extract<br/>(Node)"]
  ext --> gen["Gen/<br/>facts as Lean data"]
  gen --> kernel{{"Lean kernel<br/>lake build"}}
  checks["CreatorDocs/Checks/<br/>check functions"] --> kernel
  compute["lake exe compute<br/>(untrusted)"] --> res["Results/<br/>one theorem per check and shard"]
  res --> kernel
  kernel --> report["lake exe report<br/>report/"]
  report --> views["scripts/findings.js<br/>FINDINGS.md · findings/"]
  gen -.->|roundtrip: same bytes| indep["tools/independent<br/>second extraction"]
  report -.->|every row found in its raw file| witness["tools/independent/witness.js"]
  report -.->|every fault list reproduced| verify["verify/<br/>independent verifier"]
```

1. **Extract.** `tools/extract` reads the pinned creator-docs checkout and writes what it finds as
   Lean data in `Gen/`: every name becomes a number, every set of names a bitmap, and every link,
   reference or value a small record with its file and line. The extractor never decides that
   something is wrong. It only records what is there.
2. **Compute.** `lake exe compute` runs the check functions of `CreatorDocs/Checks/`, compiled, on
   that data, and writes the result as theorem statements in `Results/`. Nothing here is trusted:
   it only proposes what the lists are.
3. **Prove.** `lake build` makes the Lean kernel evaluate each check on its shard of the data and
   compare the result with the stated list (`decide +kernel`). If a single fault were missing,
   extra or different, the build would fail.
4. **Report.** `lake exe report` reads the statements of the proved theorems back out of Lean and
   writes `report/`. A row exists only because a theorem proves it. `FINDINGS.md`, `findings/`,
   `docs/checks.md`, the explorer and the README are generated from `report/`.

Three side checks guard the step that Lean cannot see, from the raw files to `Gen/`:

- **Roundtrip.** `lake exe roundtrip` prints the data that Lean holds, and a second extractor
  (`tools/independent`, with different parsers) must produce exactly the same bytes.
- **Witnesses.** `tools/independent/witness.js` opens the raw file behind every row and confirms
  what the row says.
- **Independent verifier.** `verify/` was written from the specification alone, without the
  extractor or the Lean checks, and must reproduce every fault list
  ([`VERIFICATION.md`](VERIFICATION.md)).

And two more guard the checks themselves:

- **Mutants.** Each check has edits to its data or code (`scripts/mutants.js`, `scripts/mutate.sh`)
  that must make the build fail, so no check passes vacuously.
- **Audit.** No `sorry`, `native_decide`, custom axiom or `implemented_by`; every theorem uses only
  Lean's standard axioms (`scripts/audit.sh`).

`scripts/ci.sh` runs all of it.

## One fault, from the page to the theorem

Line 47 of `content/en-us/safety.md` at the pinned commit reads:

```markdown
You can find the Safety Dashboard in your [Creator Dashboard]([create.roblox.com](https://create.roblox.com)) for your games under **Safety** > **Overview**.
```

The link's destination is itself a Markdown link, so it points nowhere. Here is how that becomes a
proved fault.

**1. Extracted data.** The extractor resolves the destination against the page and lists every
file or route it could mean, in order. In `Gen/Site/Files/Root.lean`, the record of `safety.md`
(file id `13873`) holds this link:

```lean
⟨nat_lit 47, [nat_lit 44, nat_lit 45, nat_lit 47, nat_lit 46, nat_lit 14468], []⟩
```

That is: line 47, and five candidate targets. The name table (`Gen/Names/`) says what each number
is: `44` is `content/en-us/[create.roblox.com](https:/create.roblox.com)`, then the same with
`.md`, `/index.md` and `.yaml`, and `14468` is the site route `/[create.roblox.com](…)`.

**2. The check.** S1 in [`CreatorDocs/Checks/Site.lean`](../CreatorDocs/Checks/Site.lean) keeps the
links none of whose candidates is a defined target, and reports each as (file, line, first
candidate):

```lean
def unresolvedIn (defined file : Nat) (ls : List Link) : List At :=
  (ls.filter fun l => (resolveLink defined l).isNone).map fun l => ⟨file, l.line, l.cands.headD 0⟩

def linkUnresolvedOf (defined : Nat) (r : SiteRec) : List At := unresolvedIn defined r.file r.links
def linkUnresolved (defined : Nat) := scan (linkUnresolvedOf defined)
```

`defined` is a bitmap of every file and route that exists. Testing one bit is fast in the
kernel, which is what makes the whole corpus provable.

**3. The theorem.** `Results/Site/Files/Root.lean` states the exact result for the shard of
top-level pages, and the kernel checks it:

```lean
theorem linkUnresolved_Root :
    Checks.linkUnresolved Gen.Site.Bitmaps.definedTarget Gen.Site.Files.Root.records =
  [
    ⟨nat_lit 8437, nat_lit 142, nat_lit 8303⟩,
    ⟨nat_lit 13873, nat_lit 47, nat_lit 44⟩
  ] := by
  decide +kernel
```

The second element is our link: file `13873`, line `47`, target `44`. Because the list is exact,
the theorem also proves that no other top-level page has a broken link.

**4. What it means.** A lemma, proved once for all data, says what a listed element is:

```lean
theorem mem_linkUnresolved {defined : Nat} {rs : List SiteRec} {x : At}
    (h : x ∈ linkUnresolved defined rs) :
    ∃ r ∈ rs, ∃ l ∈ r.links, x = ⟨r.file, l.line, l.cands.headD 0⟩ ∧
      ∀ t ∈ l.cands, Bitmap.mem defined t = false
```

So the row means: this file has a link on this line, and none of its candidate targets exists.

**5. The report.** `lake exe report` decodes the theorem, replaces the numbers with names and
writes this row of [`report/faults.csv`](../report/faults.csv):

```csv
S1,site,linkUnresolved,Site/Files/Root,content/en-us/safety.md:47,content/en-us/[create.roblox.com](https:/create.roblox.com),defect,Results.Site.Files.linkUnresolved_Root
```

It is a `defect` because no entry of [`CreatorDocs/Allow.lean`](../CreatorDocs/Allow.lean) excuses it.
It appears on the page [`findings/pages/safety.md`](../findings/pages/safety.md), linked to line 47
of the source and to the theorem. The witness script found the link on line 47, and the
independent verifier reported the same row.

## What is proved, what is recorded, what is trusted

- **Proved by the kernel:** each check's exact list on each shard of the extracted data; the
  meaning lemmas; the properties of the rule models (for example, that every fee split adds up to
  the whole).
- **Recorded, not proved:** *readings*, the numeric mentions that no rule classifies
  ([`report/readings.csv`](../report/readings.csv)); and the triage of each row (defect, by
  design, counterexample), which labels a proved row and never changes it.
- **Trusted:**
  - the Lean kernel;
  - that the check functions say what their rules mean ([`checks.md`](checks.md) states each in
    words; the meaning lemmas tie the two together);
  - that `Gen/` faithfully records the source. Lean cannot see the raw files, which is why the
    roundtrip, the witnesses and the independent verifier exist.
- **Not checked at all:** whether code snippets *behave* as described, the content of images and
  videos, code samples that are not in the repository, and prose quality. See
  [the README's limits](../README.md#what-lean-proves-and-what-it-does-not).

## Where things are

| path | what | written by |
|---|---|---|
| `CreatorDocs/Kernel/` | ids, bitmaps, fault types, soundness lemmas | hand |
| `CreatorDocs/Checks/` | one function per kind of fault, and the meaning lemmas | hand |
| `CreatorDocs/Models/` | Lean models of the policy pages | hand |
| `CreatorDocs/Allow.lean` | faults that are correct by design, each with its justification | hand |
| `spec/` | configuration: primitive types, front-matter keys, OpenAPI versions, fact rules, the check catalogue and fault explanations (`spec/explain.json`) | hand |
| `Gen/` | the extracted data | `tools/extract` |
| `Results/` | the theorems | `lake exe compute` |
| `report/` | faults, readings, summary | `lake exe report` |
| `FINDINGS.md`, `findings/`, `docs/checks.md`, the README's numbers | reader views | `scripts/findings.js`, `scripts/catalog.js`, `scripts/readme.js` |
| `explorer/` | static findings explorer (`scripts/explorer.js` builds `build/site/`) | hand |
| `docs/research/` | historical pre-verification probe scripts | hand |
| `Exe/` | the three executables (`compute`, `roundtrip`, `report`) | hand |
| `tools/`, `verify/`, `scripts/` | the extractor, the second extractor and witnesses, the independent verifier, CI and generators | hand |
