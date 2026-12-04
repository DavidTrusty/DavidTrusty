import { describe, expect, it } from 'vitest';
import { TOOL_STRINGS } from './strings';

describe('tool strings', () => {
  it('Khmer and English have exactly the same keys and value kinds', () => {
    const km = TOOL_STRINGS.km as Record<string, unknown>, en = TOOL_STRINGS.en as Record<string, unknown>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(km).sort());
    for (const k of Object.keys(km)) {
      expect(typeof en[k], k).toBe(typeof km[k]);
      if (typeof km[k] === 'function') expect((en[k] as (...a: unknown[]) => string)(1, 2)).toBeTypeOf('string');
      else expect(String(km[k]).length, k).toBeGreaterThan(0);
    }
  });
  it('Khmer strings are written in Khmer', () => {
    const khmer = /[ក-៿]/;
    for (const [k, v] of Object.entries(TOOL_STRINGS.km)) {
      if (k === 'chars') continue; // a number counter
      const text = typeof v === 'function' ? (v as (...a: unknown[]) => string)('x', 1) : v;
      expect(khmer.test(text), k).toBe(true);
    }
  });
});
