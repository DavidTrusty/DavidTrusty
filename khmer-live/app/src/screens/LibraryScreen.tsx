import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { matches, type Library } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import { useT } from '../i18n';
import { TOUCH, font, useTheme } from '../theme';
import { Button, ScreenHeader, Segmented, Txt, type IconName } from '../ui/kit';
import { pickFile, readText, saveOrShare } from '../web';

const pad = (n: number) => String(n).padStart(2, '0');
export const dateTime = (at: number) => { const d = new Date(at); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** Saved documents: search, filter, open. Stored encrypted on this device only. */
export function LibraryScreen({ library, onOpen, onBack, version }: { library: Library | null; onOpen: (id: string) => void; onBack: () => void; version: number }) {
  const th = useTheme();
  const { t } = useT();
  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'fav' | 'week' | 'month'>('all');
  const [backup, setBackup] = useState<null | 'export' | 'import'>(null);
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => { void library?.list().then(setDocs); }, [library, version, reload]);

  const shown = useMemo(() => {
    const now = Date.now();
    return docs.filter((d) => matches(d, q) && (filter === 'all' || (filter === 'fav' ? d.favourite : d.startedAt > now - (filter === 'week' ? 7 : 30) * 86_400_000)));
  }, [docs, q, filter]);
  const icon = (d: SavedDoc): IconName => (d.kind === 'meeting' ? 'people' : d.kind === 'conversation' ? 'chatbubbles' : 'tv');
  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;

  const runBackup = async () => {
    if (!library) return;
    try {
      if (backup === 'export') {
        const file = await library.exportBackup(pass);
        await saveOrShare(file, `khmer-live-backup-${new Date().toISOString().slice(0, 10)}.klbackup`, 'application/octet-stream', false);
        setMsg(t.l_backupDone);
      } else {
        const f = await pickFile('.klbackup,application/octet-stream,application/json');
        if (!f) return;
        const n = await library.importBackup(await readText(f), pass);
        setMsg(`${t.l_restoreDone}: ${n}`);
        setReload((r) => r + 1);
      }
      setBackup(null); setPass('');
    } catch { setMsg(t.l_restoreFailed); }
  };

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.hubDocs} onBack={onBack} />
      {!library ? <Txt testID="library-unavailable" center color={th.danger} style={{ margin: 24 }}>{t.l_unavailable}</Txt> : (
        <>
          <View style={{ paddingHorizontal: 18, gap: 10 }}>
            <TextInput testID="library-search" value={q} onChangeText={setQ} placeholder={t.l_search} placeholderTextColor={th.textFaint} style={input} />
            <Segmented testID="library-filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: t.l_all }, { value: 'fav', label: t.l_fav }, { value: 'week', label: t.l_week }, { value: 'month', label: t.l_month }]} />
          </View>
          <ScrollView testID="library-list" contentContainerStyle={{ padding: 18, gap: 10, paddingBottom: 40 }}>
            {!shown.length && <Txt testID="library-empty" color={th.textFaint} center style={{ marginTop: 40 }}>{t.l_empty}</Txt>}
            {shown.map((d) => (
              <Pressable key={d.id} testID="library-item" onPress={() => onOpen(d.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: th.surface, borderColor: th.border, borderWidth: 1, borderRadius: 18, padding: 14, opacity: pressed ? 0.75 : 1 })}>
                <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: th.raised, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={icon(d)} size={24} color={th.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={18} weight="semibold" numberOfLines={1}>{d.title}</Txt>
                  <Txt size={13} color={th.textDim}>{dateTime(d.startedAt)} · {d.lines.length} {t.l_lines}{d.minutes ? ` · ${t.x_tMinutes}` : ''}</Txt>
                </View>
                {d.confidential && <Ionicons name="lock-closed" size={18} color={th.accent} />}
                {d.favourite && <Ionicons name="star" size={18} color={th.warn} />}
                <Ionicons name="chevron-forward" size={22} color={th.textFaint} />
              </Pressable>
            ))}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
              <Button testID="library-backup" kind="ghost" icon="cloud-download-outline" label={t.l_backup} onPress={() => { setBackup('export'); setMsg(''); }} disabled={!docs.length} />
              <Button testID="library-restore" kind="ghost" icon="cloud-upload-outline" label={t.l_restore} onPress={() => { setBackup('import'); setMsg(''); }} />
            </View>
            {backup && (
              <View style={{ gap: 10 }}>
                <TextInput testID="library-pass" value={pass} onChangeText={setPass} secureTextEntry placeholder={t.l_passphrase} placeholderTextColor={th.textFaint} style={input} />
                <Button testID="library-backup-go" label={backup === 'export' ? t.l_backup : t.l_restore} onPress={() => void runBackup()} disabled={pass.length < 8} />
              </View>
            )}
            {!!msg && <Txt testID="library-msg" size={14} color={th.textDim}>{msg}</Txt>}
          </ScrollView>
        </>
      )}
    </View>
  );
}
