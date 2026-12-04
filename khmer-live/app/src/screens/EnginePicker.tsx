import { View } from 'react-native';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { Segmented, Txt } from '../ui/kit';

export type LiveEngine = 'standard' | 'gemini';

/** What the engine's own `ready` said, as one readable name. */
export function engineName(providers: { stt: string; translate: string; tts: string } | null | undefined, t: { eg_standard: string; eg_gemini: string }): string | null {
  if (!providers) return null;
  return providers.stt === 'gemini-live' ? `${t.eg_gemini} · ${providers.translate}` : t.eg_standard;
}

/**
 * The one choice Live media has (3.5): Standard (Reliable) or Gemini Live (Experimental). Standard is the
 * default. While a session runs, the line underneath says which engine is REALLY in use (after a fallback
 * it is Standard, whatever is selected).
 */
export function EnginePicker({ value, onChange, active, disabled }: { value: LiveEngine; onChange: (e: LiveEngine) => void; active?: string | null; disabled?: boolean }) {
  const th = useTheme();
  const { t } = useT();
  return (
    <View testID="engine-picker" style={{ gap: 6 }}>
      <Txt size={13} weight="semibold" color={th.textDim} style={{ letterSpacing: 0.4, textTransform: 'uppercase' }}>{t.eg_title}</Txt>
      <View pointerEvents={disabled ? 'none' : 'auto'} style={{ opacity: disabled ? 0.55 : 1 }}>
        <Segmented<LiveEngine> testID="engine" value={value} onChange={onChange}
          options={[{ value: 'standard', label: t.eg_standard }, { value: 'gemini', label: t.eg_gemini }]} />
      </View>
      {active
        ? <Txt testID="engine-active" size={13} weight="semibold" color={th.text}>{`${t.eg_active}: ${active}`}</Txt>
        : <Txt testID="engine-note" size={12} color={th.textFaint}>{value === 'gemini' ? t.eg_geminiNote : t.eg_standardNote}</Txt>}
    </View>
  );
}
