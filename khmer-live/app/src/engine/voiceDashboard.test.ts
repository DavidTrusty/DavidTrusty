import { describe, expect, it } from 'vitest';
import { exampleDashboard, type Dashboard } from './dashboard';
import { compact, voiceView } from './voiceDashboard';
import { strings } from '../i18n';
import { voiceSwitchText } from '../ui/liveState';

const base = exampleDashboard('free');
const res = (o: Partial<NonNullable<Dashboard['voice']['azureResources']>['resources'][number]>) => ({ ...base.voice.azureResources!.resources[0]!, ...o });

describe('4.2 AI Usage → voice view', () => {
  it('labels every number: estimated / provider-reported / measured / assumed / owner', () => {
    const d: Dashboard = { ...base, voice: { ...base.voice, azureResources: { allowances: 1, resources: [res({ id: 'az-a' }), res({ id: 'az-b', name: 'second', refusedForQuota: true, remainingChars: 0, state: 'exhausted', source: 'reported' })] } } };
    const v = voiceView(d);
    expect(v.resources[0]!.used.source).toBe('estimated');
    expect(v.resources[1]!.used.source).toBe('reported');
    expect(v.resources[1]!.remaining).toEqual({ value: 0, source: 'reported' });
    expect(v.chars!.source).toBe('measured');
    expect(v.switches).toEqual({ today: 0, month: 2, source: 'measured' });
    expect(v.capacity!.perHour).toEqual({ value: 17600, source: 'assumed' });
    // built on an assumed rate, the hours left are an assumption too
    expect(v.capacity!.azureHoursLeft.source).toBe('assumed');
    expect(v.capacity!.freeAzure.source).toBe('owner');
    expect(v.capacity!.times150).toBe(5.3);
    expect(v.capacity!.times180).toBe(6.3);
  });
  it('a measured rate makes the hours this server\'s estimate', () => {
    const d: Dashboard = { ...base, voice: { ...base.voice, capacity: { ...base.voice.capacity!, charsPerHourSource: 'measured', charsPerHour: 12000 } } };
    const v = voiceView(d);
    expect(v.capacity!.perHour.source).toBe('measured');
    expect(v.capacity!.azureHoursLeft.source).toBe('estimated');
  });
  it('two resources in one quota group: they share one allowance', () => {
    const d: Dashboard = { ...base, voice: { ...base.voice, azureResources: { allowances: 1, resources: [res({ id: 'az-a', quotaGroup: 'allowance 1' }), res({ id: 'az-b', quotaGroup: 'allowance 1' })] } } };
    expect(voiceView(d).sharedGroups).toEqual(['allowance 1']);
  });
  it('an older server (no 4.2 fields) shows nothing invented', () => {
    const { azureResources: _a, gemini: _g, byProvider: _b, switches: _s, capacity: _c, ...old } = base.voice;
    const v = voiceView({ ...base, voice: old });
    expect(v).toMatchObject({ resources: [], allowances: null, gemini: null, chars: null, switches: null, capacity: null });
  });
  it('short numbers', () => {
    expect(compact(2640000)).toBe('2.6 M');
    expect(compact(17600)).toBe('17.6 k');
    expect(compact(950)).toBe('950');
    expect(compact(null)).toBe('—');
  });
});

describe('4.2 voice switch notice', () => {
  it('names both providers and the reason class, in Khmer and English', () => {
    expect(voiceSwitchText({ from: 'azure', to: 'gemini', why: 'quota' }, null, strings.en)).toBe('Azure voice used up for now — using the Gemini voice');
    expect(voiceSwitchText({ from: 'gemini', to: 'device', why: 'outage' }, null, strings.en)).toBe('Gemini voice is not answering — using the phone voice');
    expect(voiceSwitchText({ from: 'gemini', to: 'azure', why: 'back' }, null, strings.en)).toBe('The Azure voice is back');
    const km = voiceSwitchText({ from: 'azure', to: 'gemini', why: 'quota' }, null, strings.km);
    expect(km).toContain('Azure'); expect(km).toContain('Gemini'); expect(km).toContain(strings.km.n_whyQuota);
  });
});
