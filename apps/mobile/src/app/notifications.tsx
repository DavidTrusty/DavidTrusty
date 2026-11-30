import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/features/format';
import { api } from '@/lib/api';
import { invalidate, useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { Card, EmptyState, Header, Icon, Screen, SkeletonList, Tap, Text, type IconName } from '@/ui';

interface Note { id: string; type: string; title: string; body: string; read: boolean; createdAt: string; data: { paymentId?: string; status?: string; simulated?: boolean; amount?: string; merchant?: string } }

export default function Notifications() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { data, loading, refetch, refreshing } = useApi<{ notifications: Note[] }>('/v1/notifications');
  useEffect(() => {
    const timer = setTimeout(() => void api('POST', '/v1/notifications/read').then(() => invalidate('/v1/notifications')).catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, []);
  /** Payment notifications carry structured data, so they can be shown in the app's language. */
  const localise = (n: Note) => {
    if (!n.type.startsWith('payment.') || !n.data?.amount || !n.data.status) return { title: n.title, body: n.body };
    const title = n.data.status === 'succeeded' && n.data.simulated ? t('result.simulated') : t(`result.${n.data.status}`, { defaultValue: n.title });
    return { title, body: `${n.data.amount} · ${n.data.merchant ?? ''}` };
  };
  const icon = (type: string): IconName => (type.includes('succeeded') ? 'check-circle' : type.startsWith('payment') ? 'alert-circle' : type.startsWith('kyc') ? 'shield' : 'message-circle');
  return (
    <Screen testID="notifications-screen" onRefresh={refetch} refreshing={refreshing}>
      <Header title={t('notifications.title')} onBack={() => router.back()} />
      {loading ? <Card><SkeletonList /></Card> : !data?.notifications.length ? <EmptyState icon="bell" title={t('notifications.empty')} body={t('notifications.emptyBody')} /> : (
        <View style={{ gap: space.sm }}>
          {data.notifications.map((n) => (
            <Tap key={n.id} disabled={!n.data?.paymentId} onPress={() => n.data?.paymentId && router.push(`/payment/${n.data.paymentId}`)}>
              <Card flat style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon(n.type)} size={17} color="accentText" /></View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {!n.read ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.color.accent }} /> : null}
                    <Text variant="callout" weight="semibold" style={{ flex: 1 }}>{localise(n).title}</Text>
                  </View>
                  <Text variant="caption" color="textMuted">{localise(n).body}</Text>
                  <Text variant="caption" color="textFaint" style={{ marginTop: 2 }}>{formatDateTime(n.createdAt)}</Text>
                </View>
              </Card>
            </Tap>
          ))}
        </View>
      )}
    </Screen>
  );
}
