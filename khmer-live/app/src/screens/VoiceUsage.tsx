import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import type { Dashboard } from '../engine/dashboard';
import { compact, voiceView, type Num, type NumSource } from '../engine/voiceDashboard';
import { voiceDiag } from '../engine/voiceManager';
import { useT, type Strings } from '../i18n';
import { native } from '../native/bridge';
import { useTheme } from '../theme';
import { Glass, Section, Txt } from '../ui/kit';
import { voiceProviderName } from '../ui/liveState';
import { when } from './Usage';

/** Where a number comes from, in the user's words (rule 12). */
export const sourceLabel = (s: NumSource, t: Strings): string =>
  ({ measured: t.vu_measured, reported: t.u_reported, estimated: t.u_estimated, assumed: t.vu_assumed, owner: t.vu_owner, unknown: t.u_unknown })[s];

/** The voice that speaks now: the running web session, or the Android Live media service. null = nothing running. */
export function activeVoice(t: Strings): string | null {
  if (voiceDiag.running && voiceDiag.active) return `${voiceProviderName(voiceDiag.active.provider, t)}${voiceDiag.active.voice ? ` · ${voiceDiag.active.voice}` : ''}`;
  const md = native.available ? native.mediaDiagnostics() : null;
  if (md?.running && md.voices?.active) return `${voiceProviderName(md.voices.active, t)}${md.voices.activeName ? ` · ${md.voices.activeName}` : ''}`;
  if (md?.running && md.voiceEngine) return `${voiceProviderName(md.voiceEngine, t)}${md.voiceName ? ` · ${md.voiceName}` : ''}`;
  return null;
}

/**
 * 4.2 AI Usage → Smart voice manager: active voice, every Azure resource, the Gemini voice, characters per provider,
 * switches, on-device voice packs and the capacity. Every number carries its source; nothing promises 5–6 hours a day.
 */
export function VoiceUsage({ data }: { data: Dashboard }) {
  const th = useTheme();
  const { t } = useT();
  const v = voiceView(data);
  const tag = (s: NumSource, testID?: string) => (
    <View testID={testID} style={{ paddingHorizontal: 8, borderRadius: 8, backgroundColor: s === 'measured' || s === 'reported' ? th.accentSoft : s === 'assumed' ? th.warnSoft : th.raised }}>
      <Txt size={11} weight="medium" color={s === 'measured' || s === 'reported' ? th.accentStrong : s === 'assumed' ? th.warn : th.textDim}>{sourceLabel(s, t)}</Txt>
    </View>
  );
  const line = (label: string, n: Num | string, testID: string, unit = '') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <Txt size={14} color={th.textDim} style={{ flexShrink: 1 }}>{label}</Txt>
      <Txt testID={testID} size={15} weight="semibold">{typeof n === 'string' ? n : n.value === null ? t.u_unknown : `${unit === 'chars' ? compact(n.value) : n.value}${unit === 'h' ? ` ${t.u_hours}` : unit === 'chars' ? ` ${t.u_chars}` : ''}`}</Txt>
      {typeof n !== 'string' && tag(n.source, `${testID}-src`)}
    </View>
  );
  const active = activeVoice(t);
  const prov = (k: string) => voiceProviderName(k, t);
  return (
    <Section title={t.vu_title} testID="usage-vm">
      <Glass style={{ padding: 14, gap: 6 }}>
        <Txt size={14} color={th.textDim}>{t.vu_active}</Txt>
        <Txt testID="vu-active" size={18} weight="bold" color={active ? th.accentStrong : th.textFaint}>{active ?? t.vu_noSession}</Txt>
      </Glass>

      <Txt size={16} weight="semibold">{t.vu_azure}</Txt>
      {v.allowances !== null && <Txt testID="vu-allowances" size={13} color={th.textDim}>{t.vu_allowances.replace('{n}', String(v.allowances)).replace('{r}', String(v.resources.length))}</Txt>}
      {!v.resources.length && <Txt testID="vu-azure-none" size={14} color={th.textFaint}>{v.allowances === null ? t.vu_oldServer : t.u_none}</Txt>}
      {v.resources.map((r) => {
        const ok = r.state === 'ok';
        return (
          <Glass key={r.id} testID={`vu-res-${r.id}`} style={{ padding: 12, gap: 4, opacity: r.enabled ? 1 : 0.6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Ionicons name={ok ? 'checkmark-circle' : 'time'} size={18} color={ok ? th.accentStrong : th.warn} />
              <Txt size={16} weight="semibold">{r.name}</Txt>
              <Txt size={12} color={th.textFaint}>{r.region} · {r.plan}</Txt>
              <Txt size={12} color={r.paid ? th.warn : th.textFaint}>{r.paid ? t.paid : t.free}</Txt>
            </View>
            <Txt testID={`vu-res-${r.id}-state`} size={13} color={ok ? th.textDim : th.warn}>
              {t[`vu_st_${r.state}` as keyof Strings] as string ?? r.state}{!ok && r.availableAt ? ` · ${t.availableAgain} ${when(r.availableAt)}` : ''}
            </Txt>
            {line(t.vu_used, r.used, `vu-res-${r.id}-used`, 'chars')}
            {r.limit !== null && <Txt size={13} color={th.textDim}>{t.vu_limit}: {compact(r.limit)} {t.u_chars}</Txt>}
            {line(t.u_left, r.remaining, `vu-res-${r.id}-left`, 'chars')}
            <Txt size={12} color={th.textFaint}>{t.vu_group}: {r.quotaGroup} · {t.u_resets} {when(r.resetAt)}</Txt>
            {(r.sharedSuspect || v.sharedGroups.includes(r.quotaGroup)) && (
              <Txt testID={`vu-res-${r.id}-shared`} size={13} weight="medium" color={th.warn}>⚠ {t.vu_shared}</Txt>
            )}
          </Glass>
        );
      })}

      <Txt size={16} weight="semibold">{t.vu_gemini}</Txt>
      {v.gemini ? (
        <Glass testID="vu-gemini" style={{ padding: 12, gap: 4 }}>
          <Txt testID="vu-gemini-state" size={14} weight="medium" color={v.gemini.available ? th.accentStrong : th.warn}>
            {v.gemini.available ? t.vu_available : `${t.cmp_unavailable}: ${t[`vu_g_${v.gemini.reason}` as keyof Strings] as string ?? v.gemini.reason}`}
          </Txt>
          {line(t.vu_todayChars, v.gemini.todayChars, 'vu-gemini-chars', 'chars')}
          {line(t.vu_todayRequests, v.gemini.todayRequests, 'vu-gemini-req')}
          {v.gemini.cap !== null && <Txt size={13} color={th.textDim}>{t.vu_cap}: {compact(v.gemini.cap)} {t.u_chars}</Txt>}
          {v.gemini.models.map((m) => <Txt key={m.name} testID={`vu-gemini-model-${m.name}`} size={13} color={th.textDim}>{m.name}: {t[`st_${m.state}` as keyof Strings] as string ?? m.state}{m.availableAt ? ` · ${t.availableAgain} ${when(m.availableAt)}` : ''}</Txt>)}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Txt size={13} color={th.textDim}>{t.vu_limits}</Txt>{tag(v.gemini.limitsSource, 'vu-gemini-limits')}
          </View>
        </Glass>
      ) : <Txt size={14} color={th.textFaint}>{t.vu_oldServer}</Txt>}

      {v.chars && (
        <Glass testID="vu-chars" style={{ padding: 12, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Txt size={15} weight="semibold">{t.vu_byProvider}</Txt>{tag(v.chars.source)}</View>
          {(['azure', 'gemini', 'local', 'device'] as const).map((k) => (
            <Txt key={k} testID={`vu-chars-${k}`} size={13} color={th.textDim}>{prov(k)}: {t.u_today} {compact(v.chars!.today[k])} · {t.u_month} {compact(v.chars!.month[k])} {t.u_chars}</Txt>
          ))}
        </Glass>
      )}
      {v.switches && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt testID="vu-switches" size={14}>{t.vu_switches}: {t.u_today} {v.switches.today} · {t.u_month} {v.switches.month}</Txt>{tag(v.switches.source)}
        </View>
      )}
      <Txt testID="vu-local" size={14} color={th.textDim}>{t.vu_local}</Txt>

      {v.capacity && (
        <Glass testID="vu-capacity" style={{ padding: 12, gap: 6 }}>
          <Txt size={15} weight="semibold">{t.vu_capacity}</Txt>
          {line(t.vu_perHour, v.capacity.perHour, 'vu-cap-perhour', 'chars')}
          {line(t.vu_listened, v.capacity.listenedHours, 'vu-cap-listened', 'h')}
          {line(t.vu_hoursLeft, v.capacity.azureHoursLeft, 'vu-cap-left', 'h')}
          {line(t.vu_perDayLeft, v.capacity.azureHoursPerDayLeft, 'vu-cap-perday', 'h')}
          {line(t.vu_freeAzure, v.capacity.freeAzure, 'vu-cap-free', 'chars')}
          {line(t.vu_need150, v.capacity.need150, 'vu-cap-150', 'chars')}
          {line(t.vu_need180, v.capacity.need180, 'vu-cap-180', 'chars')}
          {v.capacity.times150 !== null && <Txt testID="vu-cap-times" size={13} color={th.textDim}>{t.vu_times.replace('{a}', String(v.capacity.times150)).replace('{b}', String(v.capacity.times180))}</Txt>}
          <Txt testID="vu-cap-note" size={12} color={th.textFaint}>{t.vu_noPromise}</Txt>
        </Glass>
      )}
    </Section>
  );
}
