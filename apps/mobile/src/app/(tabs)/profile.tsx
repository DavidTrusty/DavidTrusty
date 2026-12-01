import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, formatMoney, isCurrency } from '@khgopay/core';
import { AppUpdatesPanel, useInstalledVersionLabel } from '@/features/AppUpdates';
import { CurrencySheet, LanguageSheet } from '@/features/Pickers';
import { ServerAddressForm } from '@/features/ServerAddress';
import { useConfig } from '@/features/config';
import { initials } from '@/features/format';
import { LANGUAGES, errorMessage } from '@/i18n';
import { api, apiBaseUrl, refreshUser, signOut, useSession } from '@/lib/api';
import { biometricSupport, disableBiometrics, enrolBiometrics, isBiometricEnabled, passcodeStepUp, type BiometricSupport } from '@/lib/biometrics';
import { invalidate } from '@/lib/query';
import { updateSettings, useSettings } from '@/lib/settings';
import { canopyTheme, space, useTheme } from '@/theme';
import { Badge, Button, Card, Icon, Notice, PasscodePad, Row, Screen, Section, Segmented, Sheet, Tap, Text, Toggle } from '@/ui';

let patchQueue: Promise<void> = Promise.resolve();

export default function Profile() {
  const theme = useTheme();
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  const { config } = useConfig();
  const language = useSettings((s) => s.language);
  const appearance = useSettings((s) => s.appearance);
  const [sheet, setSheet] = useState<'language' | 'currency' | 'passcode' | 'tips' | 'server' | 'updates' | null>(null);
  const versionLabel = useInstalledVersionLabel();
  useSettings((s) => s.apiUrlOverride); // re-render the server row when the address changes
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [bioOn, setBioOn] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void biometricSupport().then(setSupport);
    void isBiometricEnabled().then(setBioOn);
  }, []);
  if (!user) return <Screen><View /></Screen>;
  const verified = user.kycStatus === 'approved';
  const limits = config?.limits;
  // Profile updates are applied strictly in order so a slow earlier request can never overwrite a later choice.
  const patch = (body: object) => {
    patchQueue = patchQueue.then(async () => {
      try {
        await api('PATCH', '/v1/me', body);
        await refreshUser();
        invalidate('/v1/rates');
      } catch (e) {
        setError(errorMessage(e));
      }
    });
    return patchQueue;
  };
  const toggleBio = async (on: boolean) => {
    setError(null);
    if (!on) {
      await disableBiometrics();
      return setBioOn(false);
    }
    setCode('');
    setSheet('passcode');
  };
  const onPasscode = async (value: string) => {
    try {
      const token = await passcodeStepUp(value);
      setSheet(null);
      setBioOn(await enrolBiometrics(token, t('auth.biometricPromptEnable')));
    } catch (e) {
      setCode('');
      setError(errorMessage(e));
      setSheet(null);
    }
  };
  const kycTone = { approved: 'success', pending_review: 'info', in_progress: 'warning', not_started: 'warning', rejected: 'danger' } as const;
  const cur = isCurrency(user.homeCurrency) ? CURRENCIES[user.homeCurrency] : null;

  return (
    <Screen testID="profile-screen" canopy={
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.xl }}>
        <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: canopyTheme(theme.dark).color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="h2" color="onBrand">{initials(user.fullName)}</Text>
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="h2" testID="profile-name" numberOfLines={1}>{user.fullName}</Text>
          <Text variant="caption" color="textMuted" numberOfLines={1}>{user.email ?? user.phone}</Text>
          <Badge label={t(`profile.kyc.${user.kycStatus}`)} tone={kycTone[user.kycStatus]} icon="shield" />
        </View>
      </View>
    }>
      {error ? <View style={{ marginTop: space.lg }}><Notice tone="danger" body={error} /></View> : null}
      {!verified ? (
        <Tap onPress={() => router.push('/kyc')} testID="home-kyc" style={{ marginTop: space.lg }}>
          <Notice tone={user.kycStatus === 'pending_review' ? 'info' : 'warning'} icon="shield" title={user.kycStatus === 'pending_review' ? t('home.verifyPending') : t('home.verifyTitle')} body={t('home.verifyBody')} />
        </Tap>
      ) : null}

      <Section title={t('profile.account')}>
        <Card style={{ paddingVertical: 0 }}>
          <Row icon="credit-card" title={t('profile.cards')} onPress={() => router.push('/cards')} testID="profile-cards" />
          <Row icon="dollar-sign" title={t('profile.currency')} subtitle={cur ? `${cur.flag}  ${user.homeCurrency} · ${cur.name}` : user.homeCurrency} onPress={() => setSheet('currency')} testID="profile-currency" />
          <Row icon="globe" title={t('profile.language')} subtitle={LANGUAGES.find((l) => l.code === language)?.nativeName} onPress={() => setSheet('language')} testID="profile-language" />
          <Row icon="shield" title={t('profile.identity')} subtitle={t(`profile.kyc.${user.kycStatus}`)} onPress={() => router.push('/kyc')} testID="profile-kyc" />
          <Row icon="trending-up" title={t('profile.limits')} last right={<View />}
            subtitle={limits ? `${t('profile.perPayment')} ${formatMoney(verified ? limits.perTransactionMaxUsdMinor : limits.unverifiedPerTransactionMaxUsdMinor, 'USD')} · ${t('profile.perDay')} ${formatMoney(verified ? limits.dailyMaxUsdMinor : limits.unverifiedDailyMaxUsdMinor, 'USD')}` : undefined} />
        </Card>
      </Section>

      <Section title={t('profile.security')}>
        <Card style={{ paddingVertical: 0 }}>
          <Row icon="smile" title={t('profile.biometrics')} subtitle={support && !support.enrolled ? (support.reason === 'expo_go_ios' ? t('auth.biometricExpoGo') : t('auth.biometricUnavailable')) : undefined}
            right={<Toggle value={bioOn} disabled={!support?.enrolled} onChange={(v) => void toggleBio(v)} testID="profile-bio-switch" label={t('profile.biometrics')} />} />
          <Row icon="smartphone" title={t('profile.devices')} onPress={() => router.push('/devices')} testID="profile-devices" last />
        </Card>
      </Section>

      <Section title={t('profile.appearance')}>
        <Segmented testID="appearance" value={appearance} onChange={(a) => updateSettings({ appearance: a })}
          options={[{ value: 'system', label: t('profile.system') }, { value: 'light', label: t('profile.light') }, { value: 'dark', label: t('profile.dark') }]} />
      </Section>

      <Section title={t('profile.app')}>
        <Card style={{ paddingVertical: 0 }}>
          <Row icon="server" title={t('server.title')} subtitle={apiBaseUrl()} onPress={() => setSheet('server')} testID="profile-server" />
          <Row icon="download-cloud" title={t('updates.title')} subtitle={versionLabel} onPress={() => setSheet('updates')} testID="profile-updates" last />
        </Card>
      </Section>

      <Section title={t('profile.more')}>
        <Card style={{ paddingVertical: 0 }}>
          <Row icon="pie-chart" title={t('profile.insights')} onPress={() => router.push('/insights')} testID="profile-insights" />
          <Row icon="map" title={t('profile.tips')} onPress={() => setSheet('tips')} testID="profile-tips" />
          <Row icon="help-circle" title={t('profile.support')} onPress={() => router.push('/support')} testID="profile-support" last={config?.environment !== 'demo'} />
          {config?.environment === 'demo' ? <Row icon="tool" title={t('profile.lab')} subtitle={t('profile.labBody')} onPress={() => router.push('/lab')} testID="profile-lab" last /> : null}
        </Card>
      </Section>

      <View style={{ marginTop: space.xxl, gap: space.md }}>
        <Button label={t('profile.signOut')} variant="outline" icon="log-out" onPress={() => void signOut().then(() => router.replace('/welcome'))} testID="profile-signout" />
        <Text variant="caption" color="textFaint" align="center">{t('profile.version', { v: Constants.expoConfig?.version ?? '0.3.0', env: (config?.environment ?? '').toUpperCase() })}</Text>
      </View>

      <LanguageSheet visible={sheet === 'language'} selected={language} onClose={() => setSheet(null)} onPick={(l) => { updateSettings({ language: l }); void patch({ language: l }); }} />
      <CurrencySheet visible={sheet === 'currency'} selected={user.homeCurrency} onClose={() => setSheet(null)} onPick={(c) => void patch({ homeCurrency: c })} />
      <Sheet visible={sheet === 'passcode'} onClose={() => setSheet(null)} title={t('profile.passcodeToEnable')}>
        <View style={{ alignItems: 'center', paddingVertical: space.md }}><PasscodePad value={code} onChange={setCode} onComplete={onPasscode} testID="bio" /></View>
      </Sheet>
      <Sheet visible={sheet === 'server'} onClose={() => setSheet(null)} title={t('server.title')} testID="server-sheet">
        <View style={{ paddingBottom: space.md }}><ServerAddressForm /></View>
      </Sheet>
      <Sheet visible={sheet === 'updates'} onClose={() => setSheet(null)} title={t('updates.title')} testID="updates-sheet">
        <View style={{ paddingBottom: space.md }}><AppUpdatesPanel /></View>
      </Sheet>
      <Sheet visible={sheet === 'tips'} onClose={() => setSheet(null)} title={t('home.tips')} testID="tips-sheet">
        <View style={{ gap: space.lg, paddingBottom: space.md }}>
          {([['dollar-sign', 1], ['user-check', 2], ['map-pin', 3], ['file-text', 4]] as const).map(([icon, n]) => (
            <View key={n} style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.color.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={17} color="text" /></View>
              <View style={{ flex: 1 }}>
                <Text variant="callout" weight="bold">{t(`home.tip${n}Title`)}</Text>
                <Text variant="caption" color="textMuted">{t(`home.tip${n}Body`)}</Text>
              </View>
            </View>
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}
