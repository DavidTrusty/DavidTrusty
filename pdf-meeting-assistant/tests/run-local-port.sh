#!/usr/bin/env bash
# TEST-ONLY: like run-local.sh, but on its own ports and storage so several suites can run side by side.
# Usage: tests/run-local-port.sh <lane 1-9>   → app on 83<lane>0, mock Claude API on 93<lane>0,
# store /tmp/mas-lane-<lane>. Every start begins with an empty store (fresh rate limits and login throttle).
set -e
cd "$(dirname "$0")/.."
L=${1:?lane}
P=$((8300 + L * 10)); M=$((9300 + L * 10)); S=/tmp/mas-lane-$L
pkill -f "mock-anthropic.mjs $M" 2>/dev/null || true
pkill -f "php -S 127.0.0.1:$P" 2>/dev/null || true
sleep 0.3
rm -rf "$S"; mkdir -p "$S"
node tests/mock-anthropic.mjs $M "$S/mock.json" > "$S/mock.log" 2>&1 &
export APP_ENV=test APP_TEST_ANTHROPIC_BASE_URL=http://127.0.0.1:$M
# MAS_EXTRA_CONFIG='"key":"value",…' adds settings for one lane (e.g. the schedule fast-model test)
EXTRA=${MAS_EXTRA_CONFIG:+,$MAS_EXTRA_CONFIG}
export APP_TEST_CONFIG="{\"force_https\":false,\"storage_dir\":\"$S\",\"anthropic_api_key\":\"sk-test-mock\",\"setup_key\":\"setupkey-123456\",\"lock_after_minutes\":10,\"sync_enabled\":true$EXTRA}"
php -r 'require "app/bootstrap.php"; Auth::setPassword("meeting-pass-2026");'
php -S 127.0.0.1:$P -t public tests/router.php > "$S/php.log" 2>&1 &
sleep 0.8
echo "lane $L: http://127.0.0.1:$P  store $S"
