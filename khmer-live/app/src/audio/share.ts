import type { AudioSource, CaptureInfo } from './types';

/**
 * Options for the browser's screen-sharing dialog (Chrome / Edge on a computer), 3.5.
 * Option names are the documented getDisplayMedia() ones (systemAudio, selfBrowserSurface,
 * surfaceSwitching, monitorTypeSurfaces; audio constraint restrictOwnAudio). A browser that does not
 * know an option ignores it. None of this was run on a Windows computer in the build environment.
 *
 *  system — the whole computer's sound: the dialog opens on "Entire screen"; this tab is not offered.
 *  tab    — one browser tab: screens are not offered, so its sound alone is captured.
 */
export function displayMediaOptions(kind: 'tab' | 'system', restrictOwnAudio: boolean): Record<string, unknown> {
  const audio: Record<string, unknown> = {
    // the sound is speech to recognise, not a call: no processing
    echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    // the shared tab / computer must stay audible to the user
    suppressLocalAudioPlayback: false,
  };
  // ask the browser to leave THIS tab's sound (the Khmer voice) out of the whole-computer capture
  if (kind === 'system' && restrictOwnAudio) audio.restrictOwnAudio = true;
  return {
    video: { displaySurface: kind === 'system' ? 'monitor' : 'browser' }, // required by the API; the track is stopped at once
    audio,
    systemAudio: kind === 'system' ? 'include' : 'exclude',
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
    monitorTypeSurfaces: kind === 'system' ? 'include' : 'exclude',
  };
}

/** What the browser really gave, from the tracks' own settings. Nothing is assumed. */
export function classifyCapture(kind: AudioSource['kind'], surface: string, restrictOwnAudio: boolean | undefined, restrictSupported: boolean): CaptureInfo {
  const ownAudio: CaptureInfo['ownAudio'] =
    surface === 'browser' ? 'not_captured'
    : restrictOwnAudio === true ? 'excluded'
    : 'not_excluded'; // a screen or a window (or an unknown surface): assume the voice comes back unless the browser says otherwise
  return { kind, surface, ownAudio, restrictSupported };
}
