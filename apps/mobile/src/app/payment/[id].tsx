import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { DemoNotice, DemoStamp } from '@/features/DemoStamp';
import { STATUS_ICON, STATUS_TONE, bpsToPercent, formatDateTime, networkName, type PaymentStatus } from '@/features/format';
import { ShareReceiptSheet } from '@/features/ShareReceipt';
import { printReceipt, saveReceipt, type ReceiptLayout } from '@/features/receipt';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { invalidate, useApi } from '@/lib/query';
import { useSettings } from '@/lib/settings';
import { radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, Divider, Header, Initials, KeyValue, Notice, Screen, Section, Segmented, SkeletonList, Text } from '@/ui';

/** Boarding-pass style receipt: summary on top, tear line, details below. */
export default function Receipt() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const narrow = useWindowDimensions().width < 360;
  const lang = useSettings((s) => s.language);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, refetch, refreshing } = useApi<{ payment: any; timeline: { state: string; at: string }[] }>(`/v1/payments/${id}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [layout, setLayout] = useState<ReceiptLayout>('a4');
  const [more, setMore] = useState(false);
  const [sharing, setSharing] = useState(false);
  const p = data?.payment;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  if (loading && !p) return <Screen><Header title={t('receipt.title')} onBack={back} /><Card><SkeletonList rows={5} /></Card></Screen>;
  if (!p) return <Screen><Header title={t('receipt.title')} onBack={back} /><Notice tone="danger" body={error ? errorMessage(error) : t('common.genericError')} /></Screen>;

  const status = p.status as PaymentStatus;
  const watermark = p.environment === 'demo' ? t('receipt.demoWatermark') : p.environment === 'sandbox' ? t('receipt.sandboxWatermark') : null;
  const sameCurrency = p.transactionCurrency === p.homeCurrency;
  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setActionError(null);
    setSaved(false);
    try {
      const r = await fn();
      if (name === 'save' && r === true) setSaved(true);
    } catch (e) {
      setActionError(e instanceof Error && !(e as any).code ? e.message : errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const lab = (path: string) => run(path, async () => { await api('POST', `/v1/lab/payments/${p.id}/${path}`); invalidate('/v1/payments'); await refetch(); });
  const notch = (side: 'left' | 'right') => <View style={{ position: 'absolute', [side]: -13, top: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: theme.color.bg, borderWidth: 1, borderColor: theme.color.border }} />;

  return (
    <Screen testID="receipt-screen" onRefresh={refetch} refreshing={refreshing}>
      <Header title={t('receipt.title')} onBack={back} />
      {watermark ? <View style={{ marginBottom: space.lg }} testID="receipt-watermark"><DemoNotice title={watermark} /></View> : null}

      <Card padded={false} style={{ overflow: 'visible' }}>
        {p.simulated ? <DemoStamp size="sm" /> : null}
        <View style={{ alignItems: 'center', gap: space.xs, padding: space.xl, paddingBottom: space.lg }}>
          <Initials name={p.recipient.name} size={52} inverted />
          <Text variant="h3" align="center" style={{ marginTop: space.sm }}>{p.recipient.name}</Text>
          <Text variant="amount" tabular testID="receipt-amount" adjustsFontSizeToFit numberOfLines={1}>{formatMoney(p.transactionAmountMinor, p.transactionCurrency)}</Text>
          <Badge center label={status === 'succeeded' && p.simulated ? t('result.simulated') : t(`status.${status}`)} tone={status === 'succeeded' && p.simulated ? 'warning' : STATUS_TONE[status]} icon={STATUS_ICON[status]} />
          <Text variant="caption" color="textMuted" style={{ marginTop: 2 }}>{formatDateTime(p.createdAt)}</Text>
        </View>
        <View style={{ height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: theme.color.border, marginHorizontal: space.lg }}>{notch('left')}{notch('right')}</View>
        <View style={{ paddingHorizontal: space.xl, paddingVertical: space.md }}>
          {p.failureMessage || p.declineReason ? <View style={{ marginBottom: space.sm }}><Notice tone="danger" body={p.declineReason ? t(`decline.${p.declineReason}`) : p.failureMessage} /></View> : null}
          <KeyValue label={t('pay.merchantGets')} value={formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true })} />
          {!sameCurrency ? <KeyValue label={t('pay.rate')} value={`1 ${p.transactionCurrency} = ${p.customerRate} ${p.homeCurrency}`} /> : null}
          <KeyValue label={t('pay.feeShort', { pct: bpsToPercent(p.serviceFeeBps) })} value={formatMoney(p.serviceFeeMinor, p.homeCurrency, { code: true })} testID="receipt-fee" />
          <Divider spacing={space.xs} />
          <KeyValue strong label={t('pay.cardTotal')} value={p.charged ? formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true }) : t('receipt.notCharged')} testID="receipt-total" />
          <KeyValue label={t('receipt.paymentCard')} value={`${networkName(p.card.network)} •••• ${p.card.last4}`} />
          <KeyValue label={t('receipt.reference')} value={p.reference} testID="receipt-reference" />
          {more ? (
            <View testID="receipt-more">
              <KeyValue label={t('pay.account')} value={p.recipient.bakongAccountId} />
              {p.recipient.institution ? <KeyValue label={t('pay.bank')} value={p.recipient.institution} /> : null}
              {p.recipient.city ? <KeyValue label={t('pay.city')} value={p.recipient.city} /> : null}
              <KeyValue label={t('pay.recipient')} value={t(`pay.verification.${p.recipient.verification}`)} />
              {p.billNumber ? <KeyValue label={t('pay.billNumber')} value={p.billNumber} /> : null}
              {!sameCurrency ? <KeyValue label={t('pay.estimated')} value={formatMoney(p.convertedAmountMinor, p.homeCurrency, { code: true })} hint={`${t('pay.fxMarkup', { pct: bpsToPercent(p.fxMarkupBps) })}: ${formatMoney(p.fxMarkupMinor, p.homeCurrency)} · ${t('pay.rateAsOf', { time: formatDateTime(p.rateTimestamp) })}`} /> : null}
              <KeyValue label={t('receipt.authorisedBy')} value={p.authMethod === 'biometric' ? t('receipt.biometric') : t('receipt.passcode')} />
              <Text variant="caption" color="textFaint" style={{ marginTop: space.xs }}>{t('receipt.footer')}</Text>
            </View>
          ) : null}
          <Button label={more ? t('pay.hideDetails') : t('pay.details')} variant="ghost" size="md" onPress={() => setMore((x) => !x)} testID="receipt-toggle-details" />
        </View>
      </Card>

      {actionError ? <View style={{ marginTop: space.lg }}><Notice tone="danger" body={actionError} /></View> : null}
      {saved ? <View style={{ marginTop: space.lg }}><Notice tone="success" body={t('receipt.saved')} /></View> : null}
      <View style={{ marginTop: space.lg, gap: space.sm }}>
        <Segmented testID="receipt-layout" value={layout} onChange={setLayout} options={[{ value: 'a4', label: t('receipt.standard') }, { value: 'compact', label: t('receipt.compact') }]} />
        <Button label={t('result.shareReceipt')} icon="share" onPress={() => setSharing(true)} testID="receipt-share" />
        <View style={{ flexDirection: narrow ? 'column' : 'row', gap: space.sm }}>
          <View style={narrow ? undefined : { flex: 1 }}><Button label={t('result.savePdf')} icon="download" variant="outline" size="md" loading={busy === 'save'} onPress={() => void run('save', () => saveReceipt(p.id, lang, layout))} testID="receipt-save" /></View>
          <View style={narrow ? undefined : { flex: 1 }}><Button label={t('receipt.print')} icon="printer" variant="outline" size="md" loading={busy === 'print'} onPress={() => void run('print', () => printReceipt(p.id, lang, layout))} testID="receipt-print" /></View>
        </View>
        <Button label={t('receipt.reportProblem')} icon="alert-circle" variant="ghost" size="md" onPress={() => router.push(`/support?paymentId=${p.id}&ref=${p.reference}`)} testID="receipt-report" />
      </View>

      <Section title={t('receipt.timeline')}>
        <Card>
          {(data?.timeline ?? []).map((e, i, a) => (
            <View key={i} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
              <View style={{ alignItems: 'center' }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, marginTop: 6, backgroundColor: i === a.length - 1 ? theme.color.text : theme.color.border }} />
                {i < a.length - 1 ? <View style={{ width: 1.5, height: 24, backgroundColor: theme.color.border }} /> : null}
              </View>
              <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text variant="caption" weight="semibold">{e.state.replace(/_/g, ' ')}</Text>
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
      <View style={{ height: radius.sm }} />
      <ShareReceiptSheet paymentId={p.id} visible={sharing} onClose={() => setSharing(false)} pdfLayout={layout} />
    </Screen>
  );
}
