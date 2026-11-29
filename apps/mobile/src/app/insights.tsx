import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney, type CurrencyCode } from '@khgopay/core';
import { CATEGORY_ICON } from '@/features/format';
import { useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { Card, Chip, EmptyState, Header, Icon, Screen, Section, SkeletonList, Text } from '@/ui';

type Period = 'daily' | 'weekly' | 'monthly';
interface Summary {
  buckets: { bucket: string; currency: CurrencyCode; totalMinor: number; feeMinor: number; count: number }[];
  categories: { category: string; currency: CurrencyCode; totalMinor: number; count: number }[];
}

export default function Insights() {
  const theme = useTheme();
  const { t } = useTranslation();
  const [period, setPeriod] = useState<Period>('daily');
  const { data, loading } = useApi<Summary>(`/v1/payments/summary?period=${period}`);
  // Amounts in different charge currencies are never added together; show the dominant currency.
  const currency = data?.buckets.length ? [...data.buckets].sort((a, b) => b.count - a.count)[0]!.currency : null;
  const buckets = (data?.buckets ?? []).filter((b) => b.currency === currency);
  const cats = (data?.categories ?? []).filter((c) => c.currency === currency);
  const total = buckets.reduce((s, b) => s + b.totalMinor, 0);
  const fees = buckets.reduce((s, b) => s + b.feeMinor, 0);
  const count = buckets.reduce((s, b) => s + b.count, 0);
  const max = Math.max(1, ...buckets.map((b) => b.totalMinor));
  const label = (iso: string) => {
    const d = new Date(iso);
    return period === 'monthly' ? `${d.getMonth() + 1}/${String(d.getFullYear()).slice(-2)}` : `${d.getDate()}/${d.getMonth() + 1}`;
  };
  return (
    <Screen testID="insights-screen">
      <Header title={t('insights.title')} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.lg }}>
        {(['daily', 'weekly', 'monthly'] as const).map((p) => <Chip key={p} label={t(`insights.${p}`)} selected={period === p} onPress={() => setPeriod(p)} testID={`insights-${p}`} />)}
      </View>
      {loading ? <Card><SkeletonList /></Card> : !currency ? <EmptyState icon="pie-chart" title={t('insights.empty')} /> : (
        <>
          <Card>
            <Text variant="caption" color="textMuted">{t('insights.total')}</Text>
            <Text variant="display" tabular testID="insights-total">{formatMoney(total, currency, { code: true })}</Text>
            <Text variant="callout" color="textMuted">{t('insights.payments', { count })} · {t('insights.fees')}: {formatMoney(fees, currency)}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 140, marginTop: space.xl }} accessibilityLabel={t('insights.title')}>
              {buckets.map((b) => (
                <View key={b.bucket} style={{ flex: 1, alignItems: 'center', gap: 4, maxWidth: 48 }}>
                  <View style={{ width: '100%', height: Math.max(4, Math.round((b.totalMinor / max) * 110)), backgroundColor: theme.color.accent, borderRadius: 6 }} accessibilityLabel={`${label(b.bucket)}: ${formatMoney(b.totalMinor, currency)}`} />
                  <Text variant="caption" color="textFaint" style={{ fontSize: 10 }}>{label(b.bucket)}</Text>
                </View>
              ))}
            </View>
          </Card>
          <Section title={t('insights.byCategory')}>
            <Card>
              {cats.map((c, i) => (
                <View key={c.category} style={{ paddingVertical: space.sm, gap: 6, borderBottomWidth: i === cats.length - 1 ? 0 : 1, borderBottomColor: theme.color.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                    <Icon name={CATEGORY_ICON[c.category] ?? 'shopping-bag'} size={16} color="accentText" />
                    <Text variant="callout" style={{ flex: 1 }}>{t(`category.${c.category}`, { defaultValue: c.category })}</Text>
                    <Text variant="callout" weight="semibold" tabular>{formatMoney(c.totalMinor, currency)}</Text>
                  </View>
                  <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: theme.color.surfaceAlt }}>
                    <View style={{ height: 6, borderRadius: radius.pill, backgroundColor: theme.color.accent, width: `${Math.max(3, Math.round((c.totalMinor / Math.max(1, total)) * 100))}%` }} />
                  </View>
                </View>
              ))}
            </Card>
          </Section>
          <Text variant="caption" color="textFaint" style={{ marginTop: space.lg }}>{t('insights.note')}</Text>
        </>
      )}
    </Screen>
  );
}
