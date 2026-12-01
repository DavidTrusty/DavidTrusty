import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { apiBaseUrl, restoreSession } from '@/lib/api';
import { space } from '@/theme';
import { Button, EmptyState, Screen, Text } from '@/ui';
import { loadConfig } from './config';
import { ServerAddressForm } from './ServerAddress';

/** First-run help when the phone cannot reach the demo server on the computer. */
export function ConnectionHelp() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await loadConfig();
    await restoreSession();
    setBusy(false);
  };
  return (
    <Screen testID="connection-help">
      <View style={{ paddingTop: space.huge, gap: space.lg }}>
        <EmptyState icon="wifi-off" title={t('connect.title')} body={t('connect.body')} />
        <Text variant="caption" color="textFaint" align="center" selectable>{t('connect.trying', { url: apiBaseUrl() })}</Text>
        <Button label={t('connect.retry')} icon="refresh-cw" variant="secondary" loading={busy} onPress={retry} testID="connect-retry" />
        <ServerAddressForm testID="connect" />
      </View>
    </Screen>
  );
}
