import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatMoney } from '@khgopay/core';
import { CurrencySheet, LanguageSheet } from '@/features/Pickers';
import { useConfig } from '@/features/config';
import { initials } from '@/features/format';
import { LANGUAGES, errorMessage } from '@/i18n';
import { api, refreshUser, signOut, useSession } from '@/lib/api';
import { biometricSupport, disableBiometrics, enrolBiometrics, isBiometricEnabled, passcodeStepUp, type BiometricSupport } from '@/lib/biometrics';
import { updateSettings, useSettings } from '@/lib/settings';
import { space, useTheme } from '@/theme';
import { Badge, Button, Card, Chip, Notice, PasscodePad, Row, Screen, Section, Sheet, Text } from '@/ui';

let patchQueue: Promise<void> = Promise.resolve();

export default function Profile() {
  const theme = useTheme();
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  const { config } = useConfig();
  const language = useSettings((s) => s.language);
  const appearance = useSettings((s) => s.appearance);
  const [sheet, setSheet] = useState<'language' | 'currency' | 'passcode' | null>(null);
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

  return (
    <Screen testID="profile-screen">
      <View style={{ alignItems: 'center', paddingTop: space.xl, gap: space.sm }}>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: theme.color.brand, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="h1" color="onBrand">{initials(user.fullName)}</Text>
        </View>
        <Text variant="h2" testID="profile-name">{user.fullName}</Text>
        <Text variant="callout" color="textMuted">{user.email ?? user.phone}</Text>
        <Badge center label={t(`profile.kyc.${user.kycStatus}`)} tone={kycTone[user.kycStatus]} icon="shield" />
      </View>
      {error ? <View style={{ marginTop: space.lg }}><Notice tone="danger" body={error} /></View> : null}

      <Section title={t('profile.limits')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          <Row icon="shield" title={t('profile.identity')} subtitle={t(`profile.kyc.${user.kycStatus}`)} onPress={() => router.push('/kyc')} testID="profile-kyc" />
          <Row icon="trending-up" title={t('profile.limits')} last
            subtitle={limits ? `${t('profile.perPayment')}: ${formatMoney(verified ? limits.perTransactionMaxUsdMinor : limits.unverifiedPerTransactionMaxUsdMinor, 'USD')} · ${t('profile.perDay')}: ${formatMoney(verified ? limits.dailyMaxUsdMinor : limits.unverifiedDailyMaxUsdMinor, 'USD')}` : undefined}
            right={<View />} />
        </Card>
      </Section>

      <Section title={t('profile.security')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          <Row icon="smile" title={t('profile.biometrics')} subtitle={support && !support.enrolled ? (support.reason === 'expo_go_ios' ? t('auth.biometricExpoGo') : t('auth.biometricUnavailable')) : undefined}
            right={<Switch value={bioOn} disabled={!support?.enrolled} onValueChange={(v) => void toggleBio(v)} trackColor={{ true: theme.color.accent }} testID="profile-bio-switch" accessibilityLabel={t('profile.biometrics')} />} />
          <Row icon="smartphone" title={t('profile.devices')} onPress={() => router.push('/devices')} testID="profile-devices" last />
        </Card>
      </Section>

      <Section title={t('profile.appearance')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          <Row icon="globe" title={t('profile.language')} subtitle={LANGUAGES.find((l) => l.code === language)?.nativeName} onPress={() => setSheet('language')} testID="profile-language" />
          <Row icon="dollar-sign" title={t('profile.currency')} subtitle={user.homeCurrency} onPress={() => setSheet('currency')} testID="profile-currency" />
          <View style={{ paddingVertical: space.md, gap: space.sm }}>
            <Text variant="callout" style={{ fontSize: 15 }}>{t('profile.appearance')}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {(['system', 'light', 'dark'] as const).map((a) => <Chip key={a} label={t(`profile.${a}`)} selected={appearance === a} onPress={() => updateSettings({ appearance: a })} testID={`appearance-${a}`} />)}
            </View>
          </View>
        </Card>
      </Section>

      <Section title={t('profile.support')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          <Row icon="pie-chart" title={t('profile.insights')} onPress={() => router.push('/insights')} />
          <Row icon="help-circle" title={t('profile.support')} onPress={() => router.push('/support')} testID="profile-support" last={config?.environment !== 'demo'} />
          {config?.environment === 'demo' ? <Row icon="tool" title={t('profile.lab')} subtitle={t('profile.labBody')} onPress={() => router.push('/lab')} testID="profile-lab" last /> : null}
        </Card>
      </Section>

      <View style={{ marginTop: space.xxl, gap: space.md }}>
        <Button label={t('profile.signOut')} variant="danger" icon="log-out" onPress={() => void signOut().then(() => router.replace('/welcome'))} testID="profile-signout" />
        <Text variant="caption" color="textFaint" align="center">{t('profile.version', { v: Constants.expoConfig?.version ?? '0.1.0', env: (config?.environment ?? '').toUpperCase() })}</Text>
      </View>

      <LanguageSheet visible={sheet === 'language'} selected={language} onClose={() => setSheet(null)} onPick={(l) => { updateSettings({ language: l }); void patch({ language: l }); }} />
      <CurrencySheet visible={sheet === 'currency'} selected={user.homeCurrency} onClose={() => setSheet(null)} onPick={(c) => void patch({ homeCurrency: c })} />
      <Sheet visible={sheet === 'passcode'} onClose={() => setSheet(null)} title={t('profile.passcodeToEnable')}>
        <View style={{ alignItems: 'center', paddingVertical: space.md }}><PasscodePad value={code} onChange={setCode} onComplete={onPasscode} testID="bio" /></View>
      </Sheet>
    </Screen>
  );
}
