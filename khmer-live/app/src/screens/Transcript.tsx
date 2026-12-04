import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import type { Line, TranslatorClient } from '../engine/TranslatorClient';
import { copyText, exportPdf, exportTxt, shareText, stamp, toText } from '../exporter';
import { useT } from '../i18n';
import { TOUCH, useTheme } from '../theme';
import { glassStyle } from '../ui/kit';
import { Button, ScreenHeader, Txt } from '../ui/kit';

/**
 * The text of the session that is running (or just ended). Saved documents live in the library.
 * Instant replay: the voice of the last sentences is kept in memory only (never stored), so each
 * of them can be heard again. Bookmarks mark important moments; "save the moments" writes the
 * bookmarked sentences to an encrypted document.
 */
export function Transcript({ lines, showSource, onClose, client, onSaveMoments }: { lines: Line[]; showSource: boolean; onClose: () => void; client?: TranslatorClient; onSaveMoments?: (lines: Line[]) => Promise<void> }) {
  const th = useTheme();
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  const done = lines.filter((l) => l.done && l.text);
  const items = done.map((l) => ({ at: l.at, src: l.src, text: l.text, srcLang: l.srcLang, tgtLang: l.tgtLang }));
  const playable = new Set(client?.recentAudio().map((a) => a.id) ?? []);
  const marked = done.filter((l) => l.bookmarked);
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
      <ScrollView testID="transcript-list" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }}>
        {!items.length && <Txt color={th.textFaint} center style={{ marginTop: 40 }}>{t.historyEmpty}</Txt>}
        {done.map((l) => (
          <View key={l.id} testID="t-line" style={[{ gap: 2, flexDirection: 'row', alignItems: 'flex-start' }, l.bookmarked ? [glassStyle(th), { borderRadius: 16, padding: 8 }] : null]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt size={12} color={th.textFaint}>{stamp(l.at)}</Txt>
              <Txt size={19} selectable>{l.text}</Txt>
              {showSource && <Txt size={14} color={th.textDim} selectable>{l.src}</Txt>}
            </View>
            {client && playable.has(l.id) && (
              <Pressable testID="t-play" accessibilityRole="button" accessibilityLabel={t.rp_play} onPress={() => client.replayLine(l.id)} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="play-circle-outline" size={28} color={th.accentStrong} />
              </Pressable>
            )}
            {client && (
              <Pressable testID="t-bookmark" accessibilityRole="button" accessibilityLabel={l.bookmarked ? t.bm_added : t.bm_add} onPress={() => { setSaved(false); client.toggleBookmark(l.id); }} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={l.bookmarked ? 'bookmark' : 'bookmark-outline'} size={24} color={l.bookmarked ? th.warn : th.textFaint} />
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
