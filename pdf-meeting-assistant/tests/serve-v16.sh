#!/usr/bin/env bash
# TEST-ONLY: serves the RELEASED v1.6.0 package (dist/archive) on port 8098 next to tests/run-local.sh,
# for before/after measurements (tests/perf-ink.cjs --base http://127.0.0.1:8098/). Uses the mock AI on 8787.
set -e
cd "$(dirname "$0")/.."
W=${1:-/tmp/mas-v16-serve}
pkill -f "php -S 127.0.0.1:8098" 2>/dev/null || true
rm -rf "$W"; mkdir -p "$W/store"
unzip -q dist/archive/pdf-meeting-assistant-v1.6.0.zip -d "$W"
mkdir -p "$W/pdf-meeting-assistant/tests"; cp tests/router.php "$W/pdf-meeting-assistant/tests/"
cd "$W/pdf-meeting-assistant"
export APP_ENV=test APP_TEST_ANTHROPIC_BASE_URL=http://127.0.0.1:8787
export APP_TEST_CONFIG="{\"force_https\":false,\"storage_dir\":\"$W/store\",\"anthropic_api_key\":\"sk-test-mock\",\"setup_key\":\"setupkey-123456\",\"lock_after_minutes\":10}"
php -r 'require "app/bootstrap.php"; Auth::setPassword("meeting-pass-2026");'
php -S 127.0.0.1:8098 -t public tests/router.php > "$W/php.log" 2>&1 &
sleep 0.8
echo "v1.6.0: http://127.0.0.1:8098"
