// v3.2 read aloud — device voices only (nothing is sent to a speech service by this app).
//
// Only voices that report `localService: true` are used: those run on the device. Network voices (e.g. desktop
// Chrome's "Google …" voices) would send the text to the voice vendor and are never chosen. Whether a Khmer voice
// exists depends on the device (Android: the installed text-to-speech engine and its voice data; Apple and Windows do
// not list a Khmer voice at the time of writing — to be confirmed on each device). Without one, the app says so; it
// never falls back to reading Khmer with an English voice.
//
// Long texts are read in sentence-sized pieces (Khmer "។", ".", "!", "?", line breaks): several browsers stop a
// single long utterance after about 15 seconds.

const MAX_PIECE = 220;

/** Split text into pieces of at most `max` characters, at sentence ends where possible. Pure. */
export function pieces(text, max = MAX_PIECE) {
  const clean = String(text || '').replace(/\[\d+\]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  if (!clean) return [];
  const sent = clean.split(/(?<=[។៕!?.])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const s of sent) {
    if (s.length <= max) { out.push(s); continue; }
    let rest = s;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(' ', max);
      if (cut < max * 0.5) cut = max;                          // Khmer is often written without spaces
      out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

/** Mostly Khmer letters → 'km', otherwise 'en'. Pure. */
export function langOf(text) {
  const s = String(text || '');
  const km = (s.match(/[ក-៿]/g) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return km >= lat ? 'km' : 'en';
}

/** The device voice for a language, or null. Pure over the given list. */
export function pickVoice(voices, lang) {
  const re = lang === 'km' ? /^km/i : /^en/i;
  const local = (voices || []).filter((v) => v.localService && re.test(v.lang || ''));
  return local.find((v) => v.default) || local[0] || null;
}

const synth = () => (typeof window !== 'undefined' && window.speechSynthesis) || null;
export const supported = () => !!synth();
export const voices = () => { try { return synth() ? synth().getVoices() : []; } catch (_) { return []; } };
/** Voices load asynchronously in some browsers. */
export function voicesReady(timeout = 1500) {
  return new Promise((resolve) => {
    if (!synth()) return resolve([]);
    const v = voices();
    if (v.length) return resolve(v);
    const done = () => { synth().removeEventListener?.('voiceschanged', done); resolve(voices()); };
    synth().addEventListener?.('voiceschanged', done);
    setTimeout(done, timeout);
  });
}

let job = null;   // { id, list, i, voice, rate, onState }

/** Start reading `text`. Returns 'started' | 'no-voice' | 'unsupported' | 'empty'. Calling with the same id stops. */
export function speak(text, { id = 'x', rate = 0.95, onState = () => {} } = {}) {
  const s = synth();
  if (!s) return 'unsupported';
  if (job && job.id === id) { stop(); return 'stopped'; }
  stop();
  const list = pieces(text);
  if (!list.length) return 'empty';
  const voice = pickVoice(voices(), langOf(text));
  if (!voice) return 'no-voice';
  job = { id, list, i: 0, voice, rate, onState };
  onState('playing', 0, list.length);
  next();
  return 'started';
}

function next() {
  const j = job, s = synth();
  if (!j || !s) return;
  if (j.i >= j.list.length) { job = null; j.onState('done', j.list.length, j.list.length); return; }
  const u = new SpeechSynthesisUtterance(j.list[j.i]);
  u.voice = j.voice; u.lang = j.voice.lang; u.rate = j.rate;
  u.onend = () => { if (job !== j) return; j.i++; j.onState('playing', j.i, j.list.length); next(); };
  u.onerror = (e) => { if (job !== j) return; if (e && e.error === 'interrupted') return; job = null; j.onState('error', j.i, j.list.length); };
  s.speak(u);
}

export function pause() { const s = synth(); if (s && job) { s.pause(); job.onState('paused', job.i, job.list.length); } }
export function resume() { const s = synth(); if (s && job) { s.resume(); job.onState('playing', job.i, job.list.length); } }
export function stop() {
  const j = job; job = null;
  try { synth() && synth().cancel(); } catch (_) { /* nothing to stop */ }
  if (j) j.onState('stopped', j.i, j.list.length);
}
export const active = () => (job ? job.id : null);
