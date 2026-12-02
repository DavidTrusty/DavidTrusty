/**
 * Makes text easier for a Khmer voice to pronounce: digits (Arabic or Khmer) become Khmer number
 * words, and a few symbols are spelled out. Only the text sent to speech synthesis is changed;
 * subtitles keep the digits.
 */
const ONES = ['សូន្យ', 'មួយ', 'ពីរ', 'បី', 'បួន', 'ប្រាំ', 'ប្រាំមួយ', 'ប្រាំពីរ', 'ប្រាំបី', 'ប្រាំបួន'];
const TENS = ['', 'ដប់', 'ម្ភៃ', 'សាមសិប', 'សែសិប', 'ហាសិប', 'ហុកសិប', 'ចិតសិប', 'ប៉ែតសិប', 'កៅសិប'];

function below1000(n: number): string {
  let s = '';
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), o = n % 10;
  if (h) s += ONES[h] + 'រយ';
  if (t) s += TENS[t];
  if (o) s += ONES[o];
  return s;
}

/** Integer to Khmer words, using the everyday Khmer groups ម៉ឺន (10⁴) and សែន (10⁵) below a million. */
export function khmerInt(n: bigint | number): string {
  let v = BigInt(n);
  if (v === 0n) return ONES[0]!;
  if (v < 0n) return 'ដក' + khmerInt(-v);
  let s = '';
  const groups: [bigint, string][] = [[1_000_000_000_000n, 'ទ្រីលាន'], [1_000_000_000n, 'ប៊ីលាន'], [1_000_000n, 'លាន']];
  for (const [size, word] of groups) {
    if (v >= size) { s += khmerInt(v / size) + word; v %= size; }
  }
  const rest = Number(v);
  const sen = Math.floor(rest / 100_000), meun = Math.floor((rest % 100_000) / 10_000), poan = Math.floor((rest % 10_000) / 1000);
  if (sen) s += ONES[sen] + 'សែន';
  if (meun) s += ONES[meun] + 'ម៉ឺន';
  if (poan) s += ONES[poan] + 'ពាន់';
  s += below1000(rest % 1000);
  return s;
}

const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
const toArabic = (s: string) => s.replace(/[០-៩]/g, (d) => String(KH_DIGITS.indexOf(d)));

export function khmerNumber(raw: string): string {
  const s = toArabic(raw);
  // thousands separators: "1,234,567" / "1 234 567" / "1.234.567"; decimal: "3.5" or "3,5"
  let intPart = s, frac = '';
  const grouped = /^\d{1,3}([.,   ]\d{3})+$/.test(s);
  if (grouped) intPart = s.replace(/[.,   ]/g, '');
  else {
    const m = /^(\d+)[.,](\d+)$/.exec(s);
    if (m) { intPart = m[1]!; frac = m[2]!; }
  }
  if (!/^\d+$/.test(intPart)) return raw;
  // long digit strings (phone numbers, ids) and numbers with leading zeros are read digit by digit
  if (intPart.length > 15 || (intPart.length > 1 && intPart.startsWith('0'))) return [...intPart].map((d) => ONES[Number(d)]).join(' ');
  let out = khmerInt(BigInt(intPart));
  if (frac) out += 'ក្បៀស' + [...frac].map((d) => ONES[Number(d)]).join('');
  return out;
}

export function khmerSpeakable(text: string): string {
  return text
    .replace(/(\d|[០-៩])\s*%/g, '$1 ភាគរយ')
    .replace(/(US)?\$\s*((?:\d|[០-៩])[\d០-៩.,]*)/g, '$2 ដុល្លារ')
    .replace(/€\s*((?:\d|[០-៩])[\d០-៩.,]*)/g, '$1 អឺរ៉ូ')
    .replace(/((?:\d|[០-៩])[\d០-៩.,]*)\s*€/g, '$1 អឺរ៉ូ')
    .replace(/៛/g, ' រៀល')
    .replace(/(?:\d|[០-៩])+(?:[.,   ](?:\d|[០-៩])+)*/g, (m) => {
      // a trailing separator belongs to the sentence, not the number
      const t = /^(.*?)([.,   ]*)$/.exec(m)!;
      return khmerNumber(t[1]!) + t[2]!;
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}
