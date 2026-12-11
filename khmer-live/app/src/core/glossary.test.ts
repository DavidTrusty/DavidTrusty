import { describe, expect, it } from 'vitest';
import { GLOSSARY_SEND_CHARS, occurs, parseGlossary, relevantGlossary } from './glossary';

const G = ['Élysée = វិមានអេលីហ្សេ', 'Hun Manet = ហ៊ុន ម៉ាណែត', 'ASEAN = អាស៊ាន', 'art = សិល្បៈ', 'ASEAN = duplicate', 'bad line', '= nothing'].join('\n');

describe('3.7 personal dictionary: only the terms used are sent', () => {
  it('parses source = translation lines and skips broken ones', () => {
    expect(parseGlossary(G).map((e) => e.src)).toEqual(['Élysée', 'Hun Manet', 'ASEAN', 'art', 'ASEAN']);
  });
  it('matches Latin words only as whole words, case-insensitively', () => {
    expect(occurs('art', 'the art of war')).toBe(true);
    expect(occurs('art', 'they started early')).toBe(false);
    expect(relevantGlossary(G, 'They started at the Élysée.')).toBe('Élysée = វិមានអេលីហ្សេ');
  });
  it('matches Khmer as written, and the translation side too', () => {
    expect(relevantGlossary(G, 'ប្រជុំអាស៊ាននៅថ្ងៃនេះ')).toBe('ASEAN = អាស៊ាន');
    expect(relevantGlossary(G, 'Prime minister HUN MANET said')).toBe('Hun Manet = ហ៊ុន ម៉ាណែត');
  });
  it('drops duplicates and sends nothing for empty text or no match', () => {
    expect(relevantGlossary(G, 'asean asean')).toBe('ASEAN = អាស៊ាន');
    expect(relevantGlossary(G, '')).toBe('');
    expect(relevantGlossary(G, 'nothing relevant here')).toBe('');
  });
  it('never exceeds the per-request cap even with hundreds of terms', () => {
    const many = Array.from({ length: 600 }, (_, i) => `term${i} = ពាក្យ${i}`).join('\n');
    const text = Array.from({ length: 600 }, (_, i) => `term${i}`).join(' ');
    const out = relevantGlossary(many, text);
    expect(out.length).toBeLessThanOrEqual(GLOSSARY_SEND_CHARS);
    expect(out.startsWith('term0 = ពាក្យ0')).toBe(true);
  });
});
