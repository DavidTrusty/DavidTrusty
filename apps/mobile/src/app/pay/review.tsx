import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, formatMoney } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { bpsToPercent, formatDateTime, networkName } from '@/features/format';
import { payFlow } from '@/features/payFlow';
import { errorMessage } from '@/i18n';
import { ApiError, api, newIdempotencyKey } from '@/lib/api';
import { biometricStepUp, biometricSupport, isBiometricEnabled, passcodeStepUp } from '@/lib/biometrics';
import { haptic } from '@/lib/haptics';
import { invalidate } from '@/lib/query';
import { space, useTheme } from '@/theme';
import { Badge, Button, Card, Divider, Header, KeyValue, Notice, PasscodePad, Screen, Sheet, Text } from '@/ui';
import { RecipientCard } from './index';

export default function Review() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const { quote, payload } = payFlow.use((s) => s);
  const [now, setNow] = useState(Date.now());
  const [bio, setBio] = useState<'face' | 'fingerprint' | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const [code, setCode] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    void (async () => {
      const [enabled, support] = await Promise.all([isBiometricEnabled(), biometricSupport()]);
      if (enabled && support.enrolled) setBio(support.kind === 'face' ? 'face' : 'fingerprint');
    })();
    return () => clearInterval(timer);
  }, []);
  if (!quote || !payload) return <Redirect href="/(tabs)" />;

  const secondsLeft = Math.max(0, Math.round((new Date(quote.expiresAt).getTime() - now) / 1000));
  const expired = secondsLeft === 0;
  const sameCurrency = quote.transactionCurrency === quote.homeCurrency;

  const refreshQuote = async () => {
    setRefreshing(true);
    setError(null);
    try {
      const fixed = payFlow.get().summary?.decoded.amountMinor !== null;
      const r = await api<{ quote: any }>('POST', '/v1/quotes', { qrPayload: payload, cardId: quote.card.id, ...(fixed ? {} : { amountMinor: quote.transactionAmountMinor }) });
      payFlow.set({ quote: r.quote, idempotencyKey: null });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRefreshing(false);
    }
  };

  /**
   * Submit the payment. The idempotency key is created once per confirmed attempt and kept in the
   * flow store, so if the response is lost and the user retries, the server returns the SAME
   * payment instead of creating a second one.
   */
  const submit = async (stepUpToken: string | undefined, confirmDuplicate = false) => {
    if (submitting.current) return;
    submitting.current = true;
    setProcessing(true);
    setError(null);
    setUncertain(false);
    const key = payFlow.get().idempotencyKey ?? newIdempotencyKey();
    payFlow.set({ idempotencyKey: key });
    try {
      const r = await api<{ payment: { id: string } }>('POST', '/v1/payments', { quoteId: quote.id, ...(stepUpToken ? { stepUpToken } : {}), ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }, { 'Idempotency-Key': key });
      invalidate('/v1/payments');
      invalidate('/v1/notifications');
      router.replace(`/pay/result?id=${r.payment.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.isNetwork) {
        // We do not know whether the server received the request. Never show success or failure here.
        haptic.warning();
        setUncertain(true);
      } else if (e instanceof ApiError && e.code === 'DUPLICATE_SUSPECTED') {
        payFlow.set({ idempotencyKey: null });
        setDuplicate(true);
      } else {
        payFlow.set({ idempotencyKey: null });
        haptic.error();
        setError(errorMessage(e));
      }
    } finally {
      submitting.current = false;
      setProcessing(false);
    }
  };

  const confirm = async (confirmDuplicate = false) => {
    setError(null);
    if (bio) {
      try {
        const token = await biometricStepUp(t('auth.biometricPromptPay'));
        if (token) return submit(token, confirmDuplicate);
      } catch (e) {
        setError(errorMessage(e));
      }
    }
    setCode('');
    setPassError(null);
    pendingDuplicate.current = confirmDuplicate;
    setPassOpen(true);
  };
  const pendingDuplicate = useRef(false);
  const onPasscode = async (value: string) => {
    try {
      const token = await passcodeStepUp(value);
      setPassOpen(false);
      await submit(token, pendingDuplicate.current);
    } catch (e) {
      setPassError(errorMessage(e));
      setCode('');
    }
  };
  /** After an uncertain result: re-send with the SAME key. The server replays, never double-charges. */
  const checkStatus = () => submit(undefined);

  if (processing) {
    return (
      <Screen scroll={false} testID="pay-processing">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }}>
          <ActivityIndicator size="large" color={theme.color.accent} />
          <Text variant="h2">{t('pay.processing')}</Text>
          <Text variant="callout" color="textMuted">{t('pay.processingBody')}</Text>
        </View>
      </Screen>
    );
  }

  const method = bio === 'face' ? t('pay.faceId') : bio === 'fingerprint' ? t('pay.fingerprint') : null;
  return (
    <Screen testID="pay-review-screen" footer={
      uncertain ? <Button label={t('pay.checkStatus')} icon="refresh-cw" onPress={checkStatus} testID="pay-check-status" /> :
      expired ? <Button label={t('pay.refreshQuote')} icon="refresh-cw" loading={refreshing} onPress={refreshQuote} testID="pay-refresh-quote" /> : (
        <View style={{ gap: space.sm }}>
          <Button label={method ? t('pay.confirmWith', { method }) : t('pay.confirmAndPay')} icon={bio ? (bio === 'face' ? 'smile' : 'aperture') : 'lock'} onPress={() => void confirm()} testID="pay-confirm" />
          {bio ? <Button label={t('pay.usePasscode')} variant="ghost" size="md" onPress={() => { setCode(''); setPassError(null); pendingDuplicate.current = false; setPassOpen(true); }} /> : null}
        </View>
      )}>
      <Header title={t('pay.reviewTitle')} onBack={() => router.back()} right={<Badge label={expired ? t('pay.quoteExpired') : t('pay.quoteExpires', { seconds: secondsLeft })} tone={expired ? 'danger' : secondsLeft < 30 ? 'warning' : 'neutral'} icon="clock" />} />
      <View style={{ gap: space.lg }}>
        {uncertain ? <Notice tone="warning" title={t('pay.uncertainTitle')} body={t('pay.uncertainBody')} /> : null}
        {error ? <Notice tone="danger" body={error} /> : null}
        {quote.simulated ? <Notice tone="warning" body={t('pay.simulatedNote')} /> : null}
        <RecipientCard />
        <Card testID="quote-breakdown">
          <View style={{ alignItems: 'center', paddingBottom: space.md }}>
            <Text variant="caption" color="textMuted">{t('pay.amount')}</Text>
            <Text variant="display" tabular testID="review-amount">{formatMoney(quote.transactionAmountMinor, quote.transactionCurrency)}</Text>
            <Text variant="callout" color="textMuted">{t('pay.merchantCurrency')}: {quote.transactionCurrency} · {CURRENCIES[quote.transactionCurrency].name}</Text>
          </View>
          <Divider />
          {!sameCurrency ? (
            <>
              <KeyValue label={t('pay.rate')} value={`1 ${quote.transactionCurrency} = ${quote.customerRate} ${quote.homeCurrency}`} hint={`${t('pay.rateAsOf', { time: formatDateTime(quote.rateTimestamp) })} · ${quote.rateSource}`} testID="review-rate" />
              <KeyValue label={t('pay.midRate')} value={`1 ${quote.transactionCurrency} = ${quote.midRate} ${quote.homeCurrency}`} />
              <KeyValue label={t('pay.fxMarkup', { pct: bpsToPercent(quote.fxMarkupBps) })} value={formatMoney(quote.fxMarkupMinor, quote.homeCurrency)} hint="Included in the estimated cost below" />
            </>
          ) : <KeyValue label={t('pay.rate')} value={t('pay.fxMarkupNone')} />}
          <KeyValue label={t('pay.estimated')} value={formatMoney(quote.convertedAmountMinor, quote.homeCurrency, { code: true })} testID="review-converted" />
          <KeyValue label={t('pay.serviceFee', { pct: bpsToPercent(quote.serviceFeeBps) })} value={formatMoney(quote.serviceFeeMinor, quote.homeCurrency, { code: true })} testID="review-fee" />
          <Divider />
          <KeyValue strong label={t('pay.total')} value={formatMoney(quote.totalChargeMinor, quote.homeCurrency, { code: true })} testID="review-total" />
          <KeyValue label={t('pay.card')} value={`${networkName(quote.card.network)} •••• ${quote.card.last4}`} />
        </Card>
        <Text variant="caption" color="textFaint">{t('pay.issuerNote', { currency: quote.homeCurrency })}</Text>
      </View>

      <Sheet visible={passOpen} onClose={() => setPassOpen(false)} title={t('pay.passcodeTitle')} testID="pay-passcode-sheet">
        <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
          <Text variant="h2" tabular>{formatMoney(quote.totalChargeMinor, quote.homeCurrency, { code: true })}</Text>
          {passError ? <Text variant="callout" color="danger" align="center">{passError}</Text> : null}
          <PasscodePad value={code} onChange={(v) => { setCode(v); setPassError(null); }} onComplete={onPasscode} error={!!passError} testID="pay" />
        </View>
      </Sheet>
      <Sheet visible={duplicate} onClose={() => setDuplicate(false)} title={t('pay.duplicateTitle')} testID="pay-duplicate-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body" color="textMuted">{t('pay.duplicateBody', { name: quote.recipient.name })}</Text>
          <Button label={t('pay.payAgain')} onPress={() => { setDuplicate(false); void confirm(true); }} testID="pay-duplicate-confirm" />
          <Button label={t('common.cancel')} variant="secondary" onPress={() => { setDuplicate(false); router.dismissAll(); router.replace('/(tabs)'); }} />
        </View>
      </Sheet>
    </Screen>
  );
}
