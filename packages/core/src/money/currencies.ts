export const TRANSACTION_CURRENCIES = ['USD', 'KHR'] as const;
export const HOME_CURRENCIES = ['AUD', 'NZD', 'SGD', 'EUR', 'GBP', 'USD', 'JPY', 'KRW', 'CNY', 'CAD', 'THB', 'MYR', 'VND'] as const;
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
};

export const isCurrency = (c: string): c is CurrencyCode => c in CURRENCIES;
export const isHomeCurrency = (c: string): c is HomeCurrency => (HOME_CURRENCIES as readonly string[]).includes(c);
