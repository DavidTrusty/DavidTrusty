import { router } from 'expo-router';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, type CurrencyCode } from '@khgopay/core';
import { PaymentRow, type PaymentItem } from '@/features/PaymentRow';
import { useConfig } from '@/features/config';
import { formatDateTime, initials, networkName } from '@/features/format';
import { useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { elevation, palette, radius, space, useTheme } from '@/theme';
import { Card, CardVisual, EmptyState, Icon, IconButton, Notice, Screen, Section, Skeleton, SkeletonList, Tap, Text, type CardLike } from '@/ui';

export function useCardLabels() {
  const { t } = useTranslation();
  return { debit: t('cards.debit'), credit: t('cards.credit'), expires: t('cards.expires'), default: t('cards.default'), test: t('cards.test') };
}

export default function Home() {
  const theme = useTheme();
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  const { config } = useConfig();
  const cards = useApi<{ cards: (CardLike & { id: string })[] }>('/v1/cards');
  const payments = useApi<{ payments: PaymentItem[] }>('/v1/payments?limit=5');
  const rates = useApi<{ home: string; pairs: { from: CurrencyCode; to: CurrencyCode; rate: string; inverseRate: string; asOf: string; source: string }[] }>('/v1/rates');
  const notes = useApi<{ unread: number }>('/v1/notifications');
  const labels = useCardLabels();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');
  const active = cards.data?.cards.find((c) => c.isDefault) ?? cards.data?.cards[0];
  const refresh = () => { void cards.refetch(); void payments.refetch(); void rates.refetch(); void notes.refetch(); };

  return (
    <Screen testID="home-screen" onRefresh={refresh} refreshing={payments.refreshing}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.md }}>
        <Tap onPress={() => router.push('/(tabs)/profile')} accessibilityLabel={t('tabs.profile')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="callout" weight="bold" color="onBrand">{initials(user?.fullName ?? '•')}</Text>
        </Tap>
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="textMuted">{greeting}</Text>
          <Text variant="h3" numberOfLines={1} testID="home-greeting-name">{user?.fullName.split(' ')[0] ?? ''}</Text>
        </View>
        <IconButton name="bell" label={t('notifications.title')} badge={(notes.data?.unread ?? 0) > 0} onPress={() => router.push('/notifications')} testID="home-notifications" />
      </View>

      {/* Primary action */}
      <Tap testID="home-scan" hapticOnPress={false} onPress={() => { haptic.light(); router.push('/scanner'); }} accessibilityRole="button" accessibilityLabel={t('home.scanToPay')}
        style={[{ marginTop: space.xl, backgroundColor: palette.blue500, borderRadius: radius.xxl, padding: space.xl, flexDirection: 'row', alignItems: 'center', gap: space.lg }, elevation(theme.dark)]}>
        <View style={{ width: 56, height: 56, borderRadius: radius.lg, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="maximize" size={28} color="onAccent" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="h2" color="onAccent">{t('home.scanToPay')}</Text>
          <Text variant="callout" style={{ color: 'rgba(255,255,255,0.86)' }}>{t('home.scanSubtitle')}</Text>
        </View>
        <Icon name="arrow-right" size={22} color="onAccent" />
      </Tap>

      {user && user.kycStatus !== 'approved' ? (
        <Tap onPress={() => router.push('/kyc')} testID="home-kyc" style={{ marginTop: space.lg }}>
          <Notice tone={user.kycStatus === 'pending_review' ? 'info' : 'warning'} icon="shield" title={user.kycStatus === 'pending_review' ? t('home.verifyPending') : t('home.verifyTitle')} body={t('home.verifyBody')} />
        </Tap>
      ) : null}

      {/* Active card — the funding source. There is deliberately no wallet balance. */}
      <Section title={t('home.payingWith')} action={cards.data?.cards.length ? t('common.seeAll') : undefined} onAction={() => router.push('/(tabs)/cards')}>
        {cards.loading ? <Skeleton height={190} radius={radius.xl} /> : active ? (
          <Tap onPress={() => router.push('/(tabs)/cards')} accessibilityLabel={`${networkName(active.network)} ${active.last4}`}>
            <View style={{ alignItems: 'center' }}><CardVisual card={active} labels={labels} simulated={config?.simulated} width={Math.min(340, 9999)} /></View>
          </Tap>
        ) : (
          <Card><EmptyState icon="credit-card" title={t('home.noCard')} action={t('home.linkCard')} onAction={() => router.push('/add-card')} /></Card>
        )}
      </Section>

      <Section title={t('home.recent')} action={payments.data?.payments.length ? t('common.seeAll') : undefined} onAction={() => router.push('/(tabs)/activity')}>
        <Card>
          {payments.loading ? <SkeletonList /> : payments.error && !payments.data ? <Notice tone="danger" body={t('common.offline')} /> : payments.data?.payments.length ? (
            payments.data.payments.slice(0, 4).map((p, i, a) => <PaymentRow key={p.id} p={p} last={i === a.length - 1} onPress={() => router.push(`/payment/${p.id}`)} />)
          ) : <EmptyState icon="list" title={t('home.noRecentTitle')} body={t('home.noRecentBody')} />}
        </Card>
      </Section>

      <Section title={t('home.rates')}>
        <Card>
          {rates.loading ? <SkeletonList rows={2} /> : rates.data ? (
            <>
              {rates.data.pairs.map((p, i) => {
                // Show the direction that reads naturally: 1 USD = x HOME, and 1 HOME = x KHR.
                const natural = p.from === 'USD' ? { a: p.from, b: p.to, v: p.rate } : { a: p.to, b: p.from, v: p.inverseRate };
                if (natural.a === natural.b) return null;
                return (
                  <View key={i} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.sm }}>
                    <Text variant="callout">{CURRENCIES[natural.a].flag}  1 {natural.a}</Text>
                    <Text variant="callout" weight="semibold" tabular>{CURRENCIES[natural.b].flag}  {natural.v} {natural.b}</Text>
                  </View>
                );
              })}
              <Text variant="caption" color="textFaint" style={{ marginTop: space.sm }}>{t('home.ratesNote', { time: formatDateTime(rates.data.pairs[0]!.asOf) })} {rates.data.pairs[0]!.source}.</Text>
            </>
          ) : <Notice tone="danger" body={t('common.offline')} />}
        </Card>
      </Section>

      <Section title={t('home.security')}>
        <Notice tone="success" icon="lock" body={t('home.securityBody')} />
      </Section>

      <Section title={t('home.tips')}>
        <View style={{ gap: space.md }}>
          {([['dollar-sign', 1], ['user-check', 2], ['map-pin', 3], ['file-text', 4]] as const).map(([icon, n]) => (
            <Card key={n} flat style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ width: 36, height: 36, borderRadius: radius.md, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={17} color="accentText" /></View>
              <View style={{ flex: 1 }}>
                <Text variant="callout" weight="semibold">{t(`home.tip${n}Title`)}</Text>
                <Text variant="caption" color="textMuted">{t(`home.tip${n}Body`)}</Text>
              </View>
            </Card>
          ))}
        </View>
      </Section>
    </Screen>
  );
}
