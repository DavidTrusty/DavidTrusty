#!/usr/bin/env bash
# TEST-ONLY: the full regression in three parallel lanes. Each lane has its own app server, mock Claude
# API and storage (tests/run-local-port.sh), restarted empty before every suite — so there are no rate-limit
# waits and no suite can see another's data. The compatibility suites (fixed ports 8098/8099), security and
# API smoke run afterwards on their own. Usage: tests/run-parallel.sh [log dir]
cd "$(dirname "$0")/.."
OUT=${1:-/tmp/mas-parallel}
WK=${PLAYWRIGHT_BROWSERS_PATH_WEBKIT:-/tmp/claude-0/pwk/browsers}
mkdir -p "$OUT"; : > "$OUT/summary.txt"
suite() { # lane name cmd...
  local L=$1 name=$2; shift 2
  bash tests/run-local-port.sh "$L" > /dev/null 2>&1; sleep 2
  ( BASE=http://127.0.0.1:$((8300 + L * 10))/ STORE=/tmp/mas-lane-$L "$@" ) > "$OUT/$name.log" 2>&1
  local code=$?
  { echo "=== $name (lane $L)"; grep -aE "passed|PASS \(|PASS  long-run|^# pass|^# fail|^FAIL" "$OUT/$name.log" | grep -v "^PASS  [^l]" | tail -6; echo "exit $code"; } >> "$OUT/summary.txt"
}
lane1() {
  suite 1 e2e-tablet            node tests/e2e.cjs
  suite 1 e2e-v13-chromium      node tests/e2e-v13.cjs
  suite 1 e2e-v13-webkit        env BROWSER=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-v13.cjs
  suite 1 e2e-iphone15          env DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
  suite 1 e2e-iphoneSE          env DEVICE="iPhone SE" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
  suite 1 e2e-iphoneProMax      env DEVICE="iPhone 15 Pro Max" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-iphone.cjs
  suite 1 e2e-search-chromium   node tests/e2e-search.cjs
  suite 1 e2e-search-webkit     env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-search.cjs
  suite 1 e2e-chat-chromium     node tests/e2e-chat.cjs
  suite 1 e2e-chat-iphone       env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-chat.cjs
  suite 1 e2e-chat-ipad         env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-chat.cjs
  suite 1 e2e-design-tablet     node tests/e2e-design-v19.cjs
  suite 1 e2e-design-ipad       env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-design-v19.cjs
  suite 1 e2e-design-iphone     env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-design-v19.cjs
  suite 1 e2e-design-desktop    env DEVICE=desktop node tests/e2e-design-v19.cjs
  suite 1 e2e-robust-tablet     node tests/e2e-robustness.cjs
  suite 1 e2e-robust-iphone     env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-robustness.cjs
}
lane2() {
  suite 2 e2e-scan-chromium     node tests/e2e-scan.cjs
  suite 2 e2e-scan-webkit       env ENGINE=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-scan.cjs
  suite 2 e2e-vault-chromium    node tests/e2e-vault.cjs
  suite 2 e2e-vault-webkit      env ENGINE=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-vault.cjs
  suite 2 e2e-meeting           node tests/e2e-meeting.cjs
  suite 2 e2e-library-ipad      env PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-library-ipad.cjs
  suite 2 e2e-longrun           node tests/e2e-longrun.cjs
  suite 2 e2e-outline-chromium  node tests/e2e-outline.cjs
  suite 2 e2e-outline-webkit    env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-outline.cjs
  suite 2 e2e-bulk              node tests/e2e-bulk.cjs
  suite 2 e2e-bulk-ipad         env ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-bulk.cjs
}
lane3() {
  suite 3 e2e-compare-chromium  node tests/e2e-compare.cjs
  suite 3 e2e-compare-webkit    env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-compare.cjs
  suite 3 e2e-compare-ipad      env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-compare.cjs
  suite 3 e2e-pen-chromium      node tests/e2e-pen.cjs
  suite 3 e2e-pen-ipad          env ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-pen.cjs
  suite 3 e2e-pen-ipad-land     env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-pen.cjs
  # v2.1: sync between devices (server API, engine with two simulated devices, three browser devices)
  suite 3 sync-api              node tests/sync-api.mjs
  suite 3 sync-engine           node tests/sync-engine.mjs
  suite 3 e2e-sync              node tests/e2e-sync.cjs
  suite 3 e2e-sync-webkit       env ENGINE=webkit PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-sync.cjs
  suite 3 e2e-totp              node tests/e2e-totp.cjs
  suite 3 e2e-bio               node tests/e2e-bio.cjs
  suite 3 e2e-docmgmt           node tests/e2e-docmgmt.cjs
  suite 3 e2e-docmgmt-ipad      env ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-docmgmt.cjs
}
lane4() { # AI robustness: PHP's built-in server needs several workers here (see the suite's header)
  PHP_CLI_SERVER_WORKERS=4 suite 4 e2e-ai-robust-tablet  node tests/e2e-ai-robustness.cjs
  suite 4 e2e-malformed-tablet  node tests/e2e-malformed.cjs
  suite 4 e2e-malformed-ipad    env ENGINE=webkit DEVICE="iPad Pro 11" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-malformed.cjs
  PHP_CLI_SERVER_WORKERS=4 suite 4 e2e-ai-robust-ipad    env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-ai-robustness.cjs
  # v2.0: calendar and schedule reading
  # v2.2: on-device OCR (Tesseract.js from this site)
  suite 4 e2e-ocr               node tests/e2e-ocr.cjs
  suite 4 e2e-ocr-ipad          env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-ocr.cjs
  suite 4 e2e-calendar-tablet   node tests/e2e-calendar.cjs
  suite 4 e2e-calendar-iphone   env ENGINE=webkit DEVICE="iPhone 15" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-calendar.cjs
  suite 4 e2e-calendar-backup   node tests/e2e-calendar-backup.cjs
  suite 4 e2e-schedule-tablet   node tests/e2e-schedule.cjs
  suite 4 e2e-schedule-ipad     env ENGINE=webkit DEVICE="iPad Pro 11 landscape" PLAYWRIGHT_BROWSERS_PATH=$WK node tests/e2e-schedule.cjs
  MAS_EXTRA_CONFIG='"schedule_model_fast":"claude-haiku-5-5"' suite 4 e2e-schedule-fast  node tests/e2e-schedule-fast.cjs
}
( for f in tests/unit/*.test.mjs; do node --test "$f" 2>&1 | grep -E "^# (pass|fail)"; done ) > "$OUT/unit.log" 2>&1
echo "=== unit" >> "$OUT/summary.txt"; cat "$OUT/unit.log" >> "$OUT/summary.txt"
lane1 & lane2 & lane3 & lane4 & wait
# fixed-port suites, one after another
(setsid bash tests/run-local.sh > "$OUT/server.log" 2>&1 &); sleep 3
for s in "e2e-upgrade-matrix:node tests/e2e-upgrade-matrix.cjs" "e2e-update-scenarios:node tests/e2e-update-scenarios.cjs" "e2e-compat-v16:node tests/e2e-compat-v16.cjs" "e2e-compat-v17:node tests/e2e-compat-v17.cjs" "security:bash tests/security.sh"; do
  name=${s%%:*}; cmd=${s#*:}
  $cmd > "$OUT/$name.log" 2>&1; code=$?
  { echo "=== $name"; grep -aE "passed|^FAIL" "$OUT/$name.log" | tail -6; echo "exit $code"; } >> "$OUT/summary.txt"
done
(setsid bash tests/run-local.sh > "$OUT/server.log" 2>&1 &); sleep 3
bash tests/api-smoke.sh > "$OUT/api-smoke.log" 2>&1; echo "=== api-smoke"$'\n'"exit $?" >> "$OUT/summary.txt"
for l in 1 2 3 4; do pkill -f "php -S 127.0.0.1:$((8300 + l * 10))"; pkill -f "mock-anthropic.mjs $((9300 + l * 10))"; done
echo "ALL DONE" >> "$OUT/summary.txt"
