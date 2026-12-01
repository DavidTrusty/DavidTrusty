"""TEST-ONLY: turns the layouts from make-outline-fixtures.mjs into PDFs with a correct, invisible
Khmer text layer (regular and bold fonts, real font sizes), like a well-produced government PDF.
Requires pillow, reportlab, fonttools, brotli."""
import glob, io, json, os
from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as RLFont
from reportlab.lib.utils import ImageReader
from fontTools.ttLib import TTFont

here = os.path.dirname(os.path.abspath(__file__))
fx = os.path.join(here, 'fixtures', 'outline')
for w, name in ((400, 'KhmerR'), (700, 'KhmerB')):
    f = TTFont(os.path.join(here, '..', 'public', 'assets', 'fonts', f'noto-sans-khmer-khmer-{w}-normal.woff2'))
    f.flavor = None
    f.save(os.path.join(fx, f'_{name}.ttf'))
    pdfmetrics.registerFont(RLFont(name, os.path.join(fx, f'_{name}.ttf')))
PW, PH, K = 595.28, 841.89, 595.28 / 794
for lf in sorted(glob.glob(os.path.join(fx, '*-lines.json'))):
    name = os.path.basename(lf)[:-11]
    lines = json.load(open(lf))
    pages = json.load(open(os.path.join(fx, name + '-truth.json')))['pages']
    c = canvas.Canvas(os.path.join(fx, name + '.pdf'), pagesize=(PW, PH))
    for i in range(pages):
        img = os.path.join(fx, f'{name}-{i}.png')
        if os.path.exists(img):
            buf = io.BytesIO(); Image.open(img).convert('L').save(buf, 'JPEG', quality=55); buf.seek(0)
            c.drawImage(ImageReader(buf), 0, 0, PW, PH)
        for l in lines:
            if l['page'] != i: continue
            font = 'KhmerB' if l['bold'] else 'KhmerR'
            size = l['size'] * K
            text = l['text'].strip()
            if not text: continue
            w = pdfmetrics.stringWidth(text, font, size) or 1
            t = c.beginText()
            t.setTextRenderMode(3 if os.path.exists(img) else 0)
            t.setFont(font, size)
            t.setHorizScale(100 * (l['x1'] - l['x0']) * K / w)
            t.setTextOrigin(l['x0'] * K, PH - l['y1'] * K + (l['y1'] - l['y0']) * K * 0.3)
            t.textOut(text)
            c.drawText(t)
        c.showPage()
    c.save()
    for img in glob.glob(os.path.join(fx, f'{name}-*.png')): os.remove(img)
    os.remove(lf)
    print(name, pages, 'pages', round(os.path.getsize(os.path.join(fx, name + '.pdf')) / 1024), 'KB')
for f in glob.glob(os.path.join(fx, '_Khmer*.ttf')): os.remove(f)
