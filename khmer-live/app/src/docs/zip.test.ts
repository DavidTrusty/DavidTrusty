import { describe, expect, it } from 'vitest';
import { childProcess, fs, have, tmpDir, unzipStored } from './testkit';
import { crc32, utf8, zip } from './zip';

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('writes entries that read back byte for byte, with UTF-8 names', () => {
    const binary = Uint8Array.from({ length: 700 }, (_, i) => (i * 7) & 0xff);
    const bytes = zip(
      [
        { name: 'word/document.xml', data: '<a>ខ្មែរ &amp; français</a>' },
        { name: 'ឯកសារ/កំណត់ហេតុ.txt', data: 'សួស្តី' },
        { name: 'empty.bin', data: new Uint8Array(0) },
        { name: 'data.bin', data: binary },
      ],
      new Date(2026, 10, 12, 9, 30, 0),
    );
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const files = unzipStored(bytes);
    expect(files.map((f) => f.name)).toEqual(['word/document.xml', 'ឯកសារ/កំណត់ហេតុ.txt', 'empty.bin', 'data.bin']);
    expect(files[0].text).toBe('<a>ខ្មែរ &amp; français</a>');
    expect(files[1].text).toBe('សួស្តី');
    expect(files[2].data.length).toBe(0);
    expect(Array.from(files[3].data)).toEqual(Array.from(binary));
  });

  it.skipIf(!have('unzip'))('passes `unzip -t` (real tool)', () => {
    const dir = fs.mkdtempSync(`${tmpDir()}/kl-zip-`);
    try {
      const file = `${dir}/t.zip`;
      fs.writeFileSync(file, zip([{ name: 'a/b.xml', data: '<x/>' }, { name: 'c.txt', data: 'សួស្តី' }]));
      const out = childProcess.execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
      expect(out).toMatch(/No errors detected/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
