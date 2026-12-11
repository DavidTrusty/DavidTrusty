import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import type { Line, TranslatorClient } from '../engine/TranslatorClient';
import { copyText, exportPdf, exportTxt, shareText, stamp, toText } from '../exporter';
import { useT } from '../i18n';
import { matchesQuery } from '../native/transcript';
import { TOUCH, useTheme } from '../theme';
import { glassStyle } from '../ui/kit';
import { Button, ScreenHeader, Txt } from '../ui/kit';

/**
 * The text of the session that is running (or just ended). Saved documents live in the library.
 * Instant replay: the voice of the last sentences is kept in memory only (never stored), so each
 * of them can be heard again. Bookmarks mark important moments; "save the moments" writes the
 * bookmarked sentences to an encrypted document.
 *
 * 3.9: search within the session and copy one line; the same screen shows the Android app's Live media transcript
 * (memory only on the phone) through [replay] / [mark] instead of the web engine's client.
 */
export function Transcript({ lines, showSource, onClose, client, onSaveMoments, replay, mark, note }: {
  lines: Line[]; showSource: boolean; onClose: () => void; client?: TranslatorClient; onSaveMoments?: (lines: Line[]) => Promise<void>;
  /** 3.9 (Android Live media): which lines can be heard again and how */
  replay?: { can: (id: number) => boolean; play: (id: number) => void };
  /** 3.9 (Android Live media): select a line for "save" */
  mark?: (id: number) => void;
  /** a short line under the buttons (e.g. where the text lives) */
  note?: string;
}) {
  const th = useTheme();
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const [copiedLine, setCopiedLine] = useState<number | null>(null);
  const [saved, setSaved] = useState(false);
  const [q, setQ] = useState('');
  const all = lines.filter((l) => l.done && l.text);
  const done = all.filter((l) => matchesQuery(l, q));
  const items = done.map((l) => ({ at: l.at, src: l.src, text: l.text, srcLang: l.srcLang, tgtLang: l.tgtLang }));
  const playable = new Set(client?.recentAudio().map((a) => a.id) ?? []);
  const canPlay = (id: number) => (replay ? replay.can(id) : !!client && playable.has(id));
  const play = (id: number) => (replay ? replay.play(id) : client?.replayLine(id));
  const toggleMark = mark ?? (client ? (id: number) => client.toggleBookmark(id) : undefined);
  const marked = all.filter((l) => l.bookmarked);
  const text = toText(items, showSource);
  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.transcript} onBack={onClose} testID="transcript-close" />
      <View style={{ paddingHorizontal: 18, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button testID="t-copy" kind="ghost" icon="copy-outline" label={copied ? t.copied : t.copy} disabled={!items.length} onPress={() => { void copyText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} />
        <Button testID="t-share" kind="ghost" icon="share-outline" label={t.share} disabled={!items.length} onPress={() => void shareText(text)} />
        <Button testID="t-txt" kind="ghost" icon="document-outline" label={t.exportTxt} disabled={!items.length} onPress={() => void exportTxt(items, showSource)} />
        <Button testID="t-pdf" kind="ghost" icon="print-outline" label={t.exportPdf} disabled={!items.length} onPress={() => void exportPdf(items, showSource, 'Khmer Live')} />
        {onSaveMoments && <Button testID="t-moments" icon="bookmark" label={saved ? t.bm_saved : `${t.bm_save}${marked.length ? ` (${marked.length})` : ''}`} disabled={!marked.length || saved} onPress={() => void onSaveMoments(marked).then(() => setSaved(true))} />}
      </View>
      {!!note && <Txt testID="t-note" size={12} color={th.textFaint} style={{ paddingHorizontal: 18, paddingTop: 8 }}>{note}</Txt>}
      {all.length > 0 && (
        <View style={[glassStyle(th), { marginHorizontal: 18, marginTop: 10, borderRadius: 14, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, minHeight: 48 }]}>
          <Ionicons name="search" size={18} color={th.textDim} />
          <TextInput testID="t-search" value={q} onChangeText={setQ} placeholder={t.tr_search} placeholderTextColor={th.textFaint} accessibilityLabel={t.tr_search}
            style={{ flex: 1, marginLeft: 8, fontSize: 16, color: th.text, minHeight: 44 }} />
          {!!q && <Pressable testID="t-search-clear" accessibilityRole="button" accessibilityLabel={t.tr_clearSearch} onPress={() => setQ('')} style={{ padding: 8 }}><Ionicons name="close-circle" size={18} color={th.textFaint} /></Pressable>}
        </View>
      )}
      {!!q && <Txt testID="t-found" size={12} color={th.textDim} style={{ paddingHorizontal: 18, paddingTop: 6 }}>{t.tr_found.replace('{n}', String(done.length))}</Txt>}
      <ScrollView testID="transcript-list" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        {!all.length && <Txt color={th.textFaint} center style={{ marginTop: 40 }}>{t.historyEmpty}</Txt>}
        {done.map((l) => (
          <View key={l.id} testID="t-line" style={[{ gap: 2, flexDirection: 'row', alignItems: 'flex-start' }, l.bookmarked ? [glassStyle(th), { borderRadius: 16, padding: 8 }] : null]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt size={12} color={th.textFaint}>{stamp(l.at)}</Txt>
              <Txt size={19} selectable>{l.text}</Txt>
              {showSource && <Txt size={14} color={th.textDim} selectable>{l.src}</Txt>}
            </View>
            <Pressable testID="t-copy-line" accessibilityRole="button" accessibilityLabel={copiedLine === l.id ? t.copied : t.tr_copyLine}
              onPress={() => { void copyText(showSource ? `${l.text}\n(${l.src})` : l.text).then(() => { setCopiedLine(l.id); setTimeout(() => setCopiedLine((c) => (c === l.id ? null : c)), 1500); }); }}
              style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={copiedLine === l.id ? 'checkmark' : 'copy-outline'} size={22} color={copiedLine === l.id ? th.accentStrong : th.textFaint} />
            </Pressable>
            {canPlay(l.id) && (
              <Pressable testID="t-play" accessibilityRole="button" accessibilityLabel={t.rp_play} onPress={() => play(l.id)} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="play-circle-outline" size={28} color={th.accentStrong} />
              </Pressable>
            )}
            {toggleMark && (
              <Pressable testID="t-bookmark" accessibilityRole="button" accessibilityLabel={l.bookmarked ? t.bm_added : t.bm_add} onPress={() => { setSaved(false); toggleMark(l.id); }} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={l.bookmarked ? 'bookmark' : 'bookmark-outline'} size={24} color={l.bookmarked ? th.warn : th.textFaint} />
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
