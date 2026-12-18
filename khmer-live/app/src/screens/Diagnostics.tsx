import { dubRows, nativeDubRows } from '../engine/dubDiag';
import { adviceKey, currentRuntime, deviceRows, isAndroidWebsite } from '../native/runtime';
import { Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, View } from 'react-native';
import type { SpendMode } from '../core/protocol';
import type { Stats } from '../engine/TranslatorClient';
import { diagReport, runDiagnostics, TEST_SENTENCES, type StepId, type StepResult } from '../diagnostics/run';
import type { Api } from '../engine/phpProviders';
import { copyText, shareText } from '../exporter';
import { connectionReport, connectionRows, webLogLine, type ConnInput } from '../engine/connDiag';
import { netDiag, readNetLog } from '../engine/netLog';
import { useT, type Strings } from '../i18n';
import { native } from '../native/bridge';
import { permissionReportLines, webPermission, type MediaFailure, type NativePermissions } from '../native/permissions';
import { mediaDiagLines, ms, sec, type MediaDiagnostics } from '../native/mediaDiag';
import { abLine, abRows, nativeEngineRows, nativeVoiceManagerRows, rowsToLines, voiceManagerRows, voiceRows, webEngineRows, type LiveQuota } from '../engine/engineDiag';
import { strings } from '../i18n';
import { transcribeWav } from '../tools/client';
import { useTheme } from '../theme';
import { Banner, Button, Glass, ScreenHeader, Section, Segmented, Txt } from '../ui/kit';
import { APP_VERSION } from '../version';
import { listenOnce } from '../voice/listenOnce';
import type { Speaker } from '../voice/speaker';

/**
 * Diagnostics (3.1): the owner presses one button on the phone and sees, in Khmer, which part of
 * the chain works — server, sign-in, Khmer recognition, natural Khmer voice, real translations —
 * plus an optional voice test and microphone test, and a report to copy. It shows what happened;
 * it never declares the phone or headphones "compatible".
 */
export function Diagnostics({ api, spend, glossary, speaker, simulated, route, onBack, live, problem = null, lastMicFailure = null, volume }: {
  api: Api; spend: SpendMode; glossary: string; speaker: Speaker; simulated: boolean; route: string; onBack: () => void;
  /** 3.3: real timings and state of the current or last live session */
  live?: { stats: Stats; lagMs: number; input: string; capture: string };
  /** 3.3.2: why the last start failed (Problem code), and why the page could not open the microphone */
  problem?: string | null; lastMicFailure?: MediaFailure | null;
  /** 3.5: the Khmer voice volume setting (1 = 100 %) */
  volume?: number;
}) {
  const th = useTheme();
  const { t } = useT();
  const [steps, setSteps] = useState<StepResult[]>([]);
  const [busy, setBusy] = useState<'' | 'run' | 'voice' | 'mic'>('');
  const [voice, setVoice] = useState<{ ms?: number; error?: string } | null>(null);
  const [heard, setHeard] = useState<'yes' | 'no' | null>(null);
  const [mic, setMic] = useState<{ text: string; language: string; ms: number } | { error: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [providers, setProviders] = useState<{ stt: string; translate: string; tts: string[]; khmerRecognition?: string } | null>(null);
  // ---- 3.3.2 permissions: always the real state, re-read on demand and whenever Android reports a change
  const [perm, setPerm] = useState<NativePermissions | null>(() => native.permissions());
  const [webPerm, setWebPerm] = useState({ mic: '…', cam: '…' });
  const [backend, setBackend] = useState<'reachable' | 'unreachable' | 'unknown'>('unknown');
  const [refreshing, setRefreshing] = useState(false);
  const refreshPermissions = useCallback(async () => {
    setRefreshing(true);
    setPerm(native.permissions());
    const [mic2, cam2] = await Promise.all([webPermission('microphone'), webPermission('camera')]);
    setWebPerm({ mic: mic2, cam: cam2 });
    if (!simulated) { try { await api.json('ping.php', 'GET'); setBackend('reachable'); } catch { setBackend('unreachable'); } }
    setRefreshing(false);
  }, [api, simulated]);
  useEffect(() => { void refreshPermissions(); return native.on((e) => { if (e.event === 'permissions') setPerm(e.data); }); }, [refreshPermissions]);
  // ---- 3.4 live media: what the Android service really used and measured
  const [mdiag, setMdiag] = useState<MediaDiagnostics | null>(() => native.mediaDiagnostics());
  const permLines = permissionReportLines({ native: perm, bridge: native.available, webMic: webPerm.mic, webCam: webPerm.cam, lastMicFailure, problem, backend });
  const khmerSample = useRef(TEST_SENTENCES.km);
  const label = (id: StepId) => t[`dg_s_${id}` as keyof Strings] as string;
  const hint = (code?: string) => {
    if (!code) return '';
    const k = `dg_h_${code}` as keyof Strings;
    return (t[k] as string | undefined) ?? t.dg_h_other;
  };

  const run = async () => {
    setBusy('run'); setSteps([]);
    try {
      const r = await runDiagnostics({ api, spend, glossary, onStep: (s) => setSteps((v) => [...v, s]) });
      if (r.session) setProviders({ stt: r.session.stt, translate: r.session.translate, tts: r.session.tts, khmerRecognition: r.session.khmerRecognition });
      const km = r.steps.find((s) => s.id === 'tr_en' && s.state === 'ok')?.detail.replace(/ \([^)]*\)$/, '');
      if (km) khmerSample.current = km;
    } finally { setBusy(''); }
  };
  const testVoice = async () => {
    setBusy('voice'); setVoice(null); setHeard(null);
    const t0 = performance.now();
    try { await speaker.speak(khmerSample.current, 'km'); setVoice({ ms: Math.round(performance.now() - t0) }); }
    catch (e) { setVoice({ error: (e as { code?: string })?.code ?? 'failed' }); }
    finally { setBusy(''); }
  };
  const testMic = async () => {
    setBusy('mic'); setMic(null);
    try {
      const wav = await listenOnce({ maxMs: 8000, silenceMs: 1200 });
      if (!wav) { setMic({ error: 'no_speech' }); return; }
      const t0 = performance.now();
      const r = await transcribeWav(api, { spend, confidential: false }, wav, '', 'auto');
      setMic({ ...r, ms: Math.round(performance.now() - t0) });
    } catch (e) { setMic({ error: (e as { code?: string })?.code ?? 'failed' }); }
    finally { setBusy(''); }
  };

  const info = native.available ? native.info() : null;
  // 3.5: the engine (Standard / Gemini Live): what is selected, what really runs, the connection, the allowance
  const [quota, setQuota] = useState<LiveQuota | null>(null);
  const [engineTick, setEngineTick] = useState(0);
  useEffect(() => { if (simulated) return; api.json<{ geminiLive?: LiveQuota }>('dashboard.php', 'GET').then((d) => setQuota(d.geminiLive ?? null)).catch(() => undefined); }, [api, simulated, engineTick]);
  const engineRows = [...(native.available ? (mdiag ? nativeEngineRows(mdiag, quota) : []) : webEngineRows({ quota, volume: volume ?? 1, route: route ?? '' })), ...voiceRows(), ...(native.available ? (mdiag ? nativeVoiceManagerRows(mdiag) : []) : voiceManagerRows()), ...(native.available ? (mdiag ? nativeDubRows(mdiag) : []) : dubRows())];
  // 3.5.2: what this is (Android app, or the website that only looks like it) and why native Live media is or is not there
  const [dev, setDev] = useState(() => native.deviceStatus());
  const rt = currentRuntime(native.available, native.answers);
  const devRows = Platform.OS === 'web' ? deviceRows(rt, dev, { webVersion: APP_VERSION, bridge: info?.bridge ?? dev?.bridge ?? null, apk: info ? { name: info.versionName, code: info.versionCode } : null }) : [];
  const media = native.available ? native.mediaStatus() : null;
  // 4.1.1: connection and continuity (web engine facts + the Android service's, when inside the app). No text, no token.
  const [, setConnTick] = useState(0);
  const [connCopied, setConnCopied] = useState(false);
  const connInput: ConnInput = {
    now: Date.now(), browserOnline: typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : null,
    web: netDiag, log: readNetLog(), webVersion: APP_VERSION,
    apk: info ? { name: info.versionName, code: info.versionCode } : null, bridge: info?.bridge ?? null, android: native.available ? mdiag : null,
  };
  const connRows = connectionRows(connInput);
  const connText = connectionReport(connInput, strings.en);
  const report = diagReport({
    app: APP_VERSION, when: new Date(), userAgent: Platform.OS === 'web' ? navigator.userAgent : Platform.OS, steps, label,
    native: info, media, route, providers, device: devRows.map((r) => `${strings.en[r.label]}: ${r.value}`), permissions: permLines, liveMedia: native.available ? mediaDiagLines(mdiag) : undefined,
    engine: [...rowsToLines(engineRows, strings.en), ...(native.available ? [] : abRows().map((r) => `A/B ${r.engine}: ${abLine(r.run)}`))],
    live: live ? { recognition: live.stats.recognition.median, translation: live.stats.translation.median, voice: live.stats.voice.median, total: live.stats.total.median, n: live.stats.total.n, lagMs: live.lagMs, input: live.input, capture: live.capture } : null,
    voiceHeard: heard, voiceMs: voice?.ms ?? (voice ? null : undefined), voiceError: voice?.error, mic,
    connection: connText.split('\n').slice(1),
  });
  const icon = (s: StepResult['state']) => (s === 'ok' ? 'checkmark-circle' : s === 'problem' ? 'alert-circle' : 'remove-circle-outline');
  const color = (s: StepResult['state']) => (s === 'ok' ? th.success : s === 'problem' ? th.danger : th.textFaint);

  return (
    <View testID="diagnostics" style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.dg_title} onBack={() => { speaker.stop(); onBack(); }} />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: 48 }}>
        <Txt color={th.textDim}>{t.dg_intro}</Txt>
        {simulated && <Banner testID="dg-preview" tone="warn" text={t.dg_preview} />}
        {devRows.length > 0 && (
          <Section title={t.dg_device} testID="dg-device">
            {devRows.map((r) => (
              <View key={r.id} style={{ gap: 2 }}>
                <Txt size={13} color={th.textDim}>{t[r.label]}</Txt>
                <Txt testID={`dg-device-${r.id}`} size={15} weight="semibold" color={r.warn ? th.danger : th.text} selectable>{r.value}</Txt>
              </View>
            ))}
            {isAndroidWebsite(rt) && <Button testID="dg-device-get" icon="download-outline" label={t.rt_siteGet} onPress={() => void Linking.openURL(new URL('download/', document.baseURI).toString())} />}
            {adviceKey(dev) !== '' && <Txt testID="dg-device-advice" size={14} color={th.textDim}>{t[adviceKey(dev) as 'rt_adv_generic']}</Txt>}
            {adviceKey(dev) !== '' && <Button testID="dg-device-open-battery" kind="ghost" icon="settings-outline" label={t.rt_battery} onPress={() => native.openAppSettings('battery')} />}
            <Button testID="dg-device-refresh" kind="ghost" icon="refresh" label={t.dg_lRefresh} onPress={() => setDev(native.deviceStatus())} />
          </Section>
        )}
        <Section title={t.dg_perm} testID="dg-perm">
          {(() => {
            const st = (v: string) => (v === 'granted' ? t.pm_granted : v === 'not_asked' || v === 'prompt' ? t.pm_notAsked : v === 'denied' ? t.pm_denied : v === 'blocked' ? t.pm_blocked : v === 'not_needed' ? t.pm_granted : v === 'unsupported' ? t.pm_unsupported : v);
            const bad = (v: string) => v === 'denied' || v === 'blocked';
            const rows: [string, string, boolean, string][] = [
              ['bridge', t.dg_pBridge, native.available && !perm, native.available ? (perm ? t.dg_pBridgeOn : t.dg_pOldApp) : t.dg_pBridgeOff],
              ...(perm ? ([
                ['mic', t.dg_pMic, bad(perm.microphone), st(perm.microphone)],
                ['cam', t.dg_pCam, false, st(perm.camera)],
                ['notif', t.dg_pNotif, false, st(perm.notifications)],
                ['overlay', t.dg_pOverlay, false, perm.overlay ? t.pm_granted : t.pm_denied],
                ['switch', t.dg_pMicSwitch, perm.micMuted, perm.micMuted ? t.dg_pMicMuted : perm.micSwitchExists ? t.dg_pMicSwitchNote : '–'],
                ['capture', t.dg_pCapture, false, perm.captureActive ? t.pm_active : t.pm_inactive],
                ['service', t.dg_pService, false, perm.mediaService || perm.meetingService ? t.pm_active : t.pm_inactive],
                ['lastweb', t.dg_pLastWeb, perm.lastWebRequest.startsWith('refused'), perm.lastWebRequest || '–'],
              ] as [string, string, boolean, string][]) : []),
              ['webmic', t.dg_pWebMic, false, st(webPerm.mic)],
              ['webcam', t.dg_pWebCam, false, st(webPerm.cam)],
              ['backend', t.dg_pBackend, backend === 'unreachable', backend === 'reachable' ? t.pm_reachable : backend === 'unreachable' ? t.pm_unreachable : t.pm_unknown],
              ['reason', t.dg_pReason, !!problem, problem ? (t[`p_${problem}` as keyof Strings] as string) : t.dg_pNone],
            ];
            return rows.map(([id, k, warn, v]) => (
              <View key={id} style={{ gap: 2 }}>
                <Txt size={14} color={th.textDim}>{k}</Txt>
                <Txt testID={`dg-perm-${id}`} size={15} weight="semibold" color={warn ? th.danger : th.text}>{v}</Txt>
              </View>
            ));
          })()}
          <Button testID="dg-perm-refresh" kind="ghost" icon="refresh" label={t.dg_permRefresh} disabled={refreshing} onPress={() => void refreshPermissions()} />
          {perm && perm.microphone !== 'granted' && (perm.microphone === 'blocked'
            ? <Button testID="dg-perm-settings" kind="ghost" icon="settings-outline" label={t.pm_openAndroid} onPress={() => native.openAppSettings('app')} />
            : <Button testID="dg-perm-ask" kind="ghost" icon="mic-outline" label={t.dg_pAskMic} onPress={() => native.requestPermission('microphone')} />)}
          <Button testID="dg-perm-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.d_copy} onPress={() => void copyText(report).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined)} />
        </Section>
        <Section title={t.dg_conn} testID="dg-conn">
          <Txt size={13} color={th.textDim}>{t.dg_cIntro}</Txt>
          {connRows.map((r) => (
            <View key={r.id} style={{ gap: 2 }}>
              <Txt size={14} color={th.textDim}>{t[r.label]}</Txt>
              <Txt testID={`dg-conn-${r.id}`} size={15} weight="semibold" color={r.warn ? th.danger : th.text} selectable>{r.value}</Txt>
            </View>
          ))}
          <View style={{ gap: 2 }}>
            <Txt size={14} color={th.textDim}>{t.dg_cLog}</Txt>
            <Txt testID="dg-conn-log" size={13} color={th.text} selectable>{connInput.log.length ? connInput.log.slice(-12).map(webLogLine).join('\n') : '–'}</Txt>
          </View>
          <Button testID="dg-conn-copy" kind="ghost" icon="copy-outline" label={connCopied ? t.copied : t.dg_cCopy} onPress={() => void copyText(connectionReport({ ...connInput, now: Date.now() }, strings.en)).then(() => { setConnCopied(true); setTimeout(() => setConnCopied(false), 1500); }).catch(() => undefined)} />
          <Button testID="dg-conn-share" kind="ghost" icon="share-outline" label={t.dg_cShare} onPress={() => void shareText(connectionReport({ ...connInput, now: Date.now() }, strings.en)).catch(() => undefined)} />
          <Button testID="dg-conn-refresh" kind="ghost" icon="refresh" label={t.dg_lRefresh} onPress={() => { setMdiag(native.mediaDiagnostics()); setConnTick((n) => n + 1); }} />
        </Section>
        {native.available && (
          <Section title={t.dg_nlive} testID="dg-live">
            {!mdiag ? <Txt testID="dg-live-old" color={th.danger}>{t.dg_lOld}</Txt> : !mdiag.startedAt ? <Txt testID="dg-live-none" color={th.textDim}>{t.dg_lNone}</Txt> : (() => {
              const part = (total: number | null, own: number | null) => (total == null ? '–' : own == null ? ms(total) : `${ms(total)} (${Math.round(own)} + ${Math.max(0, Math.round(total - own))})`);
              const voice = mdiag.voiceEngine === 'azure' ? `${t.dg_lAzure} · ${mdiag.voiceName}` : mdiag.voiceEngine === 'device' ? `${t.dg_lDevice} · ${mdiag.voiceName || mdiag.deviceTts}` : t.nm_voiceNone;
              const routeName = mdiag.route === 'bluetooth' ? t.dg_rBluetooth : mdiag.route === 'wired' ? t.dg_rWired : mdiag.route === 'speaker' ? t.dg_rSpeaker : mdiag.route || '–';
              const rows: [string, string, boolean, string][] = [
                ['stt', t.dg_lStt, false, mdiag.sttProvider || '–'],
                ['translate', t.dg_lTr, false, mdiag.translateProvider || '–'],
                ['voice', t.dg_lVoice, mdiag.voiceEngine !== 'azure', voice],
                ['fallback', t.dg_lFallback, !!mdiag.fallback, mdiag.fallback ? `${mdiag.fallback}${mdiag.lastVoiceError ? ` · ${mdiag.lastVoiceError}` : ''}` : t.dg_lNoFallback],
                ['capture', t.dg_lCapture, false, `${mdiag.frameMs} ms · ${mdiag.captureBufferMs} ms · ${mdiag.pace} (${mdiag.pauseMs} ms)`],
                ['segment', t.dg_lSegment, false, sec(mdiag.segmentMs)],
                ['sttms', t.dg_lSttMs, false, part(mdiag.sttMs, mdiag.sttProviderMs)],
                ['trms', t.dg_lTrMs, false, part(mdiag.translateMs, mdiag.translateProviderMs)],
                ['voicems', t.dg_lVoiceMs, false, ms(mdiag.voiceFirstAudioMs)],
                ['queue', t.dg_lQueue, false, ms(mdiag.queueMs)],
                ['total', t.dg_lTotal, false, mdiag.totalMs == null ? '–' : `${ms(mdiag.totalMs)} (max ${ms(mdiag.totalWorstMs)})`],
                ['samples', t.dg_lSamples, false, String(mdiag.samples)],
                ['volume', t.dg_lVolume, false, `${mdiag.volumePercent} % · ${mdiag.mediaVolume || '–'}`],
                ['boost', t.dg_lBoost, false, `+${mdiag.boostDb} dB (${mdiag.boost})`],
                ['route', t.dg_lRoute, false, `${routeName} · ${mdiag.channel}`],
              ];
              return rows.map(([id, k, warn, v]) => (
                <View key={id} style={{ gap: 2 }}>
                  <Txt size={14} color={th.textDim}>{k}</Txt>
                  <Txt testID={`dg-live-${id}`} size={15} weight="semibold" color={warn ? th.danger : th.text}>{v}</Txt>
                </View>
              ));
            })()}
            <Button testID="dg-live-refresh" kind="ghost" icon="refresh" label={t.dg_lRefresh} onPress={() => setMdiag(native.mediaDiagnostics())} />
          </Section>
        )}
        {engineRows.length > 0 && (
          <Section title={t.dg_engine} testID="dg-engine">
            {engineRows.map((r) => (
              <View key={r.id} style={{ gap: 2 }}>
                <Txt size={14} color={th.textDim}>{t[r.label]}</Txt>
                <Txt testID={`dg-engine-${r.id}`} size={15} weight="semibold" color={r.warn ? th.danger : th.text} selectable>{r.value}</Txt>
              </View>
            ))}
            {!native.available && (
              <View testID="dg-ab" style={{ gap: 4, marginTop: 6 }}>
                <Txt size={14} weight="semibold">{t.dg_ab}</Txt>
                <Txt size={13} color={th.textDim}>{t.dg_abHow}</Txt>
                {abRows().map((r) => (
                  <View key={r.engine} style={{ gap: 2 }}>
                    <Txt size={14} color={th.textDim}>{r.engine === 'gemini' ? t.eg_gemini : t.eg_standard}</Txt>
                    <Txt testID={`dg-ab-${r.engine}`} size={15} weight="semibold">{r.run ? abLine(r.run) : t.dg_abNoRun}</Txt>
                  </View>
                ))}
              </View>
            )}
            <Button testID="dg-engine-refresh" kind="ghost" icon="refresh" label={t.dg_lRefresh} onPress={() => { setMdiag(native.mediaDiagnostics()); setEngineTick((n) => n + 1); }} />
          </Section>
        )}
        <Button testID="dg-run" icon="pulse-outline" label={busy === 'run' ? t.dg_running : t.dg_run} disabled={!!busy || simulated} onPress={() => void run()} />
        {steps.length > 0 && (
          <Glass style={{ padding: 14, gap: 12 }} testID="dg-steps">
            {steps.map((s) => (
              <View key={s.id} testID={`dg-step-${s.id}`} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                <Ionicons name={icon(s.state)} size={22} color={color(s.state)} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt size={16} weight="semibold">{label(s.id)}{s.ms !== undefined ? <Txt size={13} color={th.textDim}>{`  ${s.ms} ms`}</Txt> : null}</Txt>
                  {!!s.detail && <Txt size={14} color={th.textDim} selectable>{s.detail}</Txt>}
                  {s.state === 'problem' && <Txt size={14} color={th.danger}>{hint(s.code)}</Txt>}
                </View>
              </View>
            ))}
          </Glass>
        )}

        {live && (
          <Section title={t.dg_nlive} testID="dg-live">
            {([
              [t.u_recognition.split(' (')[0], live.stats.recognition.median], [t.u_translation.split(' (')[0], live.stats.translation.median],
              [t.u_voice.split(' (')[0], live.stats.voice.median], [t.dg_total, live.stats.total.median],
            ] as [string, number | null][]).map(([k, v]) => (
              <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                <Txt size={15} style={{ flex: 1 }}>{k}</Txt>
                <Txt size={15} weight="semibold">{v === null ? '–' : `${(v / 1000).toFixed(1)} ${t.md_sec}`}</Txt>
              </View>
            ))}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Txt size={15} style={{ flex: 1 }}>{t.dg_queue}</Txt>
              <Txt testID="dg-lag" size={15} weight="semibold">{`${(live.lagMs / 1000).toFixed(1)} ${t.md_sec}`}</Txt>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Txt size={15} style={{ flex: 1 }}>{t.dg_capture}</Txt>
              <Txt size={15} weight="semibold" style={{ flexShrink: 1, textAlign: 'right' }}>{live.capture}</Txt>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
              <Txt size={15} style={{ flex: 1 }}>{t.dg_output}</Txt>
              <Txt size={15} weight="semibold" style={{ flexShrink: 1, textAlign: 'right' }}>{route}</Txt>
            </View>
            {providers && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                <Txt size={15} style={{ flex: 1 }}>{t.dg_providers}</Txt>
                <Txt testID="dg-providers" size={15} weight="semibold" style={{ flexShrink: 1, textAlign: 'right' }}>{`${providers.stt} · ${providers.translate} · ${providers.tts.join('→')}`}</Txt>
              </View>
            )}
            {live.stats.total.n === 0 && <Txt size={13} color={th.textDim}>{t.dg_liveEmpty}</Txt>}
          </Section>
        )}

        <Section title={t.dg_voiceTitle}>
          <Txt size={14} color={th.textDim}>{t.dg_voiceHint}</Txt>
          <Button testID="dg-voice" kind="ghost" icon="volume-high-outline" label={busy === 'voice' ? t.dg_playing : t.dg_voice} disabled={!!busy} onPress={() => void testVoice()} />
          {voice && (voice.error
            ? <Txt testID="dg-voice-result" color={th.danger}>{hint(voice.error === 'no_voice' ? 'no_natural_voice' : 'other')}</Txt>
            : <Txt testID="dg-voice-result" color={th.textDim}>{`${t.dg_voiceDone} ${voice.ms} ms`}</Txt>)}
          {voice && !voice.error && (
            <>
              <Txt size={15} weight="semibold">{t.dg_heard}</Txt>
              <Segmented testID="dg-heard" value={heard ?? ('' as 'yes')} onChange={setHeard} options={[{ value: 'yes', label: t.d_yes }, { value: 'no', label: t.d_no }]} />
            </>
          )}
        </Section>

        <Section title={t.dg_micTitle}>
          <Txt size={14} color={th.textDim}>{t.dg_micHint}</Txt>
          <Button testID="dg-mic" kind="ghost" icon="mic-outline" label={busy === 'mic' ? t.listening : t.dg_mic} disabled={!!busy || simulated} onPress={() => void testMic()} />
          {mic && ('error' in mic
            ? <Txt testID="dg-mic-result" color={th.danger}>{mic.error === 'no_speech' ? t.dg_noSpeech : hint(mic.error)}</Txt>
            : <Txt testID="dg-mic-result" selectable>{`«${mic.text}» · ${mic.language || '?'} · ${mic.ms} ms`}</Txt>)}
        </Section>

        <Section title={t.dg_report}>
          <Txt testID="dg-report" size={12} color={th.textDim} selectable style={{ fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, lineHeight: 18 }}>{report}</Txt>
          <Button testID="dg-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.d_copy} onPress={() => void copyText(report).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => undefined)} />
        </Section>
      </ScrollView>
    </View>
  );
}
