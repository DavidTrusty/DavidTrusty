import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Updates from 'expo-updates';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { space } from '@/theme';
import { Button, KeyValue, Notice } from '@/ui';
import { formatDateTime } from './format';

/**
 * Over-the-air updates only apply to the installed (standalone) preview app: not the web build,
 * not Expo Go (which loads from the computer) and not a development bundle.
 */
export const otaEnabled = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

/** One-line description of what is running, for the Profile row. */
export function useInstalledVersionLabel(): string {
  const { t } = useTranslation();
  const v = Constants.expoConfig?.version ?? '';
  if (!otaEnabled) return t('updates.devLabel', { v });
  return Updates.isEmbeddedLaunch || !Updates.updateId ? t('updates.builtInLabel', { v }) : t('updates.updateLabel', { v, id: Updates.updateId.slice(0, 8) });
}

/**
 * EAS Update status for the installed preview app: which channel and runtime it listens to, what is
 * running, and a manual "check now". Updates are also checked automatically at every launch and applied
 * on the next launch. In Expo Go, the web build and development builds this only explains that.
 */
export function AppUpdatesPanel() {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'checking' | 'latest' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  if (!otaEnabled) {
    return <View testID="updates-panel"><Notice tone="info" body={t('updates.notEnabled')} testID="updates-not-enabled" /></View>;
  }
  const check = async () => {
    setState('checking');
    setError(null);
    try {
      const res = await Updates.checkForUpdateAsync();
      if (!res.isAvailable) return setState('latest');
      await Updates.fetchUpdateAsync();
      setState('ready');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  };
  const running = Updates.isEmbeddedLaunch || !Updates.updateId ? t('updates.builtIn') : `${Updates.updateId.slice(0, 8)}${Updates.createdAt ? ` · ${formatDateTime(Updates.createdAt)}` : ''}`;
  return (
    <View style={{ gap: space.md }} testID="updates-panel">
      <View>
        <KeyValue label={t('updates.version')} value={Constants.expoConfig?.version ?? '—'} />
        <KeyValue label={t('updates.channel')} value={Updates.channel ?? '—'} testID="updates-channel" />
        <KeyValue label={t('updates.runtime')} value={Updates.runtimeVersion ?? '—'} />
        <KeyValue label={t('updates.running')} value={running} />
      </View>
      {state === 'latest' ? <Notice tone="success" body={t('updates.latest')} /> : null}
      {state === 'ready' ? <Notice tone="success" body={t('updates.ready')} /> : null}
      {state === 'error' ? <Notice tone="danger" body={t('updates.failed', { reason: error ?? '' })} /> : null}
      {state === 'ready' ? (
        <Button label={t('updates.restart')} icon="refresh-cw" onPress={() => void Updates.reloadAsync()} testID="updates-restart" />
      ) : (
        <Button label={t('updates.check')} icon="download-cloud" loading={state === 'checking'} onPress={() => void check()} testID="updates-check" />
      )}
    </View>
  );
}
