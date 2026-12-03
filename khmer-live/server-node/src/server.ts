import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { z } from 'zod';
import { Auth } from './auth.ts';
import { loadConfig, type Config } from './config.ts';
import { Session, type Memory } from '../../app/src/core/session';
import { PROTOCOL_VERSION, encodeAudioFrame, type ClientMsg, type ServerMsg } from '../../app/src/core/protocol';
import { buildProviders } from './providers/registry.ts';
import type { Providers } from '../../app/src/core/providers/types';
import { UsageLedger } from './usage.ts';

const settingsShape = {
  mode: z.enum(['tv', 'meeting', 'conversation']),
  register: z.enum(['formal', 'everyday']),
  voice: z.enum(['female', 'male']),
  rate: z.number().min(0.5).max(2),
  partnerLang: z.string().max(12),
  speak: z.boolean(),
  catchUp: z.boolean(),
  audioOut: z.enum(['pcm', 'mp3']),
  spend: z.enum(['free', 'automatic', 'premium']),
  direction: z.enum(['auto', 'km', 'partner']),
  glossary: z.string().max(2000),
  confidential: z.boolean(),
};
const clientMsg = z.discriminatedUnion('t', [
  z.object({ t: z.literal('start'), v: z.number(), token: z.string().max(600), resume: z.string().max(64).optional(), ...settingsShape }),
  z.object({ t: z.literal('config'), ...Object.fromEntries(Object.entries(settingsShape).map(([k, v]) => [k, v.optional()])) }),
  z.object({ t: z.literal('silence') }),
  z.object({ t: z.literal('playback'), queuedMs: z.number().min(0).max(3_600_000) }),
  z.object({ t: z.literal('pause') }),
  z.object({ t: z.literal('resume') }),
  z.object({ t: z.literal('stop') }),
  z.object({ t: z.literal('ping'), ts: z.number() }),
]);

/** How long the interpreter's memory of a dropped session is kept for a reconnecting phone. */
const RESUME_TTL_MS = 10 * 60_000;

export async function buildServer(cfg: Config, providers: Providers = buildProviders(cfg)): Promise<FastifyInstance> {
  const auth = new Auth(cfg);
  const ledger = new UsageLedger(cfg, providers.simulated);
  const live = new Set<Session>();
  const parked = new Map<string, { mem: Memory; until: number }>();
  let glossary = '';
  if (cfg.GLOSSARY_FILE) {
    try { glossary = readFileSync(cfg.GLOSSARY_FILE, 'utf8').slice(0, 8000); }
    catch { console.error('[config] glossary file not readable:', cfg.GLOSSARY_FILE); }
  }

  // Request logging is off on purpose: translated speech may be confidential and must not end up in logs.
  const app = Fastify({ logger: false, bodyLimit: 16 * 1024, trustProxy: true });
  await app.register(cors, { origin: true });
  await app.register(rateLimit, { max: 120, timeWindow: '1 minute' });
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  app.addHook('onRequest', async (req, reply) => {
    if (cfg.REQUIRE_TLS && req.headers['x-forwarded-proto'] !== 'https') {
      return reply.code(403).send({ error: 'https_required' });
    }
  });

  app.get('/health', async () => ({
    ok: true, service: 'khmer-live', v: PROTOCOL_VERSION, simulated: providers.simulated,
    providers: { stt: providers.stt.name, translate: providers.translate.name, tts: providers.tts.name },
    sessions: live.size,
  }));

  app.post('/v1/auth', { config: { rateLimit: { max: 8, timeWindow: '5 minutes' } } }, async (req, reply) => {
    const body = z.object({ code: z.string().min(6).max(64) }).safeParse(req.body);
    const token = body.success ? auth.login(body.data.code) : null;
    if (!token) return reply.code(401).send({ error: 'unauthorized' });
    return { token, simulated: providers.simulated };
  });

  app.get('/v1/usage', async (req, reply) => {
    const h = req.headers.authorization ?? '';
    if (!cfg.ADMIN_TOKEN || h !== `Bearer ${cfg.ADMIN_TOKEN}`) return reply.code(401).send({ error: 'unauthorized' });
    return { ...ledger.report(), liveSessions: live.size };
  });

  app.get('/v1/stream', { websocket: true }, (socket) => {
    let session: Session | null = null;
    const send = (m: ServerMsg) => { if (socket.readyState === 1) socket.send(JSON.stringify(m)); };
    const fail = (code: 'unauthorized' | 'bad_request' | 'limit_reached', message: string) => {
      send({ t: 'error', code, message, fatal: true });
      socket.close(1008, code);
    };
    // a phone must identify itself within 10 s
    const hello = setTimeout(() => { if (!session) fail('unauthorized', 'no start message'); }, 10_000);

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (isBinary) { session?.onAudio(data); return; }
      let msg: ClientMsg;
      try { msg = clientMsg.parse(JSON.parse(data.toString())) as ClientMsg; }
      catch { return fail('bad_request', 'malformed message'); }
      if (msg.t === 'start') {
        if (session) return;
        if (msg.v !== PROTOCOL_VERSION) return fail('bad_request', 'please update the app');
        if (!auth.verify(msg.token)) return fail('unauthorized', 'access code required');
        if (live.size >= cfg.MAX_SESSIONS) return fail('limit_reached', 'too many devices are listening right now');
        clearTimeout(hello);
        for (const [k, v] of parked) if (v.until < Date.now()) parked.delete(k);
        const old = msg.resume ? parked.get(msg.resume) : undefined;
        if (old && msg.resume) parked.delete(msg.resume);
        const { t: _t, v: _v, token: _token, resume, ...settings } = msg;
        session = new Session({ spellNumbers: cfg.TTS_SPELL_NUMBERS, maxSessionHours: cfg.MAX_SESSION_HOURS }, providers, ledger, {
          sendJson: send,
          sendAudio: (h, payload) => { if (socket.readyState === 1) socket.send(encodeAudioFrame(h, payload), { binary: true }); },
          close: () => { if (socket.readyState === 1) socket.close(1000); },
        }, glossary, old && resume ? { id: resume, mem: old.mem } : undefined);
        live.add(session);
        session.start(settings, !!old);
        return;
      }
      if (!session) return fail('unauthorized', 'start first');
      const stopping = msg.t === 'stop';
      session.onMessage(msg);
      if (stopping) { live.delete(session); session = null; }
    });

    socket.on('close', () => {
      clearTimeout(hello);
      if (!session) return;
      // connection lost without "stop": keep the context so the phone can resume seamlessly
      parked.set(session.id, { mem: session.memory, until: Date.now() + RESUME_TTL_MS });
      live.delete(session);
      session.close();
      session = null;
    });
    socket.on('error', () => socket.terminate());
  });

  app.addHook('onClose', async () => {
    for (const s of live) s.close();
    ledger.flush();
    providers.tts.close?.();
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfg = loadConfig();
  const providers = buildProviders(cfg);
  const app = await buildServer(cfg, providers);
  await app.listen({ port: cfg.PORT, host: cfg.HOST });
  console.log(`Khmer Live backend listening on http://${cfg.HOST}:${cfg.PORT}`);
  console.log(`  speech recognition : ${providers.stt.name}`);
  console.log(`  translation        : ${providers.translate.name}`);
  console.log(`  Khmer voice        : ${providers.tts.name}`);
  if (providers.simulated) console.log('  *** SIMULATED MODE: no real translation happens. Add provider keys to .env (see API_SETUP.md). ***');
  if (!cfg.ACCESS_CODES) console.log('  development access code: 000000 (set ACCESS_CODES before exposing this server)');
  for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void app.close().then(() => process.exit(0)));
}
