import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '@/theme';
import { Text } from '@/ui';
import { useConfig } from './config';

/** Always-visible strip that makes it impossible to mistake a simulated build for a real one. */
export function EnvBanner() {
  const { config } = useConfig();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  if (!config || config.environment === 'production') return null;
  const demo = config.environment === 'demo';
  return (
    <View testID="env-banner" accessibilityRole="alert" style={{ backgroundColor: demo ? palette.amber400 : palette.blue500, paddingTop: insets.top + 3, paddingBottom: 4, paddingHorizontal: 12 }}>
      <Text variant="caption" weight="semibold" align="center" numberOfLines={1} style={{ color: demo ? palette.navy900 : palette.white, fontSize: 12 }}>
        {demo ? t('common.demoBanner') : t('common.sandboxBanner')}
      </Text>
    </View>
  );
}
