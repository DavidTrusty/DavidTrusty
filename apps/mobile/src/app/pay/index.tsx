import { Redirect, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, formatMoney, toMinor } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { networkName } from '@/features/format';
import { payFlow } from '@/features/payFlow';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { AmountPad, Badge, Button, Card, Header, Icon, KeyValue, NetworkMark, Notice, Row, Screen, Sheet, Tap, Text, type CardLike } from '@/ui';

export function RecipientCard() {
  const theme = useTheme();
  const { t } = useTranslation();
  const summary = payFlow.use((s) => s.summary);
  const [open, setOpen] = useState(false);
  if (!summary) return null;
  const d = summary.decoded;
  const v = summary.recipientVerification.status;
  const tone = v === 'verified' ? 'success' : v === 'demo_recipient' ? 'info' : 'warning';
  return (
    <Card testID="recipient-card">
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
        <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Icon name="shopping-bag" color="accentText" /></View>
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="textMuted">{t('pay.to')}</Text>
          <Text variant="h3" numberOfLines={2} testID="recipient-name">{d.merchantName}</Text>
          {d.alternateLanguage?.merchantName ? <Text variant="callout" color="textMuted">{d.alternateLanguage.merchantName}</Text> : null}
        </View>
      </View>
      <View style={{ marginTop: space.md, gap: space.sm }}>
        <View testID={`recipient-verification-${v}`}><Badge label={t(`pay.verification.${v}`)} tone={tone} icon={v === 'verified' ? 'check-circle' : v === 'demo_recipient' ? 'info' : 'alert-triangle'} /></View>
        <Text variant="caption" color="textMuted">{t(`pay.verificationNote.${v}`)}</Text>
      </View>
      <Tap onPress={() => setOpen((x) => !x)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: space.md }} testID="recipient-details-toggle">
        <Text variant="callout" color="accentText">{t('pay.decodedFromQr')}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color="accentText" />
      </Tap>
      {open ? (
        <View style={{ marginTop: space.sm }}>
          <KeyValue label={t('pay.account')} value={d.bakongAccountId} />
          {d.institution ? <KeyValue label={t('pay.bank')} value={d.institution} /> : null}
          {d.merchantCity ? <KeyValue label={t('pay.city')} value={d.merchantCity} /> : null}
          <KeyValue label={t('pay.qrType')} value={d.pointOfInitiation === 'dynamic' ? t('pay.dynamicQr') : t('pay.staticQr')} />
          <KeyValue label={t('pay.merchantCurrency')} value={`${d.currency} · ${CURRENCIES[d.currency].name}`} />
          {d.billNumber ? <KeyValue label={t('pay.billNumber')} value={d.billNumber} /> : null}
          {d.storeLabel ? <KeyValue label={t('pay.store')} value={d.storeLabel} /> : null}
          {d.terminalLabel ? <KeyValue label={t('pay.terminal')} value={d.terminalLabel} /> : null}
          {d.purposeOfTransaction ? <KeyValue label={t('pay.purpose')} value={d.purposeOfTransaction} /> : null}
        </View>
      ) : null}
    </Card>
  );
}

export default function PayAmount() {
  const { t } = useTranslation();
  const { config } = useConfig();
  const { payload, summary } = payFlow.use((s) => s);
  const cards = useApi<{ cards: (CardLike & { id: string })[] }>('/v1/cards');
  const [cardId, setCardId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!cardId && cards.data?.cards.length) setCardId((cards.data.cards.find((c) => c.isDefault) ?? cards.data.cards[0]!).id);
  }, [cards.data, cardId]);
  if (!payload || !summary) return <Redirect href="/(tabs)" />;

  const d = summary.decoded;
  const fixed = d.amountMinor !== null;
  const amountMinor = fixed ? d.amountMinor! : toMinor(text, d.currency) ?? 0;
  const card = cards.data?.cards.find((c) => c.id === cardId);
  const noCards = !cards.loading && !cards.data?.cards.length;

  const review = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ quote: any }>('POST', '/v1/quotes', { qrPayload: payload, cardId, ...(fixed ? {} : { amountMinor }) });
      payFlow.set({ quote: r.quote, idempotencyKey: null });
      router.push('/pay/review');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="pay-amount-screen" footer={<Button label={t('pay.review')} disabled={amountMinor <= 0 || !cardId} loading={busy} onPress={review} testID="pay-review" />}>
      <Header title={t('pay.title')} onBack={() => router.back()} />
      <View style={{ gap: space.lg }}>
        {config?.simulated ? <Notice tone="warning" body={t('pay.simulatedNote')} /> : null}
        <RecipientCard />
        <View style={{ alignItems: 'center', paddingVertical: space.md }}>
          <Text variant="caption" color="textMuted">{fixed ? t('pay.amountFixed') : t('pay.enterAmount')}</Text>
          <Text variant="amount" tabular testID="pay-amount-display" color={amountMinor > 0 ? 'text' : 'textFaint'} adjustsFontSizeToFit numberOfLines={1}>
            {fixed ? formatMoney(amountMinor, d.currency) : `${CURRENCIES[d.currency].symbol}${text || '0'}`}
          </Text>
          <Badge center label={`${CURRENCIES[d.currency].flag} ${d.currency}`} tone="neutral" />
        </View>
        {!fixed ? <AmountPad value={text} onChange={setText} decimals={CURRENCIES[d.currency].decimals} /> : null}
        {error ? <Notice tone="danger" body={error} /> : null}
        {noCards ? (
          <Card><Row icon="credit-card" title={t('home.noCard')} onPress={() => router.push('/add-card')} last /></Card>
        ) : card ? (
          <Card padded={false} style={{ paddingHorizontal: space.lg }}>
            <Row title={`${networkName(card.network)} •••• ${card.last4}`} subtitle={t('pay.payWith')} onPress={() => setSheet(true)} testID="pay-card-select" last
              right={<Text variant="callout" color="accentText">{t('pay.changeCard')}</Text>} />
          </Card>
        ) : null}
      </View>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title={t('pay.selectCard')}>
        {(cards.data?.cards ?? []).map((c, i, a) => (
          <Row key={c.id} testID={`pay-card-${c.last4}`} title={`${networkName(c.network)} •••• ${c.last4}`} subtitle={c.funding === 'debit' ? t('cards.debit') : t('cards.credit')} last={i === a.length - 1}
            right={c.id === cardId ? <Icon name="check" color="accentText" /> : <View />} onPress={() => { setCardId(c.id); setSheet(false); }} />
        ))}
      </Sheet>
      <View style={{ display: 'none' }}><NetworkMark network="visa" /></View>
    </Screen>
  );
}
