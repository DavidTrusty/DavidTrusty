import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useConfig } from '@/features/config';
import { errorMessage } from '@/i18n';
import { adoptSession, api, getDeviceId, type SessionUser } from '@/lib/api';
import { useApi } from '@/lib/query';
import { updateSettings } from '@/lib/settings';
import { space } from '@/theme';
import { Button, Field, Header, Notice, PasscodePad, Row, Screen, Sheet, Text } from '@/ui';

export async function deviceInfo() {
  return { deviceId: await getDeviceId(), deviceName: Platform.OS === 'web' ? 'Web preview' : `${Platform.OS === 'ios' ? 'iPhone / iPad' : 'Android device'}`, platform: Platform.OS as 'ios' | 'android' | 'web' };
}

export default function SignIn() {
  const { t } = useTranslation();
  const { config } = useConfig();
  const [identifier, setIdentifier] = useState('');
  const [step, setStep] = useState<'id' | 'passcode'>('id');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const demo = useApi<{ passcode: string; accounts: { email: string; fullName: string; nationality: string; homeCurrency: string }[] }>(config?.environment === 'demo' ? '/v1/lab/demo-accounts' : null);

  const login = async (id: string, passcode: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ accessToken: string; refreshToken: string; sessionId: string; user: SessionUser }>('POST', '/v1/auth/login', { identifier: id.trim(), passcode, device: await deviceInfo() });
      updateSettings({ language: r.user.language });
      await adoptSession(r);
      router.replace('/(tabs)');
    } catch (e) {
      setError(errorMessage(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="signin-screen">
      <Header onBack={() => (step === 'passcode' ? setStep('id') : router.back())} />
      <View style={{ gap: space.sm, marginTop: space.lg, marginBottom: space.xxl }}>
        <Text variant="h1">{t('auth.signInTitle')}</Text>
        <Text variant="body" color="textMuted">{step === 'id' ? t('auth.signInBody') : t('auth.enterPasscode')}</Text>
      </View>
      {step === 'id' ? (
        <View style={{ gap: space.lg }}>
          <Field label={t('auth.identifier')} hint={t('auth.identifierHint')} value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" testID="signin-identifier" returnKeyType="next" onSubmitEditing={() => identifier.trim().length > 3 && setStep('passcode')} />
          <Button label={t('common.continue')} disabled={identifier.trim().length < 4} onPress={() => setStep('passcode')} testID="signin-continue" />
          {config?.environment === 'demo' ? <Button label={t('onboarding.tryDemo')} variant="ghost" onPress={() => setDemoOpen(true)} testID="signin-demo" /> : null}
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: space.lg, opacity: busy ? 0.5 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
          {error ? <View style={{ alignSelf: 'stretch' }}><Notice tone="danger" body={error} /></View> : null}
          <PasscodePad value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={(v) => void login(identifier, v)} error={!!error} testID="signin" />
          <Text variant="caption" color="textFaint" align="center">{t('auth.forgot')}</Text>
        </View>
      )}
      <Sheet visible={demoOpen} onClose={() => setDemoOpen(false)} title={t('auth.demoAccountsTitle')} testID="demo-accounts-sheet">
        <Text variant="caption" color="textMuted" style={{ marginBottom: space.sm }}>{t('auth.demoAccountsBody')}</Text>
        {(demo.data?.accounts ?? []).map((a, i, arr) => (
          <Row key={a.email} testID={`demo-account-${a.nationality}`} icon="user" title={a.fullName} subtitle={`${a.nationality} · ${a.homeCurrency} · ${a.email}`} last={i === arr.length - 1}
            onPress={() => { setDemoOpen(false); setIdentifier(a.email); void login(a.email, demo.data!.passcode); }} />
        ))}
      </Sheet>
    </Screen>
  );
}
