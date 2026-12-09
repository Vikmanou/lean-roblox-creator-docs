#!/usr/bin/env bash
# Local CI runner (D19). Runs exactly the steps of .github/workflows/ci.yml. Keep them in sync.
# Usage: bash scripts/ci.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export GIT_LFS_SKIP_SMUDGE=1
export PATH="$HOME/.elan/bin:$PATH"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
step() { printf '\n== %s\n' "$1"; }

step "Submodule present"
git submodule update --init --depth 1 vendor/creator-docs

step "Install extractor dependencies (exact lockfile)"
npm ci --prefix tools/extract --silent

step "Extract (must reproduce the committed Gen/ byte for byte)"
node tools/extract/index.js .
git diff --exit-code -- Gen Gen.lean
test -z "$(git status --porcelain -- Gen Gen.lean)" || { echo "Gen/ has uncommitted or untracked changes"; git status --porcelain -- Gen Gen.lean; exit 1; }

step "Build and prove"
lake build 2>&1 | tee "$tmp/build.log"

step "No sorry"
! grep -q "declaration uses 'sorry'" "$tmp/build.log"

step "Fidelity roundtrip (D5)"
lake exe roundtrip > "$tmp/roundtrip.json"
node tools/extract/independent.js . > "$tmp/independent.json"
diff "$tmp/roundtrip.json" "$tmp/independent.json"

printf '\nCI: all steps passed\n'
