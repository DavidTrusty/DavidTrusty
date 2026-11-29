import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';
import { formatMoney } from '@khgopay/core';
import { STATUS_ICON, type PaymentStatus } from '@/features/format';
import { resetPayFlow } from '@/features/payFlow';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { palette, radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, Icon, KeyValue, Notice, Screen, Skeleton, Text } from '@/ui';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Circle pops in, then the tick draws itself. */
function SuccessMark() {
  const scale = useRef(new Animated.Value(0)).current;
  const draw = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.sequence([
      Animated.spring(scale, { toValue: 1, damping: 11, stiffness: 170, useNativeDriver: true }),
      Animated.parallel([
        Animated.timing(draw, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
        Animated.timing(ring, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]),
    ]).start();
  }, [scale, draw, ring]);
  return (
    <View style={{ width: 132, height: 132, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 112, height: 112, borderRadius: 56, borderWidth: 2, borderColor: palette.green400, opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }] }} />
      <Animated.View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: palette.green600, alignItems: 'center', justifyContent: 'center', transform: [{ scale }] }}>
        <Svg width={56} height={56} viewBox="0 0 56 56">
          <AnimatedPath d="M14 29l10 10 19-21" stroke={palette.white} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={48} strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [48, 0] })} />
        </Svg>
      </Animated.View>
    </View>
  );
}

export default function Result() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  // The server is the only source of truth for the outcome. Pending payments are polled.
  const { data, refetch } = useApi<{ payment: any }>(id ? `/v1/payments/${id}` : null, { pollMs: 2500 });
  const p = data?.payment;
  const status = p?.status as PaymentStatus | undefined;
  const announced = useRef<string | null>(null);

  useEffect(() => {
    if (!status || announced.current === status) return;
    announced.current = status;
    if (status === 'succeeded') haptic.success();
    else if (status === 'pending') haptic.light();
    else haptic.error();
  }, [status]);

  const done = () => { resetPayFlow(); router.dismissAll(); router.replace('/(tabs)'); };
  if (!p || !status) {
    return <Screen scroll={false} testID="pay-result-loading"><View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg }}><Skeleton width={104} height={104} radius={52} /><Text variant="callout" color="textMuted">{t('result.checking')}</Text></View></Screen>;
  }
  const tone = status === 'succeeded' ? theme.color.success : status === 'pending' ? theme.color.warning : status === 'refunded' ? theme.color.violet : theme.color.danger;
  const soft = status === 'succeeded' ? theme.color.successSoft : status === 'pending' ? theme.color.warningSoft : status === 'refunded' ? theme.color.violetSoft : theme.color.dangerSoft;
  const body = status === 'succeeded' ? t('result.succeededBody', { name: p.recipient.name }) : status === 'pending' ? t('result.pendingBody') : status === 'declined' ? (p.declineReason ? t(`decline.${p.declineReason}`) : t('result.failedBody')) : status === 'reversed' ? t('result.reversedBody') : status === 'refunded' ? t('result.refundedBody') : p.failureMessage ?? t('result.failedBody');

  return (
    <Screen testID={`pay-result-${status}`} footer={
      <View style={{ gap: space.sm }}>
        <Button label={t('result.viewReceipt')} icon="file-text" variant={status === 'succeeded' ? 'primary' : 'secondary'} onPress={() => { resetPayFlow(); router.replace(`/payment/${p.id}`); }} testID="result-receipt" />
        {status === 'pending' ? <Button label={t('result.refreshStatus')} icon="refresh-cw" variant="secondary" onPress={refetch} testID="result-refresh" /> : null}
        <Button label={t('result.backHome')} variant="ghost" onPress={done} testID="result-home" />
      </View>
    }>
      <View style={{ alignItems: 'center', paddingTop: space.huge, gap: space.md }}>
        {status === 'succeeded' ? <SuccessMark /> : (
          <View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: soft, alignItems: 'center', justifyContent: 'center', marginVertical: 14 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: tone, alignItems: 'center', justifyContent: 'center' }}><Icon name={STATUS_ICON[status]} size={30} color="onAccent" /></View>
          </View>
        )}
        <Text variant="h1" align="center" testID="result-title" accessibilityRole="header" accessibilityLiveRegion="polite">{t(`result.${status}`)}</Text>
        <Text variant="display" tabular align="center" testID="result-amount">{formatMoney(p.transactionAmountMinor, p.transactionCurrency)}</Text>
        <Text variant="body" color="textMuted" align="center" style={{ maxWidth: 340 }}>{body}</Text>
        {p.simulated ? <View style={{ backgroundColor: theme.color.warningSoft, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }} testID="result-simulated"><Text variant="caption" weight="bold" color="warning">{t('result.simulatedTag')}</Text></View> : null}
      </View>
      <Card style={{ marginTop: space.xxl }}>
        <KeyValue label={t('receipt.reference')} value={p.reference} />
        <KeyValue label={t('pay.total')} value={p.charged ? formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true }) : t('receipt.notCharged')} tone={p.charged ? 'text' : 'textMuted'} testID="result-total" />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7 }}>
          <Text variant="callout" color="textMuted">{t('activity.status')}</Text>
          <Badge label={t(`status.${status}`)} tone={status === 'succeeded' ? 'success' : status === 'pending' ? 'warning' : status === 'refunded' ? 'violet' : 'danger'} />
        </View>
      </Card>
      {status === 'pending' ? <View style={{ marginTop: space.lg }}><Notice tone="info" body={t('result.pendingBody')} /></View> : null}
    </Screen>
  );
}
