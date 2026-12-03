import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
export interface HistoryItem { at: number; src: string; text: string; srcLang: string; tgtLang: string; }

const pad = (n: number) => String(n).padStart(2, '0');
export function stamp(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toText(items: HistoryItem[], withSource: boolean): string {
  return items
    .map((i) => `[${stamp(i.at)}]\n${i.text}` + (withSource ? `\n(${i.src})` : ''))
    .join('\n\n');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toHtml(items: HistoryItem[], withSource: boolean, title: string): string {
  const rows = items
    .map((i) => `<div class="row"><div class="t">${esc(stamp(i.at))}</div><div class="k">${esc(i.text)}</div>${withSource ? `<div class="s">${esc(i.src)}</div>` : ''}</div>`)
    .join('');
  return `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:'Kantumruy Pro','Noto Sans Khmer','Khmer OS',sans-serif;color:#0b1b33;margin:32px;line-height:1.9}
    h1{font-size:20px;margin:0 0 16px} .row{margin:0 0 14px;page-break-inside:avoid}
    .t{font-size:10px;color:#71839b} .k{font-size:15px} .s{font-size:11px;color:#40546f;line-height:1.5}
  </style></head><body><h1>${esc(title)}</h1>${rows}</body></html>`;
}

export async function copyText(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}

export async function shareText(text: string): Promise<void> {
  if (Platform.OS === 'web') {
    const nav = globalThis.navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
    if (nav.share) { await nav.share({ text }).catch(() => undefined); return; }
    await copyText(text);
    return;
  }
  await Share.share({ message: text }).catch(() => undefined);
}

function download(name: string, mime: string, body: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function exportTxt(items: HistoryItem[], withSource: boolean): Promise<void> {
  const name = `khmer-live-${stamp(Date.now()).replace(/[: ]/g, '-')}.txt`;
  const body = toText(items, withSource);
  if (Platform.OS === 'web') { download(name, 'text/plain;charset=utf-8', body); return; }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(body);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', UTI: 'public.plain-text' });
}

export async function exportPdf(items: HistoryItem[], withSource: boolean, title: string): Promise<void> {
  const html = toHtml(items, withSource, title);
  if (Platform.OS === 'web') { await Print.printAsync({ html }); return; }
  const { uri } = await Print.printToFileAsync({ html });
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
}
