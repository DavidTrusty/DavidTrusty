#!/usr/bin/env bash
# Builds dist/pdf-meeting-assistant-v<APP_VERSION>.zip — the package uploaded to cPanel.
# Contents (same layout as the earlier releases): the committed app/ and public/ files, the installed
# Composer libraries (app/vendor), storage/.htaccess only, the guides in docs/, README, CHANGELOG and
# tools/verify-live.sh. Never included: app/config.php, anything else in storage/, tests, fixtures,
# preview, screenshots of earlier versions.
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(sed -n "s/.*APP_VERSION = '\([0-9.]*\)'.*/\1/p" app/bootstrap.php)
[ -d app/vendor/anthropic-ai ] || { echo "app/vendor missing: run composer install in app/ first" >&2; exit 1; }
STAGE=$(mktemp -d)/pdf-meeting-assistant
mkdir -p "$STAGE"
git ls-files app public | grep -v '^app/config.php$' | while read -r f; do mkdir -p "$STAGE/$(dirname "$f")"; cp -p "$f" "$STAGE/$f"; done
cp -rp app/vendor "$STAGE/app/vendor"
# Composer may install some libraries as git checkouts: their .git history is not part of the app
find "$STAGE/app/vendor" -name .git -prune -exec rm -rf {} +
mkdir -p "$STAGE/storage" "$STAGE/tools" "$STAGE/docs"
cp -p storage/.htaccess "$STAGE/storage/"
cp -p tools/verify-live.sh "$STAGE/tools/"
cp -p tools/sign-release.mjs "$STAGE/tools/"
# signed updates: the owner signs on their own computer first (node tools/sign-release.mjs --key <offline key>)
for f in release-manifest.json release-manifest.sig; do if [ -f "public/$f" ]; then cp -p "public/$f" "$STAGE/public/"; fi; done
cp -p README.md CHANGELOG.md "$STAGE/"
cp -p docs/*.md docs/QUICK-START-KM.pdf "$STAGE/docs/"
[ -d docs/screenshots/v20 ] && { mkdir -p "$STAGE/docs/screenshots"; cp -rp docs/screenshots/v20 "$STAGE/docs/screenshots/"; }
[ ! -e "$STAGE/app/config.php" ] || { echo "config.php must not be packaged" >&2; exit 1; }
mkdir -p dist
OUT="$PWD/dist/pdf-meeting-assistant-v$V.zip"
rm -f "$OUT"
(cd "$(dirname "$STAGE")" && zip -qr -X "$OUT" pdf-meeting-assistant)
rm -rf "$(dirname "$STAGE")"
echo "$OUT"
sha256sum "$OUT"
