import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useConfig } from '@/features/config';
import { errorMessage } from '@/i18n';
import { api, refreshUser, useSession } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, EmptyState, Header, Icon, Notice, Screen, Text, type IconName } from '@/ui';

interface Submission { status: 'in_progress' | 'pending_review' | 'approved' | 'rejected'; passportCaptured: boolean; selfieCaptured: boolean }

export default function Kyc() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { config } = useConfig();
  const kycStatus = useSession((s) => s.user?.kycStatus);
  const { data, refetch } = useApi<{ kycStatus: string; submission: Submission | null }>('/v1/kyc');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sub = data?.submission;

  const run = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await fn();
      haptic.light();
      await Promise.all([refetch(), refreshUser()]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  // Simulation: we only tell the server that a step was completed. No image is captured or sent.
  const step = (s: 'passport' | 'selfie') => run(s, async () => {
    if (!sub || sub.status !== 'in_progress') await api('POST', '/v1/kyc/start');
    await api('POST', '/v1/kyc/steps', { step: s });
  });

  const StepCard = ({ n, icon, title, body, done, action, onPress, id }: { n: number; icon: IconName; title: string; body: string; done?: boolean; action?: string; onPress?: () => void; id: string }) => (
    <Card flat style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
        <View style={{ width: 44, height: 44, borderRadius: radius.md, backgroundColor: done ? theme.color.successSoft : theme.color.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={done ? 'check' : icon} color={done ? 'success' : 'accentText'} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="overline" color="textFaint">{n} / 3</Text>
          <Text variant="h3">{title}</Text>
          <Text variant="caption" color="textMuted">{body}</Text>
        </View>
      </View>
      {done ? <Badge label={t('kyc.captured')} tone="success" icon="check" /> : action ? <Button label={action} size="md" variant="secondary" loading={busy === id} onPress={onPress} testID={`kyc-${id}`} /> : null}
    </Card>
  );

  const status = kycStatus === 'approved' ? 'approved' : sub?.status ?? 'not_started';
  return (
    <Screen testID="kyc-screen">
      <Header title={t('kyc.title')} onBack={() => router.back()} />
      <View style={{ gap: space.lg }}>
        {config?.simulated ? <Notice tone="warning" title={t('common.simulated')} body={t('kyc.simulated')} /> : null}
        {error ? <Notice tone="danger" body={error} /> : null}
        {status === 'approved' ? <Card><EmptyState icon="shield" title={t('kyc.approvedTitle')} body={t('kyc.approvedBody')} /></Card> : status === 'pending_review' ? (
          <>
            <Card><EmptyState icon="clock" title={t('kyc.pendingTitle')} body={t('kyc.pendingBody')} /></Card>
            {config?.environment === 'demo' ? <Button label={t('kyc.labApprove')} variant="secondary" loading={busy === 'approve'} onPress={() => run('approve', () => api('POST', '/v1/lab/kyc/approve'))} testID="kyc-lab-approve" /> : null}
          </>
        ) : (
          <>
            {status === 'rejected' ? <Notice tone="danger" title={t('kyc.rejectedTitle')} body={t('kyc.rejectedBody')} /> : <Text variant="body" color="textMuted">{t('kyc.intro')}</Text>}
            <StepCard n={1} id="passport" icon="book-open" title={t('kyc.step1')} body={t('kyc.step1Body')} done={sub?.status === 'in_progress' && sub.passportCaptured} action={t('kyc.capturePassport')} onPress={() => step('passport')} />
            <StepCard n={2} id="selfie" icon="camera" title={t('kyc.step2')} body={t('kyc.step2Body')} done={sub?.status === 'in_progress' && sub.selfieCaptured} action={t('kyc.captureSelfie')} onPress={() => step('selfie')} />
            <StepCard n={3} id="review" icon="check-circle" title={t('kyc.step3')} body={t('kyc.step3Body')} />
            <Button label={t('kyc.submit')} disabled={!(sub?.status === 'in_progress' && sub.passportCaptured && sub.selfieCaptured)} loading={busy === 'submit'} onPress={() => run('submit', () => api('POST', '/v1/kyc/submit'))} testID="kyc-submit" />
          </>
        )}
      </View>
    </Screen>
  );
}
