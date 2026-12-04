import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, View } from 'react-native';
import { newDoc } from '../docs/library';
import { langLabel, PARTNER_LANGS, useT } from '../i18n';
import { RADIUS, TOUCH, font, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Button, Glass, IconButton, Label, ScreenHeader, Segmented, ToggleRow, Txt } from '../ui/kit';
import { pasteFromClipboard } from '../tools/clipboard';
import { scopedApi, TEXT_MAX, textTranslate, type TextResult } from '../tools/client';
import { useToolsT } from '../tools/strings';
import { ErrorNote, ResultActions, type ToolProps } from '../tools/ui';

const LANGS = ['km', ...PARTNER_LANGS, 'de', 'es'];
interface Recent extends TextResult { at: number; src: string; tgtLang: string }

/** A horizontal row of language pills. */
function LangRow({ value, onChange, withAuto, autoLabel, testID }: { value: string; onChange: (v: string) => void; withAuto?: boolean; autoLabel: string; testID: string }) {
  const th = useTheme();
  const { ui } = useT();
  const items = withAuto ? ['auto', ...LANGS] : LANGS;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
      {items.map((c) => {
        const on = c === value;
        return (
          <Pressable key={c} testID={`${testID}-${c}`} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { tap(); onChange(c); }}
            style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: RADIUS.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? th.accent : th.border, backgroundColor: on ? th.accent : th.raised }}>
            <Txt size={15} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.text}>{c === 'auto' ? autoLabel : langLabel(c, ui)}</Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Written-text translation (api/text.php). The clipboard is read only when the user presses
 * "Paste". Recent translations live in memory only; "Save" writes one to the encrypted library.
 */
export function TextTranslate(props: ToolProps) {
  const { api, spend, glossary, library, speak, stopSpeaking, onBack, initialText } = props;
  const s = useToolsT();
  const { ui } = useT();
  const th = useTheme();
  const [text, setText] = useState(initialText ?? '');
  const [src, setSrc] = useState('auto');
  const [tgt, setTgt] = useState('km');
  const [register, setRegister] = useState<'formal' | 'everyday'>(props.register ?? 'everyday');
  const [explain, setExplain] = useState(false);
  const [confidential, setConfidential] = useState(!!props.confidential);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<Recent | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const tapi = useMemo(() => scopedApi(api, { spend, confidential }), [api, spend, confidential]);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { if (initialText) setText(initialText.slice(0, TEXT_MAX)); }, [initialText]);

  const paste = async () => {
    setNote('');
    const r = await pasteFromClipboard();
    if (r.ok) setText((r.text).slice(0, TEXT_MAX));
    else setNote(r.reason === 'empty' ? s.pasteEmpty : s.pasteDenied);
  };

  const swap = () => {
    const from = src === 'auto' ? (result?.srcLang && result.srcLang !== 'und' ? result.srcLang : tgt === 'km' ? 'en' : 'km') : src;
    setSrc(tgt);
    setTgt(from === tgt ? (tgt === 'km' ? 'en' : 'km') : from);
    if (result) setText(result.translation.slice(0, TEXT_MAX));
    setResult(null);
  };

  const translate = async () => {
    const body = text.trim();
    if (!body || busy) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true); setError(null); setNote('');
    try {
      const r = await textTranslate(tapi, { text: body, srcLang: src, tgtLang: tgt, register, explain, glossary, spend, confidential }, ac.signal);
      const item: Recent = { ...r, at: Date.now(), src: body, tgtLang: tgt };
      setResult(item);
      setRecent((list) => [item, ...list].slice(0, 20));
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
    } finally { if (!ac.signal.aborted) setBusy(false); }
  };

  const save = async (r: Recent) => {
    if (!library) return;
    const doc = newDoc('text', r.translation.split('\n')[0]!.slice(0, 60) || s.titleText, confidential, r.at);
    doc.endedAt = r.at;
    doc.srcLang = r.srcLang;
    doc.body = r.translation + (r.explanation ? `\n\n${s.explanation}:\n${r.explanation}` : '');
    doc.lines = [{ at: r.at, speaker: '', src: r.src, srcLang: r.srcLang, text: r.translation, tgtLang: r.tgtLang }];
    await library.put(doc);
  };

  const input = { minHeight: 160, borderRadius: 16, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, padding: 14, fontFamily: font.regular, fontSize: 18, lineHeight: 30, textAlignVertical: 'top' } as const;

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={s.titleText} onBack={onBack} testID="tool-back" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        <Glass style={{ padding: 16, gap: 12 }}>
          <Label>{s.from}</Label>
          <LangRow testID="text-src" value={src} onChange={setSrc} withAuto autoLabel={s.autoDetect} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}><Label>{s.to}</Label></View>
            <IconButton testID="text-swap" compact icon="swap-vertical" label={s.swap} onPress={swap} />
          </View>
          <LangRow testID="text-tgt" value={tgt} onChange={setTgt} autoLabel={s.autoDetect} />
        </Glass>

        <View style={{ gap: 8 }}>
          <TextInput testID="text-input" value={text} onChangeText={(v) => setText(v.slice(0, TEXT_MAX))} multiline placeholder={s.placeholder} placeholderTextColor={th.textFaint} style={input} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Button testID="text-paste" kind="ghost" icon="clipboard-outline" label={s.paste} onPress={() => void paste()} />
            <Button testID="text-clear" kind="ghost" icon="close" label={s.clear} disabled={!text} onPress={() => { setText(''); setResult(null); }} />
            <View style={{ flex: 1 }} />
            <Txt testID="text-count" size={13} color={th.textFaint}>{s.chars(text.length, TEXT_MAX)}</Txt>
          </View>
          {note ? <Txt testID="text-note" size={14} color={th.warn}>{note}</Txt> : null}
        </View>

        <Glass style={{ padding: 16, gap: 10 }}>
          <Segmented testID="text-register" value={register} onChange={setRegister} options={[{ value: 'everyday', label: s.everyday }, { value: 'formal', label: s.formal }]} />
          <ToggleRow testID="text-explain" label={s.explain} value={explain} onChange={setExplain} />
          <ToggleRow testID="tool-confidential" label={s.confidential} hint={s.confidentialHint} value={confidential} onChange={setConfidential} />
        </Glass>

        <Button testID="tool-translate" icon="language" label={busy ? s.translating : s.translate} disabled={!text.trim() || busy} onPress={() => void translate()} />
        <ErrorNote s={s} error={error} testID="tool-error" />
        {busy && <ActivityIndicator color={th.accentStrong} />}

        {result && (
          <Glass tone="hero" style={{ padding: 18, gap: 12 }} testID="text-result">
            <Txt size={13} weight="semibold" color={th.hero.textDim}>
              {(result.tgtLang === 'km' ? s.translation : s.translationTo(langLabel(result.tgtLang, ui))) + (result.srcLang && result.srcLang !== 'und' ? ` · ${s.detected(langLabel(result.srcLang, ui))}` : '')}
            </Txt>
            <Txt testID="text-translation" size={20} color={th.hero.text} selectable>{result.translation}</Txt>
            {result.explanation ? (
              <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: th.hero.border, paddingTop: 10 }}>
                <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.explanation}</Txt>
                <Txt testID="text-explanation" size={16} color={th.hero.text} selectable>{result.explanation}</Txt>
              </View>
            ) : null}
            <ResultActions s={s} testID="text" text={result.translation} speakText={result.translation} speakLang={result.tgtLang} speak={speak} stopSpeaking={stopSpeaking} onSave={library ? () => save(result) : undefined} />
            {!library && <Txt size={13} color={th.hero.textDim}>{s.noLibrary}</Txt>}
            <Txt size={12} color={th.hero.textDim}>{s.machineNote}</Txt>
          </Glass>
        )}

        {recent.length > 1 && (
          <View style={{ gap: 8 }} testID="text-recent">
            <Txt size={13} weight="semibold" color={th.textDim}>{s.recent}</Txt>
            <Txt size={13} color={th.textFaint}>{s.recentHint}</Txt>
            {recent.slice(1).map((r) => (
              <Pressable key={r.at} onPress={() => { tap(); setResult(r); setText(r.src); }} accessibilityRole="button" testID={`text-recent-${r.at}`}>
                <Glass style={{ padding: 12, gap: 2, minHeight: TOUCH }}>
                  <Txt size={15} numberOfLines={2}>{r.translation}</Txt>
                  <Txt size={13} color={th.textDim} numberOfLines={1}>{r.src}</Txt>
                </Glass>
              </Pressable>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
