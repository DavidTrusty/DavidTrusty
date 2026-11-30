#!/usr/bin/env bash
# Checks a DEPLOYED copy of the app from any computer (needs curl + python3).
#   tools/verify-live.sh https://docs.example.com            → public checks only
#   MAS_PASSWORD='…' tools/verify-live.sh https://docs.example.com   → also signs in and
#        runs ONE real Claude request (the "Test AI connection" call, about US$0.01) and a
#        streaming check. The password is read from the environment, never stored.
set -u
B="${1:-}"; B="${B%/}"
[ -z "$B" ] && { echo "usage: $0 https://your-subdomain.example.com"; exit 2; }
pass=0; fail=0; warn=0
ok() { echo "  OK    $1"; pass=$((pass+1)); }
ko() { echo "  FAIL  $1"; fail=$((fail+1)); }
wn() { echo "  WARN  $1"; warn=$((warn+1)); }
hdr() { curl -sI --max-time 20 "$1" | tr -d '\r'; }
code() { curl -s -o /dev/null --max-time 20 -w '%{http_code}' "$1"; }
jget() { python3 -c "import json,sys
try: d=json.load(sys.stdin)
except Exception: print(''); sys.exit()
v=d
for k in '$1'.split('.'):
    v=v.get(k,'') if isinstance(v,dict) else ''
print(v)"; }

echo "== $B"
case "$B" in https://*) ok "address uses HTTPS";; *) ko "address is not https:// (camera, PWA install and secure cookies need HTTPS)";; esac
H=$(hdr "$B/")
echo "$H" | head -1 | grep -q " 200" && ok "home page answers 200" || ko "home page: $(echo "$H" | head -1)"
HTTP="http://${B#https://}"
L=$(curl -sI --max-time 20 "$HTTP/" | tr -d '\r' | grep -i '^location:' | head -1)
echo "$L" | grep -qi 'https://' && ok "http:// redirects to https://" || wn "http:// does not redirect to https:// (enable Force HTTPS in cPanel / keep force_https => true)"
for h in "content-security-policy: default-src 'self'" "x-content-type-options: nosniff" "x-frame-options: DENY" "referrer-policy: no-referrer" "strict-transport-security:"; do
  echo "$H" | grep -qi "^$h" && ok "header ${h%%:*}" || ko "missing header: $h"
done
echo "$H" | grep -i '^permissions-policy:' | grep -q 'camera=(self)' && ok "camera allowed for this site only (scanner)" || ko "Permissions-Policy does not contain camera=(self): the scanner's live camera will be blocked"
echo "$H" | grep -i '^content-security-policy:' | grep -qiE "unsafe-eval|script-src[^;]*unsafe-inline" && ko "CSP allows inline/eval scripts" || ok "CSP: scripts only from the app"
echo "$H" | grep -qi '^x-powered-by' && wn "X-Powered-By header is shown (harmless; hide with expose_php=Off)" || ok "PHP version not advertised"

M=$(curl -s --max-time 20 "$B/manifest.webmanifest")
[ "$(echo "$M" | jget display)" = "standalone" ] && ok "PWA manifest (standalone)" || ko "manifest.webmanifest missing or invalid"
for f in sw.js assets/icons/icon-192.png assets/icons/icon-512.png assets/icons/maskable-512.png assets/icons/apple-touch-icon.png assets/js/app.js assets/js/vault.js assets/js/library.js assets/js/scanner.js assets/vendor/pdfjs/pdf.worker.min.js assets/vendor/doclibs/doclibs.min.js assets/vendor/heic/libheif-bundle.js assets/fonts/noto-sans-khmer-khmer-400-normal.woff2; do
  c=$(code "$B/$f"); [ "$c" = "200" ] && ok "$f" || ko "$f not reachable ($c)"
done
curl -sI --max-time 20 "$B/sw.js" | tr -d '\r' | grep -i '^content-type:' | grep -qi 'javascript' && ok "service worker served as JavaScript" || ko "sw.js has the wrong content type"
curl -sI --max-time 20 "$B/assets/js/app.js" | tr -d '\r' | grep -i '^content-type:' | grep -qi 'javascript' && ok "ES modules served as JavaScript" || ko "app.js has the wrong content type (modules will not load)"

for p in app/config.php app/bootstrap.php storage/auth.json storage/usage.json app/vendor/autoload.php _boot.php .user.ini; do
  c=$(code "$B/$p"); case "$c" in 403|404) ok "not reachable from the web: $p ($c)";; *) ko "REACHABLE FROM THE WEB: $p ($c): the document root must be the public/ folder";; esac
done

S=$(curl -s --max-time 20 "$B/api/session.php")
V=$(echo "$S" | jget version)
[ -n "$V" ] && ok "API answers (version $V)" || ko "api/session.php does not answer with JSON (PHP 8.2+ needed): $(echo "$S" | head -c 120)"
[ "$(echo "$S" | jget setupRequired)" = "False" ] && ok "access password has been created" || ko "no password yet: open $B/setup.php"
[ "$(echo "$S" | jget apiConfigured)" = "True" ] && ok "Claude API key is configured on the server" || ko "Claude API key missing in app/config.php"
[ "$(code "$B/setup.php")" != "500" ] && ok "setup page does not error" || ko "setup.php returns 500"
c=$(curl -s -o /dev/null --max-time 20 -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$B/api/ask.php"); case "$c" in 401|403) ok "AI endpoint refuses requests without sign-in ($c)";; *) ko "AI endpoint answered $c without sign-in";; esac

if [ -n "${MAS_PASSWORD:-}" ]; then
  echo "== signed-in checks (one real Claude request)"
  J="$(mktemp)"
  C=$(curl -s -c "$J" -b "$J" "$B/api/session.php" | jget csrf)
  R=$(MAS_PW="$MAS_PASSWORD" python3 -c "import json,os;print(json.dumps({'password':os.environ['MAS_PW']}))" | curl -s -c "$J" -b "$J" -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -H "Origin: $B" --data-binary @- "$B/api/login.php")
  C=$(echo "$R" | jget csrf)
  if [ -z "$C" ]; then ko "sign-in failed: $R"; else
    ok "sign-in works"
    grep -qi 'httponly' "$J" && ok "session cookie is HttpOnly" || wn "session cookie flags could not be read"
    T=$(curl -s --max-time 90 -c "$J" -b "$J" -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -H "Origin: $B" -d '{}' "$B/api/selftest.php")
    if [ "$(echo "$T" | jget ok)" = "True" ]; then
      ok "REAL Claude answer: model $(echo "$T" | jget model), $(echo "$T" | jget ms) ms, $(echo "$T" | jget tokensIn)+$(echo "$T" | jget tokensOut) tokens, US\$$(echo "$T" | jget usd): $(echo "$T" | jget answer)"
      echo "        spending so far: today \$$(echo "$T" | jget usage.day_cost) of \$$(echo "$T" | jget usage.daily_budget), month \$$(echo "$T" | jget usage.month_cost) of \$$(echo "$T" | jget usage.monthly_budget)"
    else ko "Claude test failed: $T"; fi
    # streaming: does the text arrive progressively?
    Q='{"requestId":"req-verify-'$(date +%s)'","mode":"brief","gesture":"underline","page":1,"pageCount":1,"docTitle":"verify","selectedText":"មាត្រា ១.- អនុក្រឹត្យនេះមានគោលបំណងកំណត់នីតិវិធីនៃការគ្រប់គ្រងឯកសាររដ្ឋបាលអេឡិចត្រូនិក។","textReliable":true,"context":{}}'
    O=$(curl -sN --max-time 120 -c "$J" -b "$J" -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -H "Origin: $B" -d "$Q" -w '\nTTFB=%{time_starttransfer} TOTAL=%{time_total}\n' "$B/api/ask.php")
    n=$(echo "$O" | grep -c '^event: delta'); tt=$(echo "$O" | grep '^TTFB=')
    if echo "$O" | grep -q '^event: done'; then ok "Khmer summary received ($n text pieces; $tt)"; else ko "ask.php did not finish: $(echo "$O" | tail -3 | head -c 200)"; fi
    ttfb=$(echo "$tt" | sed 's/TTFB=\([0-9.]*\).*/\1/'); total=$(echo "$tt" | sed 's/.*TOTAL=\([0-9.]*\)/\1/')
    python3 -c "import sys; sys.exit(0 if float('$total')-float('$ttfb')>0.4 else 1)" 2>/dev/null && ok "answers STREAM (first bytes ${ttfb}s, complete ${total}s)" || wn "answer arrived in one piece (${total}s): the hosting buffers output; usable, just no word-by-word display"
    curl -s -o /dev/null -c "$J" -b "$J" -H "X-CSRF-Token: $C" -H 'Content-Type: application/json' -H "Origin: $B" -d '{}' "$B/api/logout.php"
  fi
  : > "$J"   # empty the cookie jar
else
  echo "== (set MAS_PASSWORD to also test sign-in, the real Claude API and streaming)"
fi
echo; echo "$pass OK, $warn warnings, $fail failed"
[ "$fail" = 0 ]
