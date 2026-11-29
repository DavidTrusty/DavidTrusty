import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { palette, radius, space } from '@/theme';
import { Text } from './Text';

export interface CardLike {
  network: 'visa' | 'mastercard';
  funding: 'debit' | 'credit';
  last4: string;
  expMonth?: number;
  expYear?: number;
  nickname?: string | null;
  isDefault?: boolean;
}

/** Neutral network marks drawn by us (not the schemes' trademarked artwork). */
export function NetworkMark({ network, size = 36 }: { network: 'visa' | 'mastercard'; size?: number }) {
  if (network === 'mastercard') {
    return (
      <Svg width={size} height={size * 0.62} viewBox="0 0 40 25" accessibilityLabel="Mastercard">
        <Circle cx={14} cy={12.5} r={11} fill="#FFFFFF" opacity={0.9} />
        <Circle cx={26} cy={12.5} r={11} fill="#FFFFFF" opacity={0.45} />
      </Svg>
    );
  }
  return (
    <Text accessibilityLabel="Visa" weight="bold" style={{ color: '#FFFFFF', fontSize: size * 0.5, lineHeight: size * 0.62, letterSpacing: 1.5, fontStyle: 'italic' }}>VISA</Text>
  );
}

const FACES: Record<string, { bg: string; ring: string }> = {
  'visa-debit': { bg: palette.navy800, ring: palette.blue500 },
  'visa-credit': { bg: palette.navy700, ring: palette.blue400 },
  'mastercard-debit': { bg: '#16233B', ring: '#7A8CFF' },
  'mastercard-credit': { bg: '#101828', ring: palette.blue500 },
};

/** Digital card: flat navy face, a single thin accent arc, chip, masked number. */
export function CardVisual({ card, width = 320, labels, simulated }: { card: CardLike; width?: number; labels: { debit: string; credit: string; expires: string; default: string; test: string }; simulated?: boolean }) {
  const face = FACES[`${card.network}-${card.funding}`]!;
  const h = Math.round(width * 0.63);
  return (
    <View
      accessible
      accessibilityLabel={`${card.network} ${card.funding} card ending ${card.last4}`}
      style={{ width, height: h, borderRadius: radius.xl, backgroundColor: face.bg, padding: space.xl, justifyContent: 'space-between', overflow: 'hidden' }}
    >
      <Svg width={width} height={h} style={{ position: 'absolute', top: 0, left: 0 }} pointerEvents="none">
        <Circle cx={width * 0.98} cy={h * 1.05} r={h * 0.72} stroke={face.ring} strokeWidth={1.2} fill="none" opacity={0.55} />
        <Circle cx={width * 0.98} cy={h * 1.05} r={h * 0.5} stroke={face.ring} strokeWidth={1.2} fill="none" opacity={0.28} />
      </Svg>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View>
          <Text variant="overline" style={{ color: 'rgba(255,255,255,0.7)' }}>{card.funding === 'debit' ? labels.debit : labels.credit}</Text>
          {card.nickname ? <Text variant="callout" style={{ color: '#FFFFFF' }}>{card.nickname}</Text> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {simulated ? <Tag label={labels.test} /> : null}
          {card.isDefault ? <Tag label={labels.default} solid /> : null}
        </View>
      </View>
      <View style={{ gap: space.md }}>
        <Svg width={38} height={28} viewBox="0 0 38 28">
          <Path d="M4 0h30a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill="#D9C27A" opacity={0.9} />
          <Path d="M0 10h13v8H0M25 10h13v8H25M13 0v28M25 0v28" stroke="#0B1F3A" strokeWidth={1} opacity={0.35} fill="none" />
        </Svg>
        <Text tabular weight="medium" style={{ color: '#FFFFFF', fontSize: Math.max(15, width * 0.058), letterSpacing: 2.2 }}>••••  ••••  ••••  {card.last4}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <View>
            {card.expMonth ? (
              <>
                <Text variant="overline" style={{ color: 'rgba(255,255,255,0.6)', fontSize: 9 }}>{labels.expires}</Text>
                <Text tabular variant="callout" style={{ color: '#FFFFFF' }}>{String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}</Text>
              </>
            ) : null}
          </View>
          <NetworkMark network={card.network} size={Math.round(width * 0.14)} />
        </View>
      </View>
    </View>
  );
}

function Tag({ label, solid }: { label: string; solid?: boolean }) {
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: solid ? palette.blue500 : 'rgba(255,255,255,0.14)' }}>
      <Text variant="caption" weight="semibold" style={{ color: '#FFFFFF', fontSize: 11 }}>{label}</Text>
    </View>
  );
}
