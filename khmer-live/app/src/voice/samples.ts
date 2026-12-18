/**
 * 4.2 Settings → Voice → Compare voices: the same eight Khmer sample sentences for every voice
 * (docs/VOICE_MANAGER_4.2.md §5): everyday ×2, news ×2, film dialogue ×2, formal ×2.
 * The Android app's previews use the same sentences (sent with each previewVoice call).
 */
export type SampleCategory = 'everyday' | 'news' | 'movie' | 'formal';

export interface VoiceSample { id: string; category: SampleCategory; text: string }

export const SAMPLE_CATEGORIES: readonly SampleCategory[] = ['everyday', 'news', 'movie', 'formal'];

export const VOICE_SAMPLES: readonly VoiceSample[] = [
  { id: 'everyday-1', category: 'everyday', text: 'សួស្តី តើអ្នកសុខសប្បាយជាទេ?' },
  { id: 'everyday-2', category: 'everyday', text: 'ថ្ងៃនេះ ខ្ញុំនឹងទៅផ្សារជាមួយកូនស្រីរបស់ខ្ញុំ។' },
  { id: 'news-1', category: 'news', text: 'រដ្ឋាភិបាលបានប្រកាសថា ផ្លូវជាតិលេខ៥ នឹងត្រូវបើកឡើងវិញនៅសប្តាហ៍ក្រោយ។' },
  { id: 'news-2', category: 'news', text: 'អាកាសធាតុនៅរាជធានីភ្នំពេញថ្ងៃស្អែក នឹងមានភ្លៀងធ្លាក់នៅពេលរសៀល។' },
  { id: 'movie-1', category: 'movie', text: 'ចាំខ្ញុំបន្តិច! កុំទៅចោលខ្ញុំអី!' },
  { id: 'movie-2', category: 'movie', text: 'ខ្ញុំមិនដែលភ្លេចអ្នកទេ ទោះបីជាយើងនៅឆ្ងាយពីគ្នាក៏ដោយ។' },
  { id: 'formal-1', category: 'formal', text: 'សូមគោរពជូនចំពោះឯកឧត្តម លោកជំទាវ និងភ្ញៀវកិត្តិយសទាំងអស់។' },
  { id: 'formal-2', category: 'formal', text: 'កិច្ចប្រជុំនេះនឹងពិភាក្សាអំពីការអភិវឌ្ឍវិស័យអប់រំនៅកម្ពុជា។' },
];

export const samplesOf = (c: SampleCategory): VoiceSample[] => VOICE_SAMPLES.filter((s) => s.category === c);
