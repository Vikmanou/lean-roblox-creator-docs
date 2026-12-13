#!/usr/bin/env bash
# Build budget (MILESTONE.md D25, §3 step 8): a clean `lake build` must finish within
# BUDGET_TOTAL_S seconds, the summed resident memory of concurrent lean processes must stay
# within BUDGET_RAM_MB, and no single module may take longer than BUDGET_MODULE_S seconds.
# Writes the full build log with timings to build/build-log.txt (ignored: machine-dependent).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.elan/bin:$PATH"
BUDGET_TOTAL_S="${BUDGET_TOTAL_S:-900}"
BUDGET_RAM_MB="${BUDGET_RAM_MB:-16384}"
BUDGET_MODULE_S="${BUDGET_MODULE_S:-60}"
tmp="$(mktemp -d)"; trap 'kill "${sampler:-}" 2>/dev/null || true; rm -rf "$tmp"' EXIT

# Summed RSS (MB) of running lean processes.
lean_mem_mb() {
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*)
      tasklist //FI "IMAGENAME eq lean.exe" //FO CSV //NH 2>/dev/null |
        awk -F'","' 'NF>4 { m=$5; gsub(/[^0-9]/, "", m); s += m } END { printf "%d\n", s/1024 }' ;;
    *)
      ps -eo rss=,comm= 2>/dev/null |
        awk '($2 == "lean" || $2 ~ /\/lean$/) { s += $1 } END { printf "%d\n", s/1024 }' ;;
  esac
}

rm -rf .lake/build
( peak=0; while :; do m="$(lean_mem_mb)"; [ "$m" -gt "$peak" ] && { peak="$m"; echo "$peak" > "$tmp/peak"; }; sleep 0.5; done ) &
sampler=$!
start=$(date +%s)
lake build > "$tmp/build.log" 2>&1 || { cat "$tmp/build.log"; echo "build-budget: build failed"; exit 1; }
total=$(( $(date +%s) - start ))
kill "$sampler" 2>/dev/null || true
peak="$(cat "$tmp/peak" 2>/dev/null || echo 0)"

# Slowest module: Lake prints "Built <target> (<n>s)" or "(<n>ms)".
slow="$((grep -oE 'Built [^ ]+ \([0-9.]+m?s\)' "$tmp/build.log" || true) |
  awk '{ t=$3; gsub(/[()]/, "", t); s = (t ~ /ms$/) ? t/1000 : t+0; if (s > max) { max = s; name = $2 } }
       END { printf "%s %.1f\n", (name ? name : "none"), max+0 }')"
slow_name="${slow% *}"; slow_s="${slow#* }"

mkdir -p build
{
  echo "# Clean build log (scripts/build-budget.sh). Machine-dependent; not compared by CI."
  echo "# cores=$(nproc 2>/dev/null || echo ?) total=${total}s peak_lean_rss=${peak}MB slowest=${slow_name} ${slow_s}s"
  cat "$tmp/build.log"
} > build/build-log.txt

echo "build-budget: total ${total}s (≤ ${BUDGET_TOTAL_S}), peak lean RSS ${peak} MB (≤ ${BUDGET_RAM_MB}), slowest module ${slow_name} ${slow_s}s (≤ ${BUDGET_MODULE_S})"
ok=1
[ "$total" -le "$BUDGET_TOTAL_S" ] || { echo "over the total time budget"; ok=0; }
[ "$peak" -le "$BUDGET_RAM_MB" ] || { echo "over the memory budget"; ok=0; }
awk -v s="$slow_s" -v b="$BUDGET_MODULE_S" 'BEGIN { exit !(s <= b) }' || { echo "a module is over the per-module budget"; ok=0; }
[ "$ok" -eq 1 ]
