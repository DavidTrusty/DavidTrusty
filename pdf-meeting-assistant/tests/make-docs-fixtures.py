"""TEST fixtures for v1.3 universal documents (original, fictional Khmer content).
Creates fixtures/docs/: khmer-meeting.docx (+ .doc .odt .rtf .txt via LibreOffice) and photo-*.{jpg,png,webp,heic}.
Requires: python-docx, pillow, pillow-heif, pypdf, LibreOffice (soffice) — for fixture generation only."""
import io, os, subprocess, random
from docx import Document
from docx.shared import Pt, Cm
from docx.oxml.ns import qn
from PIL import Image, ImageDraw, ImageFilter
import pypdf

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, 'fixtures', 'docs')
os.makedirs(out, exist_ok=True)
KH = 'Khmer OS Siemreap'

def kfont(run, size=None, bold=None, italic=None):
    run.font.name = 'Calibri'
    rpr = run._element.get_or_add_rPr()
    rf = rpr.find(qn('w:rFonts'))
    if rf is None:
        rf = rpr.makeelement(qn('w:rFonts'), {}); rpr.insert(0, rf)
    rf.set(qn('w:cs'), KH)
    if size: run.font.size = Pt(size); rpr.append(rpr.makeelement(qn('w:szCs'), {qn('w:val'): str(size * 2)}))
    if bold: run.bold = True; rpr.append(rpr.makeelement(qn('w:bCs'), {}))
    if italic: run.italic = True

d = Document()
sec = d.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.2)
p = d.add_paragraph(); p.alignment = 1
kfont(p.add_run('ព្រះរាជាណាចក្រកម្ពុជា\nជាតិ សាសនា ព្រះមហាក្សត្រ'), 14, bold=True)
h = d.add_heading(level=1); h.alignment = 1
kfont(h.add_run('សេចក្តីព្រាងប្រកាស ស្តីពី ការរៀបចំកិច្ចប្រជុំអន្តរក្រសួង'), 18, bold=True)
p = d.add_paragraph(); p.alignment = 1
kfont(p.add_run('(ឯកសារសាកល្បងសម្រាប់តេស្តកម្មវិធី — មិនមែនជាឯកសារផ្លូវការ)'), 10, italic=True)
arts = [
 'ប្រកាសនេះមានគោលបំណងកំណត់នីតិវិធីសម្រាប់ការរៀបចំ និងការដឹកនាំកិច្ចប្រជុំអន្តរក្រសួង ឱ្យមានប្រសិទ្ធភាព តម្លាភាព និងទាន់ពេលវេលា។',
 'លេខាធិការដ្ឋានត្រូវផ្ញើរបៀបវារៈ និងឯកសារពាក់ព័ន្ធទៅកាន់សមាជិក យ៉ាងតិច ៣ (បី) ថ្ងៃធ្វើការ មុនកិច្ចប្រជុំ។',
 'សមាជិកកិច្ចប្រជុំត្រូវរក្សាការសម្ងាត់នៃឯកសារដែលបានចាត់ថ្នាក់ ហើយមិនត្រូវចែកចាយទៅភាគីទីបីដោយគ្មានការអនុញ្ញាតឡើយ។',
 'កំណត់ហេតុកិច្ចប្រជុំត្រូវរៀបចំ និងដាក់ជូនប្រធានកិច្ចប្រជុំពិនិត្យ និងចុះហត្ថលេខា ក្នុងរយៈពេល ៥ (ប្រាំ) ថ្ងៃធ្វើការ បន្ទាប់ពីកិច្ចប្រជុំ។',
 'ក្នុងករណីមានការប្រជុំបន្ទាន់ ប្រធានអាចកោះប្រជុំតាមប្រព័ន្ធអេឡិចត្រូនិក ដោយត្រូវជូនដំណឹងយ៉ាងតិច ២៤ (ម្ភៃបួន) ម៉ោងជាមុន។',
 'មន្ត្រីណាដែលល្មើសនឹងបទប្បញ្ញត្តិនៃប្រកាសនេះ ត្រូវទទួលទណ្ឌកម្មវិន័យ តាមលក្ខន្តិកៈមន្ត្រីរាជការស៊ីវិល។',
]
n = 0
for ch in range(1, 5):
    hh = d.add_heading(level=2); hh.alignment = 1
    kfont(hh.add_run(f'ជំពូកទី {"០១២៣៤៥៦៧៨៩"[ch]}'), 14, bold=True)
    for a in arts:
        n += 1
        num = ''.join('០១២៣៤៥៦៧៨៩'[int(c)] for c in str(n))
        p = d.add_paragraph()
        kfont(p.add_run(f'មាត្រា {num}.- '), 12, bold=True)
        kfont(p.add_run(a), 12)
    if ch == 1:
        p = d.add_paragraph(); kfont(p.add_run('សមាសភាពកិច្ចប្រជុំ៖'), 12, bold=True)
        for item in ['ប្រធានកិច្ចប្រជុំ', 'អនុប្រធានកិច្ចប្រជុំ', 'លេខាធិការដ្ឋាន']:
            li = d.add_paragraph(style='List Bullet'); kfont(li.add_run(item), 12)
        t = d.add_table(rows=1, cols=3); t.style = 'Table Grid'
        for c, txt in zip(t.rows[0].cells, ['ល.រ', 'ក្រសួង/ស្ថាប័ន', 'តួនាទី']):
            c.text = ''; kfont(c.paragraphs[0].add_run(txt), 12, bold=True)
        for i, (m, r) in enumerate([('ក្រសួងមហាផ្ទៃ', 'ប្រធាន'), ('ក្រសួងសេដ្ឋកិច្ច និងហិរញ្ញវត្ថុ', 'សមាជិក'), ('ក្រសួងប្រៃសណីយ៍ និងទូរគមនាគមន៍', 'សមាជិក'), ('ទីស្តីការគណៈរដ្ឋមន្ត្រី', 'លេខាធិការដ្ឋាន')]):
            row = t.add_row().cells
            for c, txt in zip(row, ['០១២៣៤៥៦៧៨៩'[i + 1], m, r]):
                c.text = ''; kfont(c.paragraphs[0].add_run(txt), 12)
        img = Image.new('RGB', (600, 200), '#eef2fa'); dr = ImageDraw.Draw(img)
        dr.rectangle([10, 10, 590, 190], outline='#14284b', width=6); dr.ellipse([250, 40, 350, 160], outline='#c62828', width=8)
        buf = io.BytesIO(); img.save(buf, 'PNG'); buf.seek(0)
        d.add_picture(buf, width=Cm(12))
docx_path = os.path.join(out, 'khmer-meeting.docx')
d.save(docx_path)
for fmt, ext in [('doc', 'doc'), ('odt', 'odt'), ('rtf', 'rtf'), ('txt:Text (encoded):UTF8', 'txt'), ('pdf', 'pdf')]:
    subprocess.run(['soffice', '--headless', '--convert-to', fmt, '--outdir', out, docx_path], check=True, capture_output=True, timeout=180)
os.rename(os.path.join(out, 'khmer-meeting.pdf'), os.path.join(out, 'khmer-meeting-libreoffice.pdf'))

# Photographs of Khmer pages (from the scanned fixture), various formats.
import pillow_heif
pillow_heif.register_heif_opener()
r = pypdf.PdfReader(os.path.join(here, 'fixtures', 'khmer-scanned.pdf'))
random.seed(5)
for k, page in enumerate(r.pages):
    im = Image.open(io.BytesIO(list(page.images)[0].data)).convert('RGB')
    w, h = im.size
    bg = Image.new('RGB', (int(w * 1.12), int(h * 1.1)), (128, 110, 92))  # table under the paper
    paper = im.rotate(random.uniform(-2.5, 2.5), expand=True, fillcolor=(128, 110, 92)).filter(ImageFilter.GaussianBlur(0.7))
    bg.paste(paper, ((bg.width - paper.width) // 2, (bg.height - paper.height) // 2))
    tint = Image.new('RGB', bg.size, (255, 236, 205))
    photo = Image.blend(bg, tint, 0.12)
    if k == 0:
        photo.save(os.path.join(out, 'photo-1.jpg'), quality=85)
        photo.save(os.path.join(out, 'photo-1.heic'), quality=80)
        # same photo stored sideways with EXIF orientation 6 (as phones do)
        side = photo.rotate(90, expand=True)
        exif = Image.Exif(); exif[0x0112] = 6
        side.save(os.path.join(out, 'photo-exif-rotated.jpg'), quality=85, exif=exif.tobytes())
        photo.save(os.path.join(out, 'photo-1.webp'), quality=80)
    else:
        photo.save(os.path.join(out, 'photo-2.png'))
print(sorted(os.listdir(out)))
