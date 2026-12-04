import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import type { SavedDoc } from '../docs/model';
import type { Snapshot } from '../engine/TranslatorClient';
import { useT } from '../i18n';
import type { AppSettings } from '../store';
import { TOUCH, font, useTheme } from '../theme';
import { Button, IconButton, Label, ScreenHeader, Section, Segmented, ToggleRow, Txt } from '../ui/kit';
import { Subtitles } from '../ui/Subtitles';
import { Waveform } from '../ui/Waveform';
import { when } from './Usage';

export interface MeetingStart { title: string; location: string; participants: string[] }

/**
 * Meeting assistant. Before the meeting: a title and how it should run. During: a clear "being
 * transcribed" indicator, the translated text, notes, pause and end. Everything heard is saved to
 * the device as it happens, so nothing is lost if the app is closed by accident.
 */
export function Meeting({ snap, settings, update, doc, onStart, onStop, onPause, onResume, onLevel, onBack, onNotes, dismissProblem, openUsage }: {
  snap: Snapshot; settings: AppSettings; update: (p: Partial<AppSettings>) => void; doc: SavedDoc | null;
  onStart: (m: MeetingStart) => void; onStop: () => void; onPause: () => void; onResume: () => void; onLevel: (fn: (l: number) => void) => () => void;
  onBack: () => void; onNotes: (notes: string) => void; dismissProblem: () => void; openUsage: () => void;
}) {
  const th = useTheme();
  const { t } = useT();
  const pad = (n: number) => String(n).padStart(2, '0');
  const now = new Date();
  const [title, setTitle] = useState(`${t.mt_default} ${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`);
  const [location, setLocation] = useState('');
  const [people, setPeople] = useState('');
  const [notes, setNotes] = useState(doc?.notes ?? '');
  const [, tick] = useState(0);
  const running = !!doc && snap.phase !== 'off';
  useEffect(() => { if (!running) return; const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, [running]);
  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.bg, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;

  const problem = snap.problem ? (
    <View testID="problem" style={{ backgroundColor: th.dangerSoft, borderRadius: 18, padding: 14, gap: 8 }}>
      <Txt size={16} weight="medium">{t[`p_${snap.problem}` as const]}</Txt>
      {snap.resetAt ? <Txt size={15} weight="semibold" color={th.warn}>{t.availableAgain} {when(snap.resetAt)}</Txt> : null}
      <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {(snap.problem === 'free_exhausted' || snap.problem === 'limit') && <Button kind="ghost" label={t.viewUsage} onPress={() => { dismissProblem(); openUsage(); }} />}
        <Button testID="problem-ok" label={t.ok} onPress={dismissProblem} />
      </View>
    </View>
  ) : null;

  if (!doc) {
    const hint = settings.meetingKind === 'live' ? t.mt_liveHint : settings.meetingKind === 'silent' ? t.mt_silentHint : t.mt_minutesHint;
    return (
      <View style={{ flex: 1, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <ScreenHeader title={t.hubMeeting} onBack={onBack} />
        <ScrollView contentContainerStyle={{ padding: 18, gap: 18, paddingBottom: 40 }}>
          {problem}
          <Section title={t.mt_mode}>
            <Segmented testID="meeting-kind" value={settings.meetingKind} onChange={(meetingKind) => update({ meetingKind })} options={[{ value: 'silent', label: t.mt_silent }, { value: 'minutes', label: t.mt_minutes }, { value: 'live', label: t.mt_live }]} />
            <Txt testID="meeting-kind-hint" size={14} color={th.textDim}>{hint}</Txt>
            <ToggleRow testID="confidential" label={t.s_confidential} hint={t.s_confidentialHint} value={settings.confidential} onChange={(confidential) => update({ confidential })} />
          </Section>
          <Section title={t.d_details}>
            <Label>{t.mt_title}</Label>
            <TextInput testID="meeting-title" value={title} onChangeText={setTitle} style={input} placeholderTextColor={th.textFaint} />
            <Label>{t.mt_location}</Label>
            <TextInput testID="meeting-location" value={location} onChangeText={setLocation} style={input} placeholderTextColor={th.textFaint} />
            <Label>{t.mt_participants}</Label>
            <TextInput testID="meeting-participants" value={people} onChangeText={setPeople} style={input} placeholderTextColor={th.textFaint} />
          </Section>
          <View style={{ flexDirection: 'row', gap: 10, backgroundColor: th.warnSoft, borderRadius: 14, padding: 12 }}>
            <Ionicons name="information-circle" size={22} color={th.warn} />
            <Txt testID="meeting-consent" size={14} color={th.warn} style={{ flex: 1 }}>{t.mt_consent}</Txt>
          </View>
          <Pressable testID="meeting-start" accessibilityRole="button" onPress={() => onStart({ title: title.trim() || t.mt_default, location: location.trim(), participants: people.split(/[,،;]/).map((p) => p.trim()).filter(Boolean) })} style={({ pressed }) => ({ minHeight: 76, borderRadius: 38, backgroundColor: th.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, opacity: pressed ? 0.8 : 1 })}>
            <Ionicons name="mic" size={32} color={th.accentText} />
            <Txt size={22} weight="bold" color={th.accentText}>{t.mt_start}</Txt>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  const secs = Math.max(0, Math.floor((Date.now() - doc.startedAt) / 1000));
  const elapsed = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
  const state = snap.phase === 'paused' ? t.paused : snap.phase === 'reconnecting' ? t.reconnecting : snap.phase === 'connecting' ? t.connecting : t.mt_recording;
  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center', paddingHorizontal: 18, paddingBottom: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10 }}>
        <View testID="recording-indicator" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: th.dangerSoft, borderRadius: 999, paddingHorizontal: 14, minHeight: 40 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: snap.phase === 'paused' ? th.textFaint : th.danger }} />
          <Txt size={15} weight="bold" color={th.danger}>{state}</Txt>
        </View>
        <Txt testID="meeting-elapsed" size={18} weight="semibold" style={{ flex: 1 }}>{elapsed}</Txt>
        {settings.confidential && <Ionicons name="lock-closed" size={20} color={th.accentStrong} />}
      </View>
      <Txt size={18} weight="bold" numberOfLines={1} testID="meeting-doc-title">{doc.title}</Txt>
      {problem}
      <View style={{ flex: 1, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 8 }}>
        <Subtitles testID="subtitles" lines={snap.lines} liveSrc={snap.liveSrc} scale={settings.textSize} showSource={settings.showSource} emptyText={t.subtitlesListening} />
      </View>
      <Txt testID="meeting-saved" size={12} color={th.textFaint} center>{t.mt_saved} · {doc.lines.length} {t.l_lines}</Txt>
      <TextInput testID="meeting-notes" value={notes} onChangeText={(v) => { setNotes(v); onNotes(v); }} placeholder={t.mt_notes} placeholderTextColor={th.textFaint} multiline style={{ ...input, minHeight: 64, paddingVertical: 10 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 40, overflow: 'hidden' }}><Waveform testID="waveform" subscribe={onLevel} active={snap.phase !== 'paused' && snap.phase !== 'off'} height={34} /></View>
        {snap.phase === 'paused'
          ? <IconButton testID="resume" icon="play" label={t.resume} onPress={onResume} active compact />
          : <IconButton testID="pause" icon="pause" label={t.pause} onPress={onPause} compact />}
        <Pressable testID="meeting-stop" accessibilityRole="button" onPress={onStop} style={({ pressed }) => ({ minHeight: 68, paddingHorizontal: 22, borderRadius: 34, backgroundColor: th.danger, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.8 : 1 })}>
          <Ionicons name="stop" size={28} color="#FFFFFF" />
          <Txt size={18} weight="bold" color="#FFFFFF">{t.mt_stop}</Txt>
        </Pressable>
      </View>
    </View>
  );
}
