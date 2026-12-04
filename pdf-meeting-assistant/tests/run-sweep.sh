#!/usr/bin/env bash
# TEST-ONLY: runs tests/e2e-sweep.cjs for every profile, three at a time, each on its own fresh server lane.
cd "$(dirname "$0")/.."
OUT=${1:-/tmp/mas-sweep}; mkdir -p "$OUT"; : > "$OUT/summary.txt"
# A UTF-8 locale is needed or Linux Chromium renames non-ASCII (Khmer) downloads to "download".
export LANG=${LANG:-C.UTF-8}
export PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH_WEBKIT:-/tmp/claude-0/pwk/browsers}
mapfile -t ALL < <(node tests/e2e-sweep.cjs --list)
lane() { local L=$1; shift; for p in "$@"; do
  bash tests/run-local-port.sh "$L" > /dev/null 2>&1; sleep 2
  if grep -q "'$p': { engine: 'chromium'" tests/e2e-sweep.cjs; then PLAYWRIGHT_BROWSERS_PATH=${CHROMIUM_PATH:-/opt/pw-browsers} BASE=http://127.0.0.1:$((8300 + L * 10))/ PROFILE=$p OUT=$OUT node tests/e2e-sweep.cjs > "$OUT/$p.log" 2>&1
  else BASE=http://127.0.0.1:$((8300 + L * 10))/ PROFILE=$p OUT=$OUT node tests/e2e-sweep.cjs > "$OUT/$p.log" 2>&1; fi
  { echo "=== $p"; grep -aE "^FAIL|passed" "$OUT/$p.log" | cut -c1-600; } >> "$OUT/summary.txt"
done; }
A=(); B=(); C=(); i=0
for p in "${ALL[@]}"; do case $((i % 3)) in 0) A+=("$p");; 1) B+=("$p");; 2) C+=("$p");; esac; i=$((i + 1)); done
lane 4 "${A[@]}" & lane 5 "${B[@]}" & lane 6 "${C[@]}" & wait
echo "ALL DONE" >> "$OUT/summary.txt"
