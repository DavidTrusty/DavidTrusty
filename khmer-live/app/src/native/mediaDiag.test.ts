import { describe, expect, it } from 'vitest';
import { boostDb, mediaDiagLines, split, type MediaDiagnostics } from './mediaDiag';

const d: MediaDiagnostics = {
  bridge: 3, running: true, startedAt: 1, sttProvider: 'groq-whisper-turbo', translateProvider: 'gemini-flash-lite',
  voiceEngine: 'device', voiceName: 'com.google.android.tts / km-kh-x-khm-local', deviceTts: 'com.google.android.tts / km-kh-x-khm-local', deviceDirect: false,
  serverVoices: 'device', fallback: 'natural voice (Azure) not offered by the server', lastVoiceError: '',
  frameMs: 100, captureBufferMs: 1000, pace: 'balanced', pauseMs: 300, sentences: 12, samples: 12,
  segmentMs: 3400, sttMs: 620, sttProviderMs: 310, orderWaitMs: 5, translateMs: 900, translateFirstMs: 640, translateProviderMs: 700,
  voiceFirstAudioMs: 180, queueMs: 40, totalMs: 1750, totalWorstMs: 3100, lastTotalMs: 1600,
  volumePercent: 100, boost: 'strong', boostDb: 6, normDb: 4.2, limiterDb: 1.5, channel: 'media', route: 'speaker', mediaVolume: '15/15',
};

describe('3.4 live media diagnostics', () => {
  it('names the real providers, the voice and every stage of the delay', () => {
    const text = mediaDiagLines(d).join('\n');
    for (const want of ['groq-whisper-turbo', 'gemini-flash-lite', 'phone text-to-speech', 'not offered by the server', '100 ms frames',
      '620 ms (service 310 ms + network/server 310 ms)', 'first playable audio: 180 ms', 'queue delay: 40 ms', 'median 1750 ms', 'applied +6 dB', 'speaker']) expect(text).toContain(want);
  });
  it('holds no secret and no spoken text', () => {
    expect(mediaDiagLines(d).join('\n')).not.toMatch(/api[_-]?key|Bearer|token|000000/i);
  });
  it('says so when nothing was measured', () => {
    expect(mediaDiagLines(null)[0]).toContain('no data');
    expect(split(null, null)).toBe('–');
    expect(mediaDiagLines({ ...d, totalMs: null, sttMs: null }).join('\n')).toContain('median –');
  });
  it('boost steps', () => { expect(['normal', 'enhanced', 'strong', 'maximum', 'x'].map(boostDb)).toEqual([0, 3, 6, 9, 0]); });
});
