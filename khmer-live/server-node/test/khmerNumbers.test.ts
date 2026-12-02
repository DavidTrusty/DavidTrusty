import { describe, expect, it } from 'vitest';
import { khmerInt, khmerNumber, khmerSpeakable } from '../../app/src/core/khmerNumbers';

describe('Khmer numbers', () => {
  it('integers', () => {
    expect(khmerInt(0)).toBe('សូន្យ');
    expect(khmerInt(11)).toBe('ដប់មួយ');
    expect(khmerInt(25)).toBe('ម្ភៃប្រាំ');
    expect(khmerInt(100)).toBe('មួយរយ');
    expect(khmerInt(2026)).toBe('ពីរពាន់ម្ភៃប្រាំមួយ');
    expect(khmerInt(15000)).toBe('មួយម៉ឺនប្រាំពាន់');
    expect(khmerInt(250000)).toBe('ពីរសែនប្រាំម៉ឺន');
    expect(khmerInt(2_000_000)).toBe('ពីរលាន');
    expect(khmerInt(3_500_000_000n)).toBe('បីប៊ីលានប្រាំរយលាន');
  });
  it('formats', () => {
    expect(khmerNumber('1,250')).toBe('មួយពាន់ពីររយហាសិប');
    expect(khmerNumber('3.5')).toBe('បីក្បៀសប្រាំ');
    expect(khmerNumber('២០២៦')).toBe('ពីរពាន់ម្ភៃប្រាំមួយ');
    expect(khmerNumber('012')).toBe('សូន្យ មួយ ពីរ');
  });
  it('sentences', () => {
    expect(khmerSpeakable('កើនឡើង 5% នៅឆ្នាំ 2026។')).toBe('កើនឡើង ប្រាំ ភាគរយ នៅឆ្នាំ ពីរពាន់ម្ភៃប្រាំមួយ។');
    expect(khmerSpeakable('តម្លៃ $20 ។')).toBe('តម្លៃ ម្ភៃ ដុល្លារ ។');
    expect(khmerSpeakable('មនុស្ស 3, 4 នាក់')).toBe('មនុស្ស បី, បួន នាក់');
    expect(khmerSpeakable('គ្មានលេខ')).toBe('គ្មានលេខ');
  });
});
