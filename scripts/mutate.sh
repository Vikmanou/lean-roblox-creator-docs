#!/usr/bin/env bash
# Mutation harness (MILESTONE.md D14, §3 step 7; Family DoD (e)). Every mutant must make
# `lake build` FAIL, in the place named for it. A mutant that still builds means a check has no
# teeth, and the harness fails.
#
#   * Data mutants (scripts/mutants.js), one or more per check: tools/extract applies the mutant
#     to the facts before emitting Gen/; the failures must include that check's shard theorem.
#   * Source mutants: one edit to a hand-written or generated file; one of the files with
#     errors must start with the given prefix.
#
# Everything is restored afterwards (also on interrupt). Requires a completed, green build.
# ONLY=<regex> runs just the data mutants whose name matches (no source mutants), for development.
# MUTANT_SHARD=k/n runs only the mutants whose index i (0-based, in order) has i mod n = k, so n
# machines together run every mutant exactly once (.github/workflows/mutants.yml).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.elan/bin:$PATH"
bak="$(mktemp -d)"
current=""
restore() {
  if [ -n "$current" ]; then cp "$bak/file" "$current"; current=""; fi
  node tools/extract/index.js . >/dev/null
}
trap 'restore; rm -rf "$bak"' EXIT

failures=0
index=-1
# Whether the next mutant belongs to this shard (always, without MUTANT_SHARD).
mine() {
  index=$((index + 1))
  [ -z "${MUTANT_SHARD:-}" ] || [ $((index % ${MUTANT_SHARD#*/})) -eq "${MUTANT_SHARD%/*}" ]
}

# The theorems whose proofs failed, from `error: <file>:<line>:…` lines of a build log.
failed_theorems() {
  grep -oE '^error: [^:]+\.lean:[0-9]+' "$1" | sed 's/^error: //' | sort -u | while IFS=: read -r file line; do
    awk -v n="$line" 'NR <= n && /^theorem / { t = $2 } NR == n { print t; exit }' "$file"
  done
}

# data_mutant <name>
data_mutant() {
  local name="$1"
  mine || return 0
  CREATOR_DOCS_MUTANT="$name" node tools/extract/index.js . >/dev/null
  local expect; expect="$(tr -d '\r\n' < build/mutant-expect.txt)"
  if lake build >"$bak/log" 2>&1; then
    echo "MUTANT $name: SURVIVED (build passed)"; failures=$((failures + 1))
  else
    # (Captured first: under pipefail, `… | grep -q` can fail on SIGPIPE.)
    local failed; failed="$(failed_theorems "$bak/log")"
    if grep -qx "$expect" <<<"$failed"; then
      echo "MUTANT $name: killed by $expect"
    else
      echo "MUTANT $name: killed, but not by $expect (failed: $(tr '\n' ' ' <<<"$failed"))"
      failures=$((failures + 1))
    fi
  fi
  node tools/extract/index.js . >/dev/null
}

# source_mutant <name> <file> <perl substitution, applied once> <module prefix that must fail>
source_mutant() {
  local name="$1" file="$2" expr="$3" expect="$4"
  mine || return 0
  cp "$file" "$bak/file"; current="$file"
  perl -0pi -e "$expr" "$file"
  if cmp -s "$file" "$bak/file"; then
    echo "MUTANT $name: substitution did not apply to $file"; failures=$((failures + 1)); restore; return
  fi
  if lake build >"$bak/log" 2>&1; then
    echo "MUTANT $name: SURVIVED (build passed)"; failures=$((failures + 1))
  else
    # Files with errors (a parallel build reports them in any order); one must match.
    local where; where="$(grep -oE '^error: [^:]+' "$bak/log" | sed 's/^error: //' | sort -u)"
    local hit; hit="$(awk -v p="$expect" 'index($0, p) == 1 { print; exit }' <<<"$where")"
    if [ -n "$hit" ]; then
      echo "MUTANT $name: killed in $hit"
    else
      echo "MUTANT $name: killed, but in '$(tr '\n' ' ' <<<"${where:-?}")' instead of $expect*"; failures=$((failures + 1))
    fi
  fi
  cp "$bak/file" "$current"; current=""
}

for m in $(node -e "console.log(Object.keys(require('./scripts/mutants.js')).join(' '))"); do
  if [ -n "${ONLY:-}" ] && ! [[ "$m" =~ $ONLY ]]; then continue; fi
  data_mutant "$m"
done
if [ -n "${ONLY:-}" ]; then
  lake build >/dev/null 2>&1 || { echo "mutate: tree does not build after restore"; exit 1; }
  [ "$failures" -eq 0 ] || { echo "mutate: $failures mutant(s) survived or failed elsewhere"; exit 1; }
  echo "mutate: selected mutants killed"; exit 0
fi

# Expected list: prepend a fault to the first theorem of the first shard file.
shard="$(ls Results/Api/Types/Class/*.lean | head -n1)"
source_mutant expected-list "$shard" \
  's/=\n  \[(\])?/"=\n  [⟨nat_lit 0, nat_lit 0⟩" . (defined $1 ? "]" : ",")/e' Results/
# A1 check logic: report defined targets instead of undefined ones. Its meaning lemma fails first.
source_mutant a1-logic CreatorDocs/Checks/Api.lean \
  's/filter fun p => !Bitmap\.mem defined p/filter fun p => Bitmap.mem defined p/' CreatorDocs/Checks/
# Defined-class bitmap: clear its highest set bit (definedClass_eq must fail).
source_mutant defined-bitmap Gen/Api/Bitmaps.lean \
  's/definedClass : Nat := nat_lit 0x([0-9a-f])/my $d = hex($1); my $t = 1; $t <<= 1 while ($t << 1) <= $d; "definedClass : Nat := nat_lit 0x" . sprintf("%x", $d - $t)/e' Results/Api/Bitmaps
# P1 check logic: report resolving references instead. Its meaning lemma fails first.
source_mutant p1-logic CreatorDocs/Checks/Pages.lean \
  's/filter fun r => \(resolveKeys defined r\.cands\)\.isNone/filter fun r => (resolveKeys defined r.cands).isSome/' CreatorDocs/Checks/
# Service bitmap: clear its highest set bit (serviceKey_eq must fail).
source_mutant service-bitmap Gen/Api/Bitmaps.lean \
  's/serviceKey : Nat := nat_lit 0x([0-9a-f])/my $d = hex($1); my $t = 1; $t <<= 1 while ($t << 1) <= $d; "serviceKey : Nat := nat_lit 0x" . sprintf("%x", $d - $t)/e' Results/Api/Bitmaps
# S1 check logic: report resolving links instead. Its meaning lemma fails first.
source_mutant s1-logic CreatorDocs/Checks/Site.lean \
  's/filter fun l => \(resolveLink defined l\)\.isNone/filter fun l => (resolveLink defined l).isSome/' CreatorDocs/Checks/
# Defined-target bitmap: clear its highest set bit (definedTarget_eq must fail).
source_mutant target-bitmap Gen/Site/Bitmaps.lean \
  's/definedTarget : Nat := nat_lit 0x([0-9a-f])/my $d = hex($1); my $t = 1; $t <<= 1 while ($t << 1) <= $d; "definedTarget : Nat := nat_lit 0x" . sprintf("%x", $d - $t)/e' Results/Site/Bitmaps
# O1 check logic: report resolving `$ref`s instead. Its meaning lemma fails first.
source_mutant o1-logic CreatorDocs/Checks/Cloud.lean   's/filter fun r => !Bitmap\.mem defined r\.key/filter fun r => Bitmap.mem defined r.key/' CreatorDocs/Checks/
# O6 conformance: integral numbers no longer count as `integer`.
source_mutant o6-logic CreatorDocs/Checks/Cloud.lean   's/if 0 ≤ d\.e then \[1, 2\] else \[1\]/if 0 ≤ d.e then [1] else [1]/' Results/Cloud/
# Operation-anchor bitmap: clear its highest set bit (opAnchor_eq must fail).
source_mutant anchor-bitmap Gen/Cloud/Bitmaps.lean   's/opAnchor : Nat := nat_lit 0x([0-9a-f])/my $d = hex($1); my $t = 1; $t <<= 1 while ($t << 1) <= $d; "opAnchor : Nat := nat_lit 0x" . sprintf("%x", $d - $t)/e' Results/Cloud/Bitmaps
# F2 logic: report agreeing mentions instead. Its meaning lemma fails first.
source_mutant f2-logic CreatorDocs/Checks/Facts.lean 's/if Models\.Dec\.eqv r m\.value then \[\] else/if !Models.Dec.eqv r m.value then [] else/' CreatorDocs/Checks/
# R1 model constant: the emissive upload fee changes; the pages no longer agree with the model.
source_mutant r1-constant CreatorDocs/Models/Marketplace.lean 's/def uploadFeeEmissive : Nat := 500/def uploadFeeEmissive : Nat := 501/' Results/Facts/
# R4 model: Moderate also stops at 15; the audience counterexamples change.
source_mutant r4-audience CreatorDocs/Models/Maturity.lean 's/\| \.moderate, a => \(selectMin ≤ a && a ≤ selectMax\) \|\| standardMin ≤ a/| .moderate, a => selectMin ≤ a \&\& a ≤ selectMax/' Results/Facts/Models
# R6 catalog: the combined-hair rule no longer permits Hair; the conflicts disappear.
source_mutant r6-catalog CreatorDocs/Models/Policy.lean 's/⟨\.hatWithHair, \.may, \[\.hat, \.hair\]⟩/⟨.hatWithHair, .may, [.hat]⟩/' Results/Facts/Models
# R7 model: voice chat moves to an account-type boundary; the gate list and page agreement change.
source_mutant r7-gate CreatorDocs/Models/Age.lean 's/\| \.unplayableGambling \| \.crossExperience \| \.voiceChat \| \.notifications => 13/| .unplayableGambling | .crossExperience | .notifications => 13\n  | .voiceChat => 16/' Results/Facts/
# Pin: generated data from another commit.
source_mutant pin Gen/Manifest.lean 's/def commit : String := "(.)/"def commit : String := \"" . ($1 eq "0" ? "1" : "0")/e' CreatorDocs/Pin

# The tree must be back to its pre-mutation state.
lake build >/dev/null 2>&1 || { echo "mutate: tree does not build after restore"; exit 1; }
[ "$failures" -eq 0 ] || { echo "mutate: $failures mutant(s) survived or failed elsewhere"; exit 1; }
echo "mutate: all mutants killed"
