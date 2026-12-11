import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import type { SpendMode } from '../core/protocol';
import { ApiError, type Api } from '../engine/phpProviders';
import { useT, type Strings } from '../i18n';
import { copyText } from '../intel/share';
import { askLanguage, LANGUAGE_TASKS, simulatedReply, type LanguageMessage, type LanguageParagraph, type LanguageTask } from '../language/assistant';
import { TOUCH, font, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Glass, IconButton, ScreenHeader, Txt } from '../ui/kit';

interface Turn { id: string; role: 'user' | 'assistant'; text: string; task: LanguageTask; paragraphs?: LanguageParagraph[]; error?: boolean; simulated?: boolean }

export function languageError(e: unknown, t: Strings): string {
  if (e instanceof ApiError) {
    if (e.code === 'free_exhausted') return t.la_freeExhausted + (e.resetAt ? ` (${new Date(e.resetAt * 1000).toLocaleString()})` : '') + '.';
    if (e.code === 'limit_reached') return t.la_limitReached;
  }
  return t.la_failed;
}

/**
 * AI language assistant (3.1): explains foreign words and translated sentences, improves Khmer
 * wording, formal terminology, pronunciation, alternatives, formal vs everyday register. Language
 * only — the server prompt refuses anything else. Conversation kept in memory only.
 */
export function LanguageAssistant({ api, spend, glossary, speak, stopSpeaking, onBack, simulated, lastTranslated }: {
  api: Api; spend: SpendMode; glossary: string; simulated: boolean;
  speak: (text: string, lang: string) => Promise<void>; stopSpeaking: () => void; onBack: () => void;
  /** the last finished translation on screen, offered as a one-tap question */
  lastTranslated?: { src: string; text: string } | null;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const [task, setTask] = useState<LanguageTask>('word');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const scroll = useRef<ScrollViewInstance>(null);
  const label = (k: LanguageTask) => t[`la_t_${k}` as keyof Strings] as string;

  const send = async (text = input) => {
    const q = text.trim();
    if (!q || busy) return;
    stopSpeaking(); setNote(''); setInput('');
    const user: Turn = { id: `${Date.now()}u`, role: 'user', text: q, task };
    const next = [...turns, user];
    setTurns(next); setBusy(true);
    try {
      const history: LanguageMessage[] = next.filter((x) => !x.error).map((x) => ({ role: x.role, content: x.text }));
      const r = simulated ? simulatedReply(q, task) : await askLanguage(api, history, task, { spend, glossary, lang: ui === 'en' ? 'en' : 'km' });
      setTurns((v) => [...v, { id: `${Date.now()}a`, role: 'assistant', task, text: r.paragraphs.map((p) => p.text).join('\n\n'), paragraphs: r.paragraphs, simulated: r.simulated }]);
    } catch (e) {
      setTurns((v) => [...v, { id: `${Date.now()}e`, role: 'assistant', task, text: languageError(e, t), error: true }]);
    } finally {
      setBusy(false);
      setTimeout(() => scroll.current?.scrollToEnd?.({ animated: true }), 50);
    }
  };

  const input$ = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const p = th.hero;

  return (
    <View testID="language-assistant" style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.la_title} onBack={() => { stopSpeaking(); onBack(); }}
        right={<IconButton compact icon="trash-outline" label={t.la_clear} testID="la-clear" disabled={!turns.length} onPress={() => { stopSpeaking(); setTurns([]); }} />} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 18, paddingBottom: 6 }}>
        {LANGUAGE_TASKS.map((k) => (
          <Pressable key={k} testID={`la-task-${k}`} accessibilityRole="button" accessibilityState={{ selected: task === k }} {...({ 'aria-pressed': task === k } as object)} onPress={() => { tap(); setTask(k); }}
            style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', borderWidth: 1,
              backgroundColor: task === k ? th.accent : th.raised, borderColor: task === k ? th.accent : th.border, opacity: pressed ? 0.75 : 1 })}>
            <Txt size={14} weight={task === k ? 'semibold' : 'medium'} color={task === k ? th.accentText : th.text}>{label(k)}</Txt>
          </Pressable>
        ))}
      </ScrollView>
      <ScrollView ref={scroll} testID="la-chat" contentContainerStyle={{ padding: 18, gap: 12, paddingBottom: 24 }}>
        {!turns.length && (
          <View style={{ gap: 10 }}>
            <Txt color={th.textDim} testID="la-intro">{t.la_intro}</Txt>
            {lastTranslated && (
              <Pressable testID="la-use-last" accessibilityRole="button" onPress={() => { setTask('sentence'); void send(`${lastTranslated.src}\n→ ${lastTranslated.text}`); }}>
                <Glass style={{ padding: 14, gap: 4 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <Ionicons name="chatbox-ellipses-outline" size={18} color={th.accentStrong} />
                    <Txt size={14} weight="semibold" color={th.accentStrong}>{t.la_useLast}</Txt>
                  </View>
                  <Txt size={15} numberOfLines={2}>{lastTranslated.src}</Txt>
                  <Txt size={15} color={th.textDim} numberOfLines={2}>{lastTranslated.text}</Txt>
                </Glass>
              </Pressable>
            )}
          </View>
        )}
        {turns.map((m) => m.role === 'user' ? (
          <Glass key={m.id} testID="la-question" style={{ padding: 14, alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: th.accentSoft, gap: 4 }}>
            <Txt size={12} weight="semibold" color={th.textDim}>{label(m.task)}</Txt>
            <Txt size={17} selectable>{m.text}</Txt>
          </Glass>
        ) : (
          <Glass key={m.id} tone="hero" testID="la-answer" style={{ padding: 16, gap: 10, alignSelf: 'stretch' }}>
            {m.simulated && <Txt size={12} weight="semibold" color="#F2C46D" testID="la-simulated">{t.simulated}</Txt>}
            {m.paragraphs?.length ? m.paragraphs.map((para, i) => (
              <View key={i} style={{ gap: 4 }}>
                <Txt size={12} weight="semibold" color={p.textDim}>{para.kind === 'recommendation' ? t.la_suggestion : t.la_explanation}</Txt>
                <Txt size={17} color={p.text} selectable>{para.text}</Txt>
              </View>
            )) : <Txt size={17} color={m.error ? th.warn : p.text} testID={m.error ? 'la-error' : undefined}>{m.text}</Txt>}
            {!m.error && (
              <>
                <Txt size={12} color={p.textDim}>{t.la_aiNote}</Txt>
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  <IconButton tone="hero" compact icon="volume-high-outline" label={t.la_speak} testID="la-speak" onPress={() => { stopSpeaking(); void speak(m.text, ui === 'en' ? 'en' : 'km').catch(() => setNote(t.ra_noVoice)); }} />
                  <IconButton tone="hero" compact icon="copy-outline" label={t.la_copy} testID="la-copy" onPress={() => void copyText(m.text).then((ok) => ok && setNote(t.la_copied))} />
                </View>
              </>
            )}
          </Glass>
        ))}
        {busy && <Txt testID="la-busy" color={th.textDim}>{t.la_thinking}</Txt>}
      </ScrollView>
      {note ? <View style={{ paddingHorizontal: 18 }}><Banner tone="success" text={note} testID="la-note" /></View> : null}
      <View style={{ flexDirection: 'row', gap: 8, padding: 18, paddingTop: 8, alignItems: 'center' }}>
        <TextInput testID="la-input" value={input} onChangeText={setInput} placeholder={t.la_placeholder} placeholderTextColor={th.textFaint}
          onSubmitEditing={() => void send()} returnKeyType="send" multiline style={[input$, { flex: 1, paddingVertical: 12, maxHeight: 140 }]} />
        <IconButton compact icon="send" label={t.la_send} testID="la-send" disabled={!input.trim() || busy} onPress={() => void send()} />
      </View>
    </View>
  );
}
