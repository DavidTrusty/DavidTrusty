import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { DEMO_TEST_CARDS, detectNetwork } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { demoTokeniser, formatExpiry, formatPan } from '@/features/tokenizer';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { invalidate } from '@/lib/query';
import { space } from '@/theme';
import { Button, Card, CardVisual, Field, Header, Notice, Row, Screen, Sheet } from '@/ui';
import { useCardLabels } from './(tabs)/index';

export default function AddCard() {
  const { t } = useTranslation();
  const { config } = useConfig();
  const labels = useCardLabels();
  const [pan, setPan] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState(false);
  const demo = config?.environment === 'demo';
  const digits = pan.replace(/\D/g, '');
  const network = detectNetwork(digits) ?? 'visa';

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      // The card number is exchanged for a token ON THE DEVICE. Only the token is sent to our API.
      const result = await demoTokeniser.tokenise({ pan, expiry, cvc });
      if (!result.ok) {
        haptic.error();
        return setError(t(`cards.${result.reason}`));
      }
      await api('POST', '/v1/cards', { token: result.token, ...(nickname.trim() ? { nickname: nickname.trim() } : {}) });
      // Wipe the form state immediately; nothing typed here is persisted anywhere.
      setPan(''); setExpiry(''); setCvc('');
      invalidate('/v1/cards');
      haptic.success();
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (config && !demo) {
    return <Screen><Header title={t('cards.addTitle')} onBack={() => router.back()} /><Notice tone="info" body={t('cards.productionNote')} /></Screen>;
  }
  return (
    <Screen testID="add-card-screen" footer={<Button label={t('cards.linkCard')} loading={busy} disabled={digits.length < 13 || expiry.length < 5 || cvc.length < 3} onPress={submit} testID="add-card-submit" />}>
      <Header title={t('cards.addTitle')} onBack={() => router.back()} />
      <View style={{ gap: space.lg }}>
        <Notice tone="warning" title={t('common.simulated')} body={t('cards.sandboxOnly')} />
        <View style={{ alignItems: 'center' }}>
          <CardVisual card={{ network, funding: DEMO_TEST_CARDS.find((c) => c.pan === digits)?.funding ?? 'debit', last4: digits.length >= 4 ? digits.slice(-4) : '••••', nickname: nickname || null }} labels={labels} width={300} simulated />
        </View>
        <Button label={t('cards.chooseTest')} icon="list" variant="secondary" onPress={() => setSheet(true)} testID="add-card-choose-test" />
        {error ? <Notice tone="danger" body={error} /> : null}
        <Field label={t('cards.cardNumber')} value={pan} onChangeText={(v) => { setPan(formatPan(v)); setError(null); }} keyboardType="number-pad" autoComplete="off" importantForAutofill="no" testID="add-card-pan" placeholder="0000 0000 0000 0000" />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}><Field label={t('cards.expiry')} value={expiry} onChangeText={(v) => setExpiry(formatExpiry(v))} keyboardType="number-pad" autoComplete="off" testID="add-card-expiry" placeholder="MM/YY" /></View>
          <View style={{ flex: 1 }}><Field label={t('cards.cvc')} value={cvc} onChangeText={(v) => setCvc(v.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" secureTextEntry autoComplete="off" testID="add-card-cvc" placeholder="•••" /></View>
        </View>
        <Field label={t('cards.nickname')} value={nickname} onChangeText={(v) => setNickname(v.slice(0, 30))} testID="add-card-nickname" />
        <Notice tone="success" icon="lock" body={t('cards.tokenNote')} />
        <Notice tone="neutral" body={t('cards.productionNote')} />
      </View>
      <Sheet visible={sheet} onClose={() => setSheet(false)} title={t('cards.chooseTest')} testID="test-cards-sheet">
        <Card flat padded={false} style={{ paddingHorizontal: space.lg }}>
          {DEMO_TEST_CARDS.map((c, i) => (
            <Row key={c.token} testID={`test-card-${c.pan.slice(-4)}`} icon="credit-card" title={c.label} subtitle={formatPan(c.pan)} last={i === DEMO_TEST_CARDS.length - 1}
              onPress={() => { setPan(formatPan(c.pan)); setExpiry(`12/${String(new Date().getFullYear() + 3).slice(-2)}`); setCvc('123'); setError(null); setSheet(false); }} />
          ))}
        </Card>
      </Sheet>
    </Screen>
  );
}
