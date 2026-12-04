import * as Clipboard from 'expo-clipboard';

/** Copy text to the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try { await Clipboard.setStringAsync(text); return true; } catch { return false; }
}

/** Share text through the phone's share sheet (Web Share), falling back to copying it. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  const nav = (globalThis as { navigator?: { share?: (d: { title?: string; text: string }) => Promise<void> } }).navigator;
  if (nav?.share) {
    try { await nav.share({ title, text }); return 'shared'; }
    catch (e) { if ((e as Error)?.name === 'AbortError') return 'failed'; }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}
