import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { Library } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import type { Snapshot } from '../engine/TranslatorClient';
import { useT } from '../i18n';
import { useTheme } from '../theme';
import { EmptyState, Glass, Row, Section, Txt, type IconName } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { dateTime } from './LibraryScreen';

export const kindIcon = (k: SavedDoc['kind']): IconName =>
  ({ meeting: 'people', conversation: 'chatbubbles', media: 'tv', camera: 'camera', audio: 'mic-circle', text: 'text', assistant: 'sparkles', moments: 'bookmark', note: 'create', report: 'newspaper' } as Record<string, IconName>)[k] ?? 'document-text';

/**
 * ACTIVITY tab: what is happening now (the live session) and what happened recently
 * (documents changed today and before). Read-only; tapping opens the document.
 */
export function Activity({ library, version, snap, onOpen, onOpenLive, onUsage }: {
  library: Library | null; version: number; snap: Snapshot; onOpen: (id: string) => void; onOpenLive: () => void; onUsage: () => void;
}) {
  const th = useTheme();
  const { t } = useT();
  const inset = useNavInset();
  const [docs, setDocs] = useState<SavedDoc[] | null>(null);
  useEffect(() => { if (library) void library.list().then(setDocs); else setDocs([]); }, [library, version]);
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const sorted = (docs ?? []).slice().sort((a, b) => b.updatedAt - a.updatedAt);
  const today = sorted.filter((d) => d.updatedAt >= start.getTime());
  const recent = sorted.filter((d) => d.updatedAt < start.getTime()).slice(0, 20);
  const live = snap.phase !== 'off';
  const kindLabel = (k: SavedDoc['kind']) => (t as unknown as Record<string, string>)[`k_${k}`] ?? k;
  const row = (d: SavedDoc) => (
    <Row key={d.id} testID={`activity-${d.id}`} icon={kindIcon(d.kind)} title={d.title || kindLabel(d.kind)} subtitle={`${kindLabel(d.kind)} · ${dateTime(d.updatedAt)}${d.confidential ? ' · 🔒' : ''}`} onPress={() => onOpen(d.id)} />
  );
  return (
    <ScrollView testID="activity" contentContainerStyle={{ padding: 18, paddingBottom: inset + 10, gap: 16, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <Txt size={26} weight="bold">{t.a_title}</Txt>
      {live && (
        <Glass tone="hero" testID="activity-live" style={{ padding: 16, gap: 6 }}>
          <Row icon="radio" title={snap.phase === 'paused' ? t.paused : t.listening} subtitle={[...snap.lines].reverse().find((l) => l.text)?.text ?? ''} onPress={onOpenLive} />
        </Glass>
      )}
      {docs === null ? null : docs.length === 0 && !live ? (
        <EmptyState testID="activity-empty" icon="pulse-outline" text={t.a_none} />
      ) : (
        <>
          {today.length > 0 && <Section title={t.a_today} testID="activity-today">{today.map(row)}</Section>}
          {recent.length > 0 && <Section title={t.a_recent} testID="activity-recent">{recent.map(row)}</Section>}
        </>
      )}
      <View>
        <Section title={t.u_title}>
          <Row testID="activity-usage" icon="speedometer-outline" title={t.u_title} onPress={onUsage} />
        </Section>
      </View>
      <Txt size={12} color={th.textFaint} center>{t.sec_privacyText}</Txt>
    </ScrollView>
  );
}
