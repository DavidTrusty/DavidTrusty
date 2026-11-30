export const TRANSACTION_CURRENCIES = ['USD', 'KHR'] as const;
export const HOME_CURRENCIES = ['AUD', 'NZD', 'SGD', 'EUR', 'GBP', 'USD', 'JPY', 'KRW', 'CNY', 'CAD', 'THB', 'MYR', 'VND', 'IDR', 'LAK', 'HKD', 'TWD', 'INR'] as const;
export type TransactionCurrency = (typeof TRANSACTION_CURRENCIES)[number];
export type HomeCurrency = (typeof HOME_CURRENCIES)[number];
export type CurrencyCode = HomeCurrency | TransactionCurrency;

export interface CurrencyInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  /** Number of minor-unit digits used by KH GoPay. KHR is handled in whole riel, as KHQR does. */
  decimals: number;
  flag: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  USD: { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2, flag: '🇺🇸' },
  KHR: { code: 'KHR', name: 'Cambodian Riel', symbol: '៛', decimals: 0, flag: '🇰🇭' },
  AUD: { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2, flag: '🇦🇺' },
  NZD: { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2, flag: '🇳🇿' },
  SGD: { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2, flag: '🇸🇬' },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, flag: '🇪🇺' },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2, flag: '🇬🇧' },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0, flag: '🇯🇵' },
  KRW: { code: 'KRW', name: 'South Korean Won', symbol: '₩', decimals: 0, flag: '🇰🇷' },
  CNY: { code: 'CNY', name: 'Chinese Yuan', symbol: 'CN¥', decimals: 2, flag: '🇨🇳' },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', decimals: 2, flag: '🇨🇦' },
  THB: { code: 'THB', name: 'Thai Baht', symbol: '฿', decimals: 2, flag: '🇹🇭' },
  MYR: { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', decimals: 2, flag: '🇲🇾' },
  VND: { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', decimals: 0, flag: '🇻🇳' },
  // ISO 4217 minor units. IDR, LAK and TWD have 2 officially even though cash rarely uses them.
  IDR: { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', decimals: 2, flag: '🇮🇩' },
  LAK: { code: 'LAK', name: 'Lao Kip', symbol: '₭', decimals: 2, flag: '🇱🇦' },
  HKD: { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', decimals: 2, flag: '🇭🇰' },
  TWD: { code: 'TWD', name: 'New Taiwan Dollar', symbol: 'NT$', decimals: 2, flag: '🇹🇼' },
  INR: { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2, flag: '🇮🇳' },
};

export const isCurrency = (c: string): c is CurrencyCode => c in CURRENCIES;
export const isHomeCurrency = (c: string): c is HomeCurrency => (HOME_CURRENCIES as readonly string[]).includes(c);

/**
 * Featured currencies on the Rates screen: Cambodia's ten largest inbound tourism markets as given
 * by the owner for Jan–Sep 2026 (VN, CN, US, FR, GB, ID, AU, JP, KR, TH). This is only the default —
 * the live list is the admin-editable `rates` setting, so it can follow changing markets.
 */
export const DEFAULT_FEATURED_CURRENCIES: HomeCurrency[] = ['VND', 'CNY', 'USD', 'EUR', 'GBP', 'IDR', 'AUD', 'JPY', 'KRW', 'THB'];
