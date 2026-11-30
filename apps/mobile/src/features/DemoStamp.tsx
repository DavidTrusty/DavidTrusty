import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { palette, radius, space, useTheme } from '@/theme';
import { Icon, Text } from '@/ui';

/**
 * Rotated "DEMO" stamp on anything that could be screenshotted as "proof" of a payment.
 * 'lg' sits at the top-right of a result screen; 'sm' sits inside a receipt card.
 */
export function DemoStamp({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  const big = size === 'lg';
  // On dark surfaces (dark mode, the black canopy band) the deep red would vanish: use the light red.
  const dark = useTheme().dark;
  const red = dark ? '#FF8A80' : palette.red;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no" testID="demo-stamp"
      style={{ position: 'absolute', right: big ? 4 : space.lg, top: big ? 22 : space.lg, transform: [{ rotate: '12deg' }], borderWidth: 2.5, borderColor: red, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 1, opacity: dark ? 0.85 : 0.5 }}>
      <Text weight="heavy" style={{ color: red, fontSize: big ? 20 : 16, lineHeight: big ? 28 : 22, letterSpacing: 4 }}>DEMO</Text>
    </View>
  );
}

/** Plain-language statement shown with every simulated result and receipt. */
export function DemoNotice({ title }: { title?: string }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View testID="demo-notice" accessibilityRole="alert" style={{ flexDirection: 'row', gap: space.md, borderWidth: 1, borderColor: theme.color.warningLine, backgroundColor: theme.color.warningSoft, borderRadius: radius.lg, padding: space.md, alignItems: 'center' }}>
      <Icon name="alert-triangle" size={18} color="warning" />
      <View style={{ flex: 1 }}>
        {title ? <Text variant="caption" weight="heavy" color="warning" style={{ letterSpacing: 0.4 }}>{title}</Text> : null}
        <Text variant="caption" weight={title ? 'medium' : 'semibold'} color="warning">{t('result.demoNotice')}</Text>
      </View>
    </View>
  );
}
