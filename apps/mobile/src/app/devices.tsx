import { router } from 'expo-router';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/features/format';
import { api } from '@/lib/api';
import { useApi } from '@/lib/query';
import { space } from '@/theme';
import { Badge, Button, Card, Header, Screen, SkeletonList, Text } from '@/ui';

interface DeviceSession { id: string; deviceName: string | null; platform: string | null; lastSeenAt: string; current: boolean; biometricEnabled: boolean }

export default function Devices() {
  const { t } = useTranslation();
  const { data, loading, refetch } = useApi<{ sessions: DeviceSession[] }>('/v1/auth/sessions');
  return (
    <Screen testID="devices-screen">
      <Header title={t('profile.devices')} onBack={() => router.back()} />
      {loading ? <Card><SkeletonList /></Card> : (
        <View style={{ gap: space.md }}>
          {(data?.sessions ?? []).map((s) => (
            <Card key={s.id} flat style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text variant="callout" weight="semibold">{s.deviceName ?? s.platform ?? 'Device'}</Text>
                {s.current ? <Badge label={t('profile.thisDevice')} tone="success" /> : null}
              </View>
              <Text variant="caption" color="textMuted">{formatDateTime(s.lastSeenAt)}</Text>
              {!s.current ? <Button label={t('profile.revoke')} variant="danger" size="md" onPress={() => void api('DELETE', `/v1/auth/sessions/${s.id}`).then(refetch)} /> : null}
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}
