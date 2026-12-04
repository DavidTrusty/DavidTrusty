import { newDoc } from '../docs/library';
import type { Minutes, SavedDoc, TranscriptLine } from '../docs/model';

/** Test data for intel / calendar tests (not used by the app). Friday 4 Dec 2026, 10:00 local. */
export const NOW = new Date(2026, 11, 4, 10, 0).getTime();
export const at = (d: number, h = 9, m = 0) => new Date(2026, 11, d, h, m).getTime();

export const minutes = (m: Partial<Minutes>): Minutes => ({
  summary: '', objectives: [], keyPoints: [], statements: [], decisions: [], agreements: [], actions: [], unresolved: [], followUps: [], recommendations: [], generatedAt: 0, provider: 'test', ...m,
});

const line = (t: number, text: string, src = '', speaker = '', extra: Partial<TranscriptLine> = {}): TranscriptLine => ({ at: t, speaker, src, srcLang: 'en', text, tgtLang: 'km', ...extra });

export function library(): SavedDoc[] {
  const budget: SavedDoc = {
    ...newDoc('meeting', 'ប្រជុំថវិកាក្រសួង', false, at(3)), id: 'budget', endedAt: at(3, 11),
    participants: ['លោក សុខ', 'លោកស្រី ចាន់'],
    speakers: { '1': 'លោក សុខ' },
    lines: [
      line(at(3, 9, 5), 'ថវិកាឆ្នាំ 2027 ត្រូវបានអនុម័ត។', 'The 2027 budget is approved.', '', { speakerId: '1' }),
      line(at(3, 9, 10), 'លោកស្រី ចាន់ នឹងរៀបចំរបាយការណ៍ហិរញ្ញវត្ថុ។', 'Mrs Chan will prepare the financial report.', 'លោកស្រី ចាន់'),
      line(at(3, 9, 20), 'យើងនឹងប្រជុំម្តងទៀតនៅថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027។', 'We will meet again on 15 January 2027.'),
      line(at(3, 9, 30), 'ប្រហែលជាប្រជុំនៅ 20/01/2027 អំពីអគារថ្មី។', 'Maybe a meeting on 20/01/2027 about the new building.'),
    ],
    minutes: minutes({
      summary: 'កិច្ចប្រជុំបានអនុម័តថវិកាឆ្នាំ 2027។',
      decisions: ['អនុម័តថវិកាឆ្នាំ 2027'],
      agreements: ['ឯកភាពលើការកាត់បន្ថយចំណាយ'],
      actions: [
        { task: 'រៀបចំរបាយការណ៍ហិរញ្ញវត្ថុ', owner: 'លោកស្រី ចាន់', deadline: '10/12/2026' },
        { task: 'ពិនិត្យកិច្ចសន្យាអគារ', owner: '', deadline: 'សប្តាហ៍ក្រោយ' },
        { task: 'ផ្ញើលិខិតទៅក្រសួង', owner: 'លោក សុខ', deadline: '' },
      ],
      unresolved: ['ទីតាំងអគារថ្មីមិនទាន់សម្រេច'],
      followUps: ['ប្រជុំតាមដាននៅថ្ងៃទី 15 ខែមករា ឆ្នាំ 2027'],
      recommendations: ['គួរបង្កើតគណៈកម្មការ'],
    }),
  };
  const health: SavedDoc = {
    ...newDoc('meeting', 'Health partners meeting', true, at(1, 14)), id: 'health', endedAt: at(1, 15),
    participants: ['Dr. Vann'],
    lines: [line(at(1, 14, 5), 'វ៉ាក់សាំងនឹងមកដល់នៅខែមករា។', 'Vaccines will arrive in January.', 'Dr. Vann')],
    minutes: minutes({
      summary: 'Partners discussed vaccine delivery.',
      decisions: ['Approve the vaccine distribution plan'],
      actions: [{ task: 'Send the distribution schedule', owner: 'Dr. Vann', deadline: 'January 8, 2027' }],
      unresolved: [],
    }),
  };
  const old: SavedDoc = {
    ...newDoc('meeting', 'Old meeting', false, new Date(2026, 9, 1, 9).getTime()), id: 'old',
    lines: [], minutes: minutes({ decisions: ['Old decision about roads'], actions: [{ task: 'Fix the road', owner: 'Ministry', deadline: '05/12/2026' }] }),
  };
  const trashed: SavedDoc = { ...newDoc('meeting', 'Deleted', false, at(3)), id: 'trashed', deletedAt: at(3, 12), minutes: minutes({ decisions: ['SECRET deleted decision'] }), lines: [line(at(3), 'SECRET deleted line')] };
  return [budget, health, old, trashed];
}
