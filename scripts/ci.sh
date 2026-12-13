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
#      witness in the raw source file it names; FINDINGS.md and findings/ (scripts/findings.js),
#      docs/checks.md (scripts/catalog.js), and every number in README.md (scripts/readme.js) match
#      report/ and spec/checks.json; relative links pass (scripts/links.js); the explorer builds
#      cleanly (scripts/explorer.js); and an independent verifier (verify/: its own parsers and
#      checks, written without access to tools/ or the Lean checks) reproduces every fault list
#      exactly.
#   6. No forbidden construct; every theorem uses only propext / Quot.sound / Classical.choice.
#   7. Every mutant in scripts/mutate.sh breaks the build (the checks have teeth).
#   8. A clean build meets the build budget (scripts/build-budget.sh).
# It does NOT prove that the checks encode Roblox's intent; see docs/VERIFICATION.md#limits.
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
git -c core.longpaths=true submodule update --init --depth 1 vendor/creator-docs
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
node -e '
  const fs = require("fs");
  const s = JSON.parse(fs.readFileSync("report/summary.json", "utf8"));
  const lines = f => fs.readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).length;
  const checks = [
    ["faults.csv", lines("report/faults.csv") - 1, s.totalFaults],
    ["faults.jsonl", lines("report/faults.jsonl"), s.totalFaults],
    ["readings.csv", lines("report/readings.csv") - 1, s.readings],
    ["readings.jsonl", lines("report/readings.jsonl"), s.readings],
  ];
  for (const [name, got, want] of checks) {
    if (got !== want) { console.error(`ci: report/${name} has ${got} rows but summary.json expects ${want}`); process.exit(1); }
  }
  if (s.untriaged !== 0) { console.error(`ci: summary.json has ${s.untriaged} untriaged faults (expected 0)`); process.exit(1); }
'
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
