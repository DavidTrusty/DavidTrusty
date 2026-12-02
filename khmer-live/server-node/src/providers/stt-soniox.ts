import WebSocket from 'ws';
import { normLang } from '../../../app/src/core/languages';
import type { SttCallbacks, SttProvider, SttStream } from '../../../app/src/core/providers/types';

/**
 * Soniox real-time speech-to-text. Written from Soniox's official example
 * (github.com/soniox/soniox_examples, speech_to_text/nodejs/soniox_realtime.js): one JSON
 * configuration message, then raw binary audio; responses carry `tokens` that are either final
 * (never change) or non-final (replaced by the next message). Token-level finality is exactly what
 * the segmenter needs for low latency.
 *
 * NOT live-verified in this repository (no key was available when it was written), and Soniox does
 * not appear to recognise Khmer, so conversation mode needs Azure. Run `npm run doctor` after
 * setting SONIOX_API_KEY and SONIOX_MODEL (the model name must be copied from Soniox's documentation).
 */
export class SonioxStt implements SttProvider {
  readonly name = 'soniox';
  constructor(private apiKey: string, private model: string, private url = 'wss://stt-rt.soniox.com/transcribe-websocket') {}

  open(languages: string[], cb: SttCallbacks): SttStream {
    const ws = new WebSocket(this.url, { headers: { Authorization: `Bearer ${this.apiKey}` } });
    let closed = false;
    let finalText = '';
    let lang = normLang(languages[0]);
    const pending: Uint8Array[] = [];
    let lastAudio = Date.now();
    const keepalive = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN && Date.now() - lastAudio > 8000) ws.send(JSON.stringify({ type: 'keepalive' }));
    }, 4000);

    ws.on('open', () => {
      ws.send(JSON.stringify({
        api_key: this.apiKey,
        model: this.model,
        audio_format: 'pcm_s16le',
        sample_rate: 16000,
        num_channels: 1,
        language_hints: languages,
        enable_language_identification: true,
        enable_endpoint_detection: true,
      }));
      for (const b of pending.splice(0)) ws.send(b);
    });
    ws.on('message', (data) => {
      if (closed) return;
      let msg: { tokens?: { text: string; is_final?: boolean; language?: string; translation_status?: string }[]; error_code?: number; error_message?: string; finished?: boolean };
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (msg.error_code) {
        cb.onError(new Error(`Soniox ${msg.error_code}: ${msg.error_message ?? ''}`), msg.error_code === 401 || msg.error_code === 402);
        return;
      }
      let nonFinal = '';
      let ended = false;
      for (const t of msg.tokens ?? []) {
        if (t.translation_status === 'translation') continue;
        if (t.text === '<end>' || t.text === '<fin>') { ended = ended || !!t.is_final; continue; }
        if (t.language) lang = normLang(t.language);
        if (t.is_final) finalText += t.text; else nonFinal += t.text;
      }
      if (ended) {
        if (finalText.trim()) cb.onFinal(finalText.trim(), lang);
        finalText = '';
      } else if ((finalText + nonFinal).trim()) {
        cb.onPartial((finalText + nonFinal).trim(), lang, finalText.trim());
      }
    });
    ws.on('error', (e) => { if (!closed) cb.onError(new Error('Soniox: ' + e.message), false); });
    ws.on('close', (code) => { clearInterval(keepalive); if (!closed) cb.onError(new Error('Soniox closed the stream (' + code + ')'), false); });

    return {
      write: (pcm) => {
        if (closed) return;
        lastAudio = Date.now();
        if (ws.readyState === WebSocket.OPEN) ws.send(pcm);
        else if (pending.length < 200) pending.push(pcm);
      },
      close: () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        try { if (ws.readyState === WebSocket.OPEN) ws.send(''); } catch { /* ignore */ }
        setTimeout(() => ws.terminate(), 500).unref();
      },
    };
  }
}
