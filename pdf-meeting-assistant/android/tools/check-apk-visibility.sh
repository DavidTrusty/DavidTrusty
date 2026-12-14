#!/usr/bin/env bash
# Checks a built ChandyDocument APK for what "Ask Chandy AI" in other apps needs (see docs/V4.0.1-TEXT-SELECTION-FIX.md):
#  1. AssistantActivity: exported, PROCESS_TEXT + DEFAULT + text/plain   (the menu entry itself)
#  2. MainActivity: VIEW + DEFAULT + a document mime type                 (makes the app VISIBLE to apps such as Gmail)
#  3. the signing certificate is the ChandyDocument release key          (so it installs over the previous version)
#  4. v4.0.2: SEND text/plain + image/* on AssistantActivity (Share -> Chandy AI), the Quick Settings tile protected by
#     BIND_QUICK_SETTINGS_TILE, the capture service typed mediaProjection and NOT exported, and none of the permissions
#     we promised never to use (overlay, accessibility, all-packages visibility). See docs/V4.0.2-UNIVERSAL-COMPATIBILITY.md
# Usage: android/tools/check-apk-visibility.sh path/to/app.apk
set -euo pipefail
APK=${1:?usage: $0 app.apk}
BT=$(ls -d "${ANDROID_HOME:-/root/android-sdk}"/build-tools/* | sort -V | tail -1)
EXPECT_CERT=51aa82d9b75651f65b696f9dcc81601c025a968d82309107a4feba83c8701933
X=$("$BT/aapt2" dump xmltree --file AndroidManifest.xml "$APK")
fail=0
block() { awk -v a="$1" '/E: activity/{p=0} $0 ~ "android:name.*\"com.chandyhack.chandydocument." a "\"" {p=1} p' <<<"$X"; }
AS=$(block AssistantActivity); MA=$(block MainActivity)
grep -q 'exported(0x01010010)=true' <<<"$AS" && grep -q '"android.intent.action.PROCESS_TEXT"' <<<"$AS" \
  && grep -q '"text/plain"' <<<"$AS" && echo "OK   PROCESS_TEXT on exported AssistantActivity" || { echo "FAIL PROCESS_TEXT filter"; fail=1; }
awk '/E: intent-filter/{f=""} {f=f $0 "\n"} /application\/pdf/ && f ~ /action.VIEW/ {print "x"}' <<<"$MA" | grep -q x \
  && echo "OK   VIEW application/pdf on MainActivity (package visible to Gmail-style <queries>)" || { echo "FAIL VIEW document filter missing: Ask Chandy AI will be invisible in Gmail"; fail=1; }
ok() { if eval "$1"; then echo "OK   $2"; else echo "FAIL $2"; fail=1; fi; }
CS=$(awk '/E: (activity|service|provider|receiver)/{p=0} /android:name.*"com.chandyhack.chandydocument.CaptureService"/{p=1} p' <<<"$X")
TS=$(awk '/E: (activity|service|provider|receiver)/{p=0} /android:name.*"com.chandyhack.chandydocument.ChandyTileService"/{p=1} p' <<<"$X")
ok 'grep -q "\"android.intent.action.SEND\"" <<<"$AS" && grep -q "\"image/\*\"" <<<"$AS"' "Share text and pictures -> assistant (SEND text/plain, image/*)"
ok 'grep -q "BIND_QUICK_SETTINGS_TILE" <<<"$TS" && grep -q "QS_TILE" <<<"$TS"' "Quick Settings tile, only Android's system UI may bind it"
ok 'grep -q "foregroundServiceType(0x01010599)=0x00000020" <<<"$CS" && ! grep -q "exported(0x01010010)=true" <<<"$CS"' "capture service: type mediaProjection, not exported"
for p in SYSTEM_ALERT_WINDOW BIND_ACCESSIBILITY_SERVICE QUERY_ALL_PACKAGES READ_LOGS; do
  ok '! grep -q "android.permission.$p" <<<"$X"' "does not use $p"; done
CERT=$("$BT/apksigner" verify --print-certs "$APK" | awk '/Signer #1 certificate SHA-256/{print $NF}')
[ "$CERT" = "$EXPECT_CERT" ] && echo "OK   signed with the ChandyDocument release key" || { echo "FAIL signer $CERT (expected $EXPECT_CERT)"; fail=1; }
"$BT/aapt2" dump badging "$APK" | sed -n "/^package:/{p;q}" || true
exit $fail
