#!/usr/bin/env bash
# Compatibility check on a connected Android device or emulator (adb). Tests what Android itself decides, not our code:
#   1. which "host app" visibility patterns can see "Ask Chandy AI" (probe apps, see tools/visibility-probe/README.md)
#      and what the real text-selection menu shows inside each of them;
#   2. that Share (text, link, picture, files) and "Open with" (PDF, Word) resolve to ChandyDocument;
#   3. that the Quick Settings tile service and the screen-capture parts are registered as Android requires.
# Usage: bash android/tools/emulator-compat.sh path/to/ChandyDocument.apk [probe-apk-dir]
# Needs: adb on PATH, one device. Prints PASS/FAIL lines and exits non-zero on any FAIL.
# Synthetic text only. It installs the probe apps (package names t.probe.*) and leaves ChandyDocument's data alone.
set -u
APK=${1:?ChandyDocument APK}
PROBES=${2:-$(dirname "$0")/visibility-probe/app/build/outputs/apk}
PKG=com.chandyhack.chandydocument
fails=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; fails=$((fails+1)); }
sh() { timeout 120 adb shell "$@" 2>&1 | tr -d '\r'; }

echo "Device: $(sh getprop ro.product.model) / Android $(sh getprop ro.build.version.release) (API $(sh getprop ro.build.version.sdk))"
out=$(adb install -r "$APK" 2>&1 | tail -1)
[ "$out" = "Success" ] && pass "install over the existing version (data kept: install -r)" || { fail "install: $out"; echo "Failures: $fails (install failed; nothing else can be checked)"; exit 1; }
echo "Installed: $(sh dumpsys package $PKG | grep -m1 versionName | xargs)"

# --- 2. what Android resolves (same lookups as the share sheet and "Open with")
resolves() { # action mime expected-component description
  if sh cmd package query-activities --brief -a "$1" -t "$2" | grep -q "$PKG/$3"; then pass "$4"; else fail "$4"; fi; }
resolves android.intent.action.PROCESS_TEXT text/plain .AssistantActivity "text-selection action (PROCESS_TEXT) -> assistant"
resolves android.intent.action.SEND text/plain .AssistantActivity "Share text or a link -> assistant"
resolves android.intent.action.SEND image/png .AssistantActivity "Share a picture/screenshot -> assistant"
resolves android.intent.action.SEND application/pdf .MainActivity "Share a PDF -> library import"
resolves android.intent.action.SEND_MULTIPLE application/pdf .MainActivity "Share several documents -> library import"
resolves android.intent.action.VIEW application/pdf .MainActivity "Open with: PDF"
resolves android.intent.action.VIEW application/vnd.openxmlformats-officedocument.wordprocessingml.document .MainActivity "Open with: Word .docx"
# must NOT claim things we do not handle
notclaimed() { if sh cmd package query-activities --brief -a "$1" -t "$2" | grep -q "$PKG"; then fail "must not claim $1 $2"; else pass "does not claim $1 $2"; fi; }
notclaimed android.intent.action.VIEW video/mp4
notclaimed android.intent.action.VIEW text/html
notclaimed android.intent.action.SEND_MULTIPLE image/jpeg   # a batch of photos is not something the assistant handles

# --- 3. tile + capture registration
d=$(sh dumpsys package $PKG)
echo "$d" | grep -q "android.permission.BIND_QUICK_SETTINGS_TILE" && pass "tile service protected by BIND_QUICK_SETTINGS_TILE" || fail "tile permission"
echo "$d" | grep -q "android.service.quicksettings.action.QS_TILE" && pass "tile service registered" || fail "tile registered"
# FOREGROUND_SERVICE_MEDIA_PROJECTION exists (and is required) only from Android 14 / API 34
if [ "$(sh getprop ro.build.version.sdk)" -ge 34 ]; then
  echo "$d" | grep -Eq "FOREGROUND_SERVICE_MEDIA_PROJECTION: granted=true" && pass "media-projection service permission granted (install-time)" || fail "FGS media projection permission"
else pass "media-projection service permission: not required before Android 14"; fi
for bad in SYSTEM_ALERT_WINDOW BIND_ACCESSIBILITY_SERVICE QUERY_ALL_PACKAGES READ_CLIPBOARD; do
  echo "$d" | grep -q "android.permission.$bad" && fail "must not use $bad" || pass "no $bad"; done

# --- 1. visibility from typical host apps, and the real selection menu
for f in gmail send processtext none browser; do
  a=$(ls "$PROBES/$f/debug/"*.apk 2>/dev/null | head -1); [ -n "$a" ] || { echo "SKIP  probe $f not built"; continue; }
  adb install -r "$a" >/dev/null 2>&1
  adb logcat -c
  sh am start -W -n t.probe.$f/t.probe.Main >/dev/null; sleep 5
  for try in 1 2 3; do   # slow emulators: long-press again until the selection menu has been shown
    sh input swipe 200 330 200 330 2500 >/dev/null; sleep 5
    adb logcat -d -s PROBE:I | grep -q MENU && break
  done
  sh am force-stop t.probe.$f >/dev/null
  log=$(adb logcat -d -s PROBE:I | tr -d '\r')
  sees=$(echo "$log" | grep -c "PROBE count=1 .*$PKG")
  menu=$(echo "$log" | grep -m1 "MENU" | sed 's/.*MENU //')
  case $f in none|browser) want=0 ;; *) want=1 ;; esac
  [ "$sees" = "$want" ] && pass "host with '$f' queries: sees Ask Chandy AI = $want (menu: ${menu:-no menu logged})" \
                         || fail "host with '$f' queries: expected $want, got $sees (menu: ${menu:-none})"
done
echo "Failures: $fails"
exit $((fails>0))
