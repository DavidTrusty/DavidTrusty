#!/usr/bin/env bash
# TEST-ONLY security checks against a local php -S instance + mock API.
set -u
cd "$(dirname "$0")/.."
S=/tmp/mas-sec-store; rm -rf $S; mkdir -p $S
pass=0; fail=0
ok() { echo "PASS  $1"; pass=$((pass+1)); }
ko() { echo "FAIL  $1  — $2"; fail=$((fail+1)); }
start() { # $1 port, $2 mock mode, $3 extra config json
  MOCK_MODE=$2 node tests/mock-anthropic.mjs $(( $1 + 1000 )) $S/mock-$1.json > /dev/null 2>&1 &
  APP_ENV=test APP_TEST_ANTHROPIC_BASE_URL=http://127.0.0.1:$(( $1 + 1000 )) \
  APP_TEST_CONFIG="{\"force_https\":false,\"storage_dir\":\"$S/$1\",\"anthropic_api_key\":\"sk-mock\",\"setup_key\":\"setupkey-123456\",\"login_max_attempts\":3$3}" \
    php -S 127.0.0.1:$1 -t public tests/router.php > /dev/null 2>&1 &
  sleep 0.7
}
j() { python3 -c "import json,sys;print(json.load(sys.stdin).get('$1',''))"; }
login() { # $1 base $2 jar $3 pw -> prints csrf after login
  local c; c=$(curl -s -c $2 -b $2 $1/api/session.php | j csrf)
  curl -s -c $2 -b $2 -H "X-CSRF-Token: $c" -H 'Content-Type: application/json' -d "{\"password\":\"$3\"}" $1/api/login.php | j csrf
}
ask() { # $1 base $2 jar $3 csrf $4 id
  curl -sN -c $2 -b $2 -H "X-CSRF-Token: $3" -H 'Content-Type: application/json' \
    -d "{\"requestId\":\"req-$4-000\",\"mode\":\"brief\",\"gesture\":\"circle\",\"page\":1,\"pageCount\":1,\"selectedText\":\"មាត្រា $4\",\"textReliable\":true,\"context\":{}}" $1/api/ask.php
}

# --- setup page
start 8110 ok ""
B=http://127.0.0.1:8110; J=$S/j1
H=$(curl -s -c $J -b $J $B/setup.php)
CS=$(echo "$H" | grep -o 'name="csrf" value="[^"]*"' | sed 's/.*value="//;s/"//')
R=$(curl -s -c $J -b $J --data-urlencode "csrf=$CS" --data-urlencode "setup_key=wrong-key-xxxxx" --data-urlencode "password=abcdefghijk" --data-urlencode "password2=abcdefghijk" $B/setup.php)
echo "$R" | grep -q "Wrong setup key" && ok "setup rejects wrong setup key" || ko "setup wrong key" "no error"
R=$(curl -s -c $J -b $J --data-urlencode "csrf=$CS" --data-urlencode "setup_key=setupkey-123456" --data-urlencode "password=short" --data-urlencode "password2=short" $B/setup.php)
echo "$R" | grep -q "10" && ok "setup enforces minimum password length" || ko "setup length" "accepted"
R=$(curl -s -c $J -b $J --data-urlencode "csrf=$CS" --data-urlencode "setup_key=setupkey-123456" --data-urlencode "password=Strong-Pass-2026" --data-urlencode "password2=Strong-Pass-2026" $B/setup.php)
echo "$R" | grep -q "Password created" && ok "setup creates password" || ko "setup create" "failed"
R=$(curl -s -c $J -b $J --data-urlencode "csrf=$CS" --data-urlencode "setup_key=setupkey-123456" --data-urlencode "password=Other-Pass-2026" --data-urlencode "password2=Other-Pass-2026" $B/setup.php)
echo "$R" | grep -q "already complete" && ok "setup disabled after first use" || ko "setup disable" "still active"
grep -q '"hash":"\$argon2id\|"hash":"\$2y' $S/8110/auth.json && ok "password stored as argon2id/bcrypt hash only" || ko "hash" "$(head -c 80 $S/8110/auth.json)"

# --- brute force
J2=$S/j2
for i in 1 2 3; do C=$(curl -s -c $J2 -b $J2 $B/api/session.php | j csrf); curl -s -o /dev/null -c $J2 -b $J2 -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"password":"bad"}' $B/api/login.php; done
C=$(curl -s -c $J2 -b $J2 $B/api/session.php | j csrf)
R=$(curl -s -w ' %{http_code}' -c $J2 -b $J2 -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"password":"Strong-Pass-2026"}' $B/api/login.php)
echo "$R" | grep -q '"locked".* 429' && ok "login locked after 3 failures (even correct password refused)" || ko "lockout" "$R"

# --- static protections
for u in /app/config.sample.php /storage/auth.json /_boot.php; do
  code=$(curl -s -o /dev/null -w '%{http_code}' $B$u); [ "$code" = "403" -o "$code" = "404" ] && ok "blocked $u ($code)" || ko "blocked $u" "$code"
done
curl -sI $B/ | grep -qi "content-security-policy: default-src 'self'" && ok "CSP header on app page" || ko "CSP" "missing"
curl -sI $B/ | grep -i "permissions-policy" | grep -q "camera=(self)" && ! curl -sI $B/ | grep -i "permissions-policy" | grep -qE "camera=\*|microphone=\(self|geolocation=\(self" && ok "Permissions-Policy: camera only for this site (scanner); microphone/location stay off" || ko "Permissions-Policy" "camera policy wrong"
curl -sI $B/ | grep -i "content-security-policy" | grep -qi "script-src 'self';" && ! curl -sI $B/ | grep -i "content-security-policy" | grep -qiE "unsafe-eval|script-src[^;]*unsafe-inline|googleapis" && ok "CSP: scripts only from the app (no inline/eval; Google hosts absent when Drive import is not configured)" || ko "CSP scripts" "too permissive"
curl -sI $B/api/session.php | grep -qi "cache-control: no-store" && ok "API responses not cacheable" || ko "cache" "missing"
curl -s -c $S/j3 $B/api/session.php >/dev/null; grep -q "#HttpOnly_" $S/j3 && ok "session cookie HttpOnly" || ko "httponly" "$(tail -1 $S/j3)"

# --- budget guard
start 8120 ok ",\"daily_budget_usd\":0.13"
B=http://127.0.0.1:8120; J=$S/j4
APP_ENV=test APP_TEST_CONFIG="{\"storage_dir\":\"$S/8120\"}" php -r 'require "app/bootstrap.php"; Auth::setPassword("Strong-Pass-2026");'
C=$(login $B $J Strong-Pass-2026)
R1=$(ask $B $J $C 1 | grep -c "event: done")
R2=$(ask $B $J $C 2)
[ "$R1" = "1" ] && echo "$R2" | grep -q budget_day && ok "daily budget guard stops requests" || ko "budget" "$R2"

# --- per-minute rate limit
start 8130 ok ",\"max_requests_per_minute\":2"
B=http://127.0.0.1:8130; J=$S/j5
APP_ENV=test APP_TEST_CONFIG="{\"storage_dir\":\"$S/8130\"}" php -r 'require "app/bootstrap.php"; Auth::setPassword("Strong-Pass-2026");'
C=$(login $B $J Strong-Pass-2026)
ask $B $J $C 1 >/dev/null; ask $B $J $C 2 >/dev/null
R=$(ask $B $J $C 3); echo "$R" | grep -q rate_minute && ok "per-minute rate limit" || ko "rate" "$R"

# --- error mapping
for mode in 401 529 refusal; do
  case $mode in 401) port=8140;; 529) port=8160;; refusal) port=8150;; esac
  start $port $mode ""
  B=http://127.0.0.1:$port; J=$S/j$port
  APP_ENV=test APP_TEST_CONFIG="{\"storage_dir\":\"$S/$port\"}" php -r 'require "app/bootstrap.php"; Auth::setPassword("Strong-Pass-2026");'
  C=$(login $B $J Strong-Pass-2026)
  R=$(ask $B $J $C 1 | grep -A1 "event: error" | tail -1)
  case $mode in 401) exp=api_auth;; 529) exp=api_overloaded;; refusal) exp=refusal;; esac
  echo "$R" | grep -q "$exp" && ok "API $mode mapped to '$exp'" || ko "map $mode" "$R"
done

# --- v1.2 AI endpoints: auth, CSRF, validation, budget
start 8170 ok ""
B=http://127.0.0.1:8170; J=$S/j8170
APP_ENV=test APP_TEST_CONFIG="{\"storage_dir\":\"$S/8170\"}" php -r 'require "app/bootstrap.php"; Auth::setPassword("Strong-Pass-2026");'
C0=$(curl -s -c $J -b $J $B/api/session.php | j csrf)
for ep in search-expand search-rank overview transcribe; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H "X-CSRF-Token: $C0" -H 'Content-Type: application/json' -d '{"query":"x"}' $B/api/$ep.php)
  [ "$code" = "401" ] && ok "$ep requires sign-in" || ko "$ep auth" "$code"
done
C=$(login $B $J Strong-Pass-2026)
code=$(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H 'Content-Type: application/json' -d '{"query":"x"}' $B/api/search-expand.php)
[ "$code" = "403" ] && ok "search-expand requires CSRF token" || ko "csrf" "$code"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d "{\"query\":\"$(python3 -c 'print("ក"*400)')\"}" $B/api/search-expand.php)
echo "$R" | grep -q bad_field && ok "over-long search query rejected" || ko "query length" "$R"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d "{\"page\":1,\"image\":\"$(base64 -w0 public/assets/icons/icon-192.png)\"}" $B/api/transcribe.php)
echo "$R" | grep -q bad_image_type && ok "transcribe accepts only JPEG page images" || ko "transcribe type" "$R"

# --- v1.5: password verification / change, AI self-test
JX=$S/jx; CX=$(curl -s -c $JX -b $JX $B/api/session.php | j csrf)
R=$(curl -s -o /dev/null -w '%{http_code}' -c $JX -b $JX -H "X-CSRF-Token: $CX" -H 'Content-Type: application/json' -d '{"password":"Strong-Pass-2026"}' $B/api/verify-password.php)
[ "$R" = "401" ] && ok "verify-password requires a signed-in session" || ko "verify unauth" "$R"
R=$(curl -s -o /dev/null -w '%{http_code}' -c $JX -b $JX -H "X-CSRF-Token: $CX" -H 'Content-Type: application/json' -d '{"current":"Strong-Pass-2026","new":"Hacked-Pass-2026"}' $B/api/change-password.php)
[ "$R" = "401" ] && ok "change-password requires a signed-in session" || ko "change unauth" "$R"
R=$(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H 'Content-Type: application/json' -d '{}' $B/api/selftest.php)
[ "$R" = "403" ] && ok "selftest requires the CSRF token" || ko "selftest csrf" "$R"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"current":"not-the-password","new":"Another-Pass-2027"}' $B/api/change-password.php)
echo "$R" | grep -q '"invalid"' && ok "change-password refuses a wrong current password" || ko "change wrong current" "$R"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"current":"Strong-Pass-2026","new":"short"}' $B/api/change-password.php)
echo "$R" | grep -q password_too_short && ok "change-password enforces the minimum length" || ko "change short" "$R"
JO=$S/jo; CO=$(login $B $JO Strong-Pass-2026)     # a second signed-in device
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"current":"Strong-Pass-2026","new":"Another-Pass-2027"}' $B/api/change-password.php)
echo "$R" | grep -q '"ok":true' && ok "change-password accepts the correct current password" || ko "change ok" "$R"
grep -q 'Another-Pass-2027' -r $S/$(echo $B | sed 's/.*://') 2>/dev/null && ko "new password stored in clear text" "found" || ok "new password stored only as a hash"
R=$(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{}' $B/api/ping.php)
[ "$R" = "200" ] && ok "the session that changed the password stays signed in" || ko "session kept" "$R"
R=$(curl -s -o /dev/null -w '%{http_code}' -c $JO -b $JO -H "X-CSRF-Token: $CO" -H 'Content-Type: application/json' -d '{}' $B/api/ping.php)
[ "$R" = "401" ] && ok "other sessions are signed out after a password change" || ko "other session" "$R"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"current":"Another-Pass-2027","new":"Strong-Pass-2026"}' $B/api/change-password.php)
echo "$R" | grep -q '"ok":true' || ko "change back" "$R"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -d '{"query":"x","candidates":[{"id":1,"label":"a","text":"b"},{"id":1,"label":"a","text":"b"}]}' $B/api/search-rank.php)
echo "$R" | grep -q bad_field && ok "search-rank rejects duplicate ids" || ko "rank ids" "$R"
start 8180 ok ",\"daily_budget_usd\":0.05"
B=http://127.0.0.1:8180; J=$S/j8180
APP_ENV=test APP_TEST_CONFIG="{\"storage_dir\":\"$S/8180\"}" php -r 'require "app/bootstrap.php"; Auth::setPassword("Strong-Pass-2026");'
C=$(login $B $J Strong-Pass-2026)
python3 -c 'import json;print(json.dumps({"title":"t","pageCount":5,"outline":"ក"*50000}))' > $S/ov.json
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' --data-binary @$S/ov.json $B/api/overview.php)
echo "$R" | grep -q budget_day && ok "overview reserve exceeds small daily budget → refused before calling Claude" || ko "overview budget" "$(echo $R | head -c 100)"

# --- logs contain no document text
if grep -rq "មាត្រា" $S/*/logs 2>/dev/null; then ko "logs" "document text found in logs"; else ok "usage logs contain no document text"; fi
grep -rh '"status"' $S/*/logs/*.log | head -1

pkill -f "mock-anthropic.mjs 9" 2>/dev/null; pkill -f "127.0.0.1:81[0-9]0" 2>/dev/null; pkill -f "127.0.0.1:814" 2>/dev/null
echo "$pass passed, $fail failed"
[ $fail = 0 ]
