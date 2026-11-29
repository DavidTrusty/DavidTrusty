import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';
import { formatMoney } from '@khgopay/core';
import { formatDateTime, networkName } from './format';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export interface ReceiptLabels {
  title: string; watermark: string | null; reference: string; dateTime: string; paidTo: string; account: string; bank: string; amount: string; rate: string; converted: string; fee: string; total: string;
  card: string; status: string; statusValue: string; footer: string; notCharged: string;
}

/** Receipt HTML. Simulated receipts carry a large diagonal watermark and a banner that cannot be cropped out easily. */
export function receiptHtml(p: any, l: ReceiptLabels): string {
  const row = (k: string, v: string, strong = false) => `<tr><td class="k">${esc(k)}</td><td class="v${strong ? ' strong' : ''}">${esc(v)}</td></tr>`;
  const sameCurrency = p.transactionCurrency === p.homeCurrency;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  @page { margin: 28px; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, 'Noto Sans Khmer', 'Khmer OS', sans-serif; color: #0B1F3A; margin: 0; padding: 24px; position: relative; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; }
  .logo { width: 30px; height: 30px; border-radius: 8px; background: #0B1F3A; color: #2F6BFF; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
  h1 { font-size: 15px; font-weight: 600; color: #51607A; margin: 18px 0 4px; }
  .amount { font-size: 38px; font-weight: 700; letter-spacing: -1px; }
  .banner { background: #FFF4DE; color: #9A5B00; border: 1.5px solid #F5B94A; border-radius: 10px; padding: 10px 12px; font-weight: 700; font-size: 13px; text-align: center; margin: 14px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  td { padding: 9px 0; border-bottom: 1px solid #E0E6EF; font-size: 13px; vertical-align: top; line-height: 1.5; }
  .k { color: #51607A; width: 44%; } .v { text-align: right; } .strong { font-weight: 700; font-size: 15px; }
  .foot { color: #6B7A90; font-size: 11px; margin-top: 18px; line-height: 1.5; }
  .wm { position: fixed; top: 38%; left: -10%; width: 120%; text-align: center; transform: rotate(-24deg); font-size: 34px; font-weight: 800; color: rgba(200,41,29,0.13); letter-spacing: 2px; pointer-events: none; }
</style></head><body>
  ${l.watermark ? `<div class="wm">${esc(l.watermark)}</div>` : ''}
  <div class="brand"><span class="logo">→</span> KH GoPay</div>
  ${l.watermark ? `<div class="banner">${esc(l.watermark)}</div>` : ''}
  <h1>${esc(l.title)} · ${esc(l.statusValue)}</h1>
  <div class="amount">${esc(formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true }))}</div>
  <table>
    ${row(l.reference, p.reference)}
    ${row(l.dateTime, formatDateTime(p.createdAt))}
    ${row(l.status, l.statusValue)}
    ${row(l.paidTo, p.recipient.name + (p.recipient.city ? `, ${p.recipient.city}` : ''))}
    ${row(l.account, p.recipient.bakongAccountId)}
    ${p.recipient.institution ? row(l.bank, p.recipient.institution) : ''}
    ${row(l.amount, formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true }))}
    ${sameCurrency ? '' : row(l.rate, `1 ${p.transactionCurrency} = ${p.customerRate} ${p.homeCurrency} (${formatDateTime(p.rateTimestamp)})`)}
    ${row(l.converted, formatMoney(p.convertedAmountMinor, p.homeCurrency, { code: true }))}
    ${row(l.fee, formatMoney(p.serviceFeeMinor, p.homeCurrency, { code: true }))}
    ${row(l.total, p.charged ? formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true }) : l.notCharged, true)}
    ${row(l.card, `${networkName(p.card.network)} •••• ${p.card.last4}`)}
  </table>
  <div class="foot">${esc(l.footer)}</div>
</body></html>`;
}

export async function exportReceiptPdf(p: any, labels: ReceiptLabels): Promise<void> {
  const html = receiptHtml(p, labels);
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `KH GoPay ${p.reference}` });
}

export async function shareReceiptText(p: any, labels: ReceiptLabels): Promise<void> {
  const lines = [
    labels.watermark ? `*** ${labels.watermark} ***` : null,
    `KH GoPay — ${labels.title} (${labels.statusValue})`,
    `${labels.reference}: ${p.reference}`,
    `${labels.paidTo}: ${p.recipient.name}`,
    `${labels.amount}: ${formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true })}`,
    `${labels.total}: ${p.charged ? formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true }) : labels.notCharged}`,
    formatDateTime(p.createdAt),
  ].filter(Boolean);
  await Share.share({ message: lines.join('\n') });
}
