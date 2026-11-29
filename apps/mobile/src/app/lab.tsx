import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import QRCode from 'react-native-qrcode-svg';
import { DEMO_TEST_CARDS, type LabScenario } from '@khgopay/core';
import { useConfig } from '@/features/config';
import { payFlow, resetPayFlow, type DecodedSummary } from '@/features/payFlow';
import { formatPan } from '@/features/tokenizer';
import { errorMessage } from '@/i18n';
import { api, apiBaseUrl, newIdempotencyKey } from '@/lib/api';
import { passcodeStepUp } from '@/lib/biometrics';
import { haptic } from '@/lib/haptics';
import { invalidate, useApi } from '@/lib/query';
import { updateSettings, useSettings } from '@/lib/settings';
import { palette, radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, Field, Header, Icon, Notice, PasscodePad, Row, Screen, Section, Sheet, Tap, Text } from '@/ui';

interface LabData { scenarios: { id: LabScenario; title: string; description: string }[]; activeScenario: LabScenario | null; demoKhqr: { id: string; label: string; description: string; payload: string }[] }

export default function Lab() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const offline = useSettings((s) => s.simulateOffline);
  const apiOverride = useSettings((s) => s.apiUrlOverride);
  const { data, refetch } = useApi<LabData>('/v1/lab');
  const [qr, setQr] = useState<LabData['demoKhqr'][number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [code, setCode] = useState('');
  const [dupResult, setDupResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (config && config.environment !== 'demo') return <Screen><Header title={t('lab.title')} onBack={() => router.back()} /><Notice tone="info" body="The testing laboratory is only available in demo mode." /></Screen>;

  const setScenario = async (id: LabScenario) => {
    setError(null);
    try {
      await api('PUT', '/v1/lab/scenario', { scenario: id });
      haptic.tap();
      await refetch();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const payCode = async (payload: string) => {
    setError(null);
    try {
      const summary = await api<DecodedSummary>('POST', '/v1/khqr/decode', { payload });
      resetPayFlow();
      payFlow.set({ payload, summary });
      setQr(null);
      router.push('/pay');
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  /** Fire the same request twice with one idempotency key and report what the server did. */
  const runDuplicate = async (passcode: string) => {
    setBusy(true);
    setError(null);
    setDupResult(null);
    try {
      const cards = await api<{ cards: { id: string; isDefault: boolean }[] }>('GET', '/v1/cards');
      const card = cards.cards.find((c) => c.isDefault) ?? cards.cards[0];
      if (!card) throw new Error('Link a card first.');
      const { quote } = await api<{ quote: { id: string } }>('POST', '/v1/quotes', { qrPayload: data!.demoKhqr[0]!.payload, amountMinor: 100 + Math.floor(Math.random() * 900), cardId: card.id });
      const stepUpToken = await passcodeStepUp(passcode);
      setDupOpen(false);
      const key = newIdempotencyKey();
      const send = (token?: string) => api<{ payment: { id: string; reference: string }; replayed: boolean }>('POST', '/v1/payments', { quoteId: quote.id, ...(token ? { stepUpToken: token } : {}), confirmDuplicate: true }, { 'Idempotency-Key': key });
      const first = await send(stepUpToken);
      const second = await send();
      const ids = new Set([first.payment.id, second.payment.id]);
      setDupResult(t('lab.duplicateResult', { count: ids.size, ref: first.payment.reference, replayed: String(second.replayed) }));
      invalidate('/v1/payments');
      haptic.success();
    } catch (e) {
      setCode('');
      setError(e instanceof Error && !(e as any).code ? e.message : errorMessage(e));
      setDupOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen testID="lab-screen">
      <Header title={t('lab.title')} onBack={() => router.back()} />
      <View style={{ gap: space.md }}>
        <Notice tone="warning" title={t('common.simulated')} body={t('lab.intro')} />
        <Notice tone="info" icon="camera" title={t('lab.realQr')} body={t('lab.realQrBody')} />
        {error ? <Notice tone="danger" body={error} /> : null}
      </View>

      <Section title={t('lab.scenario')}>
        <Text variant="caption" color="textMuted" style={{ marginBottom: space.sm }}>{t('lab.scenarioBody')}</Text>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          {(data?.scenarios ?? []).map((s, i, a) => {
            const active = (data?.activeScenario ?? 'success') === s.id;
            return <Row key={s.id} testID={`lab-scenario-${s.id}`} title={s.title} subtitle={s.description} last={i === a.length - 1} onPress={() => void setScenario(s.id)}
              right={<View testID={active ? 'lab-scenario-active' : undefined} style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: active ? theme.color.accent : theme.color.border, alignItems: 'center', justifyContent: 'center' }}>{active ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.color.accent }} /> : null}</View>} />;
          })}
        </Card>
      </Section>

      <Section title={t('lab.codes')}>
        <Text variant="caption" color="textMuted" style={{ marginBottom: space.sm }}>{t('lab.codesBody')}</Text>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          {(data?.demoKhqr ?? []).map((d, i, a) => <Row key={d.id} testID={`lab-code-${d.id}`} icon="grid" title={d.label} subtitle={d.description} last={i === a.length - 1} onPress={() => setQr(d)} />)}
        </Card>
      </Section>

      <Section title={t('lab.duplicate')}>
        <Card style={{ gap: space.md }}>
          <Text variant="caption" color="textMuted">{t('lab.duplicateBody')}</Text>
          {dupResult ? <View testID="lab-duplicate-result"><Notice tone="success" body={dupResult} /></View> : null}
          <Button label={t('lab.runDuplicate')} variant="secondary" loading={busy} onPress={() => { setCode(''); setDupOpen(true); }} testID="lab-duplicate-run" />
        </Card>
      </Section>

      <Section title={t('lab.network')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          <Row icon="wifi-off" title={t('lab.offline')} subtitle={t('lab.offlineBody')} last right={<Switch value={offline} onValueChange={(v) => updateSettings({ simulateOffline: v })} trackColor={{ true: theme.color.accent }} testID="lab-offline-switch" accessibilityLabel={t('lab.offline')} />} />
        </Card>
        <View style={{ marginTop: space.md }}>
          <Field label={t('lab.api')} hint={`${t('lab.apiHint')} → ${apiBaseUrl()}`} value={apiOverride} onChangeText={(v) => updateSettings({ apiUrlOverride: v })} autoCapitalize="none" autoCorrect={false} placeholder="http://192.168.1.20:4000" testID="lab-api-url" />
        </View>
      </Section>

      <Section title={t('lab.testCards')}>
        <Card padded={false} style={{ paddingHorizontal: space.lg }}>
          {DEMO_TEST_CARDS.map((c, i) => <Row key={c.token} icon="credit-card" title={c.label} subtitle={formatPan(c.pan)} last={i === DEMO_TEST_CARDS.length - 1} right={<View />} />)}
        </Card>
      </Section>

      <Sheet visible={!!qr} onClose={() => setQr(null)} title={qr?.label} testID="lab-qr-sheet">
        {qr ? (
          <View style={{ alignItems: 'center', gap: space.md }}>
            <View style={{ backgroundColor: palette.white, padding: space.lg, borderRadius: radius.lg, alignItems: 'center', gap: space.sm, borderWidth: 2, borderColor: palette.amber400 }}>
              <Badge label="DEMO KHQR — NOT A REAL MERCHANT" tone="warning" icon="alert-triangle" />
              <QRCode value={qr.payload} size={220} backgroundColor={palette.white} color={palette.navy900} />
            </View>
            <Text variant="caption" color="textMuted" align="center">{qr.description}</Text>
            <View style={{ alignSelf: 'stretch' }}><Button label={t('lab.payThis')} onPress={() => void payCode(qr.payload)} testID="lab-pay-code" /></View>
          </View>
        ) : null}
      </Sheet>
      <Sheet visible={dupOpen} onClose={() => setDupOpen(false)} title={t('auth.enterPasscode')}>
        <View style={{ alignItems: 'center', paddingVertical: space.md }}><PasscodePad value={code} onChange={setCode} onComplete={runDuplicate} testID="dup" /></View>
      </Sheet>
      <View style={{ display: 'none' }}><Icon name="tool" /><Tap><View /></Tap></View>
    </Screen>
  );
}
