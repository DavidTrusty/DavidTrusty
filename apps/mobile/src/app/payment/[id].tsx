import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { STATUS_ICON, STATUS_TONE, bpsToPercent, formatDateTime, networkName, type PaymentStatus } from '@/features/format';
import { exportReceiptPdf, shareReceiptText, type ReceiptLabels } from '@/features/receipt';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { invalidate, useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, Divider, Header, KeyValue, Notice, Screen, Section, SkeletonList, Text } from '@/ui';

export default function Receipt() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, refetch, refreshing } = useApi<{ payment: any; timeline: { state: string; at: string }[] }>(`/v1/payments/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const p = data?.payment;

  if (loading && !p) return <Screen><Header title={t('receipt.title')} onBack={() => router.back()} /><Card><SkeletonList rows={5} /></Card></Screen>;
  if (!p) return <Screen><Header title={t('receipt.title')} onBack={() => router.back()} /><Notice tone="danger" body={error ? errorMessage(error) : t('common.genericError')} /></Screen>;

  const status = p.status as PaymentStatus;
  const watermark = p.environment === 'demo' ? t('receipt.demoWatermark') : p.environment === 'sandbox' ? t('receipt.sandboxWatermark') : null;
  const sameCurrency = p.transactionCurrency === p.homeCurrency;
  const labels: ReceiptLabels = {
    title: t('receipt.title'), watermark, reference: t('receipt.reference'), dateTime: t('receipt.dateTime'), paidTo: t('receipt.paidTo'), account: t('pay.account'), bank: t('pay.bank'), amount: t('pay.amount'),
    rate: t('pay.rate'), converted: t('pay.estimated'), fee: t('pay.serviceFee', { pct: bpsToPercent(p.serviceFeeBps) }), total: t('pay.total'), card: t('receipt.paymentCard'), status: t('activity.status'),
    statusValue: t(`status.${status}`), footer: t('receipt.footer'), notCharged: t('receipt.notCharged'),
  };
  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const lab = (path: string) => run(path, async () => { await api('POST', `/v1/lab/payments/${p.id}/${path}`); invalidate('/v1/payments'); await refetch(); });

  return (
    <Screen testID="receipt-screen" onRefresh={refetch} refreshing={refreshing}>
      <Header title={t('receipt.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
      {watermark ? (
        <View testID="receipt-watermark" style={{ borderWidth: 1.5, borderColor: theme.color.warning, backgroundColor: theme.color.warningSoft, borderRadius: radius.md, padding: space.md, marginBottom: space.lg }}>
          <Text variant="caption" weight="bold" color="warning" align="center">{watermark}</Text>
        </View>
      ) : null}
      <Card>
        <View style={{ alignItems: 'center', gap: space.xs, paddingBottom: space.md }}>
          <Badge label={t(`status.${status}`)} tone={STATUS_TONE[status]} icon={STATUS_ICON[status]} />
          <Text variant="display" tabular testID="receipt-amount">{formatMoney(p.transactionAmountMinor, p.transactionCurrency)}</Text>
          <Text variant="h3" align="center">{p.recipient.name}</Text>
          <Text variant="caption" color="textMuted">{formatDateTime(p.createdAt)}</Text>
        </View>
        {p.failureMessage || p.declineReason ? <Notice tone="danger" body={p.declineReason ? t(`decline.${p.declineReason}`) : p.failureMessage} /> : null}
        <Divider />
        <KeyValue label={t('receipt.reference')} value={p.reference} testID="receipt-reference" />
        <KeyValue label={t('receipt.paidTo')} value={p.recipient.name} />
        <KeyValue label={t('pay.account')} value={p.recipient.bakongAccountId} />
        {p.recipient.institution ? <KeyValue label={t('pay.bank')} value={p.recipient.institution} /> : null}
        {p.recipient.city ? <KeyValue label={t('pay.city')} value={p.recipient.city} /> : null}
        <KeyValue label={t('pay.recipient')} value={t(`pay.verification.${p.recipient.verification}`)} />
        {p.billNumber ? <KeyValue label={t('pay.billNumber')} value={p.billNumber} /> : null}
        <Divider />
        <KeyValue label={t('pay.amount')} value={formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true })} />
        {!sameCurrency ? (
          <>
            <KeyValue label={t('pay.rate')} value={`1 ${p.transactionCurrency} = ${p.customerRate} ${p.homeCurrency}`} hint={t('pay.rateAsOf', { time: formatDateTime(p.rateTimestamp) })} />
            <KeyValue label={t('pay.fxMarkup', { pct: bpsToPercent(p.fxMarkupBps) })} value={formatMoney(p.fxMarkupMinor, p.homeCurrency)} />
          </>
        ) : null}
        <KeyValue label={t('pay.estimated')} value={formatMoney(p.convertedAmountMinor, p.homeCurrency, { code: true })} />
        <KeyValue label={t('pay.serviceFee', { pct: bpsToPercent(p.serviceFeeBps) })} value={formatMoney(p.serviceFeeMinor, p.homeCurrency, { code: true })} testID="receipt-fee" />
        <KeyValue strong label={t('pay.total')} value={p.charged ? formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true }) : t('receipt.notCharged')} testID="receipt-total" />
        <Divider />
        <KeyValue label={t('receipt.paymentCard')} value={`${networkName(p.card.network)} •••• ${p.card.last4}`} />
        <KeyValue label={t('receipt.authorisedBy')} value={p.authMethod === 'biometric' ? t('receipt.biometric') : t('receipt.passcode')} />
        <Text variant="caption" color="textFaint" style={{ marginTop: space.sm }}>{t('receipt.footer')}</Text>
      </Card>

      {actionError ? <View style={{ marginTop: space.lg }}><Notice tone="danger" body={actionError} /></View> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
        <View style={{ flex: 1 }}><Button label={t('receipt.exportPdf')} icon="download" variant="secondary" loading={busy === 'pdf'} onPress={() => run('pdf', () => exportReceiptPdf(p, labels))} testID="receipt-pdf" /></View>
        <View style={{ flex: 1 }}><Button label={t('receipt.share')} icon="share" variant="secondary" loading={busy === 'share'} onPress={() => run('share', () => shareReceiptText(p, labels))} testID="receipt-share" /></View>
      </View>
      <View style={{ marginTop: space.sm }}>
        <Button label={t('receipt.reportProblem')} icon="alert-circle" variant="ghost" onPress={() => router.push(`/support?paymentId=${p.id}&ref=${p.reference}`)} testID="receipt-report" />
      </View>

      <Section title={t('receipt.timeline')}>
        <Card>
          {(data?.timeline ?? []).map((e, i, a) => (
            <View key={i} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
              <View style={{ alignItems: 'center' }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: i === a.length - 1 ? theme.color.accent : theme.color.border }} />
                {i < a.length - 1 ? <View style={{ width: 2, height: 26, backgroundColor: theme.color.border }} /> : null}
              </View>
              <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="callout">{e.state.replace(/_/g, ' ')}</Text>
                <Text variant="caption" color="textFaint" tabular>{formatDateTime(e.at)}</Text>
              </View>
            </View>
          ))}
        </Card>
      </Section>

      {config?.environment === 'demo' && (status === 'succeeded' || status === 'pending') ? (
        <Section title={t('profile.lab')}>
          <View style={{ gap: space.sm }}>
            {status === 'pending' ? <Button label={t('receipt.labResolve')} variant="secondary" loading={busy === 'resolve'} onPress={() => lab('resolve')} testID="receipt-lab-resolve" /> : null}
            {status === 'succeeded' ? <Button label={t('receipt.labRefund')} variant="secondary" loading={busy === 'refund'} onPress={() => lab('refund')} testID="receipt-lab-refund" /> : null}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
