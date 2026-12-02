/**
 * Receipts, built on the SERVER from the authoritative payment and quote records.
 *
 * One `ReceiptModel` (labels already translated, money already formatted) feeds every format:
 * - `renderReceiptHtml` → HTML that the app prints to PDF (layout `a4`, or `compact` = 80 mm / phone);
 * - the app's phone-size JPG, which lays the same model out natively and captures it as an image.
 * Nothing on a receipt comes from client-side values.
 *
 * Design "B" (approved 2026-12-02): black top band with a lime edge holding the amount, one lime
 * "card total" box, three or four plain rows, one demonstration notice.
 * Contents are deliberately minimal: no customer name, e-mail, phone or identity data; the card is
 * shown as network + last four digits only. Demonstration receipts carry a watermark, a DEMO stamp
 * and a notice that the merchant has not been paid.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { formatMoney, type CurrencyCode } from '@khgopay/core';

const require = createRequire(import.meta.url);
export type ReceiptLang = 'en' | 'km' | 'zh';
export type ReceiptLayout = 'a4' | 'compact';

const L = {
  en: {
    title: 'Payment receipt', receipt: 'Receipt', status: { succeeded: 'Successful', pending: 'Pending', failed: 'Failed', declined: 'Declined', reversed: 'Reversed', refunded: 'Refunded' } as Record<string, string>,
    simulated: 'Payment simulated', to: 'to', merchant: 'Paid to', bank: 'Merchant bank', account: 'Merchant account', reference: 'Reference', date: 'Date and time', amount: 'Amount (merchant currency)',
    rate: 'Exchange rate applied', converted: 'Converted amount', fee: 'Service fee', total: 'Charged to your card', estimate: 'Card total (simulated)', notCharged: 'Not charged', card: 'Paid with', bill: 'Bill number',
    includesFee: (fee: string) => `Includes ${fee} service fee`, tz: 'Cambodia time (UTC+7)', demoBig: 'DEMONSTRATION',
    demoBanner: 'Demonstration receipt. The merchant has NOT been paid. Not proof of payment.',
    footer: 'Exchange rate and fee as quoted by KH GoPay before confirmation. Your card issuer may apply its own conversion or fees. Card shown as network and last four digits only.', generated: 'Generated',
  },
  km: {
    title: 'បង្កាន់ដៃបង់ប្រាក់', receipt: 'បង្កាន់ដៃ', status: { succeeded: 'ជោគជ័យ', pending: 'កំពុងរង់ចាំ', failed: 'បរាជ័យ', declined: 'បដិសេធ', reversed: 'ត្រឡប់វិញ', refunded: 'សងវិញ' } as Record<string, string>,
    simulated: 'ការបង់ប្រាក់សាកល្បង', to: 'ទៅ', merchant: 'បង់ទៅ', bank: 'ធនាគារអ្នកលក់', account: 'គណនីអ្នកលក់', reference: 'លេខយោង', date: 'កាលបរិច្ឆេទ និងម៉ោង', amount: 'ចំនួនទឹកប្រាក់ (រូបិយប័ណ្ណអ្នកលក់)',
    rate: 'អត្រាប្តូរប្រាក់', converted: 'ចំនួនបានប្តូរ', fee: 'ថ្លៃសេវា', total: 'កាត់ពីកាតរបស់អ្នក', estimate: 'សរុបលើកាត (សាកល្បង)', notCharged: 'មិនបានកាត់ប្រាក់', card: 'បង់ដោយ', bill: 'លេខវិក្កយបត្រ',
    includesFee: (fee: string) => `រួមថ្លៃសេវា ${fee}`, tz: 'ម៉ោងកម្ពុជា (UTC+7)', demoBig: 'សាកល្បង',
    demoBanner: 'បង្កាន់ដៃសាកល្បង — អ្នកលក់មិនបានទទួលប្រាក់ទេ។ ឯកសារនេះមិនមែនជាភស្តុតាងនៃការបង់ប្រាក់ឡើយ។',
    footer: 'អត្រាប្តូរប្រាក់ និងថ្លៃសេវា តាមការបង្ហាញរបស់ KH GoPay មុនការបញ្ជាក់។ ធនាគារចេញកាតអាចគិតអត្រា ឬថ្លៃសេវាផ្ទាល់ខ្លួន។ កាតបង្ហាញតែប្រភេទ និងលេខ ៤ ខ្ទង់ចុងក្រោយ។', generated: 'បង្កើតនៅ',
  },
  zh: {
    title: '付款收据', receipt: '收据', status: { succeeded: '成功', pending: '处理中', failed: '失败', declined: '已拒绝', reversed: '已撤销', refunded: '已退款' } as Record<string, string>,
    simulated: '模拟付款', to: '付给', merchant: '收款方', bank: '商家银行', account: '商家账户', reference: '参考号', date: '日期和时间', amount: '金额（商家货币）',
    rate: '适用汇率', converted: '兑换金额', fee: '服务费', total: '银行卡扣款', estimate: '银行卡总额（模拟）', notCharged: '未扣款', card: '付款方式', bill: '账单号',
    includesFee: (fee: string) => `含服务费 ${fee}`, tz: '柬埔寨时间 (UTC+7)', demoBig: '演示',
    demoBanner: '演示收据 — 商家并未收到款项。本文件不能作为付款凭证。',
    footer: '汇率和服务费以 KH GoPay 确认前的报价为准。发卡行可能另收兑换费用。银行卡仅显示卡组织和后四位。', generated: '生成于',
  },
} as const;

export type ChipTone = 'demo' | 'success' | 'warning' | 'danger' | 'refund';
export interface ReceiptRow { label: string; value: string }
/** Everything a receipt shows, translated and formatted on the server. */
export interface ReceiptModel {
  lang: ReceiptLang;
  demo: boolean;
  status: string;
  brand: 'KH GoPay';
  title: string;
  receiptWord: string;
  chip: { label: string; tone: ChipTone };
  amount: string;
  toLabel: string;
  merchant: string;
  city: string | null;
  when: string;
  whenFull: string;
  total: { label: string; value: string; currency: string | null; note: string | null; charged: boolean };
  /** Short list for the phone image / compact receipt. */
  rows: ReceiptRow[];
  /** Full list for the A4 document. */
  details: ReceiptRow[];
  notice: string | null;
  watermark: string | null;
  watermarkLocal: string | null;
  stamp: string | null;
  footer: string;
  generated: string;
  reference: string;
  filename: string;
  imageFilename: string;
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

let fontCss: string | null = null;
/**
 * Manrope (the app's typeface) and Noto Sans Khmer are embedded so the PDF looks like the app and
 * Khmer renders identically on every phone. CJK uses the OS fonts. Missing files fall back quietly.
 */
function embeddedFontCss(): string {
  if (fontCss !== null) return fontCss;
  const face = (family: string, weight: number, file: string) => {
    try {
      const data = readFileSync(require.resolve(file)).toString('base64');
      return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/ttf;base64,${data}) format('truetype')}`;
    } catch {
      return '';
    }
  };
  fontCss = [
    face('KHG Sans', 600, '@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf'),
    face('KHG Sans', 700, '@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf'),
    face('KHG Sans', 800, '@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf'),
    face('KHG Khmer', 400, '@expo-google-fonts/noto-sans-khmer/400Regular/NotoSansKhmer_400Regular.ttf'),
    face('KHG Khmer', 700, '@expo-google-fonts/noto-sans-khmer/700Bold/NotoSansKhmer_700Bold.ttf'),
  ].join('\n');
  return fontCss;
}

export function formatCambodiaTime(d: Date | string, lang: ReceiptLang): string {
  const locale = lang === 'km' ? 'km-KH' : lang === 'zh' ? 'zh-CN' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Phnom_Penh', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(d));
}

/** `r` is a row from PAYMENT_SELECT (payments ⨝ quotes ⨝ cards). */
export function buildReceiptModel(r: any, opts: { lang?: ReceiptLang; now?: Date } = {}): ReceiptModel {
  const lang = opts.lang ?? 'en';
  const t = L[lang];
  const txn = r.txn_currency as CurrencyCode;
  const home = r.home_currency as CurrencyCode;
  const charged = ['succeeded', 'refunded'].includes(r.status);
  const demo = r.simulated === true || r.environment !== 'production';
  const network = r.card_network === 'visa' ? 'Visa' : 'Mastercard';
  const sameCurrency = txn === home;
  const feePct = (Number(r.fee_bps) / 100).toString();
  const rateText = `1 ${txn} = ${r.customer_rate} ${home}`;
  const card = `${network} •••• ${r.card_last4}`;
  const time = formatCambodiaTime(r.created_at, lang);
  const chip: ReceiptModel['chip'] =
    r.status === 'succeeded' ? (demo ? { label: t.simulated, tone: 'demo' } : { label: t.status.succeeded!, tone: 'success' })
      : r.status === 'pending' ? { label: t.status.pending!, tone: 'warning' }
        : r.status === 'refunded' ? { label: t.status.refunded!, tone: 'refund' }
          : { label: t.status[r.status] ?? r.status, tone: 'danger' };
  const feeText = formatMoney(r.fee_minor, home, { code: true });
  const total: ReceiptModel['total'] = charged
    ? { label: demo ? t.estimate : t.total, value: formatMoney(r.total_minor, home), currency: home, note: [t.includesFee(formatMoney(r.fee_minor, home)), sameCurrency ? null : rateText].filter(Boolean).join(' · '), charged: true }
    : { label: demo ? t.estimate : t.total, value: t.notCharged, currency: null, note: null, charged: false };
  const bank = r.recipient_institution ? [{ label: t.bank, value: String(r.recipient_institution) }] : [];
  const bill = r.decoded?.billNumber ? [{ label: t.bill, value: String(r.decoded.billNumber) }] : [];
  const base = `KH-GoPay-${demo ? 'DEMO-' : ''}${r.reference}`;
  return {
    lang, demo, status: r.status, brand: 'KH GoPay', title: t.title, receiptWord: t.receipt, chip,
    amount: formatMoney(r.txn_amount_minor, txn), toLabel: t.to, merchant: String(r.recipient_name), city: r.recipient_city ? String(r.recipient_city) : null,
    when: time, whenFull: `${time} · ${t.tz}`, total,
    rows: [{ label: t.card, value: card }, { label: t.reference, value: r.reference }, ...bank],
    details: [
      { label: t.card, value: card },
      { label: t.reference, value: r.reference },
      { label: t.date, value: `${time} · ${t.tz}` },
      { label: t.merchant, value: `${r.recipient_name}${r.recipient_city ? `, ${r.recipient_city}` : ''}` },
      ...bank,
      { label: t.account, value: String(r.recipient_account) },
      ...bill,
      { label: t.amount, value: formatMoney(r.txn_amount_minor, txn, { code: true }) },
      ...(sameCurrency ? [] : [{ label: t.rate, value: rateText }, { label: t.converted, value: formatMoney(r.converted_minor, home, { code: true }) }]),
      { label: `${t.fee} (${feePct}%)`, value: feeText },
      { label: total.label, value: charged ? formatMoney(r.total_minor, home, { code: true }) : t.notCharged },
    ],
    notice: demo ? t.demoBanner : null,
    watermark: demo ? 'DEMONSTRATION' : null,
    watermarkLocal: demo && lang !== 'en' ? t.demoBig : null,
    stamp: demo ? 'DEMO' : null,
    footer: t.footer,
    generated: `${t.generated} ${formatCambodiaTime(opts.now ?? new Date(), lang)}`,
    reference: r.reference,
    filename: `${base}.pdf`,
    imageFilename: `${base}.jpg`,
  };
}

const COLORS = { ink: '#0E1117', ob: '#101319', lime: '#C6F36B', slate: '#5E6675', faint: '#8A91A0', hair: '#E8EAEE', mist: '#EEF0F3', amber: '#7A4A00', amberSoft: '#FFF1D6', amberLine: '#F0C36A', red: '#B42318' };
const CHIP: Record<ChipTone, [string, string]> = { demo: [COLORS.amberSoft, COLORS.amber], warning: [COLORS.amberSoft, COLORS.amber], success: ['#E6F5EC', '#12804A'], danger: ['#FDECEA', COLORS.red], refund: ['#F0ECFD', '#5B3FB8'] };
const MARK = `<svg class="mk" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${COLORS.lime}"/><path d="M18 28V20a2 2 0 0 1 2-2h8M18 36v8a2 2 0 0 0 2 2h8" stroke="${COLORS.ob}" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M30 32h16M39 24l8 8-8 8" stroke="${COLORS.ob}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
const WARN = `<svg class="wi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>`;

/** HTML for printing to PDF. `compact` is the phone / 80 mm layout; `a4` the full document. */
export function renderReceiptHtml(r: any, opts: { lang?: ReceiptLang; layout?: ReceiptLayout; now?: Date } = {}): { html: string; filename: string } {
  const m = buildReceiptModel(r, opts);
  const compact = (opts.layout ?? 'a4') === 'compact';
  const [chipBg, chipFg] = CHIP[m.chip.tone];
  const latinTracking = m.lang === 'en'; // Khmer must never get letter-spacing (it detaches subscript consonants)
  const rows = (list: ReceiptRow[]) => list.map((x) => `<div class="row"><span class="k">${esc(x.label)}</span><span class="v">${esc(x.value)}</span></div>`).join('');
  const totalBox = `<div class="total${m.total.charged ? '' : ' none'}"><div class="tl">${esc(m.total.label)}</div><div class="tv">${esc(m.total.value)}${m.total.currency ? `<small>${esc(m.total.currency)}</small>` : ''}</div>${m.total.note ? `<div class="tn">${esc(m.total.note)}</div>` : ''}</div>`;
  const wm = m.watermark ? `<div class="wm"><span>${esc(m.watermark)}${m.watermarkLocal ? `<br><em>${esc(m.watermarkLocal)}</em>` : ''}</span></div>` : '';
  const html = `<!doctype html><html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(m.title)} ${esc(m.reference)}</title>
<style>
${embeddedFontCss()}
@page{size:${compact ? '80mm auto' : 'A4'};margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'KHG Sans',-apple-system,'Helvetica Neue','Segoe UI',Roboto,'KHG Khmer','Noto Sans Khmer','Khmer Sangam MN','PingFang SC','Hiragino Sans GB','Noto Sans SC','Noto Sans CJK SC','Microsoft YaHei',sans-serif;color:${COLORS.ob};background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-variant-numeric:tabular-nums}
.sheet{position:relative;${compact ? 'max-width:390px;margin:0 auto' : 'width:210mm;height:296mm;overflow:hidden'}}
.wm{position:absolute;inset:0;overflow:hidden;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:0}
.wm span{display:block;text-align:center;transform:rotate(${compact ? -30 : -38}deg);font-weight:800;font-size:${compact ? 38 : 88}px;line-height:1.2;letter-spacing:${compact ? 6 : 12}px;color:rgba(180,35,24,.06);white-space:nowrap}
.wm em{font-style:normal;letter-spacing:0;font-size:.6em}
.band{position:relative;background:${COLORS.ink};color:#fff;overflow:hidden;box-shadow:inset 0 -3px 0 ${COLORS.lime};${compact ? 'padding:22px 22px 30px;border-radius:0 0 28px 28px' : 'margin:14mm 16mm 0;padding:22px 28px 26px;border-radius:22px'}}
.glow{position:absolute;left:50%;bottom:-180px;margin-left:-240px;width:480px;height:240px;border-radius:50%;background:radial-gradient(closest-side,rgba(198,243,107,.32),rgba(198,243,107,0))}
.top{position:relative;display:flex;justify-content:space-between;align-items:center}
.brand{display:flex;align-items:center;gap:9px;font-weight:800;font-size:${compact ? 16 : 20}px}
.mk{width:${compact ? 30 : 38}px;height:${compact ? 30 : 38}px}
.right{display:flex;align-items:center;gap:12px}
.word{font-size:${compact ? 11 : 13}px;color:#A3ABBA;font-weight:700${latinTracking ? ';text-transform:uppercase;letter-spacing:1.4px' : ''}}
.stamp{border:2px solid #FF8A80;color:#FF8A80;border-radius:7px;padding:0 8px;font-weight:800;font-size:13px;letter-spacing:3px;transform:rotate(8deg)}
.hero{position:relative;text-align:${compact ? 'center' : 'left'};padding-top:${compact ? 26 : 22}px}
.chip{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:99px;background:${chipBg};color:${chipFg};font-weight:800;font-size:13px}
.wi{width:15px;height:15px}
.amt{font-size:${compact ? 58 : 56}px;font-weight:800;letter-spacing:-2.2px;line-height:1.08;margin-top:14px}
.mer{font-size:${compact ? 18 : 21}px;font-weight:700;margin-top:8px}
.mer span{color:#A3ABBA;font-weight:600}
.when{font-size:14px;color:#A3ABBA;font-weight:600;margin-top:4px}
.body{position:relative;z-index:1;${compact ? 'padding:20px 22px 24px' : 'padding:7mm 16mm 22mm'}}
.total{background:${COLORS.lime};border-radius:18px;padding:16px 18px;${compact ? '' : 'display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:20px;padding:16px 22px'}}
.total.none{background:${COLORS.mist}}
.tl{font-weight:700;font-size:14px}
.tv{font-weight:800;font-size:${compact ? 34 : 40}px;letter-spacing:-1px;margin-top:2px;${compact ? '' : 'grid-row:span 2;grid-column:2;text-align:right'}}
.total.none .tv{font-size:24px;letter-spacing:0;color:${COLORS.slate}}
.tv small{font-size:14px;letter-spacing:0;margin-left:4px}
.tn{font-size:12.5px;font-weight:600;margin-top:4px;color:#3A4A1A}
.list{margin-top:${compact ? 8 : 10}px}
.row{display:flex;justify-content:space-between;align-items:baseline;gap:14px;padding:${compact ? 14 : 9}px 0;border-bottom:1px solid ${COLORS.hair};font-size:${compact ? 15.5 : 13.5}px}
.row:last-child{border-bottom:0}
.k{color:${COLORS.slate};font-weight:600}
.v{font-weight:700;text-align:right;word-break:break-word}
.notice{display:flex;gap:10px;align-items:flex-start;margin-top:14px;padding:13px 15px;border-radius:14px;background:${COLORS.amberSoft};border:1px solid ${COLORS.amberLine};color:${COLORS.amber};font-weight:700;font-size:13px;line-height:1.45}
.notice .wi{flex:none;margin-top:1px}
.foot{margin-top:14px;font-size:${compact ? 10.5 : 11}px;line-height:1.55;color:${COLORS.faint};font-weight:600;${compact ? 'text-align:center' : ''}}
.pf{position:absolute;left:16mm;right:16mm;bottom:12mm;display:flex;justify-content:space-between;font-size:10.5px;color:${COLORS.faint};font-weight:600;border-top:1px solid ${COLORS.hair};padding-top:8px;z-index:1}
</style></head><body><div class="sheet">${wm}
<div class="band"><div class="glow"></div>
  <div class="top"><div class="brand">${MARK}${esc(m.brand)}</div><div class="right">${compact ? '' : `<span class="word">${esc(m.title)}</span>`}${m.stamp ? `<span class="stamp">${esc(m.stamp)}</span>` : `<span class="word">${esc(m.receiptWord)}</span>`}</div></div>
  <div class="hero"><span class="chip">${m.chip.tone === 'demo' || m.chip.tone === 'warning' ? WARN : ''}${esc(m.chip.label)}</span>
    <div class="amt">${esc(m.amount)}</div><div class="mer"><span>${esc(m.toLabel)}</span> ${esc(m.merchant)}${!compact && m.city ? ` <span>· ${esc(m.city)}</span>` : ''}</div><div class="when">${esc(compact ? m.when : m.whenFull)}</div></div>
</div>
<div class="body">
  ${totalBox}
  <div class="list">${rows(compact ? m.rows : m.details.filter((d) => d.label !== m.total.label))}</div>
  ${m.notice ? `<div class="notice">${WARN}<span>${esc(m.notice)}</span></div>` : ''}
  <div class="foot">${esc(m.footer)}${compact ? `<br>${esc(m.title)} · ${esc(m.generated)}` : ''}</div>
</div>
${compact ? '' : `<div class="pf"><span>${esc(m.brand)} · ${esc(m.generated)}</span><span>${esc(m.reference)}</span></div>`}
</div></body></html>`;
  return { html, filename: compact ? m.filename.replace(/\.pdf$/, '-compact.pdf') : m.filename };
}
