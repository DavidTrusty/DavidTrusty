/**
 * PDF receipts.
 *
 * The receipt document is rendered by the SERVER from the authoritative payment record
 * (GET /v1/payments/:id/receipt). This module only turns that HTML into a real PDF file and hands
 * the file to the operating system — the share sheet covers Telegram, WhatsApp, Messenger, Mail,
 * AirDrop, Files ("Save to Files") and printing, whichever apps the phone has.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { api } from '@/lib/api';
import type { Language } from '@/lib/settings';

export type ReceiptLayout = 'a4' | 'compact';
const PAGE = { a4: { width: 595, height: 842 }, compact: { width: 227, height: 640 } } as const; // points; compact ≈ 80 mm wide

export async function fetchReceipt(id: string, lang: Language, layout: ReceiptLayout): Promise<{ html: string; filename: string }> {
  return api('GET', `/v1/payments/${id}/receipt?lang=${lang}&layout=${layout}`);
}

/** Render to a PDF file with a meaningful name (KH-GoPay-DEMO-<ref>.pdf). */
export async function makeReceiptPdf(id: string, lang: Language, layout: ReceiptLayout): Promise<{ uri: string; filename: string; html: string }> {
  const { html, filename } = await fetchReceipt(id, lang, layout);
  const { uri } = await Print.printToFileAsync({ html, ...PAGE[layout] });
  try {
    const target = new File(Paths.cache, filename);
    if (target.exists) target.delete();
    new File(uri).move(target);
    return { uri: target.uri, filename, html };
  } catch {
    return { uri, filename, html }; // keep the system-generated name if renaming is not possible
  }
}

/** Share the PDF file itself (not a screenshot or text). */
export async function shareReceipt(id: string, lang: Language, layout: ReceiptLayout = 'a4'): Promise<void> {
  if (Platform.OS === 'web') {
    const { html } = await fetchReceipt(id, lang, layout);
    await Print.printAsync({ html });
    return;
  }
  const pdf = await makeReceiptPdf(id, lang, layout);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: pdf.filename });
}

/**
 * Save to the phone. iOS: the share sheet's "Save to Files" is the system-approved route.
 * Android: the person picks a folder (Downloads, Drive…) and the PDF is copied there.
 * Returns true when the file was written to a folder the person chose.
 */
export async function saveReceipt(id: string, lang: Language, layout: ReceiptLayout = 'a4'): Promise<boolean> {
  if (Platform.OS === 'android') {
    const pdf = await makeReceiptPdf(id, lang, layout);
    try {
      const dir = await Directory.pickDirectoryAsync();
      const out = dir.createFile(pdf.filename.replace(/\.pdf$/, ''), 'application/pdf');
      out.write(await new File(pdf.uri).bytes());
      return true;
    } catch {
      await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf', dialogTitle: pdf.filename });
      return false;
    }
  }
  await shareReceipt(id, lang, layout);
  return false;
}

/** System print dialog (AirPrint / Android print service). */
export async function printReceipt(id: string, lang: Language, layout: ReceiptLayout = 'a4'): Promise<void> {
  const { html } = await fetchReceipt(id, lang, layout);
  await Print.printAsync({ html, ...(Platform.OS === 'web' ? {} : PAGE[layout]) });
}
