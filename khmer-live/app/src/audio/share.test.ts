import { describe, expect, it } from 'vitest';
import { classifyCapture, displayMediaOptions } from './share';

/** 3.5: what is asked of the browser's sharing dialog, and what is concluded from what it gave. Not a browser test. */
describe('screen-sharing capture (desktop Chrome / Edge)', () => {
  it('whole-computer sound: entire screen, system audio, this tab left out when the browser can', () => {
    const o = displayMediaOptions('system', true) as { audio: Record<string, unknown>; video: Record<string, unknown> } & Record<string, unknown>;
    expect(o).toMatchObject({ systemAudio: 'include', selfBrowserSurface: 'exclude', monitorTypeSurfaces: 'include', surfaceSwitching: 'include' });
    expect(o.video).toEqual({ displaySurface: 'monitor' });
    expect(o.audio).toMatchObject({ restrictOwnAudio: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false });
    expect((displayMediaOptions('system', false) as { audio: object }).audio).not.toHaveProperty('restrictOwnAudio');
  });
  it('one tab: screens are not offered and own-audio exclusion is not asked for', () => {
    const o = displayMediaOptions('tab', true) as { audio: object } & Record<string, unknown>;
    expect(o).toMatchObject({ systemAudio: 'exclude', monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude', video: { displaySurface: 'browser' } });
    expect(o.audio).not.toHaveProperty('restrictOwnAudio');
  });
  it('feedback protection is claimed only when the browser itself reports it', () => {
    expect(classifyCapture('system', 'monitor', true, true).ownAudio).toBe('excluded');
    expect(classifyCapture('system', 'monitor', undefined, true).ownAudio).toBe('not_excluded'); // asked, not confirmed
    expect(classifyCapture('system', 'monitor', false, false).ownAudio).toBe('not_excluded');
    expect(classifyCapture('system', 'window', undefined, true).ownAudio).toBe('not_excluded');
    expect(classifyCapture('system', '', undefined, false).ownAudio).toBe('not_excluded');   // unknown surface: assume the worst
    expect(classifyCapture('tab', 'browser', undefined, false).ownAudio).toBe('not_captured');
    expect(classifyCapture('system', 'browser', undefined, false).ownAudio).toBe('not_captured'); // the user picked a tab after all
  });
});
