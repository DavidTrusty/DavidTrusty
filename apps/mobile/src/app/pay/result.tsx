import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';
import { formatMoney } from '@khgopay/core';
import { DemoNotice, DemoStamp } from '@/features/DemoStamp';
import { STATUS_ICON, formatDateTime, type PaymentStatus } from '@/features/format';
import { resetPayFlow } from '@/features/payFlow';
import { ShareReceiptSheet } from '@/features/ShareReceipt';
import { saveReceipt } from '@/features/receipt';
import { errorMessage } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { useSettings } from '@/lib/settings';
import { palette, radius, space, useReducedMotion, useTheme } from '@/theme';
import { Badge, Button, Card, Icon, KeyValue, Notice, Screen, Skeleton, Tap, Text } from '@/ui';

/**
 * Lime disc springs in, a soft ring ripples out, the tick pops. Transform/opacity only (native
 * driver, 60 fps). With reduced motion the final state is shown immediately.
 */
function SuccessMark() {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const tick = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const ring = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, damping: 12, stiffness: 180, useNativeDriver: true }),
      Animated.sequence([Animated.delay(170), Animated.spring(tick, { toValue: 1, damping: 9, stiffness: 240, useNativeDriver: true })]),
      Animated.sequence([Animated.delay(170), Animated.timing(ring, { toValue: 1, duration: 800, easing: Easing.out(Easing.quad), useNativeDriver: true })]),
    ]).start();
  }, [scale, tick, ring, reduced]);
  return (
    <View style={{ width: 150, height: 150, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: palette.lime, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.55] }) }] }} />
      <Animated.View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: palette.lime, alignItems: 'center', justifyContent: 'center', transform: [{ scale }] }}>
        <Animated.View testID="success-tick" style={{ opacity: tick, transform: [{ scale: tick.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }}>
          <Svg width={60} height={60} viewBox="0 0 56 56"><Path d="M14 29l10 10 19-21" stroke={palette.obsidian} strokeWidth={5.5} strokeLinecap="round" strokeLinejoin="round" fill="none" /></Svg>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

export default function Result() {
  const theme = useTheme();
  const { t } = useTranslation();
  const narrow = useWindowDimensions().width < 360;
  const lang = useSettings((s) => s.language);
  const { id } = useLocalSearchParams<{ id: string }>();
  // The server is the only source of truth for the outcome. Pending payments are polled.
  const { data, refetch } = useApi<{ payment: any }>(id ? `/v1/payments/${id}` : null, { pollMs: 2500 });
  const p = data?.payment;
  const status = p?.status as PaymentStatus | undefined;
  const announced = useRef<string | null>(null);
  const [busy, setBusy] = useState<'save' | null>(null);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!status || announced.current === status) return;
    announced.current = status;
    if (status === 'succeeded') haptic.success();
    else if (status === 'pending') haptic.light();
    else haptic.error();
  }, [status]);

  const done = () => { resetPayFlow(); router.dismissAll(); router.replace('/(tabs)'); };
  const act = async (kind: 'save') => {
    setBusy(kind);
    setError(null);
    try { await saveReceipt(p.id, lang); } catch (e) { setError(e instanceof Error && !(e as any).code ? e.message : errorMessage(e)); } finally { setBusy(null); }
  };

  if (!p || !status) {
    return <Screen scroll={false} testID="pay-result-loading"><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }}><Skeleton width={120} height={120} radius={60} /><Text variant="callout" color="textMuted">{t('result.checking')}</Text></View></Screen>;
  }
  const ok = status === 'succeeded';
  const title = ok && p.simulated ? t('result.simulated') : t(`result.${status}`);
  const tone = status === 'pending' ? theme.color.warning : status === 'refunded' ? theme.color.violet : theme.color.danger;
  const soft = status === 'pending' ? theme.color.warningSoft : status === 'refunded' ? theme.color.violetSoft : theme.color.dangerSoft;
  const body = ok ? p.recipient.name : status === 'pending' ? t('result.pendingBody') : status === 'declined' ? (p.declineReason ? t(`decline.${p.declineReason}`) : t('result.failedBody')) : status === 'reversed' ? t('result.reversedBody') : status === 'refunded' ? t('result.refundedBody') : p.failureMessage ?? t('result.failedBody');

  return (
    <Screen testID={`pay-result-${status}`} footer={
      <View style={{ gap: space.sm }}>
        {ok || status === 'refunded' ? (
          <View style={{ flexDirection: narrow ? 'column' : 'row', gap: space.sm }}>
            <View style={narrow ? undefined : { flex: 1 }}><Button label={t('result.shareReceipt')} icon="share" variant="outline" size="md" onPress={() => setSharing(true)} testID="result-share" /></View>
            <View style={narrow ? undefined : { flex: 1 }}><Button label={t('result.savePdf')} icon="download" variant="outline" size="md" loading={busy === 'save'} onPress={() => void act('save')} testID="result-save" /></View>
          </View>
        ) : null}
        {status === 'pending' ? <Button label={t('result.refreshStatus')} icon="refresh-cw" variant="secondary" onPress={refetch} testID="result-refresh" /> : null}
        <Button label={t('result.done')} onPress={done} testID="result-home" />
      </View>
    } canopyOverlap={30} canopy={
      <View style={{ alignItems: 'center', paddingTop: space.lg, gap: space.sm }}>
        {ok ? <SuccessMark /> : (
          <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: soft, alignItems: 'center', justifyContent: 'center', marginVertical: 15 }}>
            <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: tone, alignItems: 'center', justifyContent: 'center' }}><Icon name={STATUS_ICON[status]} size={32} color="onBrand" /></View>
          </View>
        )}
        <View style={{ marginTop: space.sm }}>
          <Badge center strong label={title.toUpperCase()} tone={ok ? (p.simulated ? 'warning' : 'success') : status === 'pending' ? 'warning' : status === 'refunded' ? 'violet' : 'danger'} />
        </View>
        <Text variant="hero" tabular align="center" testID="result-amount" adjustsFontSizeToFit numberOfLines={1}>{formatMoney(p.transactionAmountMinor, p.transactionCurrency)}</Text>
        <Text variant="h3" align="center" testID="result-title" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ maxWidth: 340 }}>{ok ? p.recipient.name : t(`result.${status}`)}</Text>
        {!ok ? <Text variant="callout" color="textMuted" align="center" style={{ maxWidth: 340 }}>{body}</Text> : null}
        <Text variant="caption" color="textMuted">{formatDateTime(p.createdAt)}</Text>
        {p.simulated ? <DemoStamp /> : null}
      </View>
    }>
      <Card style={{ paddingVertical: space.xs }}>
        <KeyValue label={t('pay.cardTotal')} value={p.charged ? `${formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true })}` : t('receipt.notCharged')} tone={p.charged ? 'text' : 'textMuted'} testID="result-total" />
        <KeyValue label={t('receipt.reference')} value={p.reference} />
      </Card>
      {p.simulated ? <View style={{ marginTop: space.md }} testID="result-simulated"><DemoNotice /></View> : null}
      {status === 'pending' ? <View style={{ marginTop: space.md }}><Notice tone="info" body={t('result.pendingBody')} /></View> : null}
      {error ? <View style={{ marginTop: space.md }}><Notice tone="danger" body={error} /></View> : null}
      <Tap onPress={() => { resetPayFlow(); router.replace(`/payment/${p.id}`); }} testID="result-receipt" style={{ alignSelf: 'center', marginTop: space.lg, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text variant="caption" weight="bold" color="accentText">{t('result.viewReceipt')}</Text><Icon name="chevron-right" size={15} color="accentText" />
      </Tap>
      <View style={{ height: radius.sm }} />
      <ShareReceiptSheet paymentId={p.id} visible={sharing} onClose={() => setSharing(false)} />
    </Screen>
  );
}
