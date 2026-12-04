/**
 * Clipboard reading for the text tool. Called ONLY from the "Paste" button's press handler — the
 * app never reads the clipboard by itself. Browsers ask for permission or show a paste prompt; a
 * refusal is reported so the screen can tell the user to long-press and paste instead.
 */
export type PasteResult = { ok: true; text: string } | { ok: false; reason: 'denied' | 'empty' | 'unsupported' };

export async function pasteFromClipboard(nav: { clipboard?: { readText?: () => Promise<string> } } | undefined = globalThis.navigator as never): Promise<PasteResult> {
  const read = nav?.clipboard?.readText;
  if (!read) return { ok: false, reason: 'unsupported' };
  try {
    const text = await read.call(nav!.clipboard);
    return text.trim() ? { ok: true, text } : { ok: false, reason: 'empty' };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}
