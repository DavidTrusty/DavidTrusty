#!/usr/bin/env bash
# TEST-ONLY: exercises the PHP API against the local mock Anthropic server.
set -u
PW=${PW:-meeting-pass-2026}
BASE=${BASE:-http://127.0.0.1:8099}
J=$(mktemp)
j() { python3 -c "import json,sys;print(json.load(sys.stdin).get('$1',''))"; }
CSRF=$(curl -s -c $J -b $J $BASE/api/session.php | j csrf)
echo "1 unauth ask -> $(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{}' $BASE/api/ask.php) (expect 401)"
echo "2 bad pw -> $(curl -s -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"password":"nope"}' $BASE/api/login.php)"
echo "3 bad origin -> $(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H 'Origin: https://evil.example' -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"password":"x"}' $BASE/api/login.php) (expect 403)"
R=$(curl -s -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d "{\"password\":\"$PW\"}" $BASE/api/login.php); echo "4 login -> $R"
CSRF=$(echo "$R" | j csrf)
IMG=$(python3 -c "
from PIL import Image; import io,base64
im=Image.new('RGB',(400,120),'white'); b=io.BytesIO(); im.save(b,'JPEG'); print(base64.b64encode(b.getvalue()).decode())")
mk() { python3 -c "import json,sys;print(json.dumps({'requestId':'req-'+sys.argv[1],'mode':'brief','gesture':'circle','page':2,'pageCount':9,'docTitle':'សេចក្តីព្រាងច្បាប់','selectedText':'ក្រសួងត្រូវរៀបចំរបាយការណ៍ '+sys.argv[1],'textReliable':True,'context':{'heading':'មាត្រា ៥','before':'...','after':'...'},'images':[{'role':'selection','data':'$IMG'}]},ensure_ascii=False))" $1; }
echo "5 ask (stream):"
curl -sN -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d "$(mk one)" $BASE/api/ask.php | grep -v '^:' | grep '^event' | uniq -c
echo "6 duplicate -> $(curl -s -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d "$(mk one)" $BASE/api/ask.php) (expect duplicate)"
echo "7 no csrf -> $(curl -s -c $J -b $J -H 'Content-Type: application/json' -d "$(mk two)" $BASE/api/ask.php)"
echo "8 bad image -> $(curl -s -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{"requestId":"req-xyz123","selectedText":"a","images":[{"data":"aGVsbG8gd29ybGQ="}]}' $BASE/api/ask.php)"
echo "9 logout -> $(curl -s -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d '{}' $BASE/api/logout.php)"
echo "10 after logout -> $(curl -s -o /dev/null -w '%{http_code}' -c $J -b $J -H "X-CSRF-Token: $CSRF" -H 'Content-Type: application/json' -d "$(mk three)" $BASE/api/ask.php)"
rm -f $J
