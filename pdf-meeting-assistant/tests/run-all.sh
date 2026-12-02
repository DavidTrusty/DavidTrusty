#!/usr/bin/env bash
# TEST-ONLY: runs every suite one after another against tests/run-local.sh (mock Claude API).
# Suites that call the mock AI are spaced 61 s apart because the app's own rate limit (12/min)
# applies to tests too. Usage: tests/run-all.sh [log dir]   (needs WebKit: PLAYWRIGHT_BROWSERS_PATH)
cd "$(dirname "$0")/.."
OUT=${1:-/tmp/mas-regression}
WK=${PLAYWRIGHT_BROWSERS_PATH_WEBKIT:-/tmp/claude-0/pwk/browsers}
mkdir -p "$OUT"; : > "$OUT/summary.txt"
run() { # name, env..., command
  local name=$1; shift
  echo "=== $name" >> "$OUT/summary.txt"
  ( "$@" ) > "$OUT/$name.log" 2>&1
  local code=$?
  { grep -E "passed|PASS \(|^# pass|^# fail|FAIL" "$OUT/$name.log" | grep -v "^PASS  " | tail -6; echo "exit $code"; } >> "$OUT/summary.txt"
  sleep 61
}
restart() { (setsid bash tests/run-local.sh > "$OUT/server.log" 2>&1 &); sleep 3; }

restart
( for f in tests/unit/*.test.mjs; do node --test "$f" 2>&1 | grep -E "^# (pass|fail)"; done ) > "$OUT/unit.log" 2>&1
echo "=== unit" >> "$OUT/summary.txt"; cat "$OUT/unit.log" >> "$OUT/summary.txt"
( node tests/outline-accuracy.mjs 2>&1 | grep -v Warning ) > "$OUT/outline-accuracy.log"
echo "=== outline-accuracy" >> "$OUT/summary.txt"; cat "$OUT/outline-accuracy.log" >> "$OUT/summary.txt"

( node tests/gesture-corpus.mjs --json tests/gesture-accuracy-v1.7.json 2>&1 | grep -av Warning ) > "$OUT/gesture-corpus.log"
echo "=== gesture-corpus" >> "$OUT/summary.txt"; grep -a "^ALL\|recogniser" "$OUT/gesture-corpus.log" >> "$OUT/summary.txt"
( node tests/heldout-accuracy.mjs 2>&1 | grep -av Warning ) >> "$OUT/outline-accuracy.log"

run e2e-tablet            node tests/e2e.cjs
run e2e-v13-chromium      node tests/e2e-v13.cjs
run e2e-v13-webkit        env BROWSER=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-v13.cjs
run e2e-iphone15          env DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
run e2e-iphoneSE          env DEVICE="iPhone SE" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
run e2e-iphoneProMax      env DEVICE="iPhone 15 Pro Max" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
run e2e-search-chromium   node tests/e2e-search.cjs
run e2e-search-webkit     env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-search.cjs
run e2e-scan-chromium     node tests/e2e-scan.cjs
run e2e-scan-webkit       env ENGINE=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-scan.cjs
run e2e-vault-chromium    node tests/e2e-vault.cjs
run e2e-vault-webkit      env ENGINE=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-vault.cjs
restart
run e2e-meeting           node tests/e2e-meeting.cjs
run e2e-library-ipad      env PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-library-ipad.cjs
run e2e-longrun           node tests/e2e-longrun.cjs
restart
run e2e-outline-chromium  node tests/e2e-outline.cjs
run e2e-outline-webkit    env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-outline.cjs
run e2e-compare-chromium  node tests/e2e-compare.cjs
run e2e-compare-webkit    env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-compare.cjs
run e2e-compare-ipad      env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-compare.cjs
run e2e-pen-chromium      node tests/e2e-pen.cjs
run e2e-pen-ipad          env ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-pen.cjs
run e2e-pen-ipad-land     env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-pen.cjs
run e2e-compat-v16        node tests/e2e-compat-v16.cjs
run e2e-compat-v17        node tests/e2e-compat-v17.cjs
restart
run e2e-chat-chromium     node tests/e2e-chat.cjs
restart
run e2e-chat-iphone       env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-chat.cjs
restart
run e2e-chat-ipad         env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-chat.cjs
run security              bash tests/security.sh
restart
run api-smoke             bash tests/api-smoke.sh
echo "ALL DONE" >> "$OUT/summary.txt"
