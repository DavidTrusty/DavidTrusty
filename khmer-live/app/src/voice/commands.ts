/**
 * Voice commands: a short phrase recognised after the user taps the command button (never an
 * always-on wake word). Matching is a fixed keyword table, Khmer and English; anything else is
 * "not understood". Commands that end something ask for confirmation first.
 */
export type Command =
  | 'start' | 'stop' | 'pause' | 'resume' | 'slower' | 'faster' | 'replay'
  | 'open_conversation' | 'open_meeting' | 'open_media' | 'open_documents' | 'open_camera' | 'open_language'
  | 'open_travel' | 'open_text' | 'open_audio' | 'go_home';

const TABLE: [Command, RegExp][] = [
  ['stop', /បញ្ឈប់|ឈប់|\bstop\b|\bend\b|\bfinish\b/i],
  ['pause', /ផ្អាក|\bpause\b|\bwait\b/i],
  ['resume', /បន្ត|\bresume\b|\bcontinue\b/i],
  ['slower', /យឺត|\bslow(er)?\b/i],
  ['faster', /លឿន|\bfast(er)?\b|\bquick(er)?\b/i],
  ['replay', /ម្តងទៀត|ម្ដងទៀត|\brepeat\b|\breplay\b|\bagain\b/i],
  ['open_meeting', /ប្រជុំ|\bmeeting\b/i],
  ['open_conversation', /សន្ទនា|\bconversation\b|\btalk\b/i],
  ['open_media', /វីដេអូ|ទូរទស្សន៍|\bvideo\b|\btv\b|\bmedia\b/i],
  ['open_documents', /ឯកសារ|\bdocuments?\b|\blibrary\b/i],
  ['open_camera', /កាមេរ៉ា|រូបថត|\bcamera\b|\bphoto\b/i],
  ['open_language', /ជំនួយការ|\bassistant\b|\blanguage\b/i],
  ['open_travel', /ធ្វើដំណើរ|\btravel\b/i],
  ['open_audio', /សារសំឡេង|សារជាសំឡេង|\bvoice message\b|\baudio\b/i],
  ['open_text', /អត្ថបទ|\btext\b/i],
  ['go_home', /ទំព័រដើម|\bhome\b/i],
  ['start', /ចាប់ផ្តើម|ចាប់ផ្ដើម|\bstart\b|\bbegin\b|\btranslate\b/i],
];

/** The first matching command, or null. Normalises the Khmer coeng/zero-width variants first. */
export function parseCommand(text: string): Command | null {
  const s = text.normalize('NFC').replace(/[​‌‍]/g, '').trim();
  if (!s) return null;
  for (const [cmd, re] of TABLE) if (re.test(s)) return cmd;
  return null;
}

/** Commands that end or interrupt something and therefore ask "are you sure?". */
export const needsConfirm = (c: Command): boolean => c === 'stop';
