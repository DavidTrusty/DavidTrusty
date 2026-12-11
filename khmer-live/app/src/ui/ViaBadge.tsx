import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import type { Via } from '../offline/memory';
import { PRISM, RADIUS, useTheme } from '../theme';
import { Txt, type IconName } from './kit';

/**
 * 4.1: where a translation came from, each with its own colour and icon so the four can never be
 * confused — Online AI (blue, sparkles), Saved phrase (violet, bookmark), Cached translation (aqua,
 * clock), Offline model (grey; reserved, none is shipped).
 */
export function ViaBadge({ via, label, testID }: { via: Via; label: string; testID?: string }) {
  const th = useTheme();
  const icon: IconName = via === 'online' ? 'sparkles' : via === 'saved' ? 'bookmark' : via === 'cache' ? 'time' : 'hardware-chip-outline';
  const hue = via === 'online' ? PRISM.blue : via === 'saved' ? PRISM.violet : via === 'cache' ? PRISM.aqua : '#8A94AB';
  const fg = th.prism ? (via === 'online' ? th.prism.iconBlue : via === 'saved' ? th.prism.iconViolet : via === 'cache' ? th.prism.iconAqua : th.textDim) : th.hero.text;
  return (
    <View testID={testID ?? `text-via-${via}`} accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: th.prism ? hue + '55' : th.hero.border, backgroundColor: th.prism ? hue + (th.dark ? '26' : '1A') : 'transparent', paddingHorizontal: 10, paddingVertical: 2 }}>
      <Ionicons name={icon} size={13} color={fg} />
      <Txt size={12} weight="semibold" color={fg}>{label}</Txt>
    </View>
  );
}
