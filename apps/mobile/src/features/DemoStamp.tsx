import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { palette, radius, space, useTheme } from '@/theme';
import { Icon, Text } from '@/ui';

/** Rotated outline stamp laid over anything that could be screenshotted as "proof" of a payment. */
export function DemoStamp({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  const { t } = useTranslation();
  const big = size === 'lg';
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no" testID="demo-stamp"
      style={{ position: 'absolute', alignSelf: 'center', top: big ? 196 : '16%', transform: [{ rotate: '-16deg' }], borderWidth: big ? 4 : 3, borderColor: palette.red600, borderRadius: radius.md, paddingHorizontal: big ? 18 : 12, paddingVertical: big ? 4 : 2, opacity: 0.14 }}>
      <Text weight="bold" style={{ color: palette.red600, fontSize: big ? 58 : 34, lineHeight: big ? 76 : 46, letterSpacing: 4 }}>{t('common.demoStamp')}</Text>
    </View>
  );
}

/** Plain-language statement shown with every simulated result and receipt. */
export function DemoNotice({ title }: { title?: string }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <View testID="demo-notice" accessibilityRole="alert" style={{ flexDirection: 'row', gap: space.md, borderWidth: 1.5, borderColor: theme.color.warning, backgroundColor: theme.color.warningSoft, borderRadius: radius.lg, padding: space.md, alignItems: 'center' }}>
      <Icon name="alert-triangle" size={18} color="warning" />
      <View style={{ flex: 1 }}>
        {title ? <Text variant="caption" weight="bold" color="warning" style={{ letterSpacing: 0.4 }}>{title}</Text> : null}
        <Text variant="callout" weight={title ? 'medium' : 'semibold'} color="warning">{t('result.demoNotice')}</Text>
      </View>
    </View>
  );
}
