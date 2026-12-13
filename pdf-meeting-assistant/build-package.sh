#!/usr/bin/env bash
# Builds the deployment ZIP: dist/pdf-meeting-assistant-v<version>.zip
# Requires: php 8.2+, composer, zip.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=$(php -r 'require "app/bootstrap.php"; echo APP_VERSION;')
OUT=dist/build/pdf-meeting-assistant
rm -rf dist/build && mkdir -p "$OUT" dist
(cd app && composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction -q)
cp -r public "$OUT/public"
mkdir -p "$OUT/app" "$OUT/storage"
cp -r app/lib app/bin app/bootstrap.php app/config.sample.php app/composer.json app/composer.lock app/.htaccess "$OUT/app/"
cp -r app/vendor "$OUT/app/vendor"
cp app/.htaccess "$OUT/storage/.htaccess"
# Slim vendor: drop VCS data, tests, examples, docs.
find "$OUT/app/vendor" -type d \( -name .git -o -name tests -o -name test -o -name examples -o -name docs -o -name .github -o -name scripts \) -prune -exec rm -rf {} +
find "$OUT/app/vendor" -type f \( -name '*.md' ! -iname 'LICENSE*' -o -name 'phpunit*' -o -name '.gitattributes' -o -name '.editorconfig' \) -delete
cp README.md CHANGELOG.md "$OUT/"
mkdir -p "$OUT/docs" "$OUT/tools" && cp docs/INSTALL.md docs/TESTING-REPORT.md docs/IPHONE-TEST-GUIDE.md docs/QUICK-START-KM.md docs/QUICK-START-KM.pdf docs/DEVICE-CHECKLIST.md docs/HEADING-ACCURACY.md docs/DRAWING-PERFORMANCE.md docs/GESTURE-ACCURACY.md docs/STYLUS-CHECKLIST.md docs/ASK-AI-CHECKLIST.md docs/BEFORE-AFTER.md docs/V3.4-NEWS-CENTRE.md docs/V3.4-NEWS-COSTS.md docs/PRODUCTION-V3.4-UPDATE-HANDOVER.md docs/V3.4.1-NEWS-IMAGES.md docs/V3.4.1-LIBRARY-FOLDERS.md docs/PRODUCTION-V3.4.1-UPDATE-HANDOVER.md docs/V3.4.2-STAY-SIGNED-IN.md docs/PRODUCTION-V3.4.2-UPDATE-HANDOVER.md docs/PRODUCTION-V3.4.3-UPDATE-HANDOVER.md docs/SYNC-CHECK-OWNER-KH.md docs/V3.5-CENTRAL-LIBRARY.md docs/PRODUCTION-V3.5-UPDATE-HANDOVER.md docs/CENTRAL-LIBRARY-CHECK-KH.md docs/PRODUCTION-V3.5.1-UPDATE-HANDOVER.md docs/V4.0-CHANDY-AI-ANYWHERE.md docs/V4.0-SECURITY-ASSESSMENT.md docs/V4.0-ANDROID-INSTALL-AND-UPDATES.md docs/PRODUCTION-V4.0-UPDATE-HANDOVER.md "$OUT/docs/" && cp tools/verify-live.sh "$OUT/tools/"
mkdir -p "$OUT/docs/screenshots" && cp -r docs/screenshots/v19 "$OUT/docs/screenshots/"
rm -f "dist/pdf-meeting-assistant-v$VERSION.zip"
(cd dist/build && zip -qr -X "../pdf-meeting-assistant-v$VERSION.zip" pdf-meeting-assistant)
rm -rf dist/build
ls -lh "dist/pdf-meeting-assistant-v$VERSION.zip"
