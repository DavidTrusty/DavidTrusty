/**
 * Receipt documents, rendered on the SERVER from the authoritative payment and quote records.
 * The mobile app only turns this HTML into a PDF file (expo-print) and hands it to the share sheet,
 * so nothing on a receipt can come from client-side values.
 *
 * Contents are deliberately minimal: no customer name, e-mail, phone or identity data; the card is
 * shown as network + last four digits only. Demonstration receipts carry a watermark on every page.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { formatMoney, type CurrencyCode } from '@khgopay/core';

const require = createRequire(import.meta.url);
export type ReceiptLang = 'en' | 'km' | 'zh';
export type ReceiptLayout = 'a4' | 'compact';

const L = {
  en: {
    title: 'Payment receipt', status: { succeeded: 'Successful', pending: 'Pending', failed: 'Failed', declined: 'Declined', reversed: 'Reversed', refunded: 'Refunded' } as Record<string, string>,
    simulated: 'Payment simulated', merchant: 'Paid to', bank: 'Merchant bank', account: 'Merchant account', reference: 'Reference', date: 'Date and time', amount: 'Amount (merchant currency)',
    rate: 'Exchange rate applied', converted: 'Converted amount', fee: 'Service fee', total: 'Total charged to card', estimate: 'Total (simulated)', notCharged: 'Not charged', card: 'Payment card', bill: 'Bill number',
    tz: 'Cambodia time (UTC+7)', demoBig: 'DEMONSTRATION', demoBanner: 'DEMONSTRATION RECEIPT — The merchant has NOT been paid. This document is not proof of payment.',
    footer: 'Exchange rate and fee as quoted by KH GoPay before confirmation. Your card issuer may apply its own conversion or fees.', generated: 'Generated',
  },
  km: {
    title: 'បង្កាន់ដៃបង់ប្រាក់', status: { succeeded: 'ជោគជ័យ', pending: 'កំពុងរង់ចាំ', failed: 'បរាជ័យ', declined: 'បដិសេធ', reversed: 'ត្រឡប់វិញ', refunded: 'សងវិញ' } as Record<string, string>,
    simulated: 'ការបង់ប្រាក់សាកល្បង', merchant: 'បង់ទៅ', bank: 'ធនាគារអ្នកលក់', account: 'គណនីអ្នកលក់', reference: 'លេខយោង', date: 'កាលបរិច្ឆេទ និងម៉ោង', amount: 'ចំនួនទឹកប្រាក់ (រូបិយប័ណ្ណអ្នកលក់)',
    rate: 'អត្រាប្តូរប្រាក់', converted: 'ចំនួនបានប្តូរ', fee: 'ថ្លៃសេវា', total: 'សរុបដែលកាត់ពីកាត', estimate: 'សរុប (សាកល្បង)', notCharged: 'មិនបានកាត់ប្រាក់', card: 'កាតបង់ប្រាក់', bill: 'លេខវិក្កយបត្រ',
    tz: 'ម៉ោងកម្ពុជា (UTC+7)', demoBig: 'សាកល្បង', demoBanner: 'បង្កាន់ដៃសាកល្បង — អ្នកលក់មិនបានទទួលប្រាក់ទេ។ ឯកសារនេះមិនមែនជាភស្តុតាងនៃការបង់ប្រាក់ឡើយ។',
    footer: 'អត្រាប្តូរប្រាក់ និងថ្លៃសេវា តាមការបង្ហាញរបស់ KH GoPay មុនការបញ្ជាក់។ ធនាគារចេញកាតអាចគិតអត្រា ឬថ្លៃសេវាផ្ទាល់ខ្លួន។', generated: 'បង្កើតនៅ',
  },
  zh: {
    title: '付款收据', status: { succeeded: '成功', pending: '处理中', failed: '失败', declined: '已拒绝', reversed: '已撤销', refunded: '已退款' } as Record<string, string>,
    simulated: '模拟付款', merchant: '收款方', bank: '商家银行', account: '商家账户', reference: '参考号', date: '日期和时间', amount: '金额（商家货币）',
    rate: '适用汇率', converted: '兑换金额', fee: '服务费', total: '银行卡扣款总额', estimate: '总额（模拟）', notCharged: '未扣款', card: '付款卡', bill: '账单号',
    tz: '柬埔寨时间 (UTC+7)', demoBig: '演示', demoBanner: '演示收据 — 商家并未收到款项。本文件不能作为付款凭证。',
    footer: '汇率和服务费以 KH GoPay 确认前的报价为准。发卡行可能另收兑换费用。', generated: '生成于',
  },
} as const;

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let fontCss: string | null = null;
/** Noto Sans Khmer is embedded so Khmer renders identically on every phone. CJK uses the OS fonts. */
function khmerFontCss(): string {
  if (fontCss !== null) return fontCss;
  try {
    const face = (weight: number, file: string) => {
      const data = readFileSync(require.resolve(`@expo-google-fonts/noto-sans-khmer/${file}`)).toString('base64');
      return `@font-face{font-family:'KHG Khmer';font-weight:${weight};src:url(data:font/ttf;base64,${data}) format('truetype')}`;
    };
    fontCss = face(400, '400Regular/NotoSansKhmer_400Regular.ttf') + face(700, '700Bold/NotoSansKhmer_700Bold.ttf');
  } catch {
    fontCss = ''; // falls back to the phone's own Khmer font
  }
  return fontCss;
}

export function formatCambodiaTime(d: Date | string, lang: ReceiptLang): string {
  const locale = lang === 'km' ? 'km-KH' : lang === 'zh' ? 'zh-CN' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Phnom_Penh', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));
}

/** `r` is a row from PAYMENT_SELECT (payments ⨝ quotes ⨝ cards). */
export function renderReceiptHtml(r: any, opts: { lang?: ReceiptLang; layout?: ReceiptLayout; now?: Date } = {}): { html: string; filename: string } {
  const lang = opts.lang ?? 'en';
  const t = L[lang];
  const layout = opts.layout ?? 'a4';
  const txn = r.txn_currency as CurrencyCode;
  const home = r.home_currency as CurrencyCode;
  const charged = ['succeeded', 'refunded'].includes(r.status);
  const demo = r.simulated === true || r.environment !== 'production';
  const statusLabel = demo && r.status === 'succeeded' ? `${t.simulated} · ${t.status.succeeded}` : t.status[r.status] ?? r.status;
  const network = r.card_network === 'visa' ? 'Visa' : 'Mastercard';
  const sameCurrency = txn === home;
  const feePct = (Number(r.fee_bps) / 100).toString();
  const rows: [string, string, boolean?][] = [
    [t.merchant, `${r.recipient_name}${r.recipient_city ? `, ${r.recipient_city}` : ''}`],
    ...(r.recipient_institution ? [[t.bank, r.recipient_institution] as [string, string]] : []),
    [t.account, r.recipient_account],
    [t.reference, r.reference],
    [t.date, `${formatCambodiaTime(r.created_at, lang)} · ${t.tz}`],
    ...(r.decoded?.billNumber ? [[t.bill, r.decoded.billNumber] as [string, string]] : []),
    [t.amount, formatMoney(r.txn_amount_minor, txn, { code: true })],
    ...(sameCurrency ? [] : [[t.rate, `1 ${txn} = ${r.customer_rate} ${home}`] as [string, string], [t.converted, formatMoney(r.converted_minor, home, { code: true })] as [string, string]]),
    [`${t.fee} (${feePct}%)`, formatMoney(r.fee_minor, home, { code: true })],
    [demo ? t.estimate : t.total, charged ? formatMoney(r.total_minor, home, { code: true }) : t.notCharged, true],
    [t.card, `${network} •••• ${r.card_last4}`],
  ];
  const compact = layout === 'compact';
  const ok = r.status === 'succeeded' || r.status === 'refunded';
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.title)} ${esc(r.reference)}</title>
<style>
${khmerFontCss()}
@page{size:${compact ? '80mm auto' : 'A4'};margin:${compact ? '6mm' : '16mm'}}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:-apple-system,'Helvetica Neue','Segoe UI',Roboto,Inter,'KHG Khmer','Noto Sans Khmer','Khmer Sangam MN','PingFang SC','Hiragino Sans GB','Noto Sans SC','Noto Sans CJK SC','Microsoft YaHei',sans-serif;color:#101319;font-size:${compact ? 11 : 13}px;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.wrap{max-width:${compact ? '72mm' : '170mm'};margin:0 auto;position:relative}
.wm{position:fixed;top:38%;left:-10%;width:120%;text-align:center;transform:rotate(-26deg);font-weight:800;font-size:${compact ? 26 : 70}px;line-height:1.25;color:rgba(180,35,24,.11);z-index:0;pointer-events:none;white-space:nowrap}
.wm .lat{letter-spacing:4px}
/* Khmer must never get letter-spacing: it pulls subscript consonants away from their base. */
.hd{display:flex;align-items:center;justify-content:space-between;padding-bottom:${compact ? 8 : 14}px;border-bottom:1px solid #E2E5EA}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;font-size:${compact ? 13 : 17}px;letter-spacing:-.2px}
.ttl{font-weight:600;color:#636B79;font-size:${compact ? 10 : 12}px${lang === 'en' ? ';text-transform:uppercase;letter-spacing:1px' : ''}}
.banner{margin:${compact ? 8 : 14}px 0;padding:${compact ? '6px 8px' : '10px 14px'};border:1.5px solid #E0A030;background:#FFF4DE;color:#6B4100;border-radius:8px;font-weight:700;font-size:${compact ? 10 : 12.5}px;position:relative;z-index:1}
.hero{text-align:center;padding:${compact ? '10px 0 8px' : '22px 0 18px'};position:relative;z-index:1}
.chip{display:inline-block;padding:3px 10px;border-radius:99px;font-weight:800;font-size:${compact ? 9 : 11}px;${lang === 'en' ? 'letter-spacing:.8px;text-transform:uppercase;' : ''}background:${ok ? '#E7F7EE' : '#FDECEA'};color:${ok ? '#0E6B3A' : '#B42318'}}
.chip.demo{background:#FFF1D6;color:#6B4100}
.amt{font-size:${compact ? 26 : 44}px;font-weight:800;letter-spacing:-1px;margin-top:8px;font-variant-numeric:tabular-nums}
.mer{font-weight:700;font-size:${compact ? 12 : 16}px;margin-top:2px}
table{width:100%;border-collapse:collapse;position:relative;z-index:1}
td{padding:${compact ? '4px 0' : '8px 0'};border-bottom:1px solid #ECEEF2;vertical-align:top}
td.k{color:#636B79;width:46%;padding-right:10px}
td.v{text-align:right;font-variant-numeric:tabular-nums;word-break:break-word}
tr.total td{border-bottom:0;border-top:1.5px solid #101319;padding-top:${compact ? 6 : 12}px;font-weight:800;font-size:${compact ? 12.5 : 16}px}
.foot{color:#7A8190;font-size:${compact ? 8.5 : 10.5}px;margin-top:${compact ? 8 : 16}px;position:relative;z-index:1}
</style></head><body>
${demo ? `<div class="wm"><div class="lat">DEMONSTRATION</div>${lang === 'en' ? '' : `<div>${esc(t.demoBig)}</div>`}</div>` : ''}
<div class="wrap">
  <div class="hd"><div class="brand"><svg width="${compact ? 20 : 26}" height="${compact ? 20 : 26}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#101319"/><path d="M18 28V20a2 2 0 0 1 2-2h8M18 36v8a2 2 0 0 0 2 2h8" stroke="#fff" stroke-width="4.5" stroke-linecap="round" fill="none"/><path d="M30 32h16M39 24l8 8-8 8" stroke="#C6F36B" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>KH GoPay</div><div class="ttl">${esc(t.title)}</div></div>
  ${demo ? `<div class="banner">${esc(t.demoBanner)}</div>` : ''}
  <div class="hero"><span class="chip ${demo ? 'demo' : ''}">${esc(statusLabel)}</span><div class="amt">${esc(formatMoney(r.txn_amount_minor, txn))}</div><div class="mer">${esc(r.recipient_name)}</div></div>
  <table>${rows.map(([k, v, total]) => `<tr${total ? ' class="total"' : ''}><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`).join('')}</table>
  <div class="foot">${esc(t.footer)}<br>${esc(t.generated)} ${esc(formatCambodiaTime(opts.now ?? new Date(), lang))}</div>
</div></body></html>`;
  return { html, filename: `KH-GoPay-${demo ? 'DEMO-' : ''}${r.reference}${compact ? '-compact' : ''}.pdf` };
}
