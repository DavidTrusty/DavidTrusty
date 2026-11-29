import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { apiBaseUrl, restoreSession } from '@/lib/api';
import { updateSettings, useSettings } from '@/lib/settings';
import { space } from '@/theme';
import { Button, EmptyState, Field, Screen, Text } from '@/ui';
import { loadConfig } from './config';

/** First-run help when the phone cannot reach the demo server on the computer. */
export function ConnectionHelp() {
  const { t } = useTranslation();
  const override = useSettings((s) => s.apiUrlOverride);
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
        <Field label={t('connect.address')} hint={t('connect.addressHint')} value={override} onChangeText={(v) => updateSettings({ apiUrlOverride: v.trim() })} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="http://192.168.1.20:4000" testID="connect-address" />
        <Button label={t('connect.retry')} icon="refresh-cw" loading={busy} onPress={retry} testID="connect-retry" />
      </View>
    </Screen>
  );
}
