import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { Library } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import { addAiSummary, briefingConfidential, briefingRange, briefingSections, briefingText, buildBriefing } from '../intel/briefing';
import { dmy } from '../intel/dates';
import type { IntelProps } from '../intel/props';
import { shareText } from '../intel/share';
import { useIntelT } from '../intel/strings';
import type { Briefing as BriefingT, BriefingItem } from '../intel/types';
import { useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, ScreenHeader, Section, Segmented, Txt } from '../ui/kit';
import { Pill, assistantError } from './Assistant';

type Kind = BriefingT['kind'];

/**
 * Briefings put together on this phone from saved minutes when the screen opens. There is no
 * scheduled sending (no cron or push on shared hosting without the owner's setup).
 */
export function Briefing({ api, spend, glossary, library, speak, stopSpeaking, openDoc, onExport, onBack }: IntelProps) {
  const th = useTheme();
  const { s, lang } = useIntelT();
  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [kind, setKind] = useState<Kind>('daily');
  const [picked, setPicked] = useState<string[]>([]);
  const [ai, setAi] = useState<{ key: string; text: string; provider: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [reading, setReading] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [note, setNote] = useState('');
  const pos = useRef(0);
  const run = useRef(0);

  useEffect(() => { void library?.list().then(setDocs); }, [library]);
  const stopRef = useRef(stopSpeaking);
  stopRef.current = stopSpeaking;
  useEffect(() => () => { run.current++; stopRef.current(); }, []);

  const key = `${kind}:${picked.join(',')}`;
  const briefing = useMemo<BriefingT>(() => {
    const now = Date.now();
    const base = kind === 'selection'
      ? buildBriefing(docs.filter((d) => picked.includes(d.id)), 'selection', -Infinity, Infinity, { now, lang })
      : buildBriefing(docs, kind, ...briefingRange(kind, now), { now, lang });
    return ai && ai.key === key ? { ...base, aiSummary: ai.text, aiProvider: ai.provider } : base;
  }, [docs, kind, picked, lang, ai, key]);
  const sections = useMemo(() => briefingSections(briefing, lang), [briefing, lang]);

  const stop = () => { run.current++; pos.current = 0; stopSpeaking(); setReading('idle'); };
  const pause = () => { run.current++; stopSpeaking(); setReading('paused'); };
  const play = async () => {
    const id = ++run.current;
    setReading('playing');
    const parts = [briefing.title, ...sections.filter((x) => x.lines.length).flatMap((x) => [x.heading, ...x.lines])];
    while (pos.current < parts.length) {
      try { await speak(parts[pos.current]!, lang); } catch { /* voice failed: the text stays on screen */ }
      if (run.current !== id) return; // paused or stopped
      pos.current++;
    }
    pos.current = 0;
    setReading('idle');
  };
  useEffect(() => { run.current++; pos.current = 0; stopRef.current(); setReading('idle'); }, [key]);

  const makeAi = async () => {
    setBusy(true); setErr('');
    try {
      const b = await addAiSummary(api, briefing, { spend, glossary, lang, confidential: briefingConfidential(briefing, docs) });
      if (b.aiSummary) setAi({ key, text: b.aiSummary, provider: b.aiProvider ?? '' });
    } catch (e) { setErr(assistantError(e, s)); } finally { setBusy(false); }
  };

  const items = (list: BriefingItem[], upcoming = false) => list.map((i, n) => (
    <View key={n} style={{ gap: 4 }} testID="briefing-item">
      <Txt size={16} selectable>{upcoming && i.deadlineAt !== undefined ? `${dmy(i.deadlineAt)} — ` : ''}{i.text}</Txt>
      {(i.owner || i.deadline) ? <Txt size={13} color={th.textDim}>{s.s_owner}: {i.owner ?? s.s_notStated} · {s.s_deadline}: {i.deadline ?? s.s_notStated}</Txt> : null}
      <Pressable testID="briefing-source" accessibilityRole="link" onPress={() => { tap(); openDoc(i.docId); }} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 36 }}>
        <Ionicons name="link-outline" size={14} color={th.accentStrong} />
        <Txt size={13} weight="medium" color={th.accentStrong} numberOfLines={1}>{s.b_from}: {i.docTitle} · {dmy(i.meetingAt)}</Txt>
      </Pressable>
    </View>
  ));
  const block = (title: string, list: BriefingItem[], id: string, upcoming = false) => (
    <Section key={id} title={title} testID={`briefing-${id}`}>
      {list.length ? items(list, upcoming) : <Txt color={th.textFaint}>{s.b_none}</Txt>}
    </Section>
  );

  const meetings = docs.filter((d) => d.kind === 'meeting' || d.minutes);

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={s.b_title} subtitle={briefing.title} onBack={() => { stop(); onBack(); }} />
      <ScrollView testID="briefing" contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 40 }}>
        <Segmented testID="briefing-kind" value={kind} onChange={setKind} options={[{ value: 'daily', label: s.b_daily }, { value: 'weekly', label: s.b_weekly }, { value: 'monthly', label: s.b_monthly }, { value: 'selection', label: s.b_selection }]} />
        {kind === 'selection' && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} testID="briefing-pick">
            {meetings.map((d) => <Pill key={d.id} testID="briefing-pick-item" label={`${d.title} · ${dmy(d.startedAt)}`} on={picked.includes(d.id)} onPress={() => setPicked((p) => (p.includes(d.id) ? p.filter((x) => x !== d.id) : [...p, d.id]))} />)}
          </View>
        )}
        <Txt size={12} color={th.textFaint}>{s.b_noSchedule}</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {reading === 'playing'
            ? <Button testID="briefing-pause" kind="ghost" icon="pause" label={s.b_pause} onPress={pause} />
            : <Button testID="briefing-read" icon="volume-high-outline" label={reading === 'paused' ? s.b_resume : s.b_readAloud} onPress={() => void play()} />}
          {reading !== 'idle' && <Button testID="briefing-stop" kind="ghost" icon="stop" label={s.b_stop} onPress={stop} />}
          <Button testID="briefing-share" kind="ghost" icon="share-outline" label={s.a_share} onPress={() => void shareText(briefing.title, briefingText(briefing, lang)).then((r) => r === 'copied' && setNote(s.a_copied))} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button testID="briefing-export-docx" kind="ghost" icon="document-outline" label={s.b_exportDocx} onPress={() => onExport(briefing, 'docx')} />
          <Button testID="briefing-export-pdf" kind="ghost" icon="print-outline" label={s.b_exportPdf} onPress={() => onExport(briefing, 'pdf')} />
          <Button testID="briefing-export-txt" kind="ghost" icon="reader-outline" label={s.b_exportTxt} onPress={() => onExport(briefing, 'txt')} />
        </View>
        {note ? <Banner tone="success" text={note} /> : null}
        {!briefing.meetings.length && <Banner tone="info" text={s.b_noMeetings} testID="briefing-empty" />}

        <Glass tone="hero" style={{ padding: 16, gap: 10 }} testID="briefing-ai">
          <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.b_aiSummary} · {s.a_aiWritten}</Txt>
          {briefing.aiSummary
            ? <><Txt size={17} color={th.hero.text} selectable testID="briefing-ai-text">{briefing.aiSummary}</Txt><Txt size={12} color={th.hero.textDim}>{s.b_aiNote}</Txt></>
            : <Button tone="hero" kind="ghost" testID="briefing-ai-make" icon="sparkles-outline" label={busy ? s.a_thinking : s.b_aiMake} disabled={busy || (!briefing.decisions.length && !briefing.actions.length && !briefing.unresolved.length && !briefing.agreements.length && !briefing.followUps.length)} onPress={() => void makeAi()} />}
          {err ? <Txt size={14} color={th.warn} testID="briefing-ai-error">{err}</Txt> : null}
        </Glass>

        <Section title={s.b_meetings} testID="briefing-meetings">
          {briefing.meetings.length ? briefing.meetings.map((m) => (
            <Pressable key={m.id} testID="briefing-meeting" accessibilityRole="link" onPress={() => openDoc(m.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
              <Ionicons name={m.confidential ? 'lock-closed' : 'people-outline'} size={18} color={th.accentStrong} />
              <Txt size={16} style={{ flex: 1 }} numberOfLines={2}>{m.title} · {dmy(m.startedAt)}{m.location ? ` · ${m.location}` : ''}</Txt>
            </Pressable>
          )) : <Txt color={th.textFaint}>{s.b_none}</Txt>}
        </Section>
        {block(s.s_decisions, briefing.decisions, 'decisions')}
        {block(s.s_agreements, briefing.agreements, 'agreements')}
        {block(s.s_actions, briefing.actions, 'actions')}
        {block(s.b_upcoming, briefing.upcoming, 'upcoming', true)}
        {block(s.s_unresolved, briefing.unresolved, 'unresolved')}
        {block(s.b_followUps, briefing.followUps, 'followUps')}
      </ScrollView>
    </View>
  );
}

/**
 * A small "today" card for the home screen: number of today's meetings and of upcoming deadlines
 * (next 14 days, from saved minutes). Tapping it opens the briefing.
 */
export function BriefingCard({ library, onOpen, version = 0 }: { library: Library | null; onOpen: () => void; version?: number }) {
  const th = useTheme();
  const { s, lang } = useIntelT();
  const [counts, setCounts] = useState<{ meetings: number; deadlines: number } | null>(null);
  useEffect(() => {
    if (!library) return;
    void library.list().then((docs) => {
      const b = buildBriefing(docs, 'daily', ...briefingRange('daily'), { lang });
      setCounts({ meetings: b.meetings.length, deadlines: b.upcoming.length });
    });
  }, [library, version, lang]);
  if (!library || !counts) return null;
  return (
    <Pressable testID="briefing-card" accessibilityRole="button" onPress={() => { tap(); onOpen(); }} style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}>
      <Glass style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: th.accentSoft }}>
          <Ionicons name="today-outline" size={24} color={th.accentStrong} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={16} weight="semibold">{s.b_card}</Txt>
          <Txt size={14} color={th.textDim} testID="briefing-card-counts">{s.b_cardMeetings}: {counts.meetings} · {s.b_cardDeadlines}: {counts.deadlines}</Txt>
        </View>
        <Ionicons name="chevron-forward" size={20} color={th.textFaint} />
      </Glass>
    </Pressable>
  );
}
