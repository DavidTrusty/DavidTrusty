import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import type { Register } from '../core/protocol';
import { newDoc } from '../docs/library';
import { langLabel, useT } from '../i18n';
import { RADIUS, TOUCH, font, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Button, Glass, IconButton, Label, ScreenHeader, Segmented, ToggleRow, Txt } from '../ui/kit';
import { pasteFromClipboard } from '../tools/clipboard';
import { scopedApi, TEXT_MAX, textTranslate, type TextResult } from '../tools/client';
import { useToolsT } from '../tools/strings';
import { AnswerCache, DEFAULT_PREFS, loadTextPrefs, noteLang, quickLangs, ROMAN_LANGS, saveTextPrefs, searchLangs, wantsAlternatives, type TextPrefs } from '../tools/langPrefs';
import { ErrorNote, ResultActions, type ToolProps } from '../tools/ui';

interface Recent extends TextResult { at: number; src: string; tgtLang: string }

/** 3.7: pause after typing before translating by itself (protects the free allowance). */
export const TYPING_DEBOUNCE_MS = 1200;

/** A row of language pills (recent and frequent first) and a "More languages" pill that opens a searchable list. */
function LangRow({ value, onChange, withAuto, autoLabel, testID, prefs }: { value: string; onChange: (v: string) => void; withAuto?: boolean; autoLabel: string; testID: string; prefs: TextPrefs }) {
  const th = useTheme();
  const s = useToolsT();
  const { ui } = useT();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const items = [...(withAuto ? ['auto'] : []), ...quickLangs(prefs, value)];
  const pill = (c: string, on: boolean, label: string, onPress: () => void, id: string) => (
    <Pressable key={id} testID={id} accessibilityRole="button" accessibilityState={{ selected: on }} {...({ 'aria-pressed': on } as object)} onPress={() => { tap(); onPress(); }}
      style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: RADIUS.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? th.accent : th.border, backgroundColor: on ? th.accent : th.raised }}>
      <Txt size={15} weight={on ? 'semibold' : 'medium'} color={on ? th.accentText : th.text}>{label}</Txt>
    </Pressable>
  );
  const choose = (c: string) => { onChange(c); setOpen(false); setQ(''); };
  const found = searchLangs(q, (c, u) => langLabel(c, u));
  const row = (c: string, prefix: string) => (
    <Pressable key={`${prefix}${c}`} testID={`${testID}-pick-${prefix}${c}`} accessibilityRole="button" accessibilityState={{ selected: c === value }} {...({ 'aria-pressed': c === value } as object)} onPress={() => { tap(); choose(c); }}
      style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: th.border }}>
      <Txt size={17} weight={c === value ? 'semibold' : 'regular'} style={{ flex: 1 }}>{c === 'auto' ? autoLabel : langLabel(c, ui)}</Txt>
      {c !== 'auto' && <Txt size={13} color={th.textFaint}>{ui === 'km' ? langLabel(c, 'en') : langLabel(c, 'km')}</Txt>}
    </Pressable>
  );
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
        {items.map((c) => pill(c, c === value, c === 'auto' ? autoLabel : langLabel(c, ui), () => onChange(c), `${testID}-${c}`))}
        {pill('more', false, `${s.moreLangs} ›`, () => setOpen(true), `${testID}-more`)}
      </ScrollView>
      <Modal visible={open} transparent animationType="none" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 18 }}>
          {/* a solid sheet (no glass): the page must not show through the list */}
          <View style={{ backgroundColor: th.bg, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: th.border, padding: 16, gap: 10, maxHeight: '88%', width: '100%', maxWidth: 560, alignSelf: 'center' }} testID={`${testID}-picker`}>
            <TextInput testID={`${testID}-search`} value={q} onChangeText={setQ} autoFocus placeholder={s.searchLang} placeholderTextColor={th.textFaint}
              style={{ minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 }} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {!q.trim() && withAuto && row('auto', '')}
              {!q.trim() && prefs.recent.length > 0 && (
                <View style={{ paddingTop: 8 }}>
                  <Label>{s.recentLangs}</Label>
                  {prefs.recent.map((c) => row(c, 'r-'))}
                </View>
              )}
              <View style={{ paddingTop: 8 }}>
                {!q.trim() && <Label>{s.allLangs}</Label>}
                {found.map((c) => row(c, ''))}
                {found.length === 0 && <Txt testID={`${testID}-nomatch`} size={15} color={th.textDim} style={{ paddingVertical: 12 }}>{s.noLangMatch}</Txt>}
              </View>
            </ScrollView>
            <Button testID={`${testID}-close`} kind="ghost" icon="close" label={s.close} onPress={() => { setOpen(false); setQ(''); }} />
          </View>
        </View>
      </Modal>
    </>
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
  const [register, setRegister] = useState<Register>(props.register ?? 'everyday');
  const [explain, setExplain] = useState(false);
  const [confidential, setConfidential] = useState(!!props.confidential);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState('');
  const [result, setResult] = useState<Recent | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [prefs, setPrefs] = useState<TextPrefs>(DEFAULT_PREFS);
  const abortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef(new AnswerCache<TextResult>());
  const lastKeyRef = useRef('');
  useEffect(() => { let live = true; void loadTextPrefs().then((p) => { if (live) setPrefs(p); }); return () => { live = false; }; }, []);
  const updatePrefs = (f: (p: TextPrefs) => TextPrefs) => setPrefs((p) => { const n = f(p); saveTextPrefs(n); return n; });
  const pickSrc = (c: string) => { setSrc(c); updatePrefs((p) => noteLang(p, c)); };
  const pickTgt = (c: string) => { setTgt(c); updatePrefs((p) => noteLang(p, c)); };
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

  /** One request per distinct (text, languages, style, options); repeats come from the in-memory cache. */
  const translate = async (auto = false) => {
    const body = text.trim();
    if (!body) return;
    const alternatives = wantsAlternatives(body);
    const romanize = ROMAN_LANGS.includes(tgt);
    const key = AnswerCache.key([body, src, tgt, register, explain, confidential, alternatives, romanize]);
    if (auto && key === lastKeyRef.current) return; // nothing changed since the last answer
    abortRef.current?.abort();
    const show = (r: TextResult) => {
      lastKeyRef.current = key;
      const item: Recent = { ...r, at: Date.now(), src: body, tgtLang: tgt };
      setResult(item);
      setRecent((list) => [item, ...list.filter((x) => x.src !== body || x.tgtLang !== tgt)].slice(0, 20));
    };
    const hit = cacheRef.current.get(key);
    if (hit) { setError(null); setBusy(false); show(hit); return; }
    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true); setError(null); setNote('');
    try {
      const r = await textTranslate(tapi, { text: body, srcLang: src, tgtLang: tgt, register, explain, glossary, spend, confidential, alternatives, romanize }, ac.signal);
      if (ac.signal.aborted) return;
      cacheRef.current.set(key, r);
      show(r);
    } catch (e) {
      if (!ac.signal.aborted) setError(e);
    } finally { if (!ac.signal.aborted) setBusy(false); }
  };
  const translateRef = useRef(translate);
  translateRef.current = translate;

  // 3.7: translate by itself after a pause in typing (or when a language/style changes), never on every key
  useEffect(() => {
    if (!prefs.autoTranslate || text.trim().length < 2) return;
    const id = setTimeout(() => void translateRef.current(true), TYPING_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [text, src, tgt, register, explain, confidential, prefs.autoTranslate]);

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
          <LangRow testID="text-src" value={src} onChange={pickSrc} withAuto autoLabel={s.autoDetect} prefs={prefs} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}><Label>{s.to}</Label></View>
            <IconButton testID="text-swap" compact icon="swap-vertical" label={s.swap} onPress={swap} />
          </View>
          <LangRow testID="text-tgt" value={tgt} onChange={pickTgt} autoLabel={s.autoDetect} prefs={prefs} />
        </Glass>

        <View style={{ gap: 8 }}>
          <TextInput testID="text-input" value={text} onChangeText={(v) => setText(v.slice(0, TEXT_MAX))} multiline placeholder={s.placeholder} placeholderTextColor={th.textFaint} style={input} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Button testID="text-paste" kind="ghost" icon="clipboard-outline" label={s.paste} onPress={() => void paste()} />
            <Button testID="text-clear" kind="ghost" icon="close" label={s.clear} disabled={!text} onPress={() => { abortRef.current?.abort(); setBusy(false); setText(''); setResult(null); setError(null); lastKeyRef.current = ''; }} />
            {(src !== 'auto' || (result?.srcLang && result.srcLang !== 'und')) && text.trim() ? (
              <Button testID="text-speak-src" kind="ghost" icon="volume-medium-outline" label={s.speakSource} onPress={() => void speak(text.trim(), src !== 'auto' ? src : result!.srcLang)} />
            ) : null}
            <View style={{ flex: 1 }} />
            <Txt testID="text-count" size={13} color={th.textFaint}>{s.chars(text.length, TEXT_MAX)}</Txt>
          </View>
          {note ? <Txt testID="text-note" size={14} color={th.warn}>{note}</Txt> : null}
        </View>

        <Glass style={{ padding: 16, gap: 10 }}>
          <Segmented testID="text-register" value={register} onChange={setRegister} options={[{ value: 'everyday', label: s.everyday }, { value: 'formal', label: s.formal }, { value: 'casual', label: s.casual }, { value: 'literal', label: s.literal }]} />
          <ToggleRow testID="text-auto" label={s.autoTyping} hint={s.autoTypingHint} value={prefs.autoTranslate} onChange={(v) => updatePrefs((p) => ({ ...p, autoTranslate: v }))} />
          <ToggleRow testID="text-explain" label={s.explain} value={explain} onChange={setExplain} />
          <ToggleRow testID="tool-confidential" label={s.confidential} hint={s.confidentialHint} value={confidential} onChange={setConfidential} />
        </Glass>

        <Button testID="tool-translate" icon="language" label={busy ? s.translating : s.translate} disabled={!text.trim() || busy} onPress={() => { lastKeyRef.current = ''; void translate(); }} />
        <ErrorNote s={s} error={error} testID="tool-error" />
        {busy && <ActivityIndicator color={th.accentStrong} />}

        {result && (
          <Glass tone="hero" style={{ padding: 18, gap: 12 }} testID="text-result">
            <Txt size={13} weight="semibold" color={th.hero.textDim}>
              {(result.tgtLang === 'km' ? s.translation : s.translationTo(langLabel(result.tgtLang, ui))) + (result.srcLang && result.srcLang !== 'und' ? ` · ${s.detected(langLabel(result.srcLang, ui))}` : '')}
            </Txt>
            <Txt testID="text-translation" size={20} color={th.hero.text} selectable>{result.translation}</Txt>
            {result.romanization ? (
              <View style={{ gap: 2 }}>
                <Txt size={12} color={th.hero.textDim}>{s.romanization}</Txt>
                <Txt testID="text-roman" size={16} color={th.hero.textDim} selectable>{result.romanization}</Txt>
              </View>
            ) : null}
            {result.explanation ? (
              <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: th.hero.border, paddingTop: 10 }}>
                <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.explanation}</Txt>
                <Txt testID="text-explanation" size={16} color={th.hero.text} selectable>{result.explanation}</Txt>
              </View>
            ) : null}
            {result.alternatives && result.alternatives.length > 0 ? (
              <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: th.hero.border, paddingTop: 10 }} testID="text-alts">
                <Txt size={13} weight="semibold" color={th.hero.textDim}>{s.alternatives}</Txt>
                {result.alternatives.map((a, i) => (
                  <Pressable key={i} testID={`text-alt-${i}`} accessibilityRole="button" accessibilityLabel={`${s.useAlt}: ${a.text}`} onPress={() => { tap(); setResult({ ...result, translation: a.text, alternatives: [{ text: result.translation, meaning: '' }, ...result.alternatives!.filter((_, j) => j !== i)], romanization: undefined }); }}
                    style={{ minHeight: 44, justifyContent: 'center', gap: 2 }}>
                    <Txt size={17} color={th.hero.text} selectable>{a.text}</Txt>
                    {a.meaning ? <Txt size={13} color={th.hero.textDim}>{a.meaning}</Txt> : null}
                  </Pressable>
                ))}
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
