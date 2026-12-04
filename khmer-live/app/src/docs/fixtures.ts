/**
 * Sample labels and a FICTIONAL sample meeting, for the tests and for the example documents in
 * `khmer-live/docs/examples` (tools/make-doc-examples.mjs). Not imported by the app: the app passes
 * its own strings from i18n.ts. Nothing here describes a real meeting, person or organisation.
 */
import type { DocLabels, SavedDoc } from './model';

export const LABELS_KM: DocLabels = {
  date: 'កាលបរិច្ឆេទ', time: 'ម៉ោង', duration: 'រយៈពេល', location: 'ទីកន្លែង', participants: 'អ្នកចូលរួម', minutesUnit: 'នាទី',
  summary: 'សេចក្តីសង្ខេប', objectives: 'គោលបំណង', keyPoints: 'ចំណុចសំខាន់ៗ', statements: 'មតិសំខាន់ៗ',
  decisions: 'សេចក្តីសម្រេច', agreements: 'ចំណុចដែលបានឯកភាព',
  actions: 'កិច្ចការត្រូវអនុវត្ត', task: 'កិច្ចការ', owner: 'អ្នកទទួលខុសត្រូវ', deadline: 'កាលកំណត់',
  unresolved: 'បញ្ហាមិនទាន់ដោះស្រាយ', followUps: 'កិច្ចការតាមដាន',
  recommendations: 'អនុសាសន៍',
  recommendationsNote: 'ខាងក្រោមនេះជាយោបល់របស់កម្មវិធីជំនួយ មិនមែនជាសេចក្តីសម្រេចរបស់អង្គប្រជុំទេ។',
  notes: 'កំណត់សម្គាល់', transcript: 'អត្ថបទកិច្ចប្រជុំ', original: 'ភាសាដើម', translation: 'បកប្រែ',
  notStated: 'មិនបានបញ្ជាក់', unclear: 'សំឡេងមិនច្បាស់', confidential: 'សម្ងាត់', page: 'ទំព័រ',
  disclaimer: 'ឯកសារនេះរៀបចំដោយការបកប្រែស្វ័យប្រវត្តិ។ សូមពិនិត្យផ្ទៀងផ្ទាត់ជាមួយអ្នកចូលរួម មុននឹងប្រើប្រាស់ជាផ្លូវការ។',
  templateNames: {
    khmer: 'អត្ថបទបកប្រែជាភាសាខ្មែរ', bilingual: 'អត្ថបទពីរភាសា', summary: 'សេចក្តីសង្ខេប',
    minutes: 'កំណត់ហេតុកិច្ចប្រជុំ', actions: 'របាយការណ៍កិច្ចការត្រូវអនុវត្ត', custom: 'ឯកសារកិច្ចប្រជុំ',
  },
};

export const LABELS_EN: DocLabels = {
  date: 'Date', time: 'Time', duration: 'Duration', location: 'Location', participants: 'Participants', minutesUnit: 'min',
  summary: 'Summary', objectives: 'Objectives', keyPoints: 'Key points', statements: 'Main statements',
  decisions: 'Decisions', agreements: 'Agreements',
  actions: 'Action items', task: 'Task', owner: 'Responsible', deadline: 'Deadline',
  unresolved: 'Unresolved issues', followUps: 'Follow-up',
  recommendations: 'Recommendations',
  recommendationsNote: 'The following are suggestions by the assistant, not decisions of the meeting.',
  notes: 'Notes', transcript: 'Transcript', original: 'Original', translation: 'Translation',
  notStated: 'Not stated', unclear: 'unclear', confidential: 'CONFIDENTIAL', page: 'Page',
  disclaimer: 'Produced by automatic translation. Please check it with the participants before official use.',
  templateNames: {
    khmer: 'Khmer transcript', bilingual: 'Bilingual transcript', summary: 'Summary',
    minutes: 'Meeting minutes', actions: 'Action items', custom: 'Meeting document',
  },
};

/** 12/11/2026 09:00 in Phnom Penh (UTC+7) */
export const SAMPLE_START = Date.UTC(2026, 10, 12, 2, 0, 0);
export const SAMPLE_TZ = 420;
const at = (minutes: number, seconds = 0) => SAMPLE_START + minutes * 60_000 + seconds * 1000;

/** A fictional meeting. The title says so, and so must every document made from it. */
export function sampleDoc(): SavedDoc {
  return {
    id: 'example-1',
    kind: 'meeting',
    title: 'ឧទាហរណ៍ / EXAMPLE — កិច្ចប្រជុំរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាល',
    startedAt: SAMPLE_START,
    endedAt: at(47),
    location: 'បន្ទប់ប្រជុំ ក (ឧទាហរណ៍)',
    participants: ['លោក ក', 'លោកស្រី ខ', 'Ms. B', 'M. C'],
    notes: 'នេះជាឯកសារឧទាហរណ៍សម្រាប់បង្ហាញទម្រង់ប៉ុណ្ណោះ។ មាតិកា ឈ្មោះ និងកាលបរិច្ឆេទទាំងអស់ត្រូវបានប្រឌិតឡើង។',
    confidential: false,
    favourite: false,
    updatedAt: at(60),
    lines: [
      { at: at(0, 20), speaker: 'លោក ក', src: 'សូមស្វាគមន៍ទាំងអស់គ្នា។ ថ្ងៃនេះយើងពិភាក្សាអំពីការរៀបចំសិក្ខាសាលា។', srcLang: 'km', text: 'សូមស្វាគមន៍ទាំងអស់គ្នា។ ថ្ងៃនេះយើងពិភាក្សាអំពីការរៀបចំសិក្ខាសាលា។', tgtLang: 'km' },
      { at: at(1, 5), speaker: 'Ms. B', src: 'Thank you. We propose to hold the training workshop over two days in January.', srcLang: 'en', text: 'សូមអរគុណ។ យើងស្នើឱ្យរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាលរយៈពេលពីរថ្ងៃ នៅខែមករា។', tgtLang: 'km' },
      { at: at(2, 40), speaker: 'M. C', src: 'De notre côté, nous pouvons fournir deux formateurs et les supports de cours en français et en anglais.', srcLang: 'fr', text: 'ខាងយើងវិញ យើងអាចផ្តល់គ្រូបង្គោលពីរនាក់ និងឯកសារមេរៀនជាភាសាបារាំង និងភាសាអង់គ្លេស។', tgtLang: 'km' },
      { at: at(4, 10), speaker: 'លោកស្រី ខ', src: 'ឯកសារមេរៀនគួរតែបកប្រែជាភាសាខ្មែរផង ដើម្បីឱ្យសិក្ខាកាមងាយយល់។', srcLang: 'km', text: 'ឯកសារមេរៀនគួរតែបកប្រែជាភាសាខ្មែរផង ដើម្បីឱ្យសិក្ខាកាមងាយយល់។', tgtLang: 'km' },
      { at: at(6, 0), speaker: 'Ms. B', src: 'Agreed. How many participants do you expect?', srcLang: 'en', text: 'យល់ព្រម។ តើរំពឹងថាមានអ្នកចូលរួមប៉ុន្មាននាក់?', tgtLang: 'km' },
      { at: at(6, 45), speaker: 'លោក ក', src: 'ប្រហែលសែសិបនាក់ មកពីការិយាល័យផ្សេងៗ។', srcLang: 'km', text: 'ប្រហែលសែសិបនាក់ មកពីការិយាល័យផ្សេងៗ។', tgtLang: 'km' },
      { at: at(9, 30), speaker: 'M. C', src: 'Pour le budget, il faudrait une estimation avant la fin du mois.', srcLang: 'fr', text: 'សម្រាប់ថវិកា គួរតែមានការប៉ាន់ស្មានមួយមុនដំណាច់ខែ។', tgtLang: 'km' },
      { at: at(11, 15), speaker: '', src: 'and the room should have a projector <HDMI> & two microphones', srcLang: 'en', text: '', tgtLang: 'km' },
      { at: at(13, 50), speaker: 'Ms. B', src: 'The venue could be the provincial hall or, uh, the other place we talked about.', srcLang: 'en', text: 'ទីកន្លែងអាចជាសាលប្រជុំខេត្ត ឬកន្លែងមួយទៀតដែលយើងបាននិយាយ។', tgtLang: 'km', uncertain: true },
      { at: at(20, 0), speaker: 'លោកស្រី ខ', src: 'ខ្ញុំនឹងរៀបចំបញ្ជីឈ្មោះសិក្ខាកាម។', srcLang: 'km', text: 'ខ្ញុំនឹងរៀបចំបញ្ជីឈ្មោះសិក្ខាកាម។', tgtLang: 'km' },
      { at: at(31, 20), speaker: 'M. C', src: 'Nous enverrons le programme provisoire la semaine prochaine.', srcLang: 'fr', text: 'យើងនឹងផ្ញើកម្មវិធីបណ្តោះអាសន្ននៅសប្តាហ៍ក្រោយ។', tgtLang: 'km', edited: true },
      { at: at(45, 30), speaker: 'លោក ក', src: 'សូមអរគុណ។ កិច្ចប្រជុំបានបញ្ចប់។', srcLang: 'km', text: 'សូមអរគុណ។ កិច្ចប្រជុំបានបញ្ចប់។', tgtLang: 'km' },
    ],
    minutes: {
      summary: 'អង្គប្រជុំបានពិភាក្សាអំពីការរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាលរយៈពេលពីរថ្ងៃ ដែលគ្រោងធ្វើនៅខែមករា សម្រាប់អ្នកចូលរួមប្រមាណសែសិបនាក់។ ភាគីដៃគូបានស្នើផ្តល់គ្រូបង្គោលពីរនាក់ និងឯកសារមេរៀនជាភាសាបារាំង និងភាសាអង់គ្លេស ហើយអង្គប្រជុំបានឯកភាពថា ឯកសារទាំងនោះត្រូវបកប្រែជាភាសាខ្មែរ។\nទីកន្លែង និងថវិកាមិនទាន់បានសម្រេចនៅឡើយទេ។',
      objectives: ['កំណត់កាលបរិច្ឆេទ និងរយៈពេលនៃសិក្ខាសាលា', 'បែងចែកភារកិច្ចរវាងភាគីពាក់ព័ន្ធ'],
      keyPoints: [
        'សិក្ខាសាលាមានរយៈពេលពីរថ្ងៃ នៅខែមករា',
        'អ្នកចូលរួមប្រមាណ ៤០ នាក់ មកពីការិយាល័យផ្សេងៗ',
        'ភាគីដៃគូផ្តល់គ្រូបង្គោលពីរនាក់ និងឯកសារមេរៀនជាភាសាបារាំង និងភាសាអង់គ្លេស',
      ],
      statements: ['លោកស្រី ខ៖ ឯកសារមេរៀនគួរតែបកប្រែជាភាសាខ្មែរ ដើម្បីឱ្យសិក្ខាកាមងាយយល់'],
      decisions: ['រៀបចំសិក្ខាសាលារយៈពេលពីរថ្ងៃ នៅខែមករា', 'ឯកសារមេរៀនត្រូវបកប្រែជាភាសាខ្មែរ'],
      agreements: [],
      actions: [
        { task: 'រៀបចំបញ្ជីឈ្មោះសិក្ខាកាម', owner: 'លោកស្រី ខ', deadline: '' },
        { task: 'ផ្ញើកម្មវិធីបណ្តោះអាសន្ន', owner: 'M. C', deadline: 'សប្តាហ៍ក្រោយ' },
        { task: 'រៀបចំការប៉ាន់ស្មានថវិកា', owner: '', deadline: 'មុនដំណាច់ខែ' },
        { task: 'បកប្រែឯកសារមេរៀនជាភាសាខ្មែរ', owner: '', deadline: '' },
      ],
      unresolved: ['ទីកន្លែងរៀបចំសិក្ខាសាលា', 'ថវិកាសរុប'],
      followUps: ['ពិនិត្យការប៉ាន់ស្មានថវិកានៅកិច្ចប្រជុំលើកក្រោយ'],
      recommendations: ['គួរកំណត់អ្នកទទួលខុសត្រូវសម្រាប់ការបកប្រែឯកសារមេរៀន', 'គួរបញ្ជាក់ទីកន្លែងឱ្យបានឆាប់ ដើម្បីអាចផ្ញើលិខិតអញ្ជើញ'],
      generatedAt: at(50),
      provider: 'example',
    },
  };
}

/** A FICTIONAL weekly briefing over the sample meeting and an invented follow-up (examples only). */
export function sampleBriefing(): import('../intel/types').Briefing {
  const doc = sampleDoc();
  const a = { docId: doc.id, docTitle: doc.title, meetingAt: doc.startedAt };
  const second = { docId: 'example-2', docTitle: 'ឧទាហរណ៍ / EXAMPLE — កិច្ចប្រជុំតាមដានថវិកា', meetingAt: at(2 * 24 * 60) };
  const m = doc.minutes!;
  return {
    kind: 'weekly',
    title: 'ឧទាហរណ៍ / EXAMPLE — សេចក្តីសង្ខេបប្រចាំសប្តាហ៍ ០៩/១១/២០២៦ – ១៥/១១/២០២៦',
    from: Date.UTC(2026, 10, 8, 17, 0),
    to: Date.UTC(2026, 10, 15, 17, 0),
    generatedAt: at(3 * 24 * 60 + 6 * 60),
    meetings: [
      { id: doc.id, title: doc.title, startedAt: doc.startedAt, location: doc.location, confidential: false },
      { id: second.docId, title: second.docTitle, startedAt: second.meetingAt, location: '', confidential: false },
    ],
    decisions: [...m.decisions.map((text) => ({ ...a, text })), { ...second, text: 'ថវិកាត្រូវដាក់ជូនពិនិត្យមុនថ្ងៃទី ២០ (ឧទាហរណ៍)' }],
    agreements: [],
    actions: [
      ...m.actions.map((x) => ({ ...a, text: x.task, ...(x.owner ? { owner: x.owner } : {}), ...(x.deadline ? { deadline: x.deadline } : {}) })),
      { ...second, text: 'ផ្ញើតារាងថវិកាលម្អិត', owner: 'លោកស្រី ខ', deadline: '២០/១១/២០២៦', deadlineAt: Date.UTC(2026, 10, 20) },
    ],
    upcoming: [{ ...second, text: 'ផ្ញើតារាងថវិកាលម្អិត', owner: 'លោកស្រី ខ', deadline: '២០/១១/២០២៦', deadlineAt: Date.UTC(2026, 10, 20) }],
    unresolved: m.unresolved.map((text) => ({ ...a, text })),
    followUps: m.followUps.map((text) => ({ ...a, text })),
  };
}
