import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, formatMoney, toMinor, type QuoteDto } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { bpsToPercent, formatDateTime, networkName } from '@/features/format';
import { payFlow } from '@/features/payFlow';
import { errorMessage } from '@/i18n';
import { ApiError, api, newIdempotencyKey, useSession } from '@/lib/api';
import { biometricStepUp, biometricSupport, isBiometricEnabled, passcodeStepUp } from '@/lib/biometrics';
import { haptic } from '@/lib/haptics';
import { invalidate, useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { AmountPad, AnimatedValue, Badge, Button, Card, Divider, Header, Icon, Initials, KeyValue, Notice, PasscodePad, Screen, Sheet, Tap, Text, type CardLike } from '@/ui';

type CardRow = CardLike & { id: string };

const sym = (c: string) => (c === 'USD' ? 'US$' : CURRENCIES[c as keyof typeof CURRENCIES]?.symbol ?? c);
/** Typed amount with thousands separators, keeping exactly what was typed after the decimal point. */
export function groupTyped(text: string): string {
  if (!text) return '0';
  const [whole = '0', frac] = text.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac !== undefined ? `.${frac}` : '');
}
/**
 * The rate in the direction people read it. Riel rates are tiny per unit, so for KHR payments we
 * show "A$1 ≈ ៛2,684" (display only — the charged total always comes from the server quote).
 */
export function rateLine(q: QuoteDto): string {
  if (q.transactionCurrency === 'KHR') {
    const perHome = 1 / Number(q.customerRate);
    return `${sym(q.homeCurrency)}1 ≈ ៛${Math.round(perHome).toLocaleString('en-US')}`;
  }
  return `${sym(q.transactionCurrency)}1 = ${sym(q.homeCurrency)}${q.customerRate}`;
}

/** Recipient summary with verification status; technical QR fields are behind "Decoded from QR". */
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
    <View testID="recipient-card">
      <Tap onPress={() => setOpen((x) => !x)} testID="recipient-details-toggle" accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Initials name={d.merchantName} size={48} inverted />
        <View style={{ flex: 1, gap: 3 }}>
          <Text variant="h3" numberOfLines={2} testID="recipient-name">{d.merchantName}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <View testID={`recipient-verification-${v}`}><Badge label={t(`pay.verification.${v}`)} tone={tone} icon={v === 'verified' ? 'check-circle' : v === 'demo_recipient' ? 'info' : 'alert-triangle'} /></View>
            {d.institution ? <Text variant="caption" color="textMuted" numberOfLines={1}>{d.institution}</Text> : null}
          </View>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color="textMuted" />
      </Tap>
      {v === 'unverified' ? <Text variant="caption" color="warning" style={{ marginTop: space.sm }}>{t('pay.verificationNote.unverified')}</Text> : null}
      {open ? (
        <View style={{ marginTop: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: theme.color.surfaceAlt }}>
          <Text variant="overline" color="textMuted" style={{ marginBottom: 2 }}>{t('pay.decodedFromQr')}</Text>
          {v !== 'unverified' ? <Text variant="caption" color="textMuted">{t(`pay.verificationNote.${v}`)}</Text> : null}
          <KeyValue label={t('pay.account')} value={d.bakongAccountId} />
          {d.institution ? <KeyValue label={t('pay.bank')} value={d.institution} /> : null}
          {d.merchantCity ? <KeyValue label={t('pay.city')} value={d.merchantCity} /> : null}
          <KeyValue label={t('pay.qrType')} value={d.pointOfInitiation === 'dynamic' ? t('pay.dynamicQr') : t('pay.staticQr')} />
          {d.billNumber ? <KeyValue label={t('pay.billNumber')} value={d.billNumber} /> : null}
          {d.storeLabel ? <KeyValue label={t('pay.store')} value={d.storeLabel} /> : null}
          {d.terminalLabel ? <KeyValue label={t('pay.terminal')} value={d.terminalLabel} /> : null}
          {d.purposeOfTransaction ? <KeyValue label={t('pay.purpose')} value={d.purposeOfTransaction} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Scan → [this screen] → Face ID / passcode → result.
 * Amount entry and confirmation are one screen. Every number shown comes from a server quote,
 * refreshed as the amount changes; the client never computes a price it charges.
 */
export default function Pay() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const homeCurrency = useSession((s) => s.user?.homeCurrency);
  const { payload, summary, quote } = payFlow.use((s) => s);
  const cards = useApi<{ cards: (CardRow & { billingCurrency?: string | null })[] }>('/v1/cards');
  const [cardId, setCardId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [cardSheet, setCardSheet] = useState(false);
  const [bio, setBio] = useState<'face' | 'fingerprint' | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const [code, setCode] = useState('');
  const [passError, setPassError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const submitting = useRef(false);
  const pendingDuplicate = useRef(false);
  const latest = useRef(0);

  useEffect(() => {
    if (!cardId && cards.data?.cards.length) setCardId((cards.data.cards.find((c) => c.isDefault) ?? cards.data.cards[0]!).id);
  }, [cards.data, cardId]);
  useEffect(() => {
    void (async () => {
      const [enabled, support] = await Promise.all([isBiometricEnabled(), biometricSupport()]);
      if (enabled && support.enrolled) setBio(support.kind === 'face' ? 'face' : 'fingerprint');
    })();
  }, []);

  const d = summary?.decoded;
  const fixed = d ? d.amountMinor !== null : false;
  const amountMinor = d ? (fixed ? d.amountMinor! : toMinor(text, d.currency) ?? 0) : 0;

  /** Ask the server to price this payment. Out-of-order responses are discarded. */
  const fetchQuote = useCallback(async (): Promise<QuoteDto | null> => {
    if (!payload || !d || !cardId || amountMinor <= 0) return null;
    const ticket = ++latest.current;
    setQuoting(true);
    try {
      const r = await api<{ quote: QuoteDto }>('POST', '/v1/quotes', { qrPayload: payload, cardId, ...(fixed ? {} : { amountMinor }) });
      if (ticket !== latest.current) return null;
      payFlow.set({ quote: r.quote, idempotencyKey: null });
      setQuoteError(null);
      return r.quote;
    } catch (e) {
      if (ticket === latest.current) { payFlow.set({ quote: null }); setQuoteError(errorMessage(e)); }
      return null;
    } finally {
      if (ticket === latest.current) setQuoting(false);
    }
  }, [payload, d, cardId, amountMinor, fixed]);

  useEffect(() => {
    setNotice(null);
    if (amountMinor <= 0) { latest.current++; payFlow.set({ quote: null }); setQuoteError(null); setQuoting(false); return; }
    const timer = setTimeout(() => void fetchQuote(), fixed ? 0 : 350);
    return () => clearTimeout(timer);
  }, [amountMinor, cardId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!payload || !summary || !d) return <Redirect href="/(tabs)" />;

  const card = cards.data?.cards.find((c) => c.id === cardId);
  const q = quote && quote.card.id === cardId && quote.transactionAmountMinor === amountMinor ? quote : null;
  const ready = !!q && !quoting;
  const sameCurrency = q ? q.transactionCurrency === q.homeCurrency : false;

  const submit = async (stepUpToken: string | undefined, confirmDuplicate = false) => {
    const current = payFlow.get().quote;
    if (submitting.current || !current) return;
    submitting.current = true;
    setProcessing(true);
    setError(null);
    setUncertain(false);
    // One key per confirmed attempt, reused on retry: a lost response can never charge twice.
    const key = payFlow.get().idempotencyKey ?? newIdempotencyKey();
    payFlow.set({ idempotencyKey: key });
    try {
      const r = await api<{ payment: { id: string } }>('POST', '/v1/payments', { quoteId: current.id, ...(stepUpToken ? { stepUpToken } : {}), ...(confirmDuplicate ? { confirmDuplicate: true } : {}) }, { 'Idempotency-Key': key });
      invalidate('/v1/payments');
      invalidate('/v1/notifications');
      router.replace(`/pay/result?id=${r.payment.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.isNetwork) { haptic.warning(); setUncertain(true); }
      else if (e instanceof ApiError && e.code === 'DUPLICATE_SUSPECTED') { payFlow.set({ idempotencyKey: null }); setDuplicate(true); }
      else { payFlow.set({ idempotencyKey: null }); haptic.error(); setError(errorMessage(e)); }
    } finally {
      submitting.current = false;
      setProcessing(false);
    }
  };

  /** Make sure the price the customer sees is still valid before asking for Face ID / passcode. */
  const freshQuote = async (): Promise<boolean> => {
    const current = payFlow.get().quote;
    if (current && new Date(current.expiresAt).getTime() - Date.now() > 15_000) return true;
    const next = await fetchQuote();
    if (!next) return false;
    if (current && next.totalChargeMinor !== current.totalChargeMinor) { setNotice(t('pay.priceUpdated')); haptic.warning(); return false; }
    return true;
  };

  const confirm = async (confirmDuplicate = false) => {
    setError(null);
    if (!(await freshQuote())) return;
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

  if (processing) {
    return (
      <Screen scroll={false} testID="pay-processing">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }}>
          <ActivityIndicator size="large" color={theme.color.text} />
          <Text variant="h2">{t('pay.processing')}</Text>
          <Text variant="callout" color="textMuted">{t('pay.processingBody')}</Text>
        </View>
      </Screen>
    );
  }

  const payLabel = q ? t('pay.payTotal', { amount: formatMoney(q.totalChargeMinor, q.homeCurrency) }) : quoting ? t('pay.updating') : t('pay.minAmount');
  const method = bio ? (bio === 'face' ? 'smile' : 'aperture') : 'lock';
  const billingAssumed = card && !card.billingCurrency && homeCurrency;

  return (
    <Screen testID="pay-screen" footer={
      <View style={{ gap: space.sm }}>
        {config?.simulated ? <Text variant="caption" weight="semibold" color="warning" align="center" testID="pay-simulated-note">{t('pay.simShort')}</Text> : null}
        {uncertain ? <Button label={t('pay.checkStatus')} icon="refresh-cw" onPress={() => void submit(undefined)} testID="pay-check-status" /> : (
          <Button label={payLabel} icon={q ? method : undefined} iconColor={theme.dark ? 'onLime' : 'lime'} disabled={!ready} onPress={() => void confirm()} testID="pay-confirm" accessibilityLabel={payLabel} />
        )}
        {bio && !uncertain ? <Button label={t('pay.usePasscode')} variant="ghost" size="md" disabled={!ready} onPress={() => { setCode(''); setPassError(null); pendingDuplicate.current = false; setPassOpen(true); }} /> : null}
      </View>
    } canopyOverlap={fixed && !uncertain && !error && !notice ? 30 : 0} canopy={
      <>
        <Header title={t('pay.title')} onBack={() => router.back()} />
        <View style={{ gap: space.lg }}>
          <RecipientCard />
          <View style={{ alignItems: 'center' }}>
            <Text variant="caption" weight="semibold" color="textMuted">{t('pay.merchantGets')} · {d.currency}</Text>
            <Text variant="hero" tabular testID="pay-amount-display" color={amountMinor > 0 ? 'text' : 'textFaint'} adjustsFontSizeToFit numberOfLines={1}>
              {fixed ? formatMoney(amountMinor, d.currency) : `${CURRENCIES[d.currency].symbol}${groupTyped(text)}`}
            </Text>
            {fixed ? <Text variant="caption" color="textMuted">{t('pay.amountFixed')}</Text> : null}
            {quoteError ? <Text variant="caption" color="danger" align="center" testID="pay-quote-error" style={{ marginTop: space.xs }}>{quoteError}</Text> : null}
          </View>
        </View>
      </>
    }>
      <View style={{ gap: space.lg }}>
        {!fixed ? <AmountPad value={text} onChange={setText} decimals={CURRENCIES[d.currency].decimals} compact /> : null}

        {uncertain ? <Notice tone="warning" title={t('pay.uncertainTitle')} body={t('pay.uncertainBody')} /> : null}
        {error ? <Notice tone="danger" body={error} /> : null}
        {notice ? <Notice tone="info" body={notice} testID="pay-price-updated" /> : null}

        <Card testID="quote-breakdown" style={{ paddingVertical: space.sm }}>
          {sameCurrency ? <KeyValue label={t('pay.rateShort')} value={t('pay.fxMarkupNone')} /> : <KeyValue label={t('pay.rateShort')} value={q ? rateLine(q) : '—'} testID="review-rate" />}
          <KeyValue label={t('pay.feeShort', { pct: q ? bpsToPercent(q.serviceFeeBps) : '—' })} value={q ? formatMoney(q.serviceFeeMinor, q.homeCurrency) : '—'} testID="review-fee" />
          <Divider spacing={space.xs} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.sm }}>
            <Text variant="bodyStrong">{t('pay.cardTotal')}</Text>
            {q ? <AnimatedValue variant="h2" testID="review-total">{formatMoney(q.totalChargeMinor, q.homeCurrency, { code: true })}</AnimatedValue> : quoting ? <ActivityIndicator color={theme.color.textMuted} /> : <Text variant="h2" color="textFaint">—</Text>}
          </View>
        </Card>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {card ? (
            <Tap onPress={() => setCardSheet(true)} testID="pay-card-select" accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon name="credit-card" size={18} color="text" />
              <Text variant="callout" weight="bold">{networkName(card.network)} •••• {card.last4}</Text>
              <Icon name="chevron-down" size={16} color="textMuted" />
            </Tap>
          ) : cards.loading ? <View /> : (
            <Tap onPress={() => router.push('/add-card')} testID="pay-link-card"><Text variant="callout" weight="bold" color="accentText">{t('home.linkCard')}</Text></Tap>
          )}
          <Tap onPress={() => setDetails((x) => !x)} testID="pay-details-toggle" accessibilityRole="button" accessibilityState={{ expanded: details }} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text variant="caption" weight="bold" color="textMuted">{details ? t('pay.hideDetails') : t('pay.details')}</Text>
            <Icon name={details ? 'chevron-up' : 'chevron-down'} size={15} color="textMuted" />
          </Tap>
        </View>

        {details && q ? (
          <View testID="pay-details" style={{ padding: space.md, borderRadius: radius.lg, backgroundColor: theme.color.surfaceAlt }}>
            <KeyValue label={t('pay.merchantGets')} value={formatMoney(q.transactionAmountMinor, q.transactionCurrency, { code: true })} testID="review-amount" />
            {!sameCurrency ? (
              <>
                <KeyValue label={t('pay.midRate')} value={`1 ${q.transactionCurrency} = ${q.midRate} ${q.homeCurrency}`} />
                <KeyValue label={t('pay.fxMarkup', { pct: bpsToPercent(q.fxMarkupBps) })} value={formatMoney(q.fxMarkupMinor, q.homeCurrency)} />
                <KeyValue label={t('pay.estimated')} value={formatMoney(q.convertedAmountMinor, q.homeCurrency, { code: true })} testID="review-converted" />
              </>
            ) : null}
            <Text variant="caption" color="textMuted" style={{ marginTop: space.xs }}>{t('pay.rateAsOf', { time: formatDateTime(q.rateTimestamp) })} · {q.rateSource}</Text>
            {billingAssumed ? <Text variant="caption" color="textMuted" style={{ marginTop: space.xs }}>{t('pay.assumedBilling', { currency: q.homeCurrency })}</Text> : null}
            <Text variant="caption" color="textMuted" style={{ marginTop: space.xs }}>{t('pay.issuerNote', { currency: q.homeCurrency })}</Text>
          </View>
        ) : null}
      </View>

      <Sheet visible={cardSheet} onClose={() => setCardSheet(false)} title={t('pay.selectCard')}>
        {(cards.data?.cards ?? []).map((c, i, a) => (
          <Tap key={c.id} testID={`pay-card-${c.last4}`} onPress={() => { setCardId(c.id); setCardSheet(false); haptic.tap(); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 14, borderBottomWidth: i === a.length - 1 ? 0 : 1, borderBottomColor: theme.color.border }}>
            <Icon name="credit-card" color="text" />
            <View style={{ flex: 1 }}><Text variant="callout" weight="bold">{networkName(c.network)} •••• {c.last4}</Text><Text variant="caption" color="textMuted">{c.funding === 'debit' ? t('cards.debit') : t('cards.credit')}</Text></View>
            {c.id === cardId ? <Icon name="check" color="text" /> : null}
          </Tap>
        ))}
      </Sheet>
      <Sheet visible={passOpen} onClose={() => setPassOpen(false)} title={t('pay.passcodeTitle')} testID="pay-passcode-sheet">
        <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
          {q ? <Text variant="h2" tabular>{formatMoney(q.totalChargeMinor, q.homeCurrency, { code: true })}</Text> : null}
          {passError ? <Text variant="callout" color="danger" align="center">{passError}</Text> : null}
          <PasscodePad value={code} onChange={(v) => { setCode(v); setPassError(null); }} onComplete={onPasscode} error={!!passError} testID="pay" />
        </View>
      </Sheet>
      <Sheet visible={duplicate} onClose={() => setDuplicate(false)} title={t('pay.duplicateTitle')} testID="pay-duplicate-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body" color="textMuted">{t('pay.duplicateBody', { name: d.merchantName })}</Text>
          <Button label={t('pay.payAgain')} onPress={() => { setDuplicate(false); void confirm(true); }} testID="pay-duplicate-confirm" />
          <Button label={t('common.cancel')} variant="secondary" onPress={() => { setDuplicate(false); router.dismissAll(); router.replace('/(tabs)'); }} />
        </View>
      </Sheet>
    </Screen>
  );
}
