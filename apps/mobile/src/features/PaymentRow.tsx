import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney, type CurrencyCode } from '@khgopay/core';
import { space, useTheme } from '@/theme';
import { Badge, Initials, Tap, Text } from '@/ui';
import { STATUS_ICON, STATUS_TONE, formatTime, relativeDay, type PaymentStatus } from './format';

export interface PaymentItem {
  id: string; reference: string; status: PaymentStatus; simulated: boolean; createdAt: string; category: string; charged: boolean;
  recipient: { name: string; city: string | null }; transactionCurrency: CurrencyCode; transactionAmountMinor: number; homeCurrency: CurrencyCode; totalChargeMinor: number;
  card: { network: string; last4: string };
}

/** One payment: merchant initials, name, when, amount and — only if not successful — its status. */
export function PaymentRow({ p, onPress, last, showDay }: { p: PaymentItem; onPress: () => void; last?: boolean; showDay?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const muted = p.status !== 'succeeded' && p.status !== 'pending';
  const when = showDay ? `${relativeDay(p.createdAt, { today: t('common.today'), yesterday: t('common.yesterday') })} · ${formatTime(p.createdAt)}` : formatTime(p.createdAt);
  return (
    <Tap onPress={onPress} testID={`payment-row-${p.reference}`} accessibilityRole="button"
      accessibilityLabel={`${p.recipient.name}, ${formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true })}, ${t(`status.${p.status}`)}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 13, borderBottomWidth: last ? 0 : 1, borderBottomColor: theme.color.border }}>
      <Initials name={p.recipient.name} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="callout" weight="bold" numberOfLines={1}>{p.recipient.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text variant="caption" color="textMuted">{when}</Text>
          {p.status !== 'succeeded' ? <Badge label={t(`status.${p.status}`)} tone={STATUS_TONE[p.status]} icon={STATUS_ICON[p.status]} /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text variant="callout" weight="heavy" tabular color={muted ? 'textMuted' : 'text'} style={{ textDecorationLine: muted ? 'line-through' : 'none' }}>
          {formatMoney(p.transactionAmountMinor, p.transactionCurrency)}
        </Text>
        <Text variant="caption" color="textMuted" tabular>{formatMoney(p.totalChargeMinor, p.homeCurrency)}</Text>
      </View>
    </Tap>
  );
}
