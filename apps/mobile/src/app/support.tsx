import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/features/format';
import { errorMessage } from '@/i18n';
import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useApi } from '@/lib/query';
import { radius, space, useTheme } from '@/theme';
import { Badge, Button, Card, Chip, EmptyState, Field, Header, Notice, Screen, Section, Text } from '@/ui';

const CATEGORIES = ['payment_problem', 'not_received', 'charged_incorrectly', 'refund_request', 'card', 'account', 'other'] as const;
interface Ticket { id: string; status: 'open' | 'in_progress' | 'resolved' | 'closed'; subject: string; category: string; updatedAt: string; messages: { authorType: 'user' | 'admin'; body: string; createdAt: string }[] }

export default function Support() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { paymentId, ref } = useLocalSearchParams<{ paymentId?: string; ref?: string }>();
  const { data, refetch } = useApi<{ tickets: Ticket[] }>('/v1/support/tickets');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>(paymentId ? 'payment_problem' : 'other');
  const [subject, setSubject] = useState(ref ? t('support.aboutPayment', { ref }) : '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('POST', '/v1/support/tickets', { category, subject: subject.trim(), message: message.trim(), ...(paymentId ? { paymentId } : {}) });
      haptic.success();
      setSent(true);
      setMessage('');
      setSubject('');
      await refetch();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const tone = { open: 'warning', in_progress: 'info', resolved: 'success', closed: 'neutral' } as const;

  return (
    <Screen testID="support-screen">
      <Header title={t('support.title')} onBack={() => router.back()} />
      <Card style={{ gap: space.md }}>
        <Text variant="h3">{t('support.new')}</Text>
        {sent ? <Notice tone="success" body={t('support.sent')} /> : null}
        {error ? <Notice tone="danger" body={error} /> : null}
        <Text variant="callout" color="textMuted">{t('support.category')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {CATEGORIES.map((c) => <Chip key={c} label={t(`support.categories.${c}`)} selected={category === c} onPress={() => setCategory(c)} testID={`support-cat-${c}`} />)}
        </View>
        <Field label={t('support.subject')} value={subject} onChangeText={setSubject} testID="support-subject" maxLength={120} />
        <Field label={t('support.message')} value={message} onChangeText={setMessage} multiline numberOfLines={4} testID="support-message" maxLength={2000} style={{ minHeight: 96, textAlignVertical: 'top' }} />
        <Button label={t('support.send')} loading={busy} disabled={subject.trim().length < 3 || message.trim().length < 5} onPress={send} testID="support-send" />
      </Card>
      <Section title={t('support.yours')}>
        {!data?.tickets.length ? <EmptyState icon="message-circle" title={t('support.empty')} /> : (
          <View style={{ gap: space.md }}>
            {data.tickets.map((tk) => (
              <Card key={tk.id} flat testID="support-ticket" style={{ gap: space.sm }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.sm }}>
                  <Text variant="callout" weight="semibold" style={{ flex: 1 }}>{tk.subject}</Text>
                  <Badge label={t(`support.statuses.${tk.status}`)} tone={tone[tk.status]} />
                </View>
                {tk.messages.map((m, i) => (
                  <View key={i} style={{ alignSelf: m.authorType === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: m.authorType === 'user' ? theme.color.accentSoft : theme.color.surfaceAlt, borderRadius: radius.md, padding: space.md }}>
                    <Text variant="caption" weight="semibold" color="textMuted">{m.authorType === 'user' ? t('support.you') : t('support.team')}</Text>
                    <Text variant="callout">{m.body}</Text>
                    <Text variant="caption" color="textFaint">{formatDateTime(m.createdAt)}</Text>
                  </View>
                ))}
              </Card>
            ))}
          </View>
        )}
      </Section>
    </Screen>
  );
}
