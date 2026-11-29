import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney, type CurrencyCode } from '@khgopay/core';
import { radius, space, useTheme } from '@/theme';
import { Badge, Icon, Tap, Text } from '@/ui';
import { CATEGORY_ICON, STATUS_ICON, STATUS_TONE, formatTime, type PaymentStatus } from './format';

export interface PaymentItem {
  id: string; reference: string; status: PaymentStatus; simulated: boolean; createdAt: string; category: string; charged: boolean;
  recipient: { name: string; city: string | null }; transactionCurrency: CurrencyCode; transactionAmountMinor: number; homeCurrency: CurrencyCode; totalChargeMinor: number;
  card: { network: string; last4: string };
}

export function PaymentRow({ p, onPress, last }: { p: PaymentItem; onPress: () => void; last?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation();
  const muted = p.status !== 'succeeded' && p.status !== 'pending';
  return (
    <Tap onPress={onPress} testID={`payment-row-${p.reference}`} accessibilityRole="button"
      accessibilityLabel={`${p.recipient.name}, ${formatMoney(p.transactionAmountMinor, p.transactionCurrency, { code: true })}, ${t(`status.${p.status}`)}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, borderBottomWidth: last ? 0 : 1, borderBottomColor: theme.color.border }}>
      <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={CATEGORY_ICON[p.category] ?? 'shopping-bag'} size={19} color="accentText" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="callout" weight="semibold" numberOfLines={1} style={{ fontSize: 15 }}>{p.recipient.name}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text variant="caption" color="textMuted">{formatTime(p.createdAt)} · {t(`category.${p.category}`, { defaultValue: p.category })}</Text>
          {p.status !== 'succeeded' ? <Badge label={t(`status.${p.status}`)} tone={STATUS_TONE[p.status]} icon={STATUS_ICON[p.status]} /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text variant="callout" weight="semibold" tabular color={muted ? 'textMuted' : 'text'} style={{ fontSize: 15, textDecorationLine: muted ? 'line-through' : 'none' }}>
          {formatMoney(p.transactionAmountMinor, p.transactionCurrency)}
        </Text>
        <Text variant="caption" color="textFaint" tabular>≈ {formatMoney(p.totalChargeMinor, p.homeCurrency, { code: true })}</Text>
      </View>
    </Tap>
  );
}
