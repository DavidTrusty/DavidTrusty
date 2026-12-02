import { decodeAudioFrame, type AudioHeader, type ClientMsg, type ServerMsg } from '../core/protocol';

/**
 * A Link carries the Khmer Live protocol between the screen and the translation engine.
 *  - WsLink:    the engine runs on a server (Node relay), reached over a WebSocket.
 *  - LocalLink: the engine runs inside this app and talks to the speech provider directly, using
 *               a small PHP backend for keys and translation (see localLink.ts).
 * The rest of the app cannot tell the difference, which is what keeps a future native app or a
 * different backend a small change.
 */
export interface LinkHandlers {
  onOpen(): void;
  onMessage(m: ServerMsg): void;
  onAudio(header: AudioHeader, payload: Uint8Array): void;
  /** Called once when the link is gone, whether closed by us, by the other side or by the network. */
  onClose(): void;
}

export interface Link {
  readonly isOpen: boolean;
  sendJson(m: ClientMsg): void;
  /** PCM16 mono 16 kHz. */
  sendAudio(pcm: Int16Array): void;
  close(): void;
}

export type LinkFactory = (h: LinkHandlers) => Link;

export function wsUrl(server: string): string {
  const u = server.trim().replace(/\/+$/, '');
  return u.replace(/^http/i, 'ws') + '/v1/stream';
}

export function wsLink(serverUrl: () => string, WS: typeof WebSocket = WebSocket): LinkFactory {
  return (h) => {
    let ws: WebSocket | null = null;
    let closed = false;
    const done = () => { if (!closed) { closed = true; h.onClose(); } };
    try {
      ws = new WS(wsUrl(serverUrl()));
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => h.onOpen();
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string') h.onMessage(JSON.parse(ev.data) as ServerMsg);
        else {
          try { const f = decodeAudioFrame(new Uint8Array(ev.data as ArrayBuffer)); h.onAudio(f.header, f.payload); } catch { /* malformed frame */ }
        }
      };
      ws.onerror = () => { /* onclose follows */ };
      ws.onclose = done;
    } catch {
      setTimeout(done, 0);
    }
    return {
      get isOpen() { return ws?.readyState === 1; },
      sendJson: (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); },
      sendAudio: (pcm) => { if (ws?.readyState === 1) ws.send(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer); },
      close: () => { try { ws?.close(); } catch { /* already closed */ } done(); },
    };
  };
}
