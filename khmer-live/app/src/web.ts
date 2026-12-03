import { Platform } from 'react-native';

/** Small browser helpers (file picking, saving, sharing, printing). No-ops outside a browser. */
const web = Platform.OS === 'web' && typeof document !== 'undefined';

export function pickFile(accept: string): Promise<File | null> {
  if (!web) return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.style.display = 'none';
    input.onchange = () => { resolve(input.files?.[0] ?? null); input.remove(); };
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Hand a generated document to the user: through the phone's own share sheet when it accepts files
 * (Telegram, e-mail, "Save to Files"…), otherwise as a normal download.
 * Returns how it went so the screen can say so.
 */
export async function saveOrShare(bytes: Uint8Array | string, name: string, mime: string, preferShare: boolean): Promise<'shared' | 'downloaded' | 'cancelled' | 'unavailable'> {
  if (!web) return 'unavailable';
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files: File[]; title?: string }) => Promise<void> };
  if (preferShare && nav.share && nav.canShare) {
    const file = new File([blob], name, { type: mime });
    if (nav.canShare({ files: [file] })) {
      try { await nav.share({ files: [file], title: name }); return 'shared'; }
      catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; /* else fall through to download */ }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}

/** Print an HTML document (the browser's dialog offers "Save as PDF"). */
export function printHtml(html: string): void {
  if (!web) return;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.srcdoc = html;
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) return;
    const go = () => { w.focus(); w.print(); setTimeout(() => frame.remove(), 60_000); };
    // wait for the Khmer font, or the first page prints in a fallback font
    const fonts = (w.document as Document & { fonts?: { ready: Promise<unknown> } }).fonts;
    if (fonts) void fonts.ready.then(go, go); else go();
  };
  document.body.appendChild(frame);
}

export function readText(file: File): Promise<string> { return file.text(); }
export const isWeb = web;
