import { useCallback, useEffect, useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, formatMoney, isCurrency, type CurrencyCode } from '@khgopay/core';
import { formatDateTime } from '@/features/format';
import { convertText, loadFavourites, loadRates, prettyRate, saveFavourites, saveRates, type RateRowDto, type RatesTableDto } from '@/features/ratesCache';
import { api, useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { canopyTheme, fonts, radius, space, useTheme } from '@/theme';
import { Card, Field, Icon, Notice, Screen, Section, Segmented, Sheet, SkeletonList, Tap, Text, AnimatedValue } from '@/ui';

type Base = 'USD' | 'KHR';

export default function Rates() {
  const theme = useTheme();
  const { t } = useTranslation();
  const home = (useSession((s) => s.user?.homeCurrency) ?? 'USD') as CurrencyCode;
  const [base, setBase] = useState<Base>('USD');
  const [table, setTable] = useState<RatesTableDto | null>(null);
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [favs, setFavs] = useState<string[]>([]);
  const [q, setQ] = useState('');
  // Calculator: how much is this in my money? Starts as riel → home currency.
  const [from, setFrom] = useState<CurrencyCode>('KHR');
  const [to, setTo] = useState<CurrencyCode>(home === 'KHR' ? 'USD' : home);
  const [amount, setAmount] = useState('10000');
  const [picker, setPicker] = useState<'from' | 'to' | null>(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const r = await api<RatesTableDto>('GET', `/v1/rates/table?base=${base}`);
      setTable(r);
      setOfflineSince(null);
      void saveRates(r);
    } catch {
      const cached = await loadRates(base);
      if (cached) { setTable(cached.table); setOfflineSince(cached.savedAt); }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [base]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => { void loadFavourites().then(setFavs); }, []);

  const toggleFav = (code: string) => {
    haptic.tap();
    const next = favs.includes(code) ? favs.filter((c) => c !== code) : [...favs, code];
    setFavs(next);
    void saveFavourites(next);
  };

  const result = table ? convertText(table, amount, from, to) : null;
  const rows = table?.currencies ?? [];
  const sections = useMemo(() => {
    const byCode = new Map(rows.map((r) => [r.code as string, r]));
    const query = q.trim().toLowerCase();
    if (query) return [{ title: t('rates.all'), items: rows.filter((r) => `${r.code} ${r.name}`.toLowerCase().includes(query)) }];
    const used = new Set<string>();
    const take = (codes: string[]) => codes.filter((c) => byCode.has(c) && !used.has(c) && used.add(c)).map((c) => byCode.get(c)!);
    return [
      { title: t('rates.yours'), items: take([home]) },
      { title: t('rates.favourites'), items: take(favs) },
      { title: t('rates.featured'), items: take(table?.featured ?? []) },
      { title: t('rates.all'), items: take(rows.map((r) => r.code)) },
    ].filter((s) => s.items.length);
  }, [rows, q, favs, home, table?.featured, t]);

  const pickable = useMemo(() => [table?.base, ...rows.map((r) => r.code)].filter((c): c is CurrencyCode => !!c && isCurrency(c)), [table?.base, rows]);
  const ct = canopyTheme(theme.dark);
  const fromInfo = CURRENCIES[from];
  const toInfo = CURRENCIES[to];

  return (
    <Screen testID="rates-screen" onRefresh={() => void load(true)} refreshing={refreshing} canopy={
      <>
        <View style={{ paddingTop: space.lg, paddingBottom: space.md, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="display" accessibilityRole="header">{t('rates.title')}</Text>
            {table ? <Text variant="caption" color="textMuted" testID="rates-updated">{t('rates.updated', { time: formatDateTime(table.asOf) })}</Text> : null}
          </View>
          <View style={{ width: 132 }}><Segmented testID="rates-base" value={base} onChange={(b) => { setLoading(!table); setBase(b); }} options={[{ value: 'USD', label: 'USD' }, { value: 'KHR', label: 'KHR' }]} /></View>
        </View>

        {offlineSince ? <View style={{ marginBottom: space.md }} testID="rates-offline"><Notice tone="warning" icon="wifi-off" body={t('rates.offline', { time: formatDateTime(offlineSince) })} /></View> : null}
        {table?.stale ? <View style={{ marginBottom: space.md }} testID="rates-stale"><Notice tone="danger" body={t('rates.stale')} /></View> : null}

        {/* Calculator */}
        <Card style={{ padding: 0 }} testID="rates-calculator">
          <View style={{ padding: space.lg, gap: space.xs }}>
            <Tap onPress={() => setPicker('from')} testID="rates-from" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <Text variant="callout" weight="bold">{fromInfo.flag}  {from}</Text><Icon name="chevron-down" size={16} color="textMuted" />
            </Tap>
            <TextInput
              testID="rates-amount" accessibilityLabel={`${t('rates.convert')} ${from}`} value={amount} keyboardType={fromInfo.decimals ? 'decimal-pad' : 'number-pad'}
              onChangeText={(v) => setAmount(v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1'))} selectionColor={ct.color.text}
              style={{ fontFamily: fonts.latin.heavy, fontSize: 34, color: ct.color.text, paddingVertical: 2, letterSpacing: -1, outlineStyle: 'none' } as any}
            />
          </View>
          <View style={{ height: 1, backgroundColor: ct.color.border }} />
          <Tap testID="rates-swap" accessibilityLabel={t('rates.swap')} onPress={() => { haptic.light(); setFrom(to); setTo(from); }}
            style={{ position: 'absolute', right: space.lg, top: '50%', marginTop: -22, width: 44, height: 44, borderRadius: 22, backgroundColor: ct.color.accent, alignItems: 'center', justifyContent: 'center', zIndex: 2 }}>
            <Icon name="repeat" size={18} color="onAccent" />
          </Tap>
          <View style={{ padding: space.lg, gap: space.xs }}>
            <Tap onPress={() => setPicker('to')} testID="rates-to" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
              <Text variant="callout" weight="bold">{toInfo.flag}  {to}</Text><Icon name="chevron-down" size={16} color="textMuted" />
            </Tap>
            <AnimatedValue variant="display" testID="rates-result">{result === null ? '—' : formatMoney(result, to)}</AnimatedValue>
          </View>
        </Card>
        <Text variant="caption" color="textFaint" style={{ marginTop: space.sm }}>{table?.fixed ? t('rates.demo') : t('rates.indicative')}</Text>
      </>
    }>
      <View style={{ marginTop: space.md }}>
        <Field label={t('rates.search')} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="characters" testID="rates-search" left={<Icon name="search" size={18} color="textFaint" />} />
      </View>

      {loading && !table ? <View style={{ marginTop: space.xl }}><SkeletonList rows={6} /></View> : sections.map((s) => (
        <Section key={s.title} title={s.title}>
          <Card style={{ paddingVertical: 0 }}>
            {s.items.map((r, i) => <RateRow key={r.code} r={r} base={base} fav={favs.includes(r.code)} onFav={() => toggleFav(r.code)} last={i === s.items.length - 1}
              onPress={() => { setTo(r.code); if (from === r.code) setFrom(base); haptic.tap(); }} />)}
          </Card>
        </Section>
      ))}

      <Sheet visible={!!picker} onClose={() => setPicker(null)} title={t('rates.choose')} testID="rates-picker">
        {pickable.map((c, i) => (
          <Tap key={c} testID={`rates-pick-${c}`} onPress={() => { if (picker === 'from') { setFrom(c); if (c === to) setTo(from); } else { setTo(c); if (c === from) setFrom(to); } setPicker(null); }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 13, borderBottomWidth: i === pickable.length - 1 ? 0 : 1, borderBottomColor: theme.color.border }}>
            <Text style={{ fontSize: 22 }}>{CURRENCIES[c].flag}</Text>
            <View style={{ flex: 1 }}><Text variant="callout" weight="bold">{c}</Text><Text variant="caption" color="textMuted">{CURRENCIES[c].name}</Text></View>
            {(picker === 'from' ? from : to) === c ? <Icon name="check" color="text" /> : null}
          </Tap>
        ))}
      </Sheet>
    </Screen>
  );
}

function RateRow({ r, base, fav, onFav, onPress, last }: { r: RateRowDto; base: Base; fav: boolean; onFav: () => void; onPress: () => void; last?: boolean }) {
  const theme = useTheme();
  const { t } = useTranslation();
  return (
    <Tap onPress={onPress} testID={`rate-row-${r.code}`} accessibilityLabel={`1 ${base} = ${r.rate} ${r.code}; 1 ${r.code} = ${r.inverse} ${base}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, borderBottomWidth: last ? 0 : 1, borderBottomColor: theme.color.border }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20, lineHeight: 26 }}>{r.flag}</Text></View>
      <View style={{ flex: 1 }}>
        <Text variant="callout" weight="bold">{r.code}</Text>
        <Text variant="caption" color="textMuted" numberOfLines={1}>{r.name}</Text>
      </View>
      <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
        <Text variant="callout" weight="heavy" tabular>{prettyRate(r.rate)}</Text>
        <Text variant="caption" color={r.stale ? 'danger' : 'textFaint'} tabular>{r.stale ? '⚠︎ ' : ''}{t('rates.per', { base })}</Text>
      </View>
      <Tap onPress={onFav} testID={`rate-fav-${r.code}`} accessibilityRole="button" accessibilityLabel={t('rates.favourite')} accessibilityState={{ selected: fav }} hitSlop={10}
        style={{ width: 34, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: fav ? theme.color.lime : 'transparent' }}>
        <Icon name="star" size={16} color={fav ? 'onLime' : 'textFaint'} />
      </Tap>
    </Tap>
  );
}
