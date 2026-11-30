import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { MAX_CONTENT_WIDTH, ThemeScope, canopyBand, canopyTheme, palette, space, useTheme } from '@/theme';

const RADIUS = 32;
const EDGE = 3;
const GLOW_W = 440;
const GLOW_H = 240;

/**
 * "Obsidian with lime horizon": the near-black band at the top of hero screens. Its children are
 * rendered with the dark canopy sub-theme. A thin lime edge follows the rounded bottom corners and a
 * soft lime glow rises from it. A tall block of the same colour sits above the band so iOS
 * pull-to-refresh overscroll never shows a pearl gap. `overlap` leaves room for the first card below
 * to straddle the band's edge.
 */
export function CanopyBand({ children, overlap = 0 }: { children: ReactNode; overlap?: number }) {
  const theme = useTheme();
  const band = canopyBand(theme.dark);
  const gid = `canopy-glow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <View testID="canopy" style={{ backgroundColor: band, borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: -1000, height: 1000, backgroundColor: band }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden', borderBottomLeftRadius: RADIUS, borderBottomRightRadius: RADIUS, borderBottomWidth: EDGE, borderBottomColor: palette.lime }}>
        <Svg width={GLOW_W} height={GLOW_H} style={{ position: 'absolute', bottom: -170, left: '50%', marginLeft: -GLOW_W / 2 }}>
          <Defs>
            <RadialGradient id={gid} cx="50%" cy="50%" rx="50%" ry="50%">
              <Stop offset="0" stopColor={palette.lime} stopOpacity={0.38} />
              <Stop offset="1" stopColor={palette.lime} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Ellipse cx={GLOW_W / 2} cy={GLOW_H / 2} rx={GLOW_W / 2} ry={GLOW_H / 2} fill={`url(#${gid})`} />
        </Svg>
      </View>
      <ThemeScope theme={canopyTheme(theme.dark)}>
        <View style={{ width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', paddingHorizontal: space.xl, paddingBottom: space.xl + overlap }}>{children}</View>
      </ThemeScope>
    </View>
  );
}

/** Light status-bar icons while a canopy screen is the focused one (black band behind them). */
export function CanopyStatusBar() {
  const focused = useIsFocused();
  return focused ? <StatusBar style="light" /> : null;
}
