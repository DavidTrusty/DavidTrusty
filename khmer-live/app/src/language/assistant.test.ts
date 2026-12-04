import { describe, expect, it } from 'vitest';
import { askLanguage, languageRequest, simulatedReply } from './assistant';

describe('language assistant client (3.1)', () => {
  it('always asks in language mode, sends no snippets and is never confidential', () => {
    const msgs = Array.from({ length: 20 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: 'x'.repeat(5000) }));
    const r = languageRequest(msgs, 'word', { spend: 'free', glossary: 'g'.repeat(3000), lang: 'km' });
    expect(r.mode).toBe('language');
    expect(r.task).toBe('word');
    expect(r.snippets).toEqual([]);
    expect(r.confidential).toBe(false);
    expect(r.messages).toHaveLength(12);
    expect(r.messages.every((m) => m.content.length === 4000)).toBe(true);
    expect(r.glossary.length).toBe(2000);
  });

  it('normalises the server answer to explanation / suggestion paragraphs', async () => {
    let body: unknown;
    const api = { json: async (path: string, _m: string, b: unknown) => { expect(path).toBe('assistant.php'); body = b; return { provider: 'p', paragraphs: [{ text: 'a', kind: 'document' }, { text: '', kind: 'general' }, { text: 'b', kind: 'recommendation' }] }; } };
    const r = await askLanguage(api as never, [{ role: 'user', content: 'agenda' }], 'formal', { spend: 'free', glossary: '', lang: 'en' });
    expect((body as { task: string }).task).toBe('formal');
    expect(r.paragraphs).toEqual([{ text: 'a', kind: 'general' }, { text: 'b', kind: 'recommendation' }]);
  });

  it('the preview answer is marked SIMULATED', () => {
    expect(simulatedReply('hello', 'word').paragraphs.every((p) => p.text.includes('SIMULATED'))).toBe(true);
  });
});
