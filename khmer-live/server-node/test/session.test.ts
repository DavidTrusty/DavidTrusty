import { describe, expect, it } from 'vitest';
import { harness, until, wait } from './helpers.ts';

describe('Session pipeline', () => {
  it('translates finals in order, once each, and sends audio in sentence order', async () => {
    const h = harness();
    expect(h.json[0]).toMatchObject({ t: 'ready', simulated: false });
    h.stt.cb!.onFinal('Bonjour à tous. Voici les titres.', 'fr');
    h.stt.cb!.onFinal('Le président a parlé.', 'fr');
    await until(() => h.done().length >= 2 && h.audio.filter((a) => a.header.last).length >= 2);
    // waiting units are merged into as few requests as possible, never duplicated
    const src = h.done().map((d) => d.src).join(' ');
    expect(src).toBe('Bonjour à tous. Voici les titres. Le président a parlé.');
    const ids = h.audio.map((a) => a.header.id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b)); // strictly ordered although later TTS finished first
    expect(h.json.find((m) => m.t === 'lang')).toMatchObject({ code: 'fr' });
    expect(h.done()[0]!.tgtLang).toBe('km');
    h.session.close();
  });

  it('starts translating from stable partials before the phrase is final', async () => {
    const h = harness();
    const words = 'The prime minister said today that the new budget will be presented next week. After that'.split(' ');
    for (let i = 1; i <= words.length; i++) { h.stt.cb!.onPartial(words.slice(0, i).join(' '), 'en'); await wait(2); }
    await until(() => h.done().length >= 1);
    expect(h.done()[0]!.src).toMatch(/next week\.$/);
    h.stt.cb!.onFinal(words.join(' ') + ' he left.', 'en');
    await until(() => h.done().length >= 2);
    expect(h.done().map((d) => d.src).join(' ')).toBe(words.join(' ') + ' he left.');
    h.session.close();
  });

  it('gives the translator the previous sentences as context', async () => {
    const h = harness();
    h.stt.cb!.onFinal('First sentence here.', 'en');
    await until(() => h.done().length === 1);
    h.stt.cb!.onFinal('Second sentence here.', 'en');
    await until(() => h.done().length === 2);
    expect(h.translateCalls[1]!.context).toEqual([{ src: 'First sentence here.', tgt: 'ខ្មែរ<First sentence here.>' }]);
    h.session.close();
  });

  it('ignores Khmer in TV mode (its own voice from the speaker) but translates it in conversation mode', async () => {
    const tv = harness();
    tv.stt.cb!.onPartial('សួស្តី', 'km');
    tv.stt.cb!.onFinal('សួស្តី អ្នកទាំងអស់គ្នា។', 'km');
    await wait(60);
    expect(tv.translateCalls.length).toBe(0);
    tv.session.close();

    const conv = harness({ settings: { mode: 'conversation', partnerLang: 'fr' } });
    expect(conv.stt.opens[0]).toEqual(['km', 'fr']);
    conv.stt.cb!.onFinal('សួស្តី។', 'km');
    conv.stt.cb!.onFinal('Bonjour.', 'fr');
    await until(() => conv.done().length === 2);
    expect(conv.done().map((d) => [d.srcLang, d.tgtLang])).toEqual([['km', 'fr'], ['fr', 'km']]);
    await until(() => conv.ttsCalls.length === 2);
    expect(conv.ttsCalls.map((c) => c.lang)).toEqual(['fr', 'km']);
    conv.session.close();
  });

  it('spells numbers for the Khmer voice but keeps digits in subtitles', async () => {
    const h = harness();
    h.stt.cb!.onFinal('In 2026.', 'en');
    await until(() => h.ttsCalls.length === 1);
    expect(h.done()[0]!.text).toContain('2026');
    expect(h.ttsCalls[0]!.text).toContain('ពីរពាន់ម្ភៃប្រាំមួយ');
    h.session.close();
  });

  it('speeds the voice up when behind, and in TV mode skips audio (never text) when far behind', async () => {
    const h = harness();
    h.session.onMessage({ t: 'playback', queuedMs: 8000 });
    h.stt.cb!.onFinal('Sentence one is here.', 'en');
    await until(() => h.ttsCalls.length === 1);
    expect(h.ttsCalls[0]!.rate).toBeGreaterThan(1.2);
    h.session.onMessage({ t: 'playback', queuedMs: 60_000 });
    h.stt.cb!.onFinal('Sentence two is here.', 'en');
    await until(() => h.done().length === 2);
    await wait(50);
    expect(h.ttsCalls.length).toBe(1);
    expect(h.json.some((m) => m.t === 'skip' && m.reason === 'catch_up')).toBe(true);
    expect(h.done()[1]!.text).toContain('Sentence two');
    h.session.close();
  });

  it('never skips audio in meeting mode', async () => {
    const h = harness({ settings: { mode: 'meeting' } });
    h.session.onMessage({ t: 'playback', queuedMs: 60_000 });
    h.stt.cb!.onFinal('An important point.', 'en');
    await until(() => h.ttsCalls.length === 1);
    expect(h.translateCalls[0]!.mode).toBe('meeting');
    expect(h.json.some((m) => m.t === 'skip')).toBe(false);
    h.session.close();
  });

  it('subtitles-only mode generates no speech', async () => {
    const h = harness({ settings: { speak: false } });
    h.stt.cb!.onFinal('Hello there everyone.', 'en');
    await until(() => h.done().length === 1);
    await wait(40);
    expect(h.ttsCalls.length).toBe(0);
    h.session.close();
  });

  it('reports a failed translation instead of dropping the sentence silently', async () => {
    const h = harness({ failTranslate: (r) => r.text.includes('bad') });
    h.stt.cb!.onFinal('This is bad.', 'en');
    await until(() => h.json.some((m) => m.t === 'error' && m.code === 'translate_failed'));
    expect(h.translateCalls.length).toBe(2); // one retry
    expect(h.done()[0]).toMatchObject({ src: 'This is bad.', text: '' });
    h.stt.cb!.onFinal('This is good.', 'en');
    await until(() => h.done().length === 2);
    expect(h.done()[1]!.text).toContain('good');
    h.session.close();
  });

  it('reports a failed voice and carries on', async () => {
    const h = harness({ failTts: (r) => r.text.includes('one') });
    h.stt.cb!.onFinal('Sentence one.', 'en');
    await until(() => h.json.some((m) => m.t === 'skip' && m.reason === 'tts_failed'));
    h.stt.cb!.onFinal('Sentence two.', 'en');
    await until(() => h.audio.some((a) => a.header.last));
    h.session.close();
  });

  it('reopens the recogniser after a transient error and keeps the words it already had', async () => {
    const h = harness();
    h.stt.cb!.onPartial('These words were heard before the drop', 'en');
    h.stt.cb!.onError(new Error('socket reset'), false);
    await until(() => h.done().length === 1);
    expect(h.done()[0]!.src).toBe('These words were heard before the drop');
    h.session.onAudio(Buffer.alloc(3200));
    await until(() => h.stt.opens.length === 2, 4000);
    await until(() => h.stt.written >= 3200);
    expect(h.isClosed()).toBe(false);
    h.session.close();
  });

  it('stops on a fatal recogniser error', async () => {
    const h = harness();
    h.stt.cb!.onError(new Error('401'), true);
    expect(h.json.some((m) => m.t === 'error' && m.code === 'stt_failed' && m.fatal)).toBe(true);
    expect(h.isClosed()).toBe(true);
  });

  it('pause stops listening without losing what was said; resume continues', async () => {
    const h = harness();
    h.stt.cb!.onPartial('Half a sentence that was', 'en');
    h.session.onMessage({ t: 'pause' });
    await until(() => h.done().length === 1);
    const before = h.stt.written;
    h.session.onAudio(Buffer.alloc(3200));
    expect(h.stt.written).toBe(before);
    h.session.onMessage({ t: 'resume' });
    h.session.onAudio(Buffer.alloc(3200));
    expect(h.stt.written).toBe(before + 3200);
    h.session.close();
  });

  it('enforces the daily spending limit', async () => {
    const h = harness({ cfg: { DAILY_LIMIT_USD: '0.001', PRICE_STT_PER_HOUR_USD: '3600' } }); // $1 per second
    h.session.onAudio(Buffer.alloc(32000)); // 1 s
    h.session.onAudio(Buffer.alloc(3200));
    expect(h.json.some((m) => m.t === 'error' && m.code === 'limit_reached' && m.fatal)).toBe(true);
    expect(h.isClosed()).toBe(true);
  });

  it('changing mode restarts the recogniser with the right languages', () => {
    const h = harness();
    expect(h.stt.opens[0]!.length).toBe(11); // incl. Cantonese; a recogniser limited to ten takes the first ten
    expect(h.stt.opens[0]).not.toContain('km');
    h.session.onMessage({ t: 'config', mode: 'conversation', partnerLang: 'vi' });
    expect(h.stt.opens[1]).toEqual(['km', 'vi']);
    h.session.close();
  });

  it('free recording-based recognition: one translation request per recording, not per sentence', async () => {
    const h = harness({ session: { wholeFinals: true } });
    h.stt.cb!.onFinal('Bonsoir à tous. Voici les titres. Le président a parlé.', 'fr');
    await until(() => h.done().length === 1);
    await wait(30);
    expect(h.translateCalls.length).toBe(1);
    expect(h.done()[0]!.src).toBe('Bonsoir à tous. Voici les titres. Le président a parlé.');
    expect(h.translateCalls[0]!.endOfPhrase).toBe(true);
    h.stt.cb!.onFinal('et il a ajouté que', 'fr'); // cut mid-sentence by the recording length
    await until(() => h.translateCalls.length === 2);
    expect(h.translateCalls[1]!.endOfPhrase).toBe(false);
    h.session.close();
  });

  it('a used-up allowance ends the session with its reason and reset time — it is never retried on another service', async () => {
    const stt = harness();
    stt.stt.cb!.onError(Object.assign(new Error('free_exhausted'), { code: 'free_exhausted', resetAt: 1900000000 }), true);
    expect(stt.json.find((m) => m.t === 'error')).toMatchObject({ code: 'free_exhausted', fatal: true, resetAt: 1900000000 });
    expect(stt.isClosed()).toBe(true);

    const tr = harness({ translateError: () => Object.assign(new Error('free_exhausted'), { code: 'free_exhausted', resetAt: 1900000001 }) });
    tr.stt.cb!.onFinal('Some words that were heard.', 'en');
    await until(() => tr.isClosed());
    expect(tr.translateCalls.length).toBe(1); // no retry
    expect(tr.done()[0]).toMatchObject({ src: 'Some words that were heard.', text: '' }); // the words are still shown
    expect(tr.json.find((m) => m.t === 'error')).toMatchObject({ code: 'free_exhausted', fatal: true, resetAt: 1900000001 });

    const na = harness({ translateError: () => Object.assign(new Error('not_approved'), { code: 'not_approved' }) });
    na.stt.cb!.onFinal('Confidential words.', 'en');
    await until(() => na.isClosed());
    expect(na.json.find((m) => m.t === 'error')).toMatchObject({ code: 'not_approved', fatal: true });
  });

  it('3.6.1 (the five-minute stop): a per-minute limit or a short cooldown is waited out — the session goes on', async () => {
    const soon = Math.floor(Date.now() / 1000) + 30;
    const stt = harness();
    stt.stt.cb!.onError(Object.assign(new Error('rate_limited'), { code: 'rate_limited', resetAt: soon }), true);
    stt.stt.cb!.onError(Object.assign(new Error('free_exhausted'), { code: 'free_exhausted', resetAt: soon }), true);
    expect(stt.isClosed()).toBe(false);
    expect(stt.json.filter((m) => m.t === 'error').every((m) => m.t === 'error' && !m.fatal)).toBe(true);
    expect(stt.json.find((m) => m.t === 'error')).toMatchObject({ code: 'rate_limited', fatal: false });
    stt.session.close();

    let refusals = 2;
    const tr = harness({ translateError: () => (refusals-- > 0 ? Object.assign(new Error('rate_limited'), { code: 'rate_limited', resetAt: soon }) : null) });
    tr.stt.cb!.onFinal('Some words that were heard.', 'en');
    tr.stt.cb!.onFinal('More words after the limit.', 'en');
    await until(() => tr.done().length === 2);
    expect(tr.isClosed()).toBe(false);
    expect(tr.done()[1]!.text).toContain('More words'); // translation carries on after the per-minute limit
    tr.session.close();
  });

  // ---- 2.0: automatic two-way conversation -----------------------------------------------------------

  it('conversation: finds the other person\'s language by itself and remembers it for the reply', async () => {
    const h = harness({ settings: { mode: 'conversation', partnerLang: 'auto' } });
    expect(h.stt.opens[0]![0]).toBe('km');
    expect(h.stt.opens[0]!.length).toBe(10); // Khmer + the nine most likely languages
    h.stt.cb!.onFinal('Bonjour, comment allez-vous ?', 'fr');
    await until(() => h.done().length === 1);
    expect(h.done()[0]).toMatchObject({ srcLang: 'fr', tgtLang: 'km' });
    h.stt.cb!.onFinal('ខ្ញុំសុខសប្បាយ។', 'km');
    await until(() => h.done().length === 2);
    expect(h.done()[1]).toMatchObject({ srcLang: 'km', tgtLang: 'fr' }); // answered in the language just heard
    await until(() => h.ttsCalls.length === 2);
    expect(h.ttsCalls.map((c) => c.lang)).toEqual(['km', 'fr']); // a voice for each side
    // a new person speaking Vietnamese: the direction follows
    h.stt.cb!.onFinal('Xin chào.', 'vi');
    h.stt.cb!.onFinal('សួស្តី។', 'km');
    await until(() => h.done().length === 4);
    expect(h.done()[3]!.tgtLang).toBe('vi');
    h.session.close();
  });

  it('conversation: the user can say who is speaking when detection is wrong', async () => {
    const h = harness({ settings: { mode: 'conversation', partnerLang: 'zh' } });
    expect(h.stt.opens[0]).toEqual(['km', 'zh']);
    h.session.onMessage({ t: 'config', direction: 'km' });
    expect(h.stt.opens[1]).toEqual(['km']); // only Khmer can be heard now
    h.session.onMessage({ t: 'config', direction: 'partner' });
    expect(h.stt.opens[2]).toEqual(['zh']);
    h.session.onMessage({ t: 'config', direction: 'auto' });
    expect(h.stt.opens[3]).toEqual(['km', 'zh']);
    h.session.close();
  });

  it('Cantonese is a language of its own', async () => {
    const h = harness({ settings: { mode: 'conversation', partnerLang: 'yue' } });
    expect(h.stt.opens[0]).toEqual(['km', 'yue']);
    h.stt.cb!.onFinal('你好。', 'zh-HK');
    await until(() => h.done().length === 1);
    expect(h.done()[0]!.srcLang).toBe('yue');
    h.stt.cb!.onFinal('សួស្តី។', 'km');
    await until(() => h.ttsCalls.length === 2);
    expect(h.ttsCalls[1]!.lang).toBe('yue');
    h.session.close();
  });

  // ---- 2.0: speed ------------------------------------------------------------------------------------

  it('the voice starts on the first finished sentence while the rest is still being translated', async () => {
    const order: string[] = [];
    const h = harness({ streamTranslation: ['ប្រយោគទីមួយ។ ', 'ប្រយោគ', 'ទីពីរ។'], translateDelay: 40, onTts: (text) => order.push('tts:' + text), onTranslated: () => order.push('translated') });
    h.stt.cb!.onFinal('First sentence. Second sentence.', 'en');
    await until(() => h.ttsCalls.length === 2 && h.done().length === 1);
    expect(h.ttsCalls.map((c) => c.text)).toEqual(['ប្រយោគទីមួយ។', 'ប្រយោគទីពីរ។']); // each sentence once, in order
    expect(order[0]).toBe('tts:ប្រយោគទីមួយ។'); // before the translation was complete
    expect(order.indexOf('translated')).toBeGreaterThan(0);
    await until(() => h.audio.filter((a) => a.header.last).length === 2);
    expect(new Set(h.audio.map((a) => a.header.id)).size).toBe(1); // both belong to the same subtitle
    h.session.close();
  });

  it('the user\'s own terminology and the owner\'s are sent, but only the terms used in the sentence (3.7)', async () => {
    const h = harness({ settings: { glossary: 'Élysée = វិមានអេលីហ្សេ\nart = សិល្បៈ' }, glossary: 'UN = អង្គការសហប្រជាជាតិ' });
    h.stt.cb!.onFinal('At the Élysée today.', 'en');
    await until(() => h.translateCalls.length === 1);
    expect(h.translateCalls[0]!.glossary).toBe('Élysée = វិមានអេលីហ្សេ');
    h.stt.cb!.onFinal('The UN started a new plan.', 'en'); // "art" inside "started" is not the word "art"
    await until(() => h.translateCalls.length === 2);
    // the previous sentence is context, so Élysée is still relevant; order is the dictionary's
    expect(h.translateCalls[1]!.glossary).toBe('Élysée = វិមានអេលីហ្សេ\nUN = អង្គការសហប្រជាជាតិ');
    expect(h.translateCalls[1]!.glossary).not.toContain('art =');
    h.session.close();
  });
});
