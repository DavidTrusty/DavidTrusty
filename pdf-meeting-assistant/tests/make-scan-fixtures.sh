#!/usr/bin/env bash
# TEST-ONLY: builds synthetic "camera photos" of a Khmer document for the v1.4 scanner tests.
# Needs pdftoppm, ImageMagick (convert) and ffmpeg. Ground-truth corners go to scan/truth.json.
set -euo pipefail
cd "$(dirname "$0")/fixtures"
OUT=scan; T=$(mktemp -d)
pdftoppm -r 110 -f 1 -l 1 -png docs/khmer-meeting-libreoffice.pdf "$T/page"
P=$(ls "$T"/page*.png | head -1)
# add a red round stamp and a blue signature near the bottom (details that must survive enhancement)
convert "$P" -resize 910x1287! \
  -fill none -stroke '#c62828' -strokewidth 6 -draw "circle 690,1130 760,1130" \
  -strokewidth 3 -draw "circle 690,1130 740,1130" \
  -stroke '#1a3d9c' -strokewidth 4 -draw "bezier 140,1150 200,1080 240,1190 300,1110 360,1060 380,1170 450,1120" \
  "$T/doc.png"
W=910; H=1287
bg() { # $1 size $2 colour1 $3 colour2 -> textured background
  convert -size "$1" "gradient:$2-$3" \( -size "$1" xc: +noise Random -colorspace gray -blur 0x2 \) -compose overlay -composite "$T/bg.png"; }
# 1) tilted page on a dark wooden table, shadow over the lower-left corner — portrait 1200x1600
bg 1200x1600 '#4a3426' '#2b1d14'
C1="0,0 255,230  $W,0 980,175  $W,$H 1065,1420  0,$H 150,1480"
convert "$T/doc.png" -alpha set -virtual-pixel transparent -background none -extent 1200x1600 \
  -distort Perspective "$C1" "$T/warp1.png"
convert "$T/bg.png" "$T/warp1.png" -composite \
  \( -size 1200x1600 radial-gradient:'#ffffff'-'#8a8a8a' -rotate 180 \) -compose multiply -composite \
  -quality 92 "$OUT/scan-tilted.jpg"
# 2) small rotation on a light grey desk (low contrast background) — 1200x1600
bg 1200x1600 '#c9c9c4' '#a9a9a3'
C2="0,0 170,150  $W,0 1030,205  $W,$H 990,1420  0,$H 120,1370"
convert "$T/doc.png" -alpha set -virtual-pixel transparent -background none -extent 1200x1600 \
  -distort Perspective "$C2" "$T/warp2.png"
convert "$T/bg.png" "$T/warp2.png" -composite -quality 92 "$OUT/scan-light-desk.jpg"
# 3) the page photographed sideways (landscape photo, text rotated 90°) — 1600x1200
bg 1600x1200 '#30343a' '#1d2024'
C3="0,0 1420,170  $W,0 1440,1060  $W,$H 170,1030  0,$H 200,120"
convert "$T/doc.png" -alpha set -virtual-pixel transparent -background none -extent 1600x1600 \
  -distort Perspective "$C3" -crop 1600x1200+0+0 +repage "$T/warp3.png"
convert "$T/bg.png" "$T/warp3.png" -composite -quality 92 "$OUT/scan-sideways.jpg"
cp "$T/doc.png" "$OUT/source-page.png"
cat > "$OUT/truth.json" <<J
{ "scan-tilted.jpg": [[255,230],[980,175],[1065,1420],[150,1480]],
  "scan-light-desk.jpg": [[170,150],[1030,205],[990,1420],[120,1370]],
  "scan-sideways.jpg": [[1420,170],[1440,1060],[170,1030],[200,120]] }
J
# fake webcam video for Chromium (--use-file-for-fake-video-capture), 720x960 portrait
ffmpeg -loglevel error -y -loop 1 -i "$OUT/scan-tilted.jpg" -t 1 -r 10 -vf scale=720:960 -pix_fmt yuv420p "$OUT/camera-tilted.y4m"
rm -rf "$T"; ls -la "$OUT"
