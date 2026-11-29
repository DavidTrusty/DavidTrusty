import Svg, { Path, Rect } from 'react-native-svg';
import { palette } from '@/theme';

/** KH GoPay mark: a rounded navy tile with a QR-corner motif resolving into a forward arrow. */
export function BrandMark({ size = 48 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" accessibilityLabel="KH GoPay">
      <Rect width={64} height={64} rx={16} fill={palette.navy800} />
      <Path d="M18 28V20a2 2 0 0 1 2-2h8" stroke={palette.white} strokeWidth={4.5} strokeLinecap="round" fill="none" />
      <Path d="M18 36v8a2 2 0 0 0 2 2h8" stroke={palette.white} strokeWidth={4.5} strokeLinecap="round" fill="none" />
      <Path d="M30 32h16M39 24l8 8-8 8" stroke={palette.blue500} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}
