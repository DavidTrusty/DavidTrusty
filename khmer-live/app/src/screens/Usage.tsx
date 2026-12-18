import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { deviceHasVoice } from '../engine/deviceVoice';
import { exampleDashboard, fetchDashboard, type Dashboard, type ProviderRow, type Source } from '../engine/dashboard';
import type { Api } from '../engine/phpProviders';
import type { Stats } from '../engine/TranslatorClient';
import type { SpendMode } from '../core/protocol';
import { useT } from '../i18n';
import { PREVIEW } from '../store';
import { TOUCH, useTheme } from '../theme';
import { Section, Txt } from '../ui/kit';
import { VoiceUsage } from './VoiceUsage';

/** Local date/time of a unix timestamp, short. */
export function when(at: number | null | undefined): string {
  if (!at) return '—';
  const d = new Date(at * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.toDateString() === new Date().toDateString() ? time : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${time}`;
}

/** The usage dashboard: what is left of each free allowance, and where each number comes from. */
export function Usage({ api, mode, onClose, stats }: { api: Api; mode: SpendMode; onClose: () => void; stats?: Stats }) {
  const th = useTheme();
  const { t } = useT();
  const [data, setData] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);
  const [kmVoice, setKmVoice] = useState<boolean | null>(null);

  const load = useCallback(() => {
    setFailed(false);
    if (PREVIEW) { setData(exampleDashboard(mode)); return; }
    fetchDashboard(api, mode).then(setData).catch(() => setFailed(true));
  }, [api, mode]);
  useEffect(() => { load(); void deviceHasVoice('km').then(setKmVoice); }, [load]);

  const dur = (min: number | null) => (min === null ? t.u_unknown : min >= 90 ? `${(min / 60).toFixed(1)} ${t.u_hours}` : `${min} ${t.u_minutes}`);
  const tag = (s: Source) => (
    <View style={{ paddingHorizontal: 8, borderRadius: 8, backgroundColor: s === 'reported' ? th.accentSoft : th.raised }}>
      <Txt size={11} weight="medium" color={s === 'reported' ? th.accentStrong : th.textDim}>{s === 'reported' ? t.u_reported : s === 'estimated' ? t.u_estimated : t.u_unknown}</Txt>
    </View>
  );
  const bar = (used: number, limit: number | null) => {
    const frac = limit ? Math.min(1, used / limit) : 0;
    return (
      <View style={{ height: 8, borderRadius: 4, backgroundColor: th.raised, overflow: 'hidden' }}>
        <View style={{ height: 8, width: `${Math.round(frac * 100)}%`, backgroundColor: frac > 0.9 ? th.danger : frac > 0.7 ? th.warn : th.accent }} />
      </View>
    );
  };
  const big = (label: string, value: string, testID: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
      <Txt size={15} color={th.textDim}>{label}</Txt>
      <Txt testID={testID} size={26} weight="bold" color={th.accentStrong}>{value}</Txt>
    </View>
  );
  const current = data?.current ? [data.current.recognition, data.current.translation].filter((x): x is string => !!x) : [];
  const provider = (r: ProviderRow) => {
    const ok = r.state === 'ok' || r.state === 'busy';
    return (
      <View key={r.name} testID={`prov-${r.name}`} style={{ gap: 4, opacity: r.state === 'not_in_free_mode' ? 0.5 : 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Ionicons name={ok ? 'checkmark-circle' : r.state === 'bad_key' ? 'alert-circle' : 'time'} size={18} color={ok ? th.accentStrong : r.state === 'bad_key' ? th.danger : th.warn} />
          <Txt size={16} weight="semibold" style={{ flexShrink: 1 }} numberOfLines={1}>{r.name}</Txt>
          {current.includes(r.name) && <Txt testID={`inuse-${r.name}`} size={12} weight="semibold" color={th.accentStrong}>● {t.inUse}</Txt>}
          <Txt size={12} color={r.tier === 'paid' ? th.warn : th.textFaint}>{r.tier === 'paid' ? t.paid : t.free}</Txt>
          {tag(r.source)}
        </View>
        {bar(r.requests.used, r.requests.limit)}
        <Txt size={13} color={th.textDim}>
          {t.u_usage} {r.requests.used}{r.requests.limit ? ` / ${r.requests.limit}` : ''} {t.u_requests}
          {r.remainingMinutes !== null ? ` · ${t.u_left} ≈ ${dur(r.remainingMinutes)}` : ''}
        </Txt>
        <Txt size={12} color={ok ? th.textFaint : th.warn}>
          {t[`st_${r.state}` as const]}{!ok && r.availableAt ? ` · ${t.availableAgain} ${when(r.availableAt)}` : ` · ${t.u_resets} ${when(r.resetAt)}`}
        </Txt>
      </View>
    );
  };

  const ms = (v: number | null) => (v === null ? '—' : `${(v / 1000).toFixed(1)}s`);
  const modeName = (m: SpendMode) => (m === 'free' ? t.s_spendFree : m === 'automatic' ? t.s_spendAuto : t.s_spendPremium);
  return (
    <View style={{ flex: 1, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 8 }}>
        <Pressable testID="usage-close" accessibilityRole="button" accessibilityLabel={t.back} onPress={onClose} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={th.text} />
        </Pressable>
        <Txt size={24} weight="bold" style={{ flex: 1 }} numberOfLines={1}>{t.u_title}</Txt>
        <Pressable testID="usage-refresh" accessibilityRole="button" accessibilityLabel={t.u_refresh} onPress={load} style={{ width: TOUCH, height: TOUCH, borderRadius: TOUCH / 2, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="refresh" size={24} color={th.text} />
        </Pressable>
      </View>
      <ScrollView testID="usage" contentContainerStyle={{ padding: 18, gap: 22, paddingBottom: 48 }}>
        {failed && <Txt testID="usage-failed" color={th.danger} center>{t.u_failed}</Txt>}
        {data?.example && (
          <View testID="usage-example" style={{ backgroundColor: th.warnSoft, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 12 }}>
            <Txt size={13} weight="semibold" color={th.warn} center>{t.u_example}</Txt>
          </View>
        )}
        {data && (
          <>
            <Section title={t.u_mode}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name={data.mode === 'free' ? 'shield-checkmark' : 'card'} size={26} color={data.mode === 'free' ? th.accentStrong : th.warn} />
                <View style={{ flex: 1 }}>
                  <Txt testID="usage-mode" size={20} weight="bold">{modeName(data.mode)}</Txt>
                  <Txt size={13} color={th.textDim}>{data.mode === 'free' ? t.s_spendFreeHint : data.mode === 'automatic' ? t.s_spendAutoHint : t.s_spendPremiumHint}</Txt>
                </View>
              </View>
            </Section>

            <Section title={t.u_recognition}>
              {big(t.u_left, dur(data.recognition.remainingMinutesToday), 'usage-stt-left')}
              {data.recognition.providers.map(provider)}
              {data.recognition.azure && (
                <View testID="usage-azure-stt" style={{ gap: 4, opacity: data.recognition.azure.inMode ? 1 : 0.5 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Txt size={16} weight="semibold">Azure ({data.recognition.azure.plan})</Txt>
                    <Txt size={12} color={data.recognition.azure.tier === 'paid' ? th.warn : th.textFaint}>{data.recognition.azure.tier === 'paid' ? t.paid : t.free}</Txt>
                    {tag(data.recognition.azure.source)}
                  </View>
                  {bar(data.recognition.azure.usedSeconds, data.recognition.azure.limitSeconds)}
                  <Txt size={13} color={th.textDim}>
                    {t.u_month}: {Math.round(data.recognition.azure.usedSeconds / 60)}{data.recognition.azure.limitSeconds ? ` / ${Math.round(data.recognition.azure.limitSeconds / 60)}` : ''} {t.u_minutes}
                    {data.recognition.azure.remainingMinutes !== null ? ` · ${t.u_left} ${dur(data.recognition.azure.remainingMinutes)}` : ` · ${t.u_unlimited}`}
                    {!data.recognition.azure.inMode ? ` · ${t.st_not_in_free_mode}` : ''}
                  </Txt>
                </View>
              )}
              {!data.recognition.providers.length && !data.recognition.azure && <Txt color={th.textFaint}>{t.u_none}</Txt>}
              <Txt size={12} color={th.textFaint}>{t.u_resets}: {when(data.resets.dailyAt)}</Txt>
            </Section>

            <Section title={t.u_voice}>
              {data.voice.azure ? (
                <View testID="usage-azure-voice" style={{ gap: 6, opacity: data.voice.azure.inMode ? 1 : 0.5 }}>
                  {big(t.u_left, data.voice.azure.remainingMinutes !== null ? `≈ ${dur(data.voice.azure.remainingMinutes)}` : t.u_unlimited, 'usage-voice-left')}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Txt size={16} weight="semibold">Azure ({data.voice.azure.plan})</Txt>
                    <Txt size={12} color={data.voice.azure.tier === 'paid' ? th.warn : th.textFaint}>{data.voice.azure.tier === 'paid' ? t.paid : t.free}</Txt>
                    {tag(data.voice.azure.source)}
                  </View>
                  {bar(data.voice.azure.usedChars, data.voice.azure.limitChars)}
                  <Txt size={13} color={th.textDim}>
                    {t.u_usage} {data.voice.azure.usedChars.toLocaleString()}{data.voice.azure.limitChars ? ` / ${data.voice.azure.limitChars.toLocaleString()}` : ''} {t.u_chars}
                    {!data.voice.azure.inMode ? ` · ${t.st_not_in_free_mode}` : ''}
                  </Txt>
                  <Txt size={12} color={th.textFaint}>{t.u_resets}: {when(data.voice.azure.resetAt)}</Txt>
                </View>
              ) : <Txt color={th.textFaint}>Azure: {t.u_none}</Txt>}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name={kmVoice ? 'checkmark-circle' : 'close-circle'} size={18} color={kmVoice ? th.accentStrong : th.textFaint} />
                <Txt testID="usage-device-voice" size={14} color={th.textDim} style={{ flex: 1 }}>{t.u_deviceVoice}: {kmVoice ? t.u_deviceVoiceYes : t.u_deviceVoiceNo}</Txt>
              </View>
            </Section>

            <VoiceUsage data={data} />

            <Section title={t.u_translation}>
              {big(t.u_left, data.translation.remainingMinutesToday !== null ? `≈ ${dur(data.translation.remainingMinutesToday)}` : t.u_unknown, 'usage-llm-left')}
              {data.translation.providers.map(provider)}
              {!data.translation.providers.length && <Txt color={th.textFaint}>{t.u_none}</Txt>}
            </Section>

            <Section title={t.u_usage}>
              <Txt testID="usage-today" size={15}>{t.u_today}: {t.u_listened} {dur(Math.round(data.usage.today.listenMinutes))} · {data.usage.today.recognitionRequests + data.usage.today.translationRequests} {t.u_requests} · {t.u_paid} ${data.usage.today.paidUsd.toFixed(2)} ({t.u_budget} ${data.usage.budget.dailyUsd.toFixed(2)})</Txt>
              <Txt testID="usage-month" size={15}>{t.u_month}: {t.u_listened} {dur(Math.round(data.usage.month.listenMinutes))} · {t.u_paid} ${data.usage.month.paidUsd.toFixed(2)} ({t.u_budget} ${data.usage.budget.monthlyUsd.toFixed(2)})</Txt>
              <Txt size={12} color={th.textFaint}>{t.u_resets}: {t.u_today} {when(data.resets.dailyAt)} · {t.u_month} {when(data.resets.monthlyAt)}</Txt>
            </Section>
            <Section title={t.perf}>
              {stats && stats.total.n > 0 ? (
                <>
                  {big(t.perfTotal, `${((stats.total.median ?? 0) / 1000).toFixed(1)} s`, 'perf-total')}
                  <Txt testID="perf-detail" size={13} color={th.textDim}>
                    {t.median} / 95%: {t.u_recognition.split(' (')[0]} {ms(stats.recognition.median)} / {ms(stats.recognition.p95)} · {t.u_translation.split(' (')[0]} {ms(stats.translation.median)} / {ms(stats.translation.p95)} · {t.u_voice.split(' (')[0]} {ms(stats.voice.median)} / {ms(stats.voice.p95)} · {t.perfTotal} {ms(stats.total.median)} / {ms(stats.total.p95)} (n={stats.total.n})
                  </Txt>
                </>
              ) : <Txt testID="perf-none" size={14} color={th.textFaint}>{t.perfNone}</Txt>}
            </Section>
            <Txt size={12} color={th.textFaint} center>{t.u_legend}</Txt>
          </>
        )}
      </ScrollView>
    </View>
  );
}
