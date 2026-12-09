#!/usr/bin/env bash
# Mutation harness (MILESTONE.md D14, §3 step 7). Each mutant edits one file; `lake build` must
# then FAIL. A mutant that still builds means a check has no teeth, and the harness fails.
# Files are restored from a backup after each mutant (also on interrupt).
# Requires a completed, green `lake build`.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.elan/bin:$PATH"
bak="$(mktemp -d)"
current=""
restore() { if [ -n "$current" ]; then cp "$bak/file" "$current"; current=""; fi; }
trap 'restore; rm -rf "$bak"' EXIT

failures=0
# mutant <name> <file> <perl substitution, applied once> <module prefix that must fail>
mutant() {
  local name="$1" file="$2" expr="$3" expect="$4"
  cp "$file" "$bak/file"; current="$file"
  perl -0pi -e "$expr" "$file"
  if cmp -s "$file" "$bak/file"; then
    echo "MUTANT $name: substitution did not apply to $file"; failures=$((failures + 1)); restore; return
  fi
  if lake build >"$bak/log" 2>&1; then
    echo "MUTANT $name: SURVIVED (build passed)"; failures=$((failures + 1))
  else
    local where; where="$(grep -m1 -oE '^error: [^:]+' "$bak/log" | sed 's/^error: //')"
    if [[ "$where" == "$expect"* ]]; then
      echo "MUTANT $name: killed in $where"
    else
      echo "MUTANT $name: killed, but in '${where:-?}' instead of $expect*"; failures=$((failures + 1))
    fi
  fi
  restore
}

# Every mutant is chosen from the data, so it applies whatever the pinned source contains.

# A1 expected list: prepend a fault that cannot exist (class 0 inheriting undefined 0) to the
# list of the first shard, whether that list is empty or not.
shard="$(ls Results/Api/InheritsMissing/*.lean | head -n1)"
mutant a1-expected "$shard" \
  's/=\n  \[(\])?/"=\n  [⟨nat_lit 0, nat_lit 0⟩" . (defined $1 ? "]" : ",")/e' Results/
# A1 data: point the first inherits entry of any class at an id outside the name table.
data="$(grep -l ', \[nat_lit' Gen/Api/Classes/*.lean | head -n1)"
mutant a1-data "$data" 's/, \[nat_lit \d+/, [nat_lit 999999999/' Results/
# A1 check logic: report defined targets instead of undefined ones. Its meaning lemma fails first.
mutant a1-logic CreatorDocs/Checks/Api.lean \
  's/filter fun t => !Bitmap\.mem defined t/filter fun t => Bitmap.mem defined t/' CreatorDocs/Checks/
# Defined-class bitmap: clear its highest set bit (definedClass_eq must fail).
mutant a1-bitmap Gen/Api/Bitmaps.lean \
  's/nat_lit 0x([0-9a-f])/my $d = hex($1); my $t = 1; $t <<= 1 while ($t << 1) <= $d; "nat_lit 0x" . sprintf("%x", $d - $t)/e' Results/
# Pin: generated data from another commit.
mutant pin Gen/Manifest.lean 's/def commit : String := "(.)/"def commit : String := \"" . ($1 eq "0" ? "1" : "0")/e' CreatorDocs/Pin

# The tree must be back to its pre-mutation state.
lake build >/dev/null 2>&1 || { echo "mutate: tree does not build after restore"; exit 1; }
[ "$failures" -eq 0 ] || { echo "mutate: $failures mutant(s) survived or did not apply"; exit 1; }
echo "mutate: all mutants killed"
