import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '@/theme';
import { Icon, Text } from '@/ui';
import { useConfig } from './config';

/** Height reserved under the status bar for the environment pill. */
export const ENV_BANNER_HEIGHT = 34;

/**
 * Always-visible pill that makes it impossible to mistake a simulated build for a real one.
 * It floats over every screen (including the camera), so each screen's own background shows behind it.
 */
export function EnvBanner() {
  const { config } = useConfig();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  if (!config || config.environment === 'production') return null;
  const demo = config.environment === 'demo';
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + 4, height: insets.top + ENV_BANNER_HEIGHT, alignItems: 'center', zIndex: 1000, elevation: 1000 }}>
      <View testID="env-banner" accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: demo ? palette.amberSoft : palette.midnightSoft, borderWidth: 1, borderColor: demo ? palette.amberLine : '#B7C7E6', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 99 }}>
        <Icon name="alert-triangle" size={12} color="warning" />
        <Text weight="bold" numberOfLines={1} style={{ color: demo ? palette.amber : palette.midnight, fontSize: 12, lineHeight: 16 }}>
          {demo ? t('common.demoBanner') : t('common.sandboxBanner')}
        </Text>
      </View>
    </View>
  );
}
