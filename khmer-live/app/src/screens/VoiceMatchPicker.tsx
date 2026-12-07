import { View } from 'react-native';
import { VOICE_MATCHES, type VoiceMatch } from '../core/speaker';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { Segmented, Txt } from '../ui/kit';

/**
 * 3.6: the ONE "Voice matching" setting of Live media: Automatic (Smart Dubbing) · Original voice style · Male · Female.
 * The same control is in Settings → Voice, on the Live media screen (website, Windows) and on the Android
 * internal-audio screen; all write the same saved setting.
 *
 * All four choices are always shown, and the line below says in plain words what the chosen one does WITH THE
 * ENGINE IN USE, including what it cannot do. Nothing here claims a match: `now` is what the engine reported.
 */
export function VoiceMatchPicker({ value, onChange, engine, testID = 'voice-match', deviceVoice, now }: {
  value: VoiceMatch; onChange: (m: VoiceMatch) => void;
  engine: 'standard' | 'gemini';
  testID?: string;
  /** the voice in use is the device's own (one Khmer voice): automatic matching cannot change it */
  deviceVoice?: boolean;
  /** the voice of the sentence being spoken, when automatic matching runs in this app */
  now?: { speaker: number; gender: 'male' | 'female'; matched: boolean } | null;
}) {
  const { t } = useT();
  const th = useTheme();
  const gem = engine === 'gemini';
  const note = value === 'auto' ? (gem ? t.vm_autoGem : t.vm_autoStd)
    : value === 'original' ? (gem ? t.vm_originalGem : t.vm_originalStd)
    : gem ? t.vm_fixedGem : value === 'male' ? t.vm_fixedMale : t.vm_fixedFemale;
  const auto = value === 'auto' || value === 'original';
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="semibold" color={th.textDim}>{t.vm_title}</Txt>
      <Segmented<VoiceMatch> testID={testID} value={value} onChange={onChange}
        options={VOICE_MATCHES.map((m) => ({ value: m, label: m === 'auto' ? t.vm_auto : m === 'original' ? t.vm_original : m === 'male' ? t.vm_male : t.vm_female }))} />
      <Txt testID={`${testID}-note`} size={12} color={value === 'original' && !gem ? th.warn : th.textFaint}>{note}</Txt>
      {auto && !gem && deviceVoice && <Txt testID={`${testID}-limit`} size={12} weight="semibold" color={th.warn}>{t.vm_needsAzure}</Txt>}
      {auto && !gem && !deviceVoice && now && (
        <Txt testID={`${testID}-now`} size={12} weight="semibold" color={th.textDim}>
          {`${t.vm_now}: ${now.matched ? `${t.vm_speaker} ${now.speaker} · ${now.gender === 'male' ? t.vm_nowMale : t.vm_nowFemale}` : t.vm_fallback}`}
        </Txt>
      )}
    </View>
  );
}
