import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, HOME_CURRENCIES } from '@khgopay/core';
import { LANGUAGES } from '@/i18n';
import type { Language } from '@/lib/settings';
import { radius, space, useTheme } from '@/theme';
import { Field, Icon, Row, Sheet, Tap, Text } from '@/ui';
import { COUNTRIES, type Country } from './countries';

export function SelectField({ label, value, onPress, testID }: { label: string; value: string; onPress: () => void; testID?: string }) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text variant="callout" color="textMuted">{label}</Text>
      <Tap onPress={onPress} testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}
        style={{ minHeight: 54, borderRadius: radius.lg, borderWidth: 1.5, borderColor: theme.color.border, backgroundColor: theme.color.surface, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="body" weight="medium">{value}</Text>
        <Icon name="chevron-down" size={18} color="textFaint" />
      </Tap>
    </View>
  );
}

export function CountrySheet({ visible, onClose, onPick, showDial }: { visible: boolean; onClose: () => void; onPick: (c: Country) => void; showDial?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const list = COUNTRIES.filter((c) => `${c.name} ${c.dial} ${c.iso}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet visible={visible} onClose={onClose} title={showDial ? t('auth.countryCode') : t('auth.nationality')}>
      <Field label={t('auth.searchCountry')} value={q} onChangeText={setQ} autoCorrect={false} />
      <View style={{ marginTop: space.sm }}>
        {list.map((c, i) => (
          <Row key={c.iso} testID={`country-${c.iso}`} title={`${c.flag}  ${c.name}`} right={showDial ? <Text variant="callout" color="textMuted">{c.dial}</Text> : <View />} last={i === list.length - 1}
            onPress={() => { onPick(c); onClose(); setQ(''); }} />
        ))}
      </View>
    </Sheet>
  );
}

export function CurrencySheet({ visible, onClose, onPick, selected }: { visible: boolean; onClose: () => void; onPick: (code: string) => void; selected?: string }) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('auth.homeCurrency')}>
      {HOME_CURRENCIES.map((code, i) => (
        <Row key={code} testID={`currency-${code}`} title={`${CURRENCIES[code].flag}  ${code}`} subtitle={CURRENCIES[code].name} last={i === HOME_CURRENCIES.length - 1}
          right={selected === code ? <Icon name="check" color="accentText" /> : <View />} onPress={() => { onPick(code); onClose(); }} />
      ))}
    </Sheet>
  );
}

export function LanguageSheet({ visible, onClose, onPick, selected }: { visible: boolean; onClose: () => void; onPick: (l: Language) => void; selected?: string }) {
  const { t } = useTranslation();
  return (
    <Sheet visible={visible} onClose={onClose} title={t('auth.language')}>
      {LANGUAGES.map((l, i) => (
        <Row key={l.code} testID={`language-${l.code}`} title={l.nativeName} subtitle={l.name} last={i === LANGUAGES.length - 1}
          right={selected === l.code ? <Icon name="check" color="accentText" /> : <View />} onPress={() => { onPick(l.code); onClose(); }} />
      ))}
    </Sheet>
  );
}
