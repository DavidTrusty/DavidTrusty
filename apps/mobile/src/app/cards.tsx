import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CurrencySheet } from '@/features/Pickers';
import { useConfig } from '@/features/config';
import { networkName } from '@/features/format';
import { errorMessage } from '@/i18n';
import { api, useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { invalidate, useApi } from '@/lib/query';
import { MAX_CONTENT_WIDTH, motion, radius, space, useReducedMotion, useTheme } from '@/theme';
import { Badge, Button, Card, CardVisual, EmptyState, Header, IconButton, KeyValue, Notice, Row, Screen, Skeleton, Tap, Text, Toggle, type CardLike } from '@/ui';
import { useCardLabels } from './(tabs)/index';

type CardItem = CardLike & { id: string; verificationStatus: 'verified' | 'pending' | 'failed'; issuerCountry: string | null; expMonth: number; expYear: number; billingCurrency: string | null };
const PEEK = 64;

/** Wallet-style stack: the focused card sits in front, the others peek out above it. */
export default function Cards() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const reduced = useReducedMotion();
  const home = useSession((s) => s.user?.homeCurrency) ?? 'USD';
  const { width } = useWindowDimensions();
  const labels = useCardLabels();
  const { data, loading, refetch, refreshing } = useApi<{ cards: CardItem[] }>('/v1/cards');
  const [focusId, setFocusId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const lift = useRef(new Animated.Value(1)).current;
  const cardWidth = Math.min(Math.min(width, MAX_CONTENT_WIDTH) - space.xl * 2, 400);
  const cardH = Math.round(cardWidth * 0.6);

  const cards = data?.cards ?? [];
  const focused = cards.find((c) => c.id === focusId) ?? cards.find((c) => c.isDefault) ?? cards[0];
  const others = cards.filter((c) => c.id !== focused?.id);

  useEffect(() => {
    if (reduced) return;
    lift.setValue(0);
    Animated.timing(lift, { toValue: 1, duration: motion.slow, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [focused?.id, lift, reduced]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      haptic.success();
      setConfirmRemove(false);
      invalidate('/v1/cards');
      await refetch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const tone = { verified: 'success', pending: 'warning', failed: 'danger' } as const;

  return (
    <Screen testID="cards-screen" onRefresh={refetch} refreshing={refreshing}>
      <Header large title={t('cards.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} right={<IconButton name="plus" tone="ink" label={t('cards.add')} onPress={() => router.push('/add-card')} testID="cards-add" />} />
      {loading ? <Skeleton height={cardH} radius={radius.xl} /> : !cards.length || !focused ? (
        <Card><EmptyState icon="credit-card" title={t('cards.emptyTitle')} body={t('cards.emptyBody')} action={t('cards.add')} onAction={() => router.push('/add-card')} /></Card>
      ) : (
        <>
          <View style={{ height: cardH + others.length * PEEK, alignItems: 'center' }}>
            {others.map((c, i) => (
              <Tap key={c.id} testID={`card-${c.last4}`} onPress={() => { haptic.tap(); setFocusId(c.id); setConfirmRemove(false); }}
                style={{ position: 'absolute', top: i * PEEK, transform: [{ scale: 1 - (others.length - i) * 0.03 }] }}>
                <CardVisual card={c} labels={labels} width={cardWidth} simulated={config?.simulated} />
              </Tap>
            ))}
            <Animated.View testID={`card-${focused.last4}`} style={{ position: 'absolute', top: others.length * PEEK, borderRadius: radius.xl, shadowColor: '#101319', shadowOpacity: 0.3, shadowRadius: 20, shadowOffset: { width: 0, height: -6 }, elevation: 8,
              opacity: lift, transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }}>
              <CardVisual card={focused} labels={labels} width={cardWidth} simulated={config?.simulated} />
            </Animated.View>
          </View>
          {others.length ? <Text variant="caption" color="textFaint" align="center" style={{ marginTop: space.md }}>{t('cards.tapToFront')}</Text> : null}

          <Card style={{ marginTop: space.lg, paddingVertical: space.xs }} testID="card-details">
            <Row title={t('cards.preferred')} subtitle={`${networkName(focused.network)} •••• ${focused.last4}`}
              right={<Toggle testID="card-set-default" label={t('cards.preferred')} value={!!focused.isDefault} disabled={focused.isDefault || busy} onChange={() => void act(() => api('POST', `/v1/cards/${focused.id}/default`))} />} />
            <Row title={t('cards.billingCurrency')} subtitle={focused.billingCurrency ?? t('cards.notSet', { currency: home })} onPress={() => setCurrencyOpen(true)} testID="card-billing-currency" />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: theme.color.border }}>
              <Text variant="callout" weight="semibold">{t('cards.status')}</Text>
              <Badge label={t(`cards.${focused.verificationStatus}`)} tone={tone[focused.verificationStatus]} icon={focused.verificationStatus === 'verified' ? 'check' : 'clock'} />
            </View>
            <KeyValue label={t('cards.expires')} value={`${String(focused.expMonth).padStart(2, '0')}/${String(focused.expYear).slice(-2)}`} />
          </Card>
          <Text variant="caption" color="textFaint" style={{ marginTop: space.sm }}>{t('cards.billingHint')}</Text>
          {error ? <View style={{ marginTop: space.md }}><Notice tone="danger" body={error} /></View> : null}
          {confirmRemove ? (
            <View style={{ gap: space.sm, marginTop: space.lg }}>
              <Notice tone="warning" body={t('cards.removeConfirm', { last4: focused.last4 })} />
              <Button label={t('cards.remove')} variant="danger" loading={busy} onPress={() => void act(async () => { await api('DELETE', `/v1/cards/${focused.id}`); setFocusId(null); })} testID="card-remove-confirm" />
              <Button label={t('common.cancel')} variant="ghost" onPress={() => setConfirmRemove(false)} />
            </View>
          ) : (
            <Button label={t('cards.remove')} variant="ghost" size="md" onPress={() => setConfirmRemove(true)} testID="card-remove" />
          )}
        </>
      )}
      <Text variant="caption" color="textFaint" align="center" style={{ marginTop: space.lg }}>{t('cards.later')}</Text>
      <CurrencySheet visible={currencyOpen} selected={focused?.billingCurrency ?? undefined} onClose={() => setCurrencyOpen(false)}
        onPick={(c) => focused && void act(() => api('PATCH', `/v1/cards/${focused.id}`, { billingCurrency: c }))} />
    </Screen>
  );
}
