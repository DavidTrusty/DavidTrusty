import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/i18n';
import { refreshUser, session, signOut } from '@/lib/api';
import { biometricSupport, biometricUnlock, isBiometricEnabled, passcodeStepUp } from '@/lib/biometrics';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/theme';
import { Button, PasscodePad, Text } from '@/ui';
import { BrandMark } from './BrandMark';

/** Covers the whole app until the user proves presence with biometrics or their passcode. */
export function LockScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState<'face' | 'fingerprint' | null>(null);

  const unlock = () => {
    haptic.success();
    session.set({ locked: false });
    void refreshUser().catch(() => undefined);
  };
  const tryBiometric = async () => {
    if (await biometricUnlock(t('auth.biometricPromptUnlock'))) unlock();
  };
  useEffect(() => {
    void (async () => {
      const [enabled, support] = await Promise.all([isBiometricEnabled(), biometricSupport()]);
      if (enabled && support.enrolled) {
        setBio(support.kind === 'face' ? 'face' : 'fingerprint');
        void tryBiometric();
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await passcodeStepUp(value); // the server verifies the passcode and applies lockout rules
      unlock();
    } catch (e) {
      setError(errorMessage(e));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID="lock-screen" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: theme.color.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.xl }}>
      <BrandMark size={56} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text variant="h2">{t('auth.unlockTitle')}</Text>
        <Text variant="callout" color={error ? 'danger' : 'textMuted'} align="center">{error ?? t('auth.enterPasscode')}</Text>
      </View>
      <View style={{ opacity: busy ? 0.5 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
        <PasscodePad value={code} onChange={(v) => { setCode(v); setError(null); }} onComplete={submit} error={!!error} onBiometric={bio ? tryBiometric : undefined} biometricIcon={bio === 'face' ? 'smile' : 'aperture'} testID="lock" />
      </View>
      <Button label={t('auth.signOut')} variant="ghost" size="md" onPress={() => void signOut()} />
    </View>
  );
}
