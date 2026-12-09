#!/usr/bin/env bash
# Assurance audit (MILESTONE.md D14, §3 step 6):
#   1. no forbidden construct in any Lean source (hand-written or generated);
#   2. every theorem in CreatorDocs and Results uses only propext / Quot.sound / Classical.choice.
# Requires a completed `lake build`.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.elan/bin:$PATH"

echo "-- forbidden constructs"
pattern='\bsorry\b|\badmit\b|native_decide|^[[:space:]]*(private[[:space:]]+|noncomputable[[:space:]]+)?axiom\b|implemented_by|@\[extern|\bdbg_trace\b|unsafe[[:space:]]+def'
if grep -rnE "$pattern" --include='*.lean' CreatorDocs Gen Results CreatorDocs.lean Gen.lean Results.lean Compute.lean Roundtrip.lean Report.lean; then
  echo "audit: forbidden construct found"; exit 1
fi
echo "none"

echo "-- axioms"
lake env lean scripts/Axioms.lean
echo "audit: ok"
