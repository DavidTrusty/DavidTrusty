import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { newDoc } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import { ApiError } from '../engine/phpProviders';
import { answerFromMinutes, sourceLabel, type Source } from '../intel/answers';
import {
  answerWithSources, askAssistant, clearHistory, conversationFor, getKeepHistory, loadHistory, saveHistory, setKeepHistory, snippetsFromHits,
  type ChatMessage, type Paragraph,
} from '../intel/assistant';
import { dmy, hm, parseDeadline } from '../intel/dates';
import type { IntelProps } from '../intel/props';
import { buildIndex, search, type Filters, type Period } from '../intel/retrieve';
import { copyText, shareText } from '../intel/share';
import { useIntelT, type IntelStrings } from '../intel/strings';
import { TOUCH, font, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Glass, IconButton, ScreenHeader, Segmented, ToggleRow, Txt, type IconName } from '../ui/kit';

/** A small selectable pill (filters, views). Colours from the theme only. */
export function Pill({ label, on, onPress, testID, icon }: { label: string; on: boolean; onPress: () => void; testID?: string; icon?: IconName }) {
  const th = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1,
        backgroundColor: on ? th.accent : th.raised, borderColor: on ? th.accent : th.border, opacity: pressed ? 0.75 : 1 })}>
      {icon && <Ionicons name={icon} size={16} color={on ? th.accentText : th.textDim} />}
      <Txt size={14} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.text} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}

/** Words for a refusal or failure of assistant.php. */
export function assistantError(e: unknown, s: IntelStrings): string {
  if (e instanceof ApiError) {
    if (e.code === 'not_approved') return s.a_confidentialRefused;
    if (e.code === 'free_exhausted') return s.a_freeExhausted + (e.resetAt ? ` (${dmy(e.resetAt * 1000)} ${hm(e.resetAt * 1000)})` : '') + '.';
    if (e.code === 'limit_reached') return s.a_limitReached;
    if (e.code === 'provider_unavailable') return s.a_unavailable;
  }
  return s.a_failed;
}

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const PERIODS: Period[] = ['any', 'today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'custom'];

/** AI assistant: general questions, and questions about the user's own saved meetings. */
export function Assistant({ api, spend, glossary, library, speak, stopSpeaking, listen, openDoc, onBack }: IntelProps) {
  const th = useTheme();
  const { s, lang } = useIntelT();
  const [mode, setMode] = useState<'general' | 'memory'>('memory');
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<null | 'thinking' | 'listening'>(null);
  const [keep, setKeep] = useState(false);
  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [period, setPeriod] = useState<Period>('any');
  const [docId, setDocId] = useState<string | null>(null);
  const [participant, setParticipant] = useState('');
  const [keywords, setKeywords] = useState('');
  const [only, setOnly] = useState<'all' | 'decisions' | 'actions'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (!library) return;
    void library.list().then(setDocs);
    void getKeepHistory(library).then(setKeep);
    void loadHistory(library).then((h) => { if (h.length) setMsgs(h); });
  }, [library]);
  useEffect(() => { void saveHistory(library, msgs); }, [library, msgs]);
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(''), 2500); return () => clearTimeout(t); } }, [note]);

  const meetings = useMemo(() => docs.filter((d) => d.kind === 'meeting'), [docs]);
  const filters = (): Filters => {
    const f: Filters = { period };
    if (period === 'custom') { f.from = parseDeadline(from); const t = parseDeadline(to); f.to = t !== undefined ? t + 86_400_000 : undefined; }
    if (docId) f.docIds = [docId];
    if (participant.trim()) f.participant = participant.trim();
    if (keywords.trim()) f.keywords = keywords.trim();
    if (only !== 'all') f.only = only;
    return f;
  };

  const reply = (m: Omit<ChatMessage, 'id' | 'role' | 'at' | 'mode'>, q: ChatMessage) => {
    const a: ChatMessage = { id: newId(), role: 'assistant', at: Date.now(), mode, ...m };
    // the question of a confidential answer is not stored either
    setMsgs((prev) => [...prev.map((x) => (x.id === q.id ? { ...x, confidential: a.confidential } : x)), a]);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: !th.reduceMotion }), 50);
  };

  const send = async (text?: string) => {
    const question = (text ?? input).trim();
    if (!question || busy) return;
    setInput('');
    const q: ChatMessage = { id: newId(), role: 'user', text: question, at: Date.now(), mode, confidential: false };
    const history = msgs;
    setMsgs((prev) => [...prev, q]);
    setBusy('thinking');
    try {
      if (mode === 'memory') {
        if (!library) { reply({ text: s.a_noLibrary, confidential: false, error: 'no_library' }, q); return; }
        const all = await library.list();
        setDocs(all);
        const f = filters();
        const direct = answerFromMinutes(all, question, { lang, filters: f });
        if (direct) {
          const sources = direct.items.map((i) => i.source);
          reply({ text: direct.text, direct: true, notFound: !direct.found, sources, confidential: sources.some((x) => x.confidential) }, q);
          return;
        }
        const hits = search(buildIndex(all), question, f, { limit: 20 });
        if (!hits.length) { reply({ text: s.a_notFound, notFound: true, direct: true, confidential: false }, q); return; }
        const snip = snippetsFromHits(hits);
        const conv = conversationFor(history, question);
        const confidential = snip.confidential || conv.confidential;
        try {
          const r = await askAssistant(api, { messages: conv.messages, snippets: snip.snippets, mode: 'memory', spend, confidential, glossary, lang });
          const cite: Record<string, Source> = {};
          for (const c of r.citations) if (snip.sources[c]) cite[c] = snip.sources[c]!;
          reply({ text: r.answer, paragraphs: r.paragraphs, cite, provider: r.provider, notFound: r.notFound, confidential }, q);
        } catch (e) {
          // the AI was refused or failed: show the matching passages themselves, labelled as quotes
          const quotes = hits.slice(0, 5).map((h) => ({ docId: h.docId, docTitle: h.docTitle, meetingAt: h.meetingAt, field: h.field, confidential: h.confidential, ...(h.lineIndex !== undefined ? { lineIndex: h.lineIndex, at: h.at } : {}) }));
          reply({ text: `${assistantError(e, s)}\n\n${hits.slice(0, 5).map((h) => '• ' + h.text).join('\n')}`, direct: true, sources: quotes, confidential, error: 'ai' }, q);
        }
      } else {
        const conv = conversationFor(history, question);
        try {
          const r = await askAssistant(api, { messages: conv.messages, snippets: [], mode: 'general', spend, confidential: conv.confidential, glossary, lang });
          reply({ text: r.answer, paragraphs: r.paragraphs, provider: r.provider, confidential: conv.confidential }, q);
        } catch (e) { reply({ text: assistantError(e, s), confidential: conv.confidential, error: 'ai' }, q); }
      }
    } finally { setBusy(null); }
  };

  const voice = async () => {
    if (!listen || busy) return;
    setBusy('listening');
    let text = '';
    try { text = (await listen()).trim(); } catch { /* nothing heard */ } finally { setBusy(null); }
    if (text) void send(text);
  };

  const questionOf = (a: ChatMessage) => { const i = msgs.indexOf(a); for (let k = i - 1; k >= 0; k--) if (msgs[k]!.role === 'user') return msgs[k]!.text; return ''; };
  const fullText = (a: ChatMessage) => answerWithSources(questionOf(a), a, { question: s.a_question, answer: s.a_answer, sources: s.a_sources }, sourceLabel);
  const save = async (a: ChatMessage) => {
    if (!library) return;
    const q = questionOf(a);
    await library.put({ ...newDoc('assistant', `${s.a_savedTitle}: ${q.slice(0, 60)}`, a.confidential), body: fullText(a), endedAt: Date.now() });
    setNote(s.a_saved);
  };
  const toggleKeep = async (on: boolean) => {
    setKeep(on);
    if (library) { await setKeepHistory(library, on); if (on) await saveHistory(library, msgs); }
  };
  const clear = async () => { stopSpeaking(); setMsgs([]); await clearHistory(library); };

  const input$ = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const kindLabel = (k: Paragraph['kind']) => (k === 'document' ? s.k_document : k === 'recommendation' ? s.k_recommendation : s.k_general);
  const kindIcon = (k: Paragraph['kind']): IconName => (k === 'document' ? 'document-text-outline' : k === 'recommendation' ? 'bulb-outline' : 'school-outline');
  const p = th.hero;

  const sourceChip = (src: Source, key: string) => (
    <Pressable key={key} testID="assistant-source" accessibilityRole="link" onPress={() => { tap(); openDoc(src.docId, src.lineIndex); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12, borderRadius: 999, backgroundColor: p.raised, borderColor: p.border, borderWidth: 1, opacity: pressed ? 0.7 : 1 })}>
      <Ionicons name={src.confidential ? 'lock-closed' : 'link-outline'} size={15} color={p.accent} />
      <Txt size={13} weight="medium" color={p.text} numberOfLines={1} style={{ flexShrink: 1 }}>{(key.startsWith('S') ? `[${key}] ` : '') + sourceLabel(src)}</Txt>
    </Pressable>
  );

  const answer = (a: ChatMessage) => {
    const cites = Object.entries(a.cite ?? {});
    return (
      <Glass key={a.id} tone="hero" testID="assistant-answer" style={{ padding: 16, gap: 10, alignSelf: 'stretch' }}>
        {a.direct && !a.error && <Txt size={12} weight="semibold" color={p.accent} testID="answer-direct">{s.k_direct}</Txt>}
        {a.paragraphs?.length ? a.paragraphs.map((para, i) => (
          <View key={i} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID={`answer-kind-${para.kind}`}>
              <Ionicons name={kindIcon(para.kind)} size={14} color={p.accent} />
              <Txt size={12} weight="semibold" color={p.textDim}>{kindLabel(para.kind)}{para.kind !== 'document' || !a.direct ? ` · ${s.a_aiWritten}` : ''}</Txt>
            </View>
            <Txt size={17} color={p.text} selectable>{para.text}</Txt>
          </View>
        )) : <Txt size={17} color={a.error ? th.warn : p.text} selectable>{a.text}</Txt>}
        {(a.sources?.length || cites.length) ? (
          <View style={{ gap: 6 }}>
            <Txt size={12} weight="semibold" color={p.textDim}>{s.a_sources}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {a.sources?.map((src, i) => sourceChip(src, `${a.id}-${i}`))}
              {cites.map(([id, src]) => sourceChip(src, id))}
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, justifyContent: 'flex-start' }}>
          <IconButton tone="hero" compact icon="volume-high-outline" label={s.a_speak} testID="answer-speak" onPress={() => { stopSpeaking(); void speak(a.text, lang); }} />
          <IconButton tone="hero" compact icon="stop-outline" label={s.a_stop} testID="answer-stop" onPress={stopSpeaking} />
          <IconButton tone="hero" compact icon="copy-outline" label={s.a_copy} testID="answer-copy" onPress={() => void copyText(fullText(a)).then((ok) => ok && setNote(s.a_copied))} />
          <IconButton tone="hero" compact icon="bookmark-outline" label={s.a_save} testID="answer-save" disabled={!library} onPress={() => void save(a)} />
          <IconButton tone="hero" compact icon="share-outline" label={s.a_share} testID="answer-share" onPress={() => void shareText(s.a_title, fullText(a)).then((r) => r === 'copied' && setNote(s.a_copied))} />
        </View>
      </Glass>
    );
  };

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={s.a_title} onBack={() => { stopSpeaking(); onBack(); }}
        right={<IconButton compact icon="trash-outline" label={s.a_clear} testID="assistant-clear" disabled={!msgs.length} onPress={() => void clear()} />} />
      <View style={{ paddingHorizontal: 18, gap: 8 }}>
        <Segmented testID="assistant-mode" value={mode} onChange={setMode} options={[{ value: 'memory', label: s.a_modeMemory, icon: 'people-outline' }, { value: 'general', label: s.a_modeGeneral, icon: 'chatbubble-ellipses-outline' }]} />
        {mode === 'memory' && (
          <Pressable testID="assistant-filters-toggle" accessibilityRole="button" onPress={() => setShowFilters((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
            <Ionicons name="options-outline" size={18} color={th.accentStrong} />
            <Txt size={15} weight="semibold" color={th.accentStrong}>{s.a_filters}</Txt>
            <Ionicons name={showFilters ? 'chevron-up' : 'chevron-down'} size={16} color={th.accentStrong} />
          </Pressable>
        )}
        {mode === 'memory' && showFilters && (
          <Glass style={{ padding: 12, gap: 10 }} testID="assistant-filters">
            <Txt size={13} weight="semibold" color={th.textDim}>{s.a_period}</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {PERIODS.map((x) => <Pill key={x} testID={`filter-period-${x}`} label={s[`p_${x}` as keyof IntelStrings]} on={period === x} onPress={() => setPeriod(x)} />)}
            </ScrollView>
            {period === 'custom' && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput testID="filter-from" value={from} onChangeText={setFrom} placeholder={s.a_from} placeholderTextColor={th.textFaint} style={[input$, { flex: 1 }]} />
                <TextInput testID="filter-to" value={to} onChangeText={setTo} placeholder={s.a_to} placeholderTextColor={th.textFaint} style={[input$, { flex: 1 }]} />
              </View>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {(['all', 'decisions', 'actions'] as const).map((x) => <Pill key={x} testID={`filter-only-${x}`} label={s[`o_${x}` as keyof IntelStrings]} on={only === x} onPress={() => setOnly(x)} />)}
            </ScrollView>
            <Txt size={13} weight="semibold" color={th.textDim}>{s.a_meeting}</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pill testID="filter-meeting-all" label={s.a_allMeetings} on={!docId} onPress={() => setDocId(null)} />
              {meetings.slice(0, 30).map((d) => <Pill key={d.id} testID="filter-meeting" icon={d.confidential ? 'lock-closed' : undefined} label={`${d.title} · ${dmy(d.startedAt)}`} on={docId === d.id} onPress={() => setDocId(d.id)} />)}
            </ScrollView>
            <TextInput testID="filter-participant" value={participant} onChangeText={setParticipant} placeholder={s.a_participant} placeholderTextColor={th.textFaint} style={input$} />
            <TextInput testID="filter-keywords" value={keywords} onChangeText={setKeywords} placeholder={s.a_keywords} placeholderTextColor={th.textFaint} style={input$} />
          </Glass>
        )}
      </View>
      <ScrollView ref={scroll} testID="assistant-chat" contentContainerStyle={{ padding: 18, gap: 12, paddingBottom: 24 }}>
        {!msgs.length && (
          <View style={{ gap: 10 }}>
            <Txt color={th.textDim} center testID="assistant-empty">{s.a_empty}</Txt>
            <Txt size={13} weight="semibold" color={th.textDim}>{s.a_suggestions}</Txt>
            {[s.a_q1, s.a_q2, s.a_q3, s.a_q4, s.a_q5].map((q, i) => (
              <Pressable key={i} testID={`assistant-suggestion-${i + 1}`} accessibilityRole="button" onPress={() => { setMode('memory'); void send(q); }}
                style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                <Glass style={{ padding: 14, flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                  <Ionicons name="help-circle-outline" size={20} color={th.accentStrong} />
                  <Txt size={16} style={{ flex: 1 }}>{q}</Txt>
                </Glass>
              </Pressable>
            ))}
          </View>
        )}
        {msgs.map((m) => m.role === 'user' ? (
          <Glass key={m.id} testID="assistant-question" style={{ padding: 14, alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: th.accentSoft }}>
            <Txt size={17} selectable>{m.text}</Txt>
          </Glass>
        ) : answer(m))}
        {busy === 'thinking' && <Txt testID="assistant-busy" color={th.textDim}>{s.a_thinking}</Txt>}
        {mode === 'general' && <Txt size={12} color={th.textFaint} testID="assistant-noweb">{s.a_noWeb} {s.a_notOfficial}</Txt>}
        <ToggleRow testID="assistant-keep-history" label={s.a_keepHistory} hint={s.a_keepHistoryHint} value={keep} onChange={(v) => void toggleKeep(v)} />
      </ScrollView>
      {note ? <View style={{ paddingHorizontal: 18 }}><Banner tone="success" text={note} testID="assistant-note" /></View> : null}
      <View style={{ flexDirection: 'row', gap: 8, padding: 18, paddingTop: 8, alignItems: 'center' }}>
        <TextInput testID="assistant-input" value={input} onChangeText={setInput} placeholder={busy === 'listening' ? s.a_listening : s.a_placeholder} placeholderTextColor={th.textFaint}
          onSubmitEditing={() => void send()} returnKeyType="send" multiline style={[input$, { flex: 1, paddingVertical: 12, maxHeight: 140 }]} />
        {listen && <IconButton compact icon={busy === 'listening' ? 'mic' : 'mic-outline'} active={busy === 'listening'} label={s.a_voice} testID="assistant-voice" disabled={busy === 'thinking'} onPress={() => void voice()} />}
        <IconButton compact icon="send" label={s.a_send} testID="assistant-send" disabled={!input.trim() || !!busy} onPress={() => void send()} />
      </View>
    </View>
  );
}
