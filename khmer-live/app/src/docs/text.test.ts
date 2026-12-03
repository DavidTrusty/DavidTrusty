import { describe, expect, it } from 'vitest';
import { buildBlocks } from './blocks';
import { LABELS_KM, SAMPLE_START, SAMPLE_TZ, sampleDoc } from './fixtures';
import { breakKhmer, fileName, toPlainText } from './index';
import { Z } from './testkit';

const L = LABELS_KM;
const text = (template: 'minutes' | 'bilingual' | 'actions') =>
  toPlainText(buildBlocks(sampleDoc(), { template, labels: L, header: 'អង្គភាពឧទាហរណ៍' }, { tzOffsetMinutes: SAMPLE_TZ }));

describe('toPlainText', () => {
  it('prints the same content as the other exports, as clean text', () => {
    const t = text('minutes');
    expect(t.startsWith(`អង្គភាពឧទាហរណ៍\n\n${sampleDoc().title}\n\n${L.date}: 12/11/2026\n${L.time}: 09:00 – 09:47\n`)).toBe(true);
    expect(t).toContain(`${L.decisions}\n------------------------\n- រៀបចំសិក្ខាសាលារយៈពេលពីរថ្ងៃ នៅខែមករា\n- ឯកសារមេរៀនត្រូវបកប្រែជាភាសាខ្មែរ\n`);
    expect(t).toContain(`${L.agreements}\n------------------------\n(${L.notStated})\n`);
    expect(t).toContain(`3. រៀបចំការប៉ាន់ស្មានថវិកា\n   ${L.owner}: ${L.notStated}\n   ${L.deadline}: មុនដំណាច់ខែ\n`);
    expect(t.indexOf(`(${L.recommendationsNote})`)).toBeGreaterThan(t.indexOf(L.recommendations));
    expect(t.indexOf(`(${L.recommendationsNote})`)).toBeLessThan(t.indexOf('- គួរកំណត់អ្នកទទួលខុសត្រូវ'));
    expect(t.trimEnd().endsWith(L.disclaimer)).toBe(true);
    expect(t.endsWith('\n')).toBe(true);
    expect(t).not.toMatch(/\n{3,}|\r/);
  });

  it('prints transcript lines with time, speaker and the original underneath', () => {
    const t = text('bilingual');
    expect(t).toContain('[09:01] Ms. B: សូមអរគុណ។ យើងស្នើឱ្យរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាលរយៈពេលពីរថ្ងៃ នៅខែមករា។\n        Thank you. We propose to hold the training workshop over two days in January.\n[09:02] M. C: ');
    expect(t).toContain(`[09:11] [${L.original}] and the room should have a projector <HDMI> & two microphones`);
    expect(t).toContain(`[${L.unclear}]`);
  });

  it('contains no zero-width space, even when the blocks do', () => {
    expect(text('minutes')).not.toContain(Z);
    expect(toPlainText([{ t: 'p', text: breakKhmer('កិច្ចប្រជុំបានសម្រេច') }, { t: 'bullets', items: [`ក${Z}ខ`] }])).toBe('កិច្ចប្រជុំបានសម្រេច\n\n- កខ\n');
  });
});

describe('fileName', () => {
  it('keeps Khmer letters, removes what file systems refuse, adds the date', () => {
    expect(fileName(sampleDoc(), 'docx', SAMPLE_TZ)).toBe('ឧទាហរណ៍-EXAMPLE-—-កិច្ចប្រជុំរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាល-2026-11-12.docx');
    expect(fileName({ title: ' a/b\\c:d*e?f"g<h>i|j\n.. ', startedAt: SAMPLE_START }, '.PDF', 0)).toBe('a-b-c-d-e-f-g-h-i-j-2026-11-12.pdf');
    expect(fileName({ title: `ក${Z}ខ`, startedAt: SAMPLE_START }, 'txt', 0)).toBe('កខ-2026-11-12.txt');
  });
  it('falls back when there is no usable title, and uses the local date', () => {
    expect(fileName({ title: ' /// ', startedAt: SAMPLE_START }, 'docx', 0)).toBe('khmer-live-2026-11-12.docx');
    expect(fileName({ title: 'x', startedAt: Date.UTC(2026, 11, 31, 20, 0) }, 'docx', 420)).toBe('x-2027-01-01.docx');
    expect(fileName({ title: 'x', startedAt: SAMPLE_START }, '../..', 0)).toBe('x-2026-11-12.txt');
  });
  it('shortens a long title without cutting a Khmer cluster', () => {
    const name = fileName({ title: 'ស្ត្រី'.repeat(40), startedAt: SAMPLE_START }, 'docx', 0);
    const base = name.replace(/-2026-11-12\.docx$/, '');
    expect(base.length).toBeLessThanOrEqual(60);
    expect(base).toBe('ស្ត្រី'.repeat(base.length / 'ស្ត្រី'.length));
  });
});
