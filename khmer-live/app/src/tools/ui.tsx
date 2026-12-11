import { useEffect, useRef, useState } from 'react';
import { Platform, View, type HostInstance, type StyleProp, type ViewStyle } from 'react-native';
import { copyText, shareText } from '../exporter';
import { Banner, Button } from '../ui/kit';
import { errorKey } from './client';
import type { ToolStrings } from './strings';
import type { Api } from '../engine/phpProviders';
import type { Library } from '../docs/library';
import type { Register, SpendMode } from '../core/protocol';

/** Props every tool screen receives from the app (the lead wires them). */
export interface ToolProps {
  api: Api;
  spend: SpendMode;
  glossary: string;
  library: Library | null;
  speak: (text: string, lang: string) => Promise<void>;
  stopSpeaking: () => void;
  onBack: () => void;
  /** ImageTranslate / AudioTranslate: a file shared into the app */
  initialFile?: Blob & { name?: string };
  /** TextTranslate: text shared into the app */
  initialText?: string;
  /** 4.1 TextTranslate: languages chosen in the home screen's quick text box */
  initialSrc?: string;
  initialTgt?: string;
  /** optional: start with the confidential switch on (default off) */
  confidential?: boolean;
  /** optional: the translation style from the settings (default everyday = Natural) */
  register?: Register;
  /** 4.0: the user's history switch; the offline translation memory is written only when it is on */
  historyEnabled?: boolean;
  /** 4.0: preview build (simulated): nothing is remembered */
  simulated?: boolean;
  /** 4.0: opens Offline languages */
  onOffline?: () => void;
}

function when(resetAt?: number): string {
  if (!resetAt) return '';
  const d = new Date(resetAt * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  const today = new Date();
  const time = `${p(d.getHours())}:${p(d.getMinutes())}`;
  return d.toDateString() === today.toDateString() ? time : `${p(d.getDate())}/${p(d.getMonth() + 1)} ${time}`;
}

/** The error message for a failed request, in the user's language, with the reset time when known. */
export function errorText(s: ToolStrings, e: unknown): string {
  const k = errorKey(e);
  const at = when((e as { resetAt?: number })?.resetAt);
  switch (k) {
    case 'free_exhausted': return s.e_free_exhausted(at);
    case 'limit_reached': return s.e_limit_reached(at);
    default: return s[`e_${k}`];
  }
}

/** Copy / share / save / read-aloud row under a result. */
export function ResultActions({ s, text, speakText, speakLang = 'km', onSave, speak, stopSpeaking, testID, tone = 'hero' }: {
  s: ToolStrings; text: string; speakText?: string; speakLang?: string; onSave?: () => Promise<void>;
  speak: (t: string, l: string) => Promise<void>; stopSpeaking: () => void; testID: string; tone?: 'page' | 'hero';
}) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => { if (speaking) stopSpeaking(); }, [speaking, stopSpeaking]);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Button tone={tone} kind="ghost" testID={`${testID}-copy`} icon="copy-outline" label={copied ? s.copied : s.copy} disabled={!text}
        onPress={() => { void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} />
      <Button tone={tone} kind="ghost" testID={`${testID}-share`} icon="share-outline" label={s.share} disabled={!text} onPress={() => void shareText(text)} />
      {onSave && <Button tone={tone} kind="ghost" testID={`${testID}-save`} icon={saved ? 'checkmark' : 'bookmark-outline'} label={saved ? s.saved : s.save} disabled={!text || saved}
        onPress={() => { void onSave().then(() => setSaved(true)); }} />}
      {speakText ? (
        <Button tone={tone} kind={speaking ? 'primary' : 'ghost'} testID={`${testID}-speak`} icon={speaking ? 'stop' : 'volume-high-outline'} label={speaking ? s.stopSpeaking : speakLang === 'km' ? s.speakKhmer : s.speak}
          onPress={() => {
            if (speaking) { stopSpeaking(); setSpeaking(false); return; }
            setSpeaking(true);
            void speak(speakText, speakLang).finally(() => setSpeaking(false));
          }} />
      ) : null}
    </View>
  );
}

export function ErrorNote({ s, error, testID }: { s: ToolStrings; error: unknown; testID: string }) {
  if (!error) return null;
  return <Banner tone="error" testID={testID} text={errorText(s, error)} />;
}

/**
 * Hosts a DOM element (video, canvas) inside a React Native Web view. On web a View's ref is its
 * DOM node; on native nothing is rendered (these tools are PWA features).
 */
export function DomHost({ element, style, testID }: { element: HTMLElement | null; style?: StyleProp<ViewStyle>; testID?: string }) {
  const ref = useRef<HostInstance>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const host = ref.current as unknown as HTMLElement | null;
    if (!host || !element) return;
    host.appendChild(element);
    return () => { if (element.parentNode === host) host.removeChild(element); };
  }, [element]);
  return <View ref={ref} style={style} testID={testID} />;
}

/** Highlights "[?]" (unreadable parts) by splitting a text into plain and uncertain pieces. */
export function uncertainPieces(text: string): { text: string; uncertain: boolean }[] {
  return text.split(/(\[\?\])/).filter((p) => p !== '').map((p) => ({ text: p, uncertain: p === '[?]' }));
}
