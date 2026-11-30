import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { palette, radius, space, useTheme } from '@/theme';
import { Text } from './Text';

export interface CardLike {
  network: 'visa' | 'mastercard';
  funding: 'debit' | 'credit';
  last4: string;
  expMonth?: number;
  expYear?: number;
  nickname?: string | null;
  isDefault?: boolean;
  billingCurrency?: string | null;
}

/** Neutral network marks drawn by us — not the schemes' trademarked artwork. */
export function NetworkMark({ network, size = 36, color = '#FFFFFF' }: { network: 'visa' | 'mastercard'; size?: number; color?: string }) {
  if (network === 'mastercard') {
    return (
      <Svg width={size * 1.3} height={size * 0.8} viewBox="0 0 40 25" accessibilityLabel="Mastercard">
        <Circle cx={15} cy={12.5} r={10.5} fill="none" stroke={color} strokeWidth={2.4} />
        <Circle cx={25} cy={12.5} r={10.5} fill="none" stroke={color} strokeOpacity={0.55} strokeWidth={2.4} />
      </Svg>
    );
  }
  return <Text accessibilityLabel="Visa" weight="heavy" style={{ color, fontSize: size * 0.62, lineHeight: size * 0.8, letterSpacing: 1.2, fontStyle: 'italic' }}>VISA</Text>;
}

const FACES = {
  visa: { bg: palette.obsidian, ring: 'rgba(198,243,107,0.38)' },
  mastercard: { bg: palette.midnight, ring: 'rgba(255,255,255,0.18)' },
} as const;

/** Digital card: flat obsidian or midnight face, one fine lime ring, chip, masked number. */
export function CardVisual({ card, width = 340, labels, simulated }: { card: CardLike; width?: number; labels: { debit: string; credit: string; expires: string; default: string; test: string }; simulated?: boolean }) {
  const theme = useTheme();
  // On the black canopy band the obsidian face would disappear: lift it to graphite.
  const face = theme.canopy && card.network === 'visa' ? { ...FACES.visa, bg: palette.graphiteCard } : FACES[card.network];
  const h = Math.round(width * 0.6);
  const small = width < 280;
  return (
    <View
      accessible
      accessibilityLabel={`${card.network} ${card.funding} card ending ${card.last4}${card.isDefault ? ', preferred' : ''}`}
      style={{ width, height: h, borderRadius: radius.xl + 2, backgroundColor: face.bg, padding: small ? space.lg : space.xl, justifyContent: 'space-between', overflow: 'hidden' }}
    >
      <Svg width={width} height={h} style={{ position: 'absolute', top: 0, left: 0 }} pointerEvents="none">
        <Circle cx={width * 0.92} cy={-h * 0.18} r={h * 0.72} stroke={face.ring} strokeWidth={1} fill="none" />
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text variant="overline" style={{ color: 'rgba(255,255,255,0.62)' }} numberOfLines={1}>
          {card.network === 'visa' ? 'Visa' : 'Mastercard'} · {card.funding === 'debit' ? labels.debit : labels.credit}
        </Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {simulated ? <Tag label={labels.test} /> : null}
          {card.isDefault ? <Tag label={labels.default} solid /> : null}
        </View>
      </View>
      <View>
        {!small ? (
          <Svg width={34} height={25} viewBox="0 0 38 28">
            <Rect width={38} height={28} rx={5} fill="#D9C27A" />
            <Path d="M0 10h13v8H0M25 10h13v8H25M13 0v28M25 0v28" stroke="#101319" strokeOpacity={0.28} fill="none" />
          </Svg>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: small ? 0 : space.md }}>
          <View style={{ flexShrink: 1 }}>
            <Text tabular weight="semibold" style={{ color: '#FFFFFF', fontSize: Math.max(15, width * 0.062), letterSpacing: 2 }}>•••• {card.last4}</Text>
            {card.expMonth ? (
              <Text variant="caption" tabular style={{ color: 'rgba(255,255,255,0.6)', marginTop: 2 }} numberOfLines={1}>
                {card.nickname ? `${card.nickname} · ` : ''}{String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}{card.billingCurrency ? ` · ${card.billingCurrency}` : ''}
              </Text>
            ) : null}
          </View>
          <NetworkMark network={card.network} size={Math.round(width * 0.11)} />
        </View>
      </View>
    </View>
  );
}

function Tag({ label, solid }: { label: string; solid?: boolean }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: solid ? palette.lime : 'rgba(255,255,255,0.13)' }}>
      <Text weight="heavy" style={{ color: solid ? palette.obsidian : '#FFFFFF', fontSize: 10, letterSpacing: 0.8, lineHeight: 14 }}>{label.toUpperCase()}</Text>
    </View>
  );
}
