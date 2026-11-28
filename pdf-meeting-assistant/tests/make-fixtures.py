"""Builds image-based TEST PDFs from the screenshots made by make-fixtures.mjs:
  khmer-scanned.pdf    image only (noisy, slightly rotated) — like a photocopy scan
  khmer-textlayer.pdf  clean page image + invisible, correctly encoded Khmer text
                       layer (like a properly OCR'd / well-produced PDF)
Requires: pillow, reportlab, fonttools, brotli (for converting the woff2 font)."""
import glob, json, os, random, sys
from PIL import Image, ImageFilter
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as RLFont
from fontTools.ttLib import TTFont

here = os.path.dirname(os.path.abspath(__file__))
fx = os.path.join(here, 'fixtures')
ttf = os.path.join(fx, '_khmer.ttf')
f = TTFont(os.path.join(here, '..', 'public', 'assets', 'fonts', 'noto-sans-khmer-khmer-400-normal.woff2'))
f.flavor = None
f.save(ttf)
pdfmetrics.registerFont(RLFont('Khmer', ttf))

shots = sorted(glob.glob(os.path.join(fx, 'scan-*.png')), key=lambda s: int(os.path.basename(s)[5:-4]))
lines = json.load(open(os.path.join(fx, 'scan-lines.json')))
random.seed(3)

# 1) scanned
pages = []
for s in shots:
    im = Image.open(s).convert('L').resize((1240, 1754))
    im = im.rotate(0.6, fillcolor=255, resample=Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.6))
    px = im.load()
    for _ in range(9000):
        x, y = random.randrange(1240), random.randrange(1754)
        px[x, y] = random.choice((0, 90, 200))
    pages.append(im.convert('RGB'))
pages[0].save(os.path.join(fx, 'khmer-scanned.pdf'), save_all=True, append_images=pages[1:], resolution=150)

# 2) image + invisible correct text layer
PW, PH, K = 595.28, 841.89, 595.28 / 794
c = canvas.Canvas(os.path.join(fx, 'khmer-textlayer.pdf'), pagesize=(PW, PH))
for i, s in enumerate(shots):
    c.drawImage(s, 0, 0, PW, PH)
    for l in lines:
        if not (i * 1123 <= l['y0'] < (i + 1) * 1123):
            continue
        y0, y1 = l['y0'] - i * 1123, l['y1'] - i * 1123
        size = (y1 - y0) * K * 0.55
        text = l['text'].strip()
        w = pdfmetrics.stringWidth(text, 'Khmer', size) or 1
        t = c.beginText()
        t.setTextRenderMode(3)
        t.setFont('Khmer', size)
        t.setHorizScale(100 * (l['x1'] - l['x0']) * K / w)
        t.setTextOrigin(l['x0'] * K, PH - y1 * K + size * 0.55)
        t.textOut(text)
        c.drawText(t)
    c.showPage()
c.save()
for s in shots + [ttf, os.path.join(fx, 'scan-lines.json')]:
    os.remove(s)
print('ok')
