import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { matches, type Library } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import { useT } from '../i18n';
import { RADIUS, TOUCH, font, useTheme } from '../theme';
import { Banner, Button, Segmented, Txt, glassStyle, type IconName } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { kindIcon } from './Activity';
import { pickFile, readText, saveOrShare } from '../web';

const pad = (n: number) => String(n).padStart(2, '0');
export const dateTime = (at: number) => { const d = new Date(at); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/**
 * LIBRARY tab: every saved document, encrypted on this device. Search, filters (favourites, time,
 * type), folders, tags, and the recycle bin (deleted documents can be restored until the bin is
 * emptied automatically after the chosen number of days).
 */
export function LibraryScreen({ library, onOpen, onBack: _onBack, version, onChanged }: { library: Library | null; onOpen: (id: string) => void; onBack: () => void; version: number; onChanged?: () => void }) {
  const th = useTheme();
  const { t } = useT();
  const inset = useNavInset();
  const [docs, setDocs] = useState<SavedDoc[]>([]);
  const [binDocs, setBinDocs] = useState<SavedDoc[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'all' | 'fav' | 'week' | 'month'>('all');
  const [kind, setKind] = useState<string>('');
  const [folder, setFolder] = useState<string | null>(null);
  const [tag, setTag] = useState<string>('');
  const [showBin, setShowBin] = useState(false);
  const [askEmpty, setAskEmpty] = useState(false);
  const [backup, setBackup] = useState<null | 'export' | 'import'>(null);
  const [pass, setPass] = useState('');
  const [msg, setMsg] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    void library?.list().then(setDocs);
    void library?.bin().then(setBinDocs);
  }, [library, version, reload]);
  const changed = () => { setReload((r) => r + 1); onChanged?.(); };

  const folders = useMemo(() => [...new Set(docs.map((d) => d.folder ?? '').filter(Boolean))].sort(), [docs]);
  const tags = useMemo(() => [...new Set(docs.flatMap((d) => d.tags ?? []))].sort(), [docs]);
  const kinds = useMemo(() => [...new Set(docs.map((d) => d.kind))], [docs]);
  const shown = useMemo(() => {
    const now = Date.now();
    return docs.filter((d) => matches(d, q)
      && (filter === 'all' || (filter === 'fav' ? d.favourite : d.startedAt > now - (filter === 'week' ? 7 : 30) * 86_400_000))
      && (!kind || d.kind === kind)
      && (folder === null || (d.folder ?? '') === folder)
      && (!tag || (d.tags ?? []).includes(tag)));
  }, [docs, q, filter, kind, folder, tag]);
  const kindLabel = (k: string) => (t as unknown as Record<string, string>)[`k_${k}`] ?? k;
  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const chip = (id: string, label: string, on: boolean, press: () => void, icon?: IconName) => (
    <Pressable key={id} testID={id} onPress={press} accessibilityRole="button" accessibilityState={{ selected: on }} {...({ 'aria-pressed': on } as object)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 40, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: on ? th.accentStrong : th.border, backgroundColor: on ? th.accentSoft : th.surface }}>
      {icon && <Ionicons name={icon} size={15} color={on ? th.accentStrong : th.textDim} />}
      <Txt size={13} weight={on ? 'semibold' : 'regular'}>{label}</Txt>
    </Pressable>
  );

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
        changed();
      }
      setBackup(null); setPass('');
    } catch { setMsg(t.l_restoreFailed); }
  };

  // a bin row is not a button itself (its restore / delete buttons must stay tappable)
  const Wrap = ({ onPress, style, children, testID }: { onPress?: () => void; style: (s: { pressed: boolean }) => StyleProp<ViewStyle>; children: ReactNode; testID: string }) =>
    onPress ? <Pressable testID={testID} onPress={onPress} style={style}>{children}</Pressable> : <View testID={testID} style={style({ pressed: false })}>{children}</View>;
  const card = (d: SavedDoc, inBin: boolean) => (
    <Wrap key={d.id} testID={inBin ? 'bin-item' : 'library-item'} onPress={inBin ? undefined : () => onOpen(d.id)}
      style={({ pressed }: { pressed: boolean }) => [glassStyle(th), { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 20, padding: 14, opacity: pressed ? 0.75 : 1 }]}>
      <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: th.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={kindIcon(d.kind)} size={24} color={th.accentStrong} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt size={17} weight="semibold" numberOfLines={1}>{d.title || kindLabel(d.kind)}</Txt>
        <Txt size={13} color={th.textDim} numberOfLines={1}>{kindLabel(d.kind)} · {dateTime(d.startedAt)}{d.lines.length ? ` · ${d.lines.length} ${t.l_lines}` : ''}{d.minutes ? ` · ${t.x_tMinutes}` : ''}</Txt>
        {(d.folder || d.tags?.length) ? <Txt size={12} color={th.textFaint} numberOfLines={1}>{[d.folder ? `📁 ${d.folder}` : '', ...(d.tags ?? []).map((x) => `#${x}`)].filter(Boolean).join('  ')}</Txt> : null}
      </View>
      {inBin ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Pressable testID="bin-restore" accessibilityRole="button" accessibilityLabel={t.lib_restore} onPress={() => void library!.restore(d.id).then(changed)} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="arrow-undo-outline" size={24} color={th.accentStrong} />
          </Pressable>
          <Pressable testID="bin-delete" accessibilityRole="button" accessibilityLabel={t.lib_deleteForever} onPress={() => void library!.remove(d.id).then(changed)} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="trash-outline" size={22} color={th.danger} />
          </Pressable>
        </View>
      ) : (
        <>
          {d.confidential && <Ionicons name="lock-closed" size={17} color={th.accentStrong} />}
          {d.favourite && <Ionicons name="star" size={17} color={th.warn} />}
          <Ionicons name="chevron-forward" size={20} color={th.textFaint} />
        </>
      )}
    </Wrap>
  );

  return (
    <View testID="library" style={{ flex: 1, maxWidth: 860, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 8, gap: 10 }}>
        <Txt size={26} weight="bold" style={{ flex: 1 }}>{showBin ? t.lib_bin : t.hubDocs}</Txt>
        <Pressable testID="library-bin" accessibilityRole="button" accessibilityLabel={t.lib_bin} onPress={() => { setShowBin((v) => !v); setAskEmpty(false); }}
          style={[glassStyle(th), { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: RADIUS.pill }]}>
          <Ionicons name={showBin ? 'folder-open-outline' : 'trash-outline'} size={18} color={th.accentStrong} />
          <Txt size={13} weight="semibold">{showBin ? t.lib_allFolders : `${t.lib_bin}${binDocs.length ? ` (${binDocs.length})` : ''}`}</Txt>
        </Pressable>
      </View>
      {!library ? <Txt testID="library-unavailable" center color={th.danger} style={{ margin: 24 }}>{t.l_unavailable}</Txt> : showBin ? (
        <ScrollView testID="bin-list" contentContainerStyle={{ padding: 18, gap: 10, paddingBottom: inset + 10 }}>
          {!binDocs.length ? <Txt testID="bin-empty" color={th.textFaint} center style={{ marginTop: 40 }}>{t.lib_binEmpty}</Txt> : (
            <>
              {binDocs.map((d) => card(d, true))}
              {!askEmpty ? <Button testID="bin-empty-all" kind="danger" icon="trash" label={t.lib_emptyBin} onPress={() => setAskEmpty(true)} /> : (
                <Banner testID="bin-empty-confirm" tone="error" text={t.sec_eraseAsk}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <Button testID="bin-empty-yes" kind="danger" label={t.vc_yes} onPress={() => void library.purgeBin(0).then(() => { setAskEmpty(false); changed(); })} />
                    <Button testID="bin-empty-no" kind="ghost" label={t.vc_no} onPress={() => setAskEmpty(false)} />
                  </View>
                </Banner>
              )}
            </>
          )}
        </ScrollView>
      ) : (
        <ScrollView testID="library-list" contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 4, gap: 10, paddingBottom: inset + 10 }}>
          <TextInput testID="library-search" value={q} onChangeText={setQ} placeholder={t.l_search} placeholderTextColor={th.textFaint} style={input} />
          <Segmented testID="library-filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: t.l_all }, { value: 'fav', label: t.l_fav }, { value: 'week', label: t.l_week }, { value: 'month', label: t.l_month }]} />
          {kinds.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {chip('kind-all', t.l_all, !kind, () => setKind(''))}
              {kinds.map((k) => chip(`kind-${k}`, kindLabel(k), kind === k, () => setKind(kind === k ? '' : k), kindIcon(k)))}
            </ScrollView>
          )}
          {folders.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {chip('folder-all', t.lib_allFolders, folder === null, () => setFolder(null), 'albums-outline')}
              {folders.map((f) => chip(`folder-${f}`, f, folder === f, () => setFolder(folder === f ? null : f), 'folder-outline'))}
            </ScrollView>
          )}
          {tags.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {tags.map((x) => chip(`tag-${x}`, `#${x}`, tag === x, () => setTag(tag === x ? '' : x)))}
            </ScrollView>
          )}
          {!shown.length && <Txt testID="library-empty" color={th.textFaint} center style={{ marginTop: 40 }}>{t.l_empty}</Txt>}
          {shown.map((d) => card(d, false))}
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
      )}
    </View>
  );
}
