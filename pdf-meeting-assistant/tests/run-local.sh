#!/usr/bin/env bash
# TEST-ONLY: starts the PHP app (php -S) + the mock Anthropic API locally.
# Usage: tests/run-local.sh [real]   ("real" = use the real Anthropic API with $ANTHROPIC_API_KEY)
set -e
cd "$(dirname "$0")/.."
S=${STORE:-/tmp/mas-test-store}
rm -rf "$S"; mkdir -p "$S"
pkill -f "mock-anthropic.mjs 8787" 2>/dev/null || true   # only this server's mock (lanes have their own)
pkill -f "php -S 127.0.0.1:8099" 2>/dev/null || true
sleep 0.3
export APP_ENV=test
if [ "${1:-}" = "real" ]; then
  export APP_TEST_CONFIG="{\"force_https\":false,\"storage_dir\":\"$S\",\"setup_key\":\"setupkey-123456\",\"lock_after_minutes\":10,\"sync_enabled\":true}"
else
  node tests/mock-anthropic.mjs 8787 "$S/mock.json" > "$S/mock.log" 2>&1 &
  export APP_TEST_ANTHROPIC_BASE_URL=http://127.0.0.1:8787
  export APP_TEST_CONFIG="{\"force_https\":false,\"storage_dir\":\"$S\",\"anthropic_api_key\":\"sk-test-mock\",\"setup_key\":\"setupkey-123456\",\"lock_after_minutes\":10}"
fi
php -r 'require "app/bootstrap.php"; Auth::setPassword("meeting-pass-2026");'
php -S 127.0.0.1:8099 -t public tests/router.php > "$S/php.log" 2>&1 &
for i in $(seq 1 100); do curl -s -o /dev/null http://127.0.0.1:8099/api/ping.php && break; sleep 0.05; done
echo "App: http://127.0.0.1:8099  password: meeting-pass-2026  store: $S"
