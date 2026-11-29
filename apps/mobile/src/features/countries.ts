export interface Country { iso: string; name: string; dial: string; flag: string }
/** Common visitor markets first; a broader list follows. */
export const COUNTRIES: Country[] = [
  { iso: 'AU', name: 'Australia', dial: '+61', flag: '🇦🇺' }, { iso: 'US', name: 'United States', dial: '+1', flag: '🇺🇸' }, { iso: 'GB', name: 'United Kingdom', dial: '+44', flag: '🇬🇧' },
  { iso: 'SG', name: 'Singapore', dial: '+65', flag: '🇸🇬' }, { iso: 'CN', name: 'China', dial: '+86', flag: '🇨🇳' }, { iso: 'JP', name: 'Japan', dial: '+81', flag: '🇯🇵' },
  { iso: 'KR', name: 'South Korea', dial: '+82', flag: '🇰🇷' }, { iso: 'FR', name: 'France', dial: '+33', flag: '🇫🇷' }, { iso: 'DE', name: 'Germany', dial: '+49', flag: '🇩🇪' },
  { iso: 'NZ', name: 'New Zealand', dial: '+64', flag: '🇳🇿' }, { iso: 'CA', name: 'Canada', dial: '+1', flag: '🇨🇦' }, { iso: 'TH', name: 'Thailand', dial: '+66', flag: '🇹🇭' },
  { iso: 'MY', name: 'Malaysia', dial: '+60', flag: '🇲🇾' }, { iso: 'VN', name: 'Vietnam', dial: '+84', flag: '🇻🇳' }, { iso: 'KH', name: 'Cambodia', dial: '+855', flag: '🇰🇭' },
  { iso: 'IN', name: 'India', dial: '+91', flag: '🇮🇳' }, { iso: 'ID', name: 'Indonesia', dial: '+62', flag: '🇮🇩' }, { iso: 'PH', name: 'Philippines', dial: '+63', flag: '🇵🇭' },
  { iso: 'HK', name: 'Hong Kong', dial: '+852', flag: '🇭🇰' }, { iso: 'TW', name: 'Taiwan', dial: '+886', flag: '🇹🇼' }, { iso: 'LA', name: 'Laos', dial: '+856', flag: '🇱🇦' },
  { iso: 'NL', name: 'Netherlands', dial: '+31', flag: '🇳🇱' }, { iso: 'ES', name: 'Spain', dial: '+34', flag: '🇪🇸' }, { iso: 'IT', name: 'Italy', dial: '+39', flag: '🇮🇹' },
  { iso: 'CH', name: 'Switzerland', dial: '+41', flag: '🇨🇭' }, { iso: 'SE', name: 'Sweden', dial: '+46', flag: '🇸🇪' }, { iso: 'NO', name: 'Norway', dial: '+47', flag: '🇳🇴' },
  { iso: 'DK', name: 'Denmark', dial: '+45', flag: '🇩🇰' }, { iso: 'IE', name: 'Ireland', dial: '+353', flag: '🇮🇪' }, { iso: 'BE', name: 'Belgium', dial: '+32', flag: '🇧🇪' },
  { iso: 'AT', name: 'Austria', dial: '+43', flag: '🇦🇹' }, { iso: 'PL', name: 'Poland', dial: '+48', flag: '🇵🇱' }, { iso: 'PT', name: 'Portugal', dial: '+351', flag: '🇵🇹' },
  { iso: 'RU', name: 'Russia', dial: '+7', flag: '🇷🇺' }, { iso: 'AE', name: 'United Arab Emirates', dial: '+971', flag: '🇦🇪' }, { iso: 'IL', name: 'Israel', dial: '+972', flag: '🇮🇱' },
  { iso: 'BR', name: 'Brazil', dial: '+55', flag: '🇧🇷' }, { iso: 'MX', name: 'Mexico', dial: '+52', flag: '🇲🇽' }, { iso: 'ZA', name: 'South Africa', dial: '+27', flag: '🇿🇦' },
  { iso: 'FI', name: 'Finland', dial: '+358', flag: '🇫🇮' }, { iso: 'CZ', name: 'Czechia', dial: '+420', flag: '🇨🇿' }, { iso: 'MM', name: 'Myanmar', dial: '+95', flag: '🇲🇲' },
];
export const NATIONALITY_CURRENCY: Record<string, string> = { AU: 'AUD', NZ: 'NZD', SG: 'SGD', GB: 'GBP', US: 'USD', JP: 'JPY', KR: 'KRW', CN: 'CNY', CA: 'CAD', TH: 'THB', MY: 'MYR', VN: 'VND', FR: 'EUR', DE: 'EUR', NL: 'EUR', ES: 'EUR', IT: 'EUR', IE: 'EUR', BE: 'EUR', AT: 'EUR', PT: 'EUR', FI: 'EUR' };
