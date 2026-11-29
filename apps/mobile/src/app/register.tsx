import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { CURRENCIES, isHomeCurrency } from '@khgopay/core';
import { CountrySheet, CurrencySheet, LanguageSheet, SelectField } from '@/features/Pickers';
import { COUNTRIES, NATIONALITY_CURRENCY, type Country } from '@/features/countries';
import { LANGUAGES, deviceLanguageSuggestion, errorMessage } from '@/i18n';
import { adoptSession, api, type SessionUser } from '@/lib/api';
import { biometricSupport, enrolBiometrics, passcodeStepUp, type BiometricSupport } from '@/lib/biometrics';
import { haptic } from '@/lib/haptics';
import { updateSettings, useSettings, type Language } from '@/lib/settings';
import { radius, space, useTheme } from '@/theme';
import { Button, Chip, Field, Header, Icon, Notice, PasscodePad, Screen, Tap, Text } from '@/ui';
import { deviceInfo } from './sign-in';

type Step = 'contact' | 'otp' | 'profile' | 'passcode' | 'confirm' | 'biometric';
const ORDER: Step[] = ['contact', 'otp', 'profile', 'passcode', 'confirm', 'biometric'];

export default function Register() {
  const theme = useTheme();
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const [step, setStep] = useState<Step>('contact');
  const [channel, setChannel] = useState<'email' | 'phone'>('email');
  const [email, setEmail] = useState('');
  const [dial, setDial] = useState<Country>(COUNTRIES[0]!);
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<{ challengeId: string; sandboxOtp?: string } | null>(null);
  const [otp, setOtp] = useState('');
  const [regToken, setRegToken] = useState('');
  const [fullName, setFullName] = useState('');
  const [nationality, setNationality] = useState<Country | null>(null);
  const [currency, setCurrency] = useState('USD');
  const [passcode, setPasscode] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'dial' | 'nationality' | 'currency' | 'language' | null>(null);
  const [bio, setBio] = useState<BiometricSupport | null>(null);

  useEffect(() => {
    // Suggest the device language once, but keep English as the default until the user chooses.
    void biometricSupport().then(setBio);
    void deviceLanguageSuggestion;
  }, []);

  const identifier = channel === 'email' ? email.trim() : `${dial.dial}${phone.replace(/\D/g, '').replace(/^0+/, '')}`;
  const contactValid = channel === 'email' ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) : phone.replace(/\D/g, '').length >= 6;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () => run(async () => {
    const r = await api<{ challengeId: string; sandboxOtp?: string }>('POST', '/v1/auth/register/start', { identifier });
    setChallenge(r);
    setOtp('');
    setStep('otp');
  });
  const verify = (code: string) => run(async () => {
    try {
      const r = await api<{ registrationToken: string }>('POST', '/v1/auth/register/verify', { challengeId: challenge!.challengeId, code });
      setRegToken(r.registrationToken);
      setStep('profile');
    } catch (e) {
      setOtp('');
      throw e;
    }
  });
  const complete = (code: string) => run(async () => {
    if (code !== passcode) {
      setConfirm('');
      setPasscode('');
      setStep('passcode');
      setError(t('auth.passcodeMismatch'));
      return;
    }
    try {
      const r = await api<{ accessToken: string; refreshToken: string; sessionId: string; user: SessionUser }>('POST', '/v1/auth/register/complete', {
        registrationToken: regToken, fullName: fullName.trim(), nationality: nationality!.iso, language, homeCurrency: currency, passcode: code, device: await deviceInfo(),
      });
      await adoptSession(r);
      setStep('biometric');
    } catch (e) {
      setConfirm('');
      setPasscode('');
      setStep('passcode');
      throw e;
    }
  });
  const enableBio = () => run(async () => {
    const token = await passcodeStepUp(passcode);
    await enrolBiometrics(token, t('auth.biometricPromptEnable'));
    router.replace('/(tabs)');
  });

  const back = () => {
    setError(null);
    if (step === 'contact') return router.back();
    if (step === 'biometric') return router.replace('/(tabs)');
    setStep(ORDER[ORDER.indexOf(step) - 1]!);
  };
  const progress = (ORDER.indexOf(step) + 1) / ORDER.length;

  return (
    <Screen testID={`register-${step}`}>
      <Header onBack={step === 'biometric' ? undefined : back} />
      <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.color.border, overflow: 'hidden' }} accessibilityRole="progressbar" accessibilityValue={{ now: Math.round(progress * 100), min: 0, max: 100 }}>
        <View style={{ height: 4, width: `${progress * 100}%`, backgroundColor: theme.color.accent, borderRadius: 2 }} />
      </View>
      <View style={{ marginTop: space.xxl, gap: space.lg }}>
        {error ? <Notice tone="danger" body={error} /> : null}

        {step === 'contact' && (
          <>
            <Text variant="h1">{t('auth.createTitle')}</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Chip label={t('auth.email')} selected={channel === 'email'} onPress={() => setChannel('email')} testID="register-channel-email" />
              <Chip label={t('auth.mobile')} selected={channel === 'phone'} onPress={() => setChannel('phone')} testID="register-channel-phone" />
            </View>
            {channel === 'email' ? (
              <Field label={t('auth.emailLabel')} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" testID="register-email" />
            ) : (
              <Field label={t('auth.mobileLabel')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="register-phone"
                left={<Tap onPress={() => setSheet('dial')} testID="register-dial" accessibilityLabel={t('auth.countryCode')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: space.sm, borderRightWidth: 1, borderRightColor: theme.color.border }}>
                  <Text variant="body" weight="medium">{dial.flag} {dial.dial}</Text><Icon name="chevron-down" size={14} color="textFaint" />
                </Tap>} />
            )}
            <Button label={t('auth.sendCode')} disabled={!contactValid} loading={busy} onPress={sendCode} testID="register-send-code" />
          </>
        )}

        {step === 'otp' && (
          <>
            <Text variant="h1">{t('auth.otpTitle')}</Text>
            <Text variant="body" color="textMuted">{t('auth.otpBody', { target: identifier })}</Text>
            {challenge?.sandboxOtp ? <View testID="sandbox-otp" accessibilityLabel={challenge.sandboxOtp}><Notice tone="warning" title={t('common.simulated')} body={t('auth.otpSandbox', { code: challenge.sandboxOtp })} /></View> : null}
            <View style={{ alignItems: 'center', marginTop: space.md, opacity: busy ? 0.5 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
              <PasscodePad value={otp} onChange={(v) => { setOtp(v); setError(null); }} onComplete={verify} error={!!error} testID="otp" />
            </View>
            <Button label={t('auth.resend')} variant="ghost" onPress={sendCode} />
          </>
        )}

        {step === 'profile' && (
          <>
            <Text variant="h1">{t('auth.profileTitle')}</Text>
            <Field label={t('auth.fullName')} value={fullName} onChangeText={setFullName} autoCapitalize="words" autoCorrect={false} testID="register-name" />
            <SelectField label={t('auth.nationality')} value={nationality ? `${nationality.flag}  ${nationality.name}` : '—'} onPress={() => setSheet('nationality')} testID="register-nationality" />
            <SelectField label={t('auth.homeCurrency')} value={isHomeCurrency(currency) ? `${CURRENCIES[currency].flag}  ${currency} · ${CURRENCIES[currency].name}` : currency} onPress={() => setSheet('currency')} testID="register-currency" />
            <Text variant="caption" color="textFaint" style={{ marginTop: -8 }}>{t('auth.homeCurrencyHint')}</Text>
            <SelectField label={t('auth.language')} value={LANGUAGES.find((l) => l.code === language)!.nativeName} onPress={() => setSheet('language')} testID="register-language" />
            <Button label={t('common.continue')} disabled={fullName.trim().length < 2 || !nationality} onPress={() => { setError(null); setStep('passcode'); }} testID="register-profile-continue" />
          </>
        )}

        {(step === 'passcode' || step === 'confirm') && (
          <>
            <Text variant="h1">{step === 'passcode' ? t('auth.passcodeTitle') : t('auth.passcodeConfirmTitle')}</Text>
            <Text variant="body" color="textMuted">{t('auth.passcodeBody')}</Text>
            <View style={{ alignItems: 'center', marginTop: space.lg, opacity: busy ? 0.5 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
              {step === 'passcode' ? (
                <PasscodePad key="p1" value={passcode} onChange={(v) => { setPasscode(v); setError(null); }} onComplete={() => setTimeout(() => setStep('confirm'), 150)} testID="newpass" />
              ) : (
                <PasscodePad key="p2" value={confirm} onChange={setConfirm} onComplete={complete} testID="confirmpass" />
              )}
            </View>
          </>
        )}

        {step === 'biometric' && (
          <View style={{ alignItems: 'center', gap: space.lg, marginTop: space.xxl }}>
            <View style={{ width: 96, height: 96, borderRadius: radius.xxl, backgroundColor: theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={bio?.kind === 'fingerprint' ? 'aperture' : 'smile'} size={44} color="accentText" />
            </View>
            <Text variant="h1" align="center">{t('auth.biometricTitle')}</Text>
            <Text variant="body" color="textMuted" align="center">{bio?.enrolled ? (bio.kind === 'face' ? t('auth.biometricBodyFace') : t('auth.biometricBodyFinger')) : bio?.reason === 'expo_go_ios' ? t('auth.biometricExpoGo') : t('auth.biometricUnavailable')}</Text>
            <View style={{ alignSelf: 'stretch', gap: space.sm, marginTop: space.lg }}>
              {bio?.enrolled ? <Button label={t('auth.enableBiometric')} loading={busy} onPress={enableBio} testID="register-enable-bio" /> : null}
              <Button label={bio?.enrolled ? t('auth.notNow') : t('common.continue')} variant={bio?.enrolled ? 'ghost' : 'primary'} onPress={() => router.replace('/(tabs)')} testID="register-finish" />
            </View>
          </View>
        )}
      </View>

      <CountrySheet visible={sheet === 'dial'} showDial onClose={() => setSheet(null)} onPick={setDial} />
      <CountrySheet visible={sheet === 'nationality'} onClose={() => setSheet(null)} onPick={(c) => { setNationality(c); setCurrency(NATIONALITY_CURRENCY[c.iso] ?? 'USD'); }} />
      <CurrencySheet visible={sheet === 'currency'} selected={currency} onClose={() => setSheet(null)} onPick={setCurrency} />
      <LanguageSheet visible={sheet === 'language'} selected={language} onClose={() => setSheet(null)} onPick={(l: Language) => updateSettings({ language: l })} />
    </Screen>
  );
}
