import { View } from 'react-native';
import { BOOSTS, effectiveBoost, voiceOut, type Boost } from '../audio/loudness';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { Segmented, Txt } from '../ui/kit';

/**
 * 3.5.1: the ONE "translated voice boost" setting (Normal / +3 / +6 / +9 dB), used for every mode. The same
 * control appears in Settings, on the Live media screen and on the Android internal-audio screen; all of them
 * write the same saved setting.
 *
 * Honest about limits: a voice the device speaks by itself cannot be amplified by the app. The note says so
 * always, and turns into a warning when that is the voice that just spoke while a boost is chosen.
 */
export function VoiceBoostPicker({ value, onChange, testID = 'voice-boost', compact }: { value: Boost; onChange: (b: Boost) => void; testID?: string; compact?: boolean }) {
  const { t } = useT();
  const th = useTheme();
  const passive = value !== 'normal' && (voiceOut.last.path === 'device' || voiceOut.last.path === 'element');
  const held = voiceOut.headphones && effectiveBoost(value, true) !== value;
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="semibold" color={th.textDim}>{t.vb_title}</Txt>
      <Segmented<Boost> testID={testID} value={value} onChange={onChange}
        options={BOOSTS.map((b) => ({ value: b, label: b === 'normal' ? t.nm_bNormal : b === 'enhanced' ? '+3 dB' : b === 'strong' ? '+6 dB' : '+9 dB' }))} />
      {held && <Txt testID={`${testID}-held`} size={12} color={th.warn}>{t.vb_held}</Txt>}
      {passive
        ? <Txt testID={`${testID}-limit`} size={12} weight="semibold" color={th.warn}>{t.vb_notApplied}</Txt>
        : !compact && <Txt testID={`${testID}-note`} size={12} color={th.textFaint}>{t.vb_note}</Txt>}
    </View>
  );
}
