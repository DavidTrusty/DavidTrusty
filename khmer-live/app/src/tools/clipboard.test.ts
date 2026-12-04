import { describe, expect, it, vi } from 'vitest';
import { pasteFromClipboard } from './clipboard';

// node:fs through a variable: the app's tsconfig has no Node types (the test itself runs in Node)
const FS = 'node:fs';
const read = async (f: string): Promise<string> => ((await import(/* @vite-ignore */ FS)) as { readFileSync: (u: URL, e: string) => string }).readFileSync(new URL(`../screens/${f}`, import.meta.url), 'utf8');

describe('clipboard', () => {
  it('reads only when called and reports text, empty, denied, unsupported', async () => {
    const readText = vi.fn(async () => 'Bonjour');
    const nav = { clipboard: { readText } };
    expect(readText).not.toHaveBeenCalled();
    expect(await pasteFromClipboard(nav)).toEqual({ ok: true, text: 'Bonjour' });
    expect(readText).toHaveBeenCalledTimes(1);
    expect(await pasteFromClipboard({ clipboard: { readText: async () => '  ' } })).toEqual({ ok: false, reason: 'empty' });
    expect(await pasteFromClipboard({ clipboard: { readText: async () => { throw new DOMException('no', 'NotAllowedError'); } } })).toEqual({ ok: false, reason: 'denied' });
    expect(await pasteFromClipboard({})).toEqual({ ok: false, reason: 'unsupported' });
  });

  it('the text screen calls it only from the Paste button, never on mount or in an effect', async () => {
    const src = await read('TextTranslate.tsx');
    const uses = src.split('\n').filter((l: string) => /pasteFromClipboard\(|clipboard\.readText/.test(l));
    expect(uses).toHaveLength(1);
    expect(uses[0]).toContain('const r = await pasteFromClipboard()');
    // the only caller of paste() is the button's onPress
    expect(src.match(/paste\(\)/g)).toHaveLength(1);
    expect(src).toContain('testID="text-paste"');
    expect(src).toMatch(/onPress=\{\(\) => void paste\(\)\}/);
    for (const f of ['CameraTranslate.tsx', 'AudioTranslate.tsx', 'ImageTranslate.tsx']) {
      expect(await read(f)).not.toMatch(/readText|pasteFromClipboard/);
    }
  });
});
