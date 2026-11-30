import { router } from 'expo-router';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, convertMinor, formatMoney, parseRate, type CurrencyCode } from '@khgopay/core';
import { CardCarousel } from '@/features/CardCarousel';
import { PaymentRow, type PaymentItem } from '@/features/PaymentRow';
import { useConfig } from '@/features/config';
import { formatTime, initials } from '@/features/format';
import { api, useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { invalidate, useApi } from '@/lib/query';
import { MAX_CONTENT_WIDTH, radius, space, useTheme } from '@/theme';
import { Card, EmptyState, Icon, IconButton, Notice, Screen, Section, Skeleton, SkeletonList, Tap, Text, type CardLike } from '@/ui';

export function useCardLabels() {
  const { t } = useTranslation();
  return { debit: t('cards.debit'), credit: t('cards.credit'), expires: t('cards.expires'), default: t('cards.default'), test: t('cards.test') };
}
type CardRow = CardLike & { id: string };
type RatePair = { from: CurrencyCode; to: CurrencyCode; rate: string; inverseRate: string; asOf: string; source: string };

/** Two quick reference rates for the person's display currency. */
function ratePreview(home: CurrencyCode, pairs: RatePair[]): [string, string][] {
  const usd = pairs.find((p) => p.from === 'USD');
  const khr = pairs.find((p) => p.from === 'KHR');
  if (!usd || !khr) return [];
  // "$" alone is ambiguous for visitors from Australia, Canada, Singapore…: always say US$.
  const sym = (c: CurrencyCode, v: string) => `${c === 'USD' ? 'US$' : CURRENCIES[c].symbol}${v}`;
  if (home === 'USD') {
    const tenK = convertMinor(10000, 'KHR', 'USD', parseRate(khr.rate));
    return [[sym('USD', '1'), sym('KHR', Number(khr.inverseRate).toLocaleString('en-US', { maximumFractionDigits: 0 }))], [formatMoney(10000, 'KHR'), formatMoney(tenK, 'USD')]];
  }
  const oneHomeInKhr = Number(khr.inverseRate);
  return [
    [sym(home, '1'), sym('KHR', oneHomeInKhr >= 100 ? oneHomeInKhr.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(oneHomeInKhr))],
    [sym('USD', '1'), sym(home, usd.rate)],
  ];
}

/** Greeting and the swipeable cards, on the black canopy band (rendered with the canopy theme). */
function HomeTop({ greeting, name, unread, loading, list, contentWidth, preferredId, onSelect, simulated }: {
  greeting: string; name: string; unread: boolean; loading: boolean; list: CardRow[]; contentWidth: number; preferredId: string | null; onSelect: (c: CardRow) => void; simulated?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const labels = useCardLabels();
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.lg }}>
        <View style={{ flex: 1 }}>
          <Text variant="callout" color="textMuted">{greeting}</Text>
          <Text variant="display" numberOfLines={1} testID="home-greeting-name">{name.split(' ')[0] ?? ''}</Text>
        </View>
        <IconButton name="bell" label={t('notifications.title')} badge={unread} onPress={() => router.push('/notifications')} testID="home-notifications" />
        <Tap onPress={() => router.push('/(tabs)/profile')} accessibilityLabel={t('tabs.profile')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="caption" weight="bold" color="onBrand">{initials(name || '•')}</Text>
        </Tap>
      </View>

      {/* Payment card — the funding source. There is deliberately no wallet balance. */}
      <View style={{ marginTop: space.xl }}>
        {loading ? <Skeleton height={Math.round(contentWidth * 0.6)} radius={radius.xl} /> : list.length ? (
          <CardCarousel cards={list} width={contentWidth} selectedId={preferredId} onSelect={onSelect} labels={labels} simulated={simulated} />
        ) : (
          <Tap onPress={() => router.push('/add-card')} testID="home-link-card" accessibilityRole="button"
            style={{ height: Math.round(contentWidth * 0.6), borderRadius: radius.xl, borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.color.border, alignItems: 'center', justifyContent: 'center', gap: space.sm }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: theme.color.accent, alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" size={22} color="onAccent" /></View>
            <Text variant="bodyStrong">{t('home.noCard')}</Text>
          </Tap>
        )}
        {list.length ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
            <Text variant="caption" color="textFaint">{list.length > 1 ? t('home.swipeHint') : ''}</Text>
            <Tap onPress={() => router.push('/cards')} testID="home-cards" hitSlop={10}><Text variant="caption" weight="bold" color="accentText">{t('home.manage')}</Text></Tap>
          </View>
        ) : null}
      </View>
    </>
  );
}

export default function Home() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const user = useSession((s) => s.user);
  const { config } = useConfig();
  const cards = useApi<{ cards: CardRow[] }>('/v1/cards');
  const payments = useApi<{ payments: PaymentItem[] }>('/v1/payments?limit=5');
  const rates = useApi<{ home: CurrencyCode; pairs: RatePair[] }>('/v1/rates');
  const notes = useApi<{ unread: number }>('/v1/notifications');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');
  const contentWidth = Math.min(width, MAX_CONTENT_WIDTH) - space.xl * 2;
  const list = cards.data?.cards ?? [];
  const preferred = list.find((c) => c.isDefault) ?? list[0];
  const refresh = () => { void cards.refetch(); void payments.refetch(); void rates.refetch(); void notes.refetch(); };

  /** Settling on a card makes it the preferred one, remembered on the server for every device. */
  const select = (c: CardRow) => {
    void api('POST', `/v1/cards/${c.id}/default`).then(() => invalidate('/v1/cards')).catch(() => undefined);
  };
  const preview = rates.data ? ratePreview(rates.data.home, rates.data.pairs) : [];
  const demoRates = rates.data?.pairs[0]?.source.includes('sandbox');

  return (
    <Screen testID="home-screen" onRefresh={refresh} refreshing={payments.refreshing} canopy={<HomeTop
      greeting={greeting} name={user?.fullName ?? ''} unread={(notes.data?.unread ?? 0) > 0} loading={cards.loading} list={list} contentWidth={contentWidth}
      preferredId={preferred?.id ?? null} onSelect={select} simulated={config?.simulated} />}>
      {/* The one primary action. */}
      <Tap testID="home-scan" hapticOnPress={false} onPress={() => { haptic.light(); router.push('/scanner'); }} accessibilityRole="button" accessibilityLabel={t('home.scanToPay')}
        style={{ marginTop: space.md, backgroundColor: theme.color.accent, borderRadius: radius.xl, paddingHorizontal: space.xl, minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: theme.dark ? theme.color.onLime : theme.color.lime, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="maximize" size={24} color={theme.dark ? 'lime' : 'onLime'} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="h2" color="onAccent">{t('home.scanToPay')}</Text>
          <Text variant="caption" color="onAccent" style={{ opacity: 0.72 }}>{t('home.scanSubtitle')}</Text>
        </View>
        <Icon name="arrow-right" size={22} color="onAccent" />
      </Tap>

      <Section title={t('home.rates')} action={rates.data ? (demoRates ? t('common.demo') : formatTime(rates.data.pairs[0]!.asOf)) : undefined} onAction={() => router.navigate('/(tabs)/rates')}>
        <Tap onPress={() => router.navigate('/(tabs)/rates')} testID="home-rates" accessibilityRole="button">
          <Card padded={false} style={{ flexDirection: 'row' }}>
            {rates.loading ? <View style={{ flex: 1, padding: space.lg }}><Skeleton height={40} /></View> : preview.length ? preview.map(([a, b], i) => (
              <View key={i} style={{ flex: 1, paddingVertical: space.md, paddingHorizontal: space.lg, borderLeftWidth: i ? 1 : 0, borderLeftColor: theme.color.border }}>
                <Text variant="caption" color="textMuted" tabular>{a} =</Text>
                <Text variant="h2" tabular numberOfLines={1} adjustsFontSizeToFit>{b}</Text>
              </View>
            )) : <View style={{ flex: 1, padding: space.md }}><Notice tone="danger" body={t('common.offline')} /></View>}
          </Card>
        </Tap>
      </Section>

      <Section title={t('home.recent')} action={payments.data?.payments.length ? t('common.seeAll') : undefined} onAction={() => router.navigate('/(tabs)/activity')}>
        <Card style={{ paddingVertical: 0 }}>
          {payments.loading ? <View style={{ paddingVertical: space.lg }}><SkeletonList /></View> : payments.error && !payments.data ? <View style={{ paddingVertical: space.md }}><Notice tone="danger" body={t('common.offline')} /></View> : payments.data?.payments.length ? (
            payments.data.payments.slice(0, 4).map((p, i, a) => <PaymentRow key={p.id} p={p} showDay last={i === a.length - 1} onPress={() => router.push(`/payment/${p.id}`)} />)
          ) : <EmptyState icon="maximize" title={t('home.noRecentTitle')} body={t('home.noRecentBody')} />}
        </Card>
      </Section>
    </Screen>
  );
}
