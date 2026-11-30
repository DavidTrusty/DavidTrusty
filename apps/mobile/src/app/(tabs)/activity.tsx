import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PaymentRow, type PaymentItem } from '@/features/PaymentRow';
import { dayKey, relativeDay, type PaymentStatus } from '@/features/format';
import { useApi } from '@/lib/query';
import { space } from '@/theme';
import { Button, Card, Chip, EmptyState, Field, Icon, IconButton, Notice, Screen, Sheet, SkeletonList, Text } from '@/ui';

const STATUSES: PaymentStatus[] = ['succeeded', 'pending', 'declined', 'failed', 'reversed', 'refunded'];
type Period = 'any' | '7' | '30';
type Amount = 'any' | 'lt10' | '10to50' | 'gt50';
interface Filters { status: PaymentStatus | null; currency: 'USD' | 'KHR' | null; period: Period; amount: Amount }
const EMPTY: Filters = { status: null, currency: null, period: 'any', amount: 'any' };

export default function Activity() {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [open, setOpen] = useState(false);

  const path = useMemo(() => {
    const p = new URLSearchParams({ limit: '100' });
    if (q.trim()) p.set('q', q.trim());
    if (filters.status) p.set('status', filters.status);
    if (filters.currency) p.set('currency', filters.currency);
    if (filters.period !== 'any') {
      const d = new Date();
      d.setDate(d.getDate() - Number(filters.period));
      d.setHours(0, 0, 0, 0);
      p.set('from', d.toISOString());
    }
    if (filters.amount === 'lt10') p.set('maxUsdMinor', '999');
    if (filters.amount === '10to50') { p.set('minUsdMinor', '1000'); p.set('maxUsdMinor', '5000'); }
    if (filters.amount === 'gt50') p.set('minUsdMinor', '5001');
    return `/v1/payments?${p.toString()}`;
  }, [q, filters]);
  const { data, loading, error, refetch, refreshing } = useApi<{ payments: PaymentItem[] }>(path);
  const active = Object.entries(filters).filter(([k, v]) => v !== (EMPTY as any)[k]).length;

  const groups = useMemo(() => {
    const m = new Map<string, PaymentItem[]>();
    for (const p of data?.payments ?? []) {
      const k = dayKey(p.createdAt);
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()];
  }, [data]);

  return (
    <Screen testID="activity-screen" onRefresh={refetch} refreshing={refreshing} canopy={
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.md, marginBottom: space.md }}>
          <Text variant="h1" accessibilityRole="header">{t('activity.title')}</Text>
          <IconButton name="pie-chart" label={t('activity.insights')} onPress={() => router.push('/insights')} testID="activity-insights" />
        </View>
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label={t('activity.search')} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" testID="activity-search" left={<Icon name="search" size={18} color="textFaint" />} />
          </View>
          <View style={{ marginBottom: 5 }}>
            <IconButton name="sliders" label={t('activity.filters')} badge={active > 0} onPress={() => { setDraft(filters); setOpen(true); }} testID="activity-filters" />
          </View>
        </View>
      </>
    }>
      <View style={{ marginTop: space.md, gap: space.lg }}>
        {loading ? <Card><SkeletonList rows={5} /></Card> : error && !data ? <Notice tone="danger" body={t('common.offline')} /> : groups.length === 0 ? (
          <EmptyState icon="search" title={t('activity.emptyTitle')} body={t('activity.emptyBody')} action={active ? t('activity.clear') : undefined} onAction={() => setFilters(EMPTY)} />
        ) : groups.map(([day, items]) => (
          <View key={day}>
            <Text variant="overline" color="textMuted" style={{ marginBottom: space.sm }}>{relativeDay(items[0]!.createdAt, { today: t('common.today'), yesterday: t('common.yesterday') })}</Text>
            <Card>{items.map((p, i) => <PaymentRow key={p.id} p={p} last={i === items.length - 1} onPress={() => router.push(`/payment/${p.id}`)} />)}</Card>
          </View>
        ))}
      </View>

      <Sheet visible={open} onClose={() => setOpen(false)} title={t('activity.filters')} testID="filters-sheet">
        <FilterGroup label={t('activity.status')}>
          <Chip label={t('activity.all')} selected={!draft.status} onPress={() => setDraft({ ...draft, status: null })} />
          {STATUSES.map((s) => <Chip key={s} testID={`filter-status-${s}`} label={t(`status.${s}`)} selected={draft.status === s} onPress={() => setDraft({ ...draft, status: s })} />)}
        </FilterGroup>
        <FilterGroup label={t('activity.currency')}>
          <Chip label={t('activity.all')} selected={!draft.currency} onPress={() => setDraft({ ...draft, currency: null })} />
          {(['USD', 'KHR'] as const).map((c) => <Chip key={c} testID={`filter-currency-${c}`} label={c} selected={draft.currency === c} onPress={() => setDraft({ ...draft, currency: c })} />)}
        </FilterGroup>
        <FilterGroup label={t('activity.period')}>
          {([['any', 'anyTime'], ['7', 'last7'], ['30', 'last30']] as const).map(([v, k]) => <Chip key={v} label={t(`activity.${k}`)} selected={draft.period === v} onPress={() => setDraft({ ...draft, period: v })} />)}
        </FilterGroup>
        <FilterGroup label={t('activity.amountRange')}>
          {([['any', 'anyAmount'], ['lt10', 'under10'], ['10to50', 'from10to50'], ['gt50', 'over50']] as const).map(([v, k]) => <Chip key={v} label={t(`activity.${k}`)} selected={draft.amount === v} onPress={() => setDraft({ ...draft, amount: v })} />)}
        </FilterGroup>
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg }}>
          <View style={{ flex: 1 }}><Button label={t('activity.clear')} variant="secondary" onPress={() => { setFilters(EMPTY); setOpen(false); }} /></View>
          <View style={{ flex: 2 }}><Button label={t('activity.apply')} onPress={() => { setFilters(draft); setOpen(false); }} testID="filters-apply" /></View>
        </View>
      </Sheet>
    </Screen>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: space.lg }}>
      <Text variant="overline" color="textMuted" style={{ marginBottom: space.sm }}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>{children}</View>
    </View>
  );
}
