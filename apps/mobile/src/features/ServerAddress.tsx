import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { apiBaseUrl, restoreSession, session } from '@/lib/api';
import { checkServer, normalizeServerUrl } from '@/lib/serverUrl';
import { updateSettings, useSettings } from '@/lib/settings';
import { space } from '@/theme';
import { Button, Field, Notice, Text } from '@/ui';
import { loadConfig } from './config';

/**
 * Change the demo server address inside the app (no rebuild): needed by the standalone iPhone
 * preview, which has no Metro host to derive it from, and whenever the computer's Wi-Fi IP changes.
 * The address is tested against `/v1/config` before it is saved; it is stored on this device only.
 */
export function ServerAddressForm({ onSaved, testID = 'server' }: { onSaved?: () => void; testID?: string }) {
  const { t } = useTranslation();
  const override = useSettings((s) => s.apiUrlOverride);
  const [text, setText] = useState(override || apiBaseUrl());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; body: string } | null>(null);
  const [failed, setFailed] = useState(false);

  const apply = async (url: string) => {
    updateSettings({ apiUrlOverride: url });
    await loadConfig();
    // Signed out (first launch, connection help): pick up a stored session from the new server.
    // Signed in: keep the session as it is; never lock the person out for changing the address.
    if (session.get().status !== 'signedIn') await restoreSession();
    onSaved?.();
  };
  const testAndSave = async () => {
    setBusy(true);
    setResult(null);
    const check = await checkServer(text);
    if (check.ok) {
      const url = normalizeServerUrl(text)!;
      setText(url);
      setFailed(false);
      setResult({ tone: 'success', body: t('server.connected', { url, env: check.environment.toUpperCase() }) });
      await apply(url);
    } else {
      setFailed(check.reason !== 'invalid');
      setResult({ tone: 'danger', body: t(`server.${check.reason}`) });
    }
    setBusy(false);
  };

  return (
    <View style={{ gap: space.md }} testID={`${testID}-form`}>
      <Field label={t('server.address')} hint={t('server.addressHint')} value={text} onChangeText={(v) => { setText(v); setResult(null); setFailed(false); }}
        autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="192.168.1.20:4000" testID={`${testID}-address`} />
      {result ? <Notice tone={result.tone} body={result.body} testID={`${testID}-result`} /> : null}
      <Button label={t('server.testAndSave')} icon="wifi" loading={busy} onPress={() => void testAndSave()} testID={`${testID}-save`} />
      {failed && normalizeServerUrl(text) ? (
        <Button label={t('server.saveAnyway')} variant="ghost" size="md" onPress={() => void apply(normalizeServerUrl(text)!)} testID={`${testID}-save-anyway`} />
      ) : null}
      {override ? (
        <Button label={t('server.useAutomatic')} variant="ghost" size="md" onPress={() => { setResult(null); void apply('').then(() => setText(apiBaseUrl())); }} testID={`${testID}-automatic`} />
      ) : null}
      <Text variant="caption" color="textMuted">{t('server.localNetwork')}</Text>
    </View>
  );
}
