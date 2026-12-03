/** Languages Khmer Live listens for. `azure` is the BCP-47 locale used by Azure Speech. */
export interface Lang {
  code: string; // short code used on the wire
  azure: string;
  en: string;
  km: string;
  /** Verb-final languages need the whole sentence before a faithful translation is possible. */
  verbFinal?: boolean;
  /** Written without spaces between words. */
  unspaced?: boolean;
  /** Default neural voice used when Khmer is translated *into* this language (conversation mode). */
  azureVoice: { female: string; male: string };
}

export const KHMER: Lang = {
  code: 'km', azure: 'km-KH', en: 'Khmer', km: 'ខ្មែរ', unspaced: true,
  azureVoice: { female: 'km-KH-SreymomNeural', male: 'km-KH-PisethNeural' },
};

/**
 * Order = priority. Azure continuous language identification accepts at most 10 candidates, so with
 * Azure the list is cut after the tenth (see session.ts); recording-based recognisers detect any of them.
 */
export const SOURCE_LANGS: Lang[] = [
  { code: 'fr', azure: 'fr-FR', en: 'French', km: 'បារាំង', azureVoice: { female: 'fr-FR-DeniseNeural', male: 'fr-FR-HenriNeural' } },
  { code: 'en', azure: 'en-US', en: 'English', km: 'អង់គ្លេស', azureVoice: { female: 'en-US-JennyNeural', male: 'en-US-GuyNeural' } },
  { code: 'zh', azure: 'zh-CN', en: 'Chinese', km: 'ចិន', unspaced: true, azureVoice: { female: 'zh-CN-XiaoxiaoNeural', male: 'zh-CN-YunxiNeural' } },
  { code: 'yue', azure: 'zh-HK', en: 'Cantonese', km: 'កាតាំង', unspaced: true, azureVoice: { female: 'zh-HK-HiuMaanNeural', male: 'zh-HK-WanLungNeural' } },
  { code: 'vi', azure: 'vi-VN', en: 'Vietnamese', km: 'វៀតណាម', azureVoice: { female: 'vi-VN-HoaiMyNeural', male: 'vi-VN-NamMinhNeural' } },
  { code: 'th', azure: 'th-TH', en: 'Thai', km: 'ថៃ', unspaced: true, azureVoice: { female: 'th-TH-PremwadeeNeural', male: 'th-TH-NiwatNeural' } },
  { code: 'ja', azure: 'ja-JP', en: 'Japanese', km: 'ជប៉ុន', verbFinal: true, unspaced: true, azureVoice: { female: 'ja-JP-NanamiNeural', male: 'ja-JP-KeitaNeural' } },
  { code: 'ko', azure: 'ko-KR', en: 'Korean', km: 'កូរ៉េ', verbFinal: true, azureVoice: { female: 'ko-KR-SunHiNeural', male: 'ko-KR-InJoonNeural' } },
  { code: 'ru', azure: 'ru-RU', en: 'Russian', km: 'រុស្ស៊ី', azureVoice: { female: 'ru-RU-SvetlanaNeural', male: 'ru-RU-DmitryNeural' } },
  { code: 'de', azure: 'de-DE', en: 'German', km: 'អាល្លឺម៉ង់', verbFinal: true, azureVoice: { female: 'de-DE-KatjaNeural', male: 'de-DE-ConradNeural' } },
  { code: 'es', azure: 'es-ES', en: 'Spanish', km: 'អេស្ប៉ាញ', azureVoice: { female: 'es-ES-ElviraNeural', male: 'es-ES-AlvaroNeural' } },
];

const ALL = [KHMER, ...SOURCE_LANGS];

/** Normalise 'fr-FR', 'fr', 'FR', 'french', 'zh-Hans'… to our short code; unknown codes pass through lower-cased. */
export function normLang(code: string | undefined | null): string {
  if (!code) return 'und';
  const c = code.trim().toLowerCase();
  const byName = ALL.find((l) => l.en.toLowerCase() === c);
  if (byName) return byName.code;
  if (c === 'zh-hk' || c === 'zh_hk' || c === 'yue-hk') return 'yue';
  if (c === 'mandarin') return 'zh';
  const short = c.split(/[-_]/)[0] ?? c;
  if (short === 'cmn') return 'zh';
  if (short === 'khm') return 'km';
  return short;
}

export function langInfo(code: string): Lang | undefined {
  const c = normLang(code);
  return ALL.find((l) => l.code === c);
}

export function langName(code: string): string {
  return langInfo(code)?.en ?? code;
}
