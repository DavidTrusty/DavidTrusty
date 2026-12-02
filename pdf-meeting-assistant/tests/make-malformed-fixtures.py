#!/usr/bin/env python3
# TEST-ONLY: builds the damaged and hostile documents used by tests/e2e-malformed.cjs.
#   python3 tests/make-malformed-fixtures.py   (needs: pip install pypdf, for the password-protected PDF)
# Every "hostile" file only tries to inject markup or script into the reader; none contains anything harmful
# outside a browser, and all of it must be shown as plain text or dropped.
import os, random, zipfile
from pypdf import PdfReader, PdfWriter
here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, 'fixtures', 'khmer-textlayer.pdf')
out = os.path.join(here, 'fixtures', 'malformed')
os.makedirs(out, exist_ok=True)
w = lambda n, b: open(os.path.join(out, n), 'wb').write(b)
random.seed(19)
good = open(src, 'rb').read()
w('random-bytes.pdf', bytes(random.getrandbits(8) for _ in range(40000)))
w('empty.pdf', b'')
w('truncated.pdf', good[: len(good) * 4 // 10])
w('header-only.pdf', b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n' + bytes(random.getrandbits(8) for _ in range(3000)))
w('program.pdf', b'MZ\x90\x00' + bytes(random.getrandbits(8) for _ in range(5000)))
wr = PdfWriter(clone_from=PdfReader(src)); wr.encrypt(user_password='doc-pass-1', owner_password='owner-pass-1')
with open(os.path.join(out, 'password-doc-pass-1.pdf'), 'wb') as f: wr.write(f)
PAYLOAD = '<script>alert(1)</script><img src=x onerror=alert(2)>"><b onmouseover=alert(3)>INJECT-TEST'
esc = lambda s: s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')
w('hostile.txt', ('សេចក្តីព្រាងអនុក្រឹត្យ\n\n' + PAYLOAD + '\n').encode())
w('hostile.rtf', ('{\\rtf1\\ansi ' + PAYLOAD.replace('{', '').replace('}', '') + '\\par }').encode())
# ODT: hostile style values, a picture whose name tries to close the attribute, and markup as text
odt = os.path.join(out, 'hostile.odt')
with zipfile.ZipFile(odt, 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/vnd.oasis.opendocument.text')
    z.writestr('META-INF/manifest.xml', '<?xml version="1.0"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>')
    z.writestr('Pictures/a.png" onerror="alert(4)', bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'))
    z.writestr('content.xml', f'''<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0">
<office:automatic-styles>
<style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="left&quot; onmouseover=&quot;alert(5)"/><style:text-properties fo:font-size="12pt&quot; onclick=&quot;alert(6)"/></style:style>
</office:automatic-styles>
<office:body><office:text>
<text:h text:outline-level="1">សេចក្តីព្រាង ODT</text:h>
<text:p text:style-name="P1">{esc(PAYLOAD)}</text:p>
<text:p><draw:frame svg:width="10px" svg:height="10px"><draw:image xlink:href="Pictures/a.png&quot; onerror=&quot;alert(4)"/></draw:frame></text:p>
</office:text></office:body></office:document-content>''')
# DOCX: markup as text and a javascript: hyperlink
docx = os.path.join(out, 'hostile.docx')
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
with zipfile.ZipFile(docx, 'w') as z:
    z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    z.writestr('_rels/.rels', f'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{R}/officeDocument" Target="word/document.xml"/></Relationships>')
    z.writestr('word/_rels/document.xml.rels', f'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="{R}/hyperlink" Target="javascript:alert(7)" TargetMode="External"/></Relationships>')
    z.writestr('word/document.xml', f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="{W}" xmlns:r="{R}"><w:body><w:p><w:r><w:t>សេចក្តីព្រាង DOCX</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">{esc(PAYLOAD)}</w:t></w:r></w:p><w:p><w:hyperlink r:id="rId9"><w:r><w:t>LINK-TEST</w:t></w:r></w:hyperlink></w:p></w:body></w:document>')
print('fixtures written to', out)
