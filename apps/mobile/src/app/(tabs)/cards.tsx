import { router } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useConfig } from '@/features/config';
import { networkName } from '@/features/format';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { MAX_CONTENT_WIDTH, radius, space } from '@/theme';
import { Badge, Button, Card, CardVisual, EmptyState, IconButton, KeyValue, Notice, Row, Screen, Sheet, Skeleton, Tap, Text, type CardLike } from '@/ui';
import { useCardLabels } from './index';

type CardItem = CardLike & { id: string; verificationStatus: 'verified' | 'pending' | 'failed'; issuerCountry: string | null; expMonth: number; expYear: number };

export default function Cards() {
  const { t } = useTranslation();
  const { config } = useConfig();
  const { width } = useWindowDimensions();
  const labels = useCardLabels();
  const { data, loading, refetch, refreshing } = useApi<{ cards: CardItem[] }>('/v1/cards');
  const [selected, setSelected] = useState<CardItem | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cardWidth = Math.min(Math.min(width, MAX_CONTENT_WIDTH) - space.xl * 2, 380);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      haptic.success();
      setSelected(null);
      setConfirmRemove(false);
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
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.md, marginBottom: space.lg }}>
        <Text variant="h1" accessibilityRole="header">{t('cards.title')}</Text>
        <IconButton name="plus" label={t('cards.add')} onPress={() => router.push('/add-card')} testID="cards-add" />
      </View>
      {loading ? <Skeleton height={200} radius={radius.xl} /> : !data?.cards.length ? (
        <Card><EmptyState icon="credit-card" title={t('cards.emptyTitle')} body={t('cards.emptyBody')} action={t('cards.add')} onAction={() => router.push('/add-card')} /></Card>
      ) : (
        <View style={{ gap: space.lg, alignItems: 'center' }}>
          {data.cards.map((c) => (
            <Tap key={c.id} testID={`card-${c.last4}`} onPress={() => { setSelected(c); setConfirmRemove(false); setError(null); }}>
              <CardVisual card={c} labels={labels} width={cardWidth} simulated={config?.simulated} />
            </Tap>
          ))}
        </View>
      )}
      <View style={{ marginTop: space.xxl, gap: space.md }}>
        <Button label={t('cards.add')} icon="plus" variant="secondary" onPress={() => router.push('/add-card')} testID="cards-add-button" />
        <Card flat>
          <Row icon="smartphone" title={t('cards.wallets')} subtitle={t('cards.walletsBody')} right={<Badge label="Planned" tone="neutral" />} last />
        </Card>
      </View>

      <Sheet visible={!!selected} onClose={() => setSelected(null)} title={t('cards.details')} testID="card-sheet">
        {selected ? (
          <View style={{ gap: space.sm }}>
            <View style={{ alignItems: 'center', marginBottom: space.sm }}><CardVisual card={selected} labels={labels} width={Math.min(cardWidth, 300)} simulated={config?.simulated} /></View>
            <KeyValue label={t('cards.network')} value={`${networkName(selected.network)} ${selected.funding === 'debit' ? t('cards.debit') : t('cards.credit')}`} />
            <KeyValue label={t('cards.cardNumber')} value={`•••• ${selected.last4}`} />
            <KeyValue label={t('cards.expires')} value={`${String(selected.expMonth).padStart(2, '0')}/${String(selected.expYear).slice(-2)}`} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7 }}>
              <Text variant="callout" color="textMuted">{t('cards.status')}</Text>
              <Badge label={t(`cards.${selected.verificationStatus}`)} tone={tone[selected.verificationStatus]} icon={selected.verificationStatus === 'verified' ? 'check' : 'clock'} />
            </View>
            {error ? <Notice tone="danger" body={error} /> : null}
            {confirmRemove ? (
              <View style={{ gap: space.sm, marginTop: space.sm }}>
                <Notice tone="warning" body={t('cards.removeConfirm', { last4: selected.last4 })} />
                <Button label={t('cards.remove')} variant="danger" loading={busy} onPress={() => act(() => api('DELETE', `/v1/cards/${selected.id}`))} testID="card-remove-confirm" />
                <Button label={t('common.cancel')} variant="ghost" onPress={() => setConfirmRemove(false)} />
              </View>
            ) : (
              <View style={{ gap: space.sm, marginTop: space.sm }}>
                {!selected.isDefault ? <Button label={t('cards.setDefault')} loading={busy} onPress={() => act(() => api('POST', `/v1/cards/${selected.id}/default`))} testID="card-set-default" /> : null}
                <Button label={t('cards.remove')} variant="danger" onPress={() => setConfirmRemove(true)} testID="card-remove" />
              </View>
            )}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}
