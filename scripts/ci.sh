#!/usr/bin/env bash
# Local CI (D19). .github/workflows/ci.yml only installs the toolchains and runs this script.
#
# What a green run proves, for the pinned creator-docs commit (CreatorDocs/Source.lean):
#   1. Gen/ is exactly what tools/extract produces from the source (regenerate-and-diff).
#   2. Results/ is exactly what the compiled checks compute on those facts (regenerate-and-diff).
#   3. The Lean kernel proves every Results theorem: each check's exact fault list per shard,
#      by `decide +kernel` over the Gen data, with no sorry.
#   4. The Gen data, read back from the Lean environment, equals an independent extraction
#      (git objects + a different YAML parser), byte for byte.
#   5. report/ is exactly the report decoded from the proved theorem types; every fault row has a
#      witness in the raw source file it names; FINDINGS.md and findings/ are exactly the rows of report/;
#      every number in README.md is generated from report/summary.json;
#      an independent verifier (verify/: its own parsers and checks, written without access to
#      tools/ or the Lean checks) reproduces every fault list exactly (M10, D23).
#   6. No forbidden construct; every theorem uses only propext / Quot.sound / Classical.choice.
#   7. Every mutant in scripts/mutate.sh breaks the build (the checks have teeth).
#   8. A clean build meets the D25 budget.
# It does NOT prove that the checks encode Roblox's intent; see MILESTONE.md §0 for the limits.
#
# CI_MUTANTS=0 skips step 7 and CI_BUDGET=0 skips step 8 (D44). GitHub's ci.yml sets both: the
# mutants run in .github/workflows/mutants.yml, whenever Lean, data, extractor or mutant files
# change; the D25 budget is a budget for the development machine, not for a 4-core runner.
set -euo pipefail
cd "$(dirname "$0")/.."
export GIT_LFS_SKIP_SMUDGE=1
export PATH="$HOME/.elan/bin:$PATH"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
step() { printf '\n== %s\n' "$1"; }
# The given paths must be unchanged against the index and have no untracked files.
unchanged() {
  git diff --exit-code -- "$@"
  local extra; extra="$(git ls-files --others --exclude-standard -- "$@")"
  [ -z "$extra" ] || { echo "untracked generated files:"; echo "$extra"; exit 1; }
}

step "0. Source and dependencies"
git submodule update --init --depth 1 vendor/creator-docs
npm ci --prefix tools/extract --silent
npm ci --prefix tools/independent --silent
npm ci --prefix verify --silent

step "1. Extract: source -> build/facts -> Gen (must equal the committed Gen/)"
node tools/extract/index.js .
unchanged Gen Gen.lean

step "2. Compute: compiled checks -> Results (must equal the committed Results/)"
lake build compute
lake exe compute .
unchanged Results Results.lean

step "3. Build: the kernel proves every theorem"
lake build 2>&1 | tee "$tmp/build.log"
! grep -q "declaration uses 'sorry'" "$tmp/build.log"

step "4. Fidelity roundtrip (D5)"
lake exe roundtrip > "$tmp/roundtrip.json"
node tools/independent/index.js . > "$tmp/independent.json"
cmp "$tmp/roundtrip.json" "$tmp/independent.json"

step "5. Report: proved theorem types -> report/ (must equal the committed report/)"
lake exe report .
unchanged report/faults.csv report/faults.jsonl report/readings.csv report/readings.jsonl report/summary.json
rows=$(( $(wc -l < report/faults.csv) - 1 ))
total="$(grep -oE '"totalFaults": [0-9]+' report/summary.json | grep -oE '[0-9]+$')"
[ "$rows" -eq "$total" ] && [ "$(wc -l < report/faults.jsonl)" -eq "$total" ] ||
  { echo "summary.json totalFaults=$total but faults.csv has $rows rows"; exit 1; }
grep -q '"untriaged": 0,' report/summary.json || { echo "untriaged faults in summary.json"; exit 1; }
node tools/independent/witness.js .
node scripts/findings.js .
unchanged FINDINGS.md findings
node scripts/catalog.js .
unchanged docs/checks.md
node scripts/links.js .
node scripts/explorer.js . "$tmp/site"
node scripts/readme.js .
unchanged README.md
for f in api pages site cloud facts; do node "verify/$f.js" > /dev/null; done
node verify/compare.js . --show 10

step "6. Audit"
bash scripts/audit.sh

step "7. Mutants"
if [ "${CI_MUTANTS:-1}" = 1 ]; then bash scripts/mutate.sh; else echo "skipped (CI_MUTANTS=0)"; fi

step "8. Build budget (clean build)"
if [ "${CI_BUDGET:-1}" = 1 ]; then bash scripts/build-budget.sh; else echo "skipped (CI_BUDGET=0)"; fi

if [ "${CI_MUTANTS:-1}" = 1 ] && [ "${CI_BUDGET:-1}" = 1 ]; then
  printf '\nCI: all steps passed\n'
else
  printf '\nCI: steps 0-6 passed (mutants %s, budget %s; 0 = skipped)\n' "${CI_MUTANTS:-1}" "${CI_BUDGET:-1}"
fi
