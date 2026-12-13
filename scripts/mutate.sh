#!/usr/bin/env bash
# Mutation harness: every mutant must make `lake build` FAIL, in the place named for it.
# A mutant that still builds means a check has no teeth, and the harness fails.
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

shard_idx=""
shard_total=""
if [ -n "${MUTANT_SHARD:-}" ]; then
  if ! [[ "$MUTANT_SHARD" =~ ^[0-9]+/[0-9]+$ ]]; then
    echo "mutate: invalid MUTANT_SHARD='$MUTANT_SHARD' (expected k/n with 0 <= k < n)" >&2
    exit 1
  fi
  shard_idx=$((10#${MUTANT_SHARD%/*}))
  shard_total=$((10#${MUTANT_SHARD#*/}))
  if [ "$shard_total" -le 0 ] || [ "$shard_idx" -ge "$shard_total" ]; then
    echo "mutate: invalid MUTANT_SHARD='$MUTANT_SHARD' (expected 0 <= k < n and n > 0)" >&2
    exit 1
  fi
fi

bak="$(mktemp -d)"
current=""
gen_dirty=0
restore() {
  if [ -n "$current" ]; then cp "$bak/file" "$current"; current=""; fi
  if [ "$gen_dirty" -eq 1 ]; then node tools/extract/index.js . >/dev/null; gen_dirty=0; fi
}
trap 'restore; rm -rf "$bak"' EXIT

failures=0
ran=0
index=-1
# Whether the next mutant belongs to this shard (always, without MUTANT_SHARD).
mine() {
  index=$((index + 1))
  [ -z "$shard_total" ] || [ $((index % shard_total)) -eq "$shard_idx" ]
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
  ran=$((ran + 1))
  gen_dirty=1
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
  gen_dirty=0
}

# source_mutant <name> <file> <js-expression over s, clearHi> <module prefix that must fail>
source_mutant() {
  local name="$1" file="$2" expr="$3" expect="$4"
  mine || return 0
  ran=$((ran + 1))
  cp "$file" "$bak/file"; current="$file"
  node -e '
    const fs = require("fs");
    const [file, expr] = process.argv.slice(1);
    const clearHi = h => {
      const d = parseInt(h, 16);
      let t = 1;
      while ((t << 1) <= d) t <<= 1;
      return (d - t).toString(16);
    };
    const s = fs.readFileSync(file, "utf8");
    const out = new Function("s", "clearHi", "return (" + expr + ");")(s, clearHi);
    fs.writeFileSync(file, out);
  ' "$file" "$expr"
  if cmp -s "$file" "$bak/file"; then
    echo "MUTANT $name: substitution did not apply to $file"
    failures=$((failures + 1))
    cp "$bak/file" "$current"; current=""
    return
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
      echo "MUTANT $name: killed, but in '$(tr '\n' ' ' <<<"${where:-?}")' instead of $expect*"
      failures=$((failures + 1))
    fi
  fi
  cp "$bak/file" "$current"; current=""
}

for m in $(node -e "console.log(Object.keys(require('./scripts/mutants.js')).join(' '))"); do
  if [ -n "${ONLY:-}" ] && ! [[ "$m" =~ $ONLY ]]; then continue; fi
  data_mutant "$m"
done
if [ -n "${ONLY:-}" ]; then
  if [ "$ran" -eq 0 ]; then
    echo "mutate: 0 mutants selected (check ONLY / MUTANT_SHARD)" >&2
    exit 1
  fi
  lake build >/dev/null 2>&1 || { echo "mutate: tree does not build after restore"; exit 1; }
  [ "$failures" -eq 0 ] || { echo "mutate: $failures mutant(s) survived or failed elsewhere"; exit 1; }
  echo "mutate: selected mutants killed ($ran run)"; exit 0
fi

# Expected list: prepend a fault to the first theorem of the first shard file.
shards=(Results/Api/Types/Class/*.lean)
shard="${shards[0]}"
source_mutant expected-list "$shard" \
  's.replace(/=\r?\n  \[(\])?/, (_, c) => "=\n  [⟨nat_lit 0, nat_lit 0⟩" + (c ? "]" : ","))' \
  Results/
# A1 check logic: report defined targets instead of undefined ones. Its meaning lemma fails first.
source_mutant a1-logic CreatorDocs/Checks/Api.lean \
  's.replace("filter fun p => !Bitmap.mem defined p", "filter fun p => Bitmap.mem defined p")' \
  CreatorDocs/Checks/
# Defined-class bitmap: clear its highest set bit (definedClass_eq must fail).
source_mutant defined-bitmap Gen/Api/Bitmaps.lean \
  's.replace(/(definedClass : Nat := nat_lit 0x)([0-9a-f])/, (_, p, h) => p + clearHi(h))' \
  Results/Api/Bitmaps
# P1 check logic: report resolving references instead. Its meaning lemma fails first.
source_mutant p1-logic CreatorDocs/Checks/Pages.lean \
  's.replace("filter fun r => (Bitmap.findFirst defined r.cands).isNone", "filter fun r => (Bitmap.findFirst defined r.cands).isSome")' \
  CreatorDocs/Checks/
# Service bitmap: clear its highest set bit (serviceKey_eq must fail).
source_mutant service-bitmap Gen/Api/Bitmaps.lean \
  's.replace(/(serviceKey : Nat := nat_lit 0x)([0-9a-f])/, (_, p, h) => p + clearHi(h))' \
  Results/Api/Bitmaps
# S1 check logic: report resolving links instead. Its meaning lemma fails first.
source_mutant s1-logic CreatorDocs/Checks/Site.lean \
  's.replace("filter fun l => (Bitmap.findFirst defined l.cands).isNone", "filter fun l => (Bitmap.findFirst defined l.cands).isSome")' \
  CreatorDocs/Checks/
# Defined-target bitmap: clear its highest set bit (definedTarget_eq must fail).
source_mutant target-bitmap Gen/Site/Bitmaps.lean \
  's.replace(/(definedTarget : Nat := nat_lit 0x)([0-9a-f])/, (_, p, h) => p + clearHi(h))' \
  Results/Site/Bitmaps
# O1 check logic: report resolving `$ref`s instead. Its meaning lemma fails first.
source_mutant o1-logic CreatorDocs/Checks/Cloud.lean \
  's.replace("filter fun r => !Bitmap.mem defined r.key", "filter fun r => Bitmap.mem defined r.key")' \
  CreatorDocs/Checks/
# O6 conformance: integral numbers no longer count as `integer`.
source_mutant o6-logic CreatorDocs/Checks/Cloud.lean \
  's.replace("if 0 ≤ d.e then [1, 2] else [1]", "if 0 ≤ d.e then [1] else [1]")' \
  Results/Cloud/
# Operation-anchor bitmap: clear its highest set bit (opAnchor_eq must fail).
source_mutant anchor-bitmap Gen/Cloud/Bitmaps.lean \
  's.replace(/(opAnchor : Nat := nat_lit 0x)([0-9a-f])/, (_, p, h) => p + clearHi(h))' \
  Results/Cloud/Bitmaps
# F2 logic: report agreeing mentions instead. Its meaning lemma fails first.
source_mutant f2-logic CreatorDocs/Checks/Facts.lean \
  's.replace("if Dec.eqv r m.value then [] else", "if !Dec.eqv r m.value then [] else")' \
  CreatorDocs/Checks/
# R1 model constant: the emissive upload fee changes; the pages no longer agree with the model.
source_mutant r1-constant CreatorDocs/Models/Marketplace.lean \
  's.replace("def uploadFeeEmissive : Nat := 500", "def uploadFeeEmissive : Nat := 501")' \
  Results/Facts/
# R4 model: Moderate also stops at 15; the audience counterexamples change.
source_mutant r4-audience CreatorDocs/Models/Maturity.lean \
  's.replace("| .moderate, a => (selectMin ≤ a && a ≤ selectMax) || standardMin ≤ a", "| .moderate, a => selectMin ≤ a && a ≤ selectMax")' \
  Results/Facts/Models
# R6 catalog: the combined-hair rule no longer permits Hair; the conflicts disappear.
source_mutant r6-catalog CreatorDocs/Models/Policy.lean \
  's.replace("⟨.hatWithHair, .may, [.hat, .hair]⟩", "⟨.hatWithHair, .may, [.hat]⟩")' \
  Results/Facts/Models
# R7 model: voice chat moves to an account-type boundary; the gate list and page agreement change.
source_mutant r7-gate CreatorDocs/Models/Age.lean \
  's.replace("| .unplayableGambling | .crossExperience | .voiceChat | .notifications => 13", "| .unplayableGambling | .crossExperience | .notifications => 13\n  | .voiceChat => 16")' \
  Results/Facts/
# Pin: generated data from another commit.
source_mutant pin Gen/Manifest.lean \
  's.replace(/(def commit : String := ")(.)/, (_, p, c) => p + (c === "0" ? "1" : "0"))' \
  CreatorDocs/Pin

if [ "$ran" -eq 0 ]; then
  echo "mutate: 0 mutants selected (check ONLY / MUTANT_SHARD)" >&2
  exit 1
fi
# The tree must be back to its pre-mutation state.
lake build >/dev/null 2>&1 || { echo "mutate: tree does not build after restore"; exit 1; }
[ "$failures" -eq 0 ] || { echo "mutate: $failures mutant(s) survived or failed elsewhere"; exit 1; }
echo "mutate: all mutants killed ($ran run)"
