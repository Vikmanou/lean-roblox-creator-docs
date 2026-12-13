# Reproduce

Every published number comes from `report/summary.json`. Reproducing the project means
rebuilding that file, and everything behind it, from the pinned creator-docs commit, and getting
the same bytes.

## Requirements

- git. Media is not needed: clone with `GIT_LFS_SKIP_SMUDGE=1`, because only the LFS pointer
  files are checked.
- [elan](https://github.com/leanprover/elan), which installs the toolchain named in
  `lean-toolchain` (Lean 4.36.0, core only: no Mathlib and no other Lean dependency).
- Node.js 20 or later (CI uses 22), with npm.
- bash (Git Bash on Windows). On Windows, creator-docs has paths longer than the default
  limit, so enable long paths (`git config --global core.longpaths true`) or clone with
  `git -c core.longpaths=true clone …`.
- Enough memory and time. The build budget (enforced by `scripts/build-budget.sh`) is a clean
  `lake build` within 15 minutes and 16 GB of summed Lean memory, with no module over 60 seconds.
  On the development machine (32 cores) the last clean build took about a minute at a peak of about
  13 GB. With fewer cores the build is slower and uses less memory. The mutation step (step 7)
  rebuilds the affected modules once per mutant and takes the longest.

## One command

In bash (Linux, macOS, or Git Bash on Windows):

```bash
GIT_LFS_SKIP_SMUDGE=1 git clone --recurse-submodules https://github.com/Vikmanou/lean-roblox-creator-docs lean-roblox-creator-docs
cd lean-roblox-creator-docs
bash scripts/ci.sh
```

In Windows PowerShell (before running `bash scripts/ci.sh` in Git Bash):

```powershell
$env:GIT_LFS_SKIP_SMUDGE=1
git -c core.longpaths=true clone --recurse-submodules https://github.com/Vikmanou/lean-roblox-creator-docs lean-roblox-creator-docs
```

`scripts/ci.sh` ends with `CI: all steps passed`. Every generated file it rewrites (`Gen/`,
`Results/`, `report/`, `FINDINGS.md`, `findings/`, `docs/checks.md`, `README.md`) must equal the committed copy, so `git status`
shows a clean tree afterwards. On GitHub (Ubuntu, four cores), `.github/workflows/ci.yml` runs
steps 0–6 with a cached `.lake` (`CI_MUTANTS=0 CI_BUDGET=0`), and `mutants.yml` runs step 7
split over four machines (`MUTANT_SHARD=k/4`) when Lean, data, extractor or mutant files change.
The build budget (step 8) is a budget for the development machine; run it locally.

## Step by step

All commands run from the repository root. `scripts/ci.sh` runs them in this order.

| step | command | checks |
|---|---|---|
| 0 | `git submodule update --init --depth 1 vendor/creator-docs`; `npm ci` in `tools/extract`, `tools/independent`, `verify` | the pinned source and locked dependencies |
| 1 | `node tools/extract/index.js .` | `Gen/` equals the committed copy |
| 2 | `lake build compute && lake exe compute .` | `Results/` equals the committed copy (the compiled checks are untrusted; step 3 is what counts) |
| 3 | `lake build` | the kernel proves every theorem; no `sorry` |
| 4 | `lake exe roundtrip` vs `node tools/independent/index.js .` | the data in Lean equal a second extraction, byte for byte |
| 5 | `lake exe report .`; `node tools/independent/witness.js .`; `node scripts/findings.js .`; `node scripts/catalog.js .`; `node scripts/links.js .`; `node scripts/explorer.js .`; `node scripts/readme.js .`; `node verify/<family>.js` and `node verify/compare.js .` | `report/`, `FINDINGS.md`, `findings/`, `docs/checks.md` and `README.md` equal the committed copies; every relative link resolves; the explorer builds with every row; every fault has a raw-file witness; the independent verifier agrees on every fault list |
| 6 | `bash scripts/audit.sh` | no forbidden construct; only `propext`, `Quot.sound`, `Classical.choice` |
| 7 | `bash scripts/mutate.sh` | every mutant breaks the build |
| 8 | `bash scripts/build-budget.sh` | a clean build stays within the time and memory budget (15 min, 16 GB RAM, 60 s per module); the log goes to `build/build-log.txt` |

To look at the results without the full run, steps 0–3 and `lake exe report .` are enough.

## Environment variables

| variable | used by | meaning |
|---|---|---|
| `CI_MUTANTS` | `scripts/ci.sh` | set to `0` to skip step 7 (mutants) |
| `CI_BUDGET` | `scripts/ci.sh` | set to `0` to skip step 8 (clean build budget) |
| `ONLY` | `scripts/mutate.sh` | regex selecting a subset of mutants by name (e.g. `ONLY='^a1-'`) |
| `MUTANT_SHARD` | `scripts/mutate.sh` | `k/N` shard selector (`0 <= k < N`) used to split mutants across runners |
| `BUDGET_TOTAL_S` | `scripts/build-budget.sh` | override total clean-build time budget in seconds (default `900`) |
| `BUDGET_RAM_MB` | `scripts/build-budget.sh` | override summed Lean memory budget in MB (default `16384`) |
| `BUDGET_MODULE_S` | `scripts/build-budget.sh` | override single-module time budget in seconds (default `60`) |
| `GITHUB_SHA` | `scripts/explorer.js` | commit SHA used for GitHub links to theorems and Lean definitions (defaults to `git rev-parse HEAD`) |
| `GITHUB_REPOSITORY` | `scripts/explorer.js` | `owner/repo` slug used for GitHub links (defaults to `origin` remote) |

## What a green run shows, and what it does not

A green run shows that, for the pinned commit:

- the committed data and theorems are exactly what the extractor and the checks produce;
- the Lean kernel checked every fault list;
- two more implementations (the roundtrip parser and `verify/`) agree with the data and with the
  fault lists.

It does not show that the checks capture what Roblox intended. The checks are a written reading
of the documentation ([`docs/checks.md`](checks.md), [`report/SCHEMA.md`](../report/SCHEMA.md));
[`README.md`](../README.md#what-lean-proves-and-what-it-does-not) lists the limits.

## Moving the pin

Results are always tied to one creator-docs commit (`CreatorDocs/Source.lean`). To check a newer
one:

```bash
git -C vendor/creator-docs fetch --depth 1 origin <sha>
git -C vendor/creator-docs checkout <sha>
# set pinnedCommit in CreatorDocs/Source.lean to <sha>
node tools/extract/index.js .
lake build compute && lake exe compute .
lake build && lake exe report .
node tools/independent/witness.js .
node scripts/findings.js . && node scripts/catalog.js . && node scripts/readme.js .
node scripts/explorer.js . && node scripts/links.js .
for f in api pages site cloud facts; do node "verify/$f.js"; done
node verify/compare.js .
```

`CreatorDocs.gen_matches_pin` stops the build if `Gen/` was extracted from a commit other than
`pinnedCommit`. The by-design allowlist (`CreatorDocs/Allow.lean`) names rows exactly, and
`lake exe report` fails if an entry matches no row, so entries for faults that were fixed upstream
must be removed. A new fault of a rule is reported as a defect, and a new fault of a conjecture
as a counterexample, unless an allowlist entry names it, so review the new rows before
publishing. After updating the pin, run `bash scripts/ci.sh` to confirm the verifier and mutants
agree, and record the change in numbers in `CHANGELOG.md`.
