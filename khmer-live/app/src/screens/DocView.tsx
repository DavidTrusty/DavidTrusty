import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import type { SpendMode } from '../core/protocol';
import { applyTemplate, buildBlocks, DOCX_MIME, PDF_MIME, toDocx, toHtml, toPdf, toPlainText } from '../docs';
import type { Library } from '../docs/library';
import type { Minutes, SavedDoc, Template } from '../docs/model';
import { exampleMinutes, generateMinutes } from '../engine/minutes';
import type { Api } from '../engine/phpProviders';
import { docLabels, langLabel, useT } from '../i18n';
import { PREVIEW } from '../store';
import { TOUCH, font, useTheme } from '../theme';
import { Banner, Button, Label, ScreenHeader, Section, Segmented, Txt } from '../ui/kit';
import { FEATURES } from '../features';
import { pickFile, printHtml, saveOrShare } from '../web';
import type { Speaker } from '../voice/speaker';
import { dateTime } from './LibraryScreen';

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (at: number) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
/**
 * File names use plain Latin letters only: some browsers replace a name with Khmer (or any
 * accented) letters by "download" with no extension, and the file then cannot be opened. The Khmer
 * title is inside the document.
 */
function fileName(doc: SavedDoc, ext: string): string {
  const d = new Date(doc.startedAt);
  const latin = doc.title.normalize('NFKD').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40);
  return `khmer-live-${doc.kind}${latin ? '-' + latin : ''}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.${ext}`;
}

/**
 * One saved document: read the summary or the whole translated meeting, correct it, write (or
 * rewrite) the minutes, and export as Word, PDF or text.
 */
export function DocView({ library, id, api, spend, glossary, header, fontUrl, autoMinutes, onBack, onChanged, speaker }: {
  library: Library; id: string; api: Api; spend: SpendMode; glossary: string; header: string; fontUrl?: string; autoMinutes: boolean; onBack: () => void; onChanged: () => void; speaker?: Speaker;
}) {
  const th = useTheme();
  const { t, ui } = useT();
  const [doc, setDoc] = useState<SavedDoc | null>(null);
  const [tab, setTab] = useState<'summary' | 'full'>('summary');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState({ text: '', speaker: '' });
  const [pmaAsk, setPmaAsk] = useState(false);
  const [template, setTemplate] = useState<Template | null>(null); // null = the best one for this document
  const [preview, setPreview] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [started, setStarted] = useState(false);
  const [reading, setReading] = useState<number | null>(null);
  const [readLang, setReadLang] = useState<'km' | 'src'>('km');
  const [tagDraft, setTagDraft] = useState('');
  const [showVersions, setShowVersions] = useState(false);
  const readGen = useRef(0);
  useEffect(() => () => { readGen.current++; speaker?.stop(); }, [speaker]);

  useEffect(() => { void library.get(id).then((d) => { setDoc(d); if (d && !d.minutes && d.kind !== 'meeting') setTab('full'); }); }, [library, id]);
  const save = async (next: SavedDoc) => { setDoc(next); await library.put(next); onChanged(); };

  const makeMinutes = async () => {
    if (!doc || busy) return;
    setError(null); setBusy(t.d_generating);
    try {
      const minutes: Minutes = PREVIEW ? exampleMinutes() : await generateMinutes(api, doc, { spend, glossary, onProgress: (a, b) => setBusy(`${t.d_generating} ${a}/${b}`) });
      await save({ ...doc, minutes });
      setTab('summary');
      setTemplate(null); // minutes now exist: the default export becomes the minutes
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === 'free_exhausted' ? t.p_free_exhausted : code === 'not_approved' ? t.p_not_approved : code === 'limit_reached' ? t.p_limit : t.d_genFailed);
    } finally { setBusy(null); }
  };
  // "minutes" meetings: write them as soon as the meeting has ended
  useEffect(() => { if (doc && autoMinutes && !started && !doc.minutes && doc.lines.length) { setStarted(true); void makeMinutes(); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [doc, autoMinutes]);

  const lines = useMemo(() => {
    if (!doc) return [];
    const s = q.trim().toLowerCase();
    return doc.lines.map((l, i) => ({ l, i })).filter(({ l }) => !s || l.text.toLowerCase().includes(s) || l.src.toLowerCase().includes(s) || l.speaker.toLowerCase().includes(s));
  }, [doc, q]);

  if (!doc) return <View style={{ flex: 1 }}><ScreenHeader title="" onBack={onBack} /></View>;
  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.bg, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const m = doc.minutes;
  const labels = docLabels(t);
  // 3.1: the action-items template (task management) is archived — see src/features.ts
  const templates: Template[] = m ? (['minutes', 'summary', 'actions', 'khmer', 'bilingual'] as Template[]).filter((k) => k !== 'actions' || FEATURES.actionItemsTemplate) : ['khmer', 'bilingual'];
  const tpl: Template = template && templates.includes(template) ? template : templates[0]!;
  const blocks = () => buildBlocks(doc, { template: tpl, labels, header: header.trim() || undefined });
  const meta = { title: doc.title, lang: ui, pageLabel: labels.page } as const;

  const exportAs = async (kind: 'docx' | 'pdf' | 'txt' | 'preview') => {
    setExportMsg('');
    try {
      if (kind === 'preview') { setPreview(toHtml(blocks(), { ...meta, fontUrl })); return; }
      if (kind === 'pdf') {
        // a real PDF file (Khmer shaped by HarfBuzz); if that cannot load, fall back to printing
        try {
          const r = await saveOrShare(await toPdf(blocks(), meta), fileName(doc, 'pdf'), PDF_MIME, true);
          setExportMsg(r === 'shared' || r === 'downloaded' ? `${t.saved}: ${fileName(doc, 'pdf')}` : '');
        } catch { printHtml(toHtml(blocks(), { ...meta, fontUrl })); }
        return;
      }
      const r = kind === 'docx'
        ? await saveOrShare(toDocx(blocks(), meta), fileName(doc, 'docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', true)
        : await saveOrShare(toPlainText(blocks()), fileName(doc, 'txt'), 'text/plain;charset=utf-8', true);
      setExportMsg(r === 'shared' || r === 'downloaded' ? `${t.saved}: ${fileName(doc, kind)}` : '');
    } catch { setExportMsg(t.d_genFailed); }
  };

  /** 3.1: hand the PDF to the PDF Meeting Assistant through the system share sheet — manual, never automatic. */
  const shareToPma = async () => {
    setPmaAsk(false);
    setExportMsg(t.d_pmaHint);
    try { await saveOrShare(await toPdf(blocks(), meta), fileName(doc, 'pdf'), PDF_MIME, true); }
    catch { setExportMsg(t.d_genFailed); }
  };

  /** Word inside the owner's own template (.docx with {{KHMER_LIVE_CONTENT}}); the last one is remembered, encrypted. */
  const exportTemplate = async (pickNew: boolean) => {
    setExportMsg('');
    try {
      let tplB64 = pickNew ? null : await library.getRecord<string>('template:docx');
      if (!tplB64) {
        const f = await pickFile('.docx,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        if (!f) return;
        const b = new Uint8Array(await f.arrayBuffer());
        let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
        tplB64 = btoa(bin);
        await library.putRecord('template:docx', tplB64);
      }
      const tplBytes = Uint8Array.from(atob(tplB64), (c) => c.charCodeAt(0));
      const out = await applyTemplate(tplBytes, blocks(), meta);
      const r = await saveOrShare(out, fileName(doc, 'docx'), DOCX_MIME, true);
      setExportMsg(r === 'shared' || r === 'downloaded' ? `${t.saved}: ${fileName(doc, 'docx')}` : '');
    } catch (e) { setExportMsg(`${t.d_templateFailed}${(e as Error)?.message ? `: ${(e as Error).message}` : ''}`); }
  };

  // read aloud, one paragraph (transcript line or body paragraph) at a time
  const paragraphs: { km: string; src: string; srcLang: string }[] = doc.lines.length
    ? doc.lines.map((l) => ({ km: l.text || l.src, src: l.src, srcLang: l.srcLang }))
    : (doc.body ?? '').split(/\n{1,}/).map((x) => x.trim()).filter(Boolean).map((x) => ({ km: x, src: x, srcLang: 'km' }));
  const readFrom = async (start: number) => {
    if (!speaker) return;
    const gen = ++readGen.current;
    for (let i = Math.max(0, start); i < paragraphs.length; i++) {
      if (readGen.current !== gen) return;
      setReading(i);
      const p = paragraphs[i]!;
      try { await speaker.speak(readLang === 'km' ? p.km : p.src, readLang === 'km' ? 'km' : p.srcLang); } catch { setExportMsg(t.ra_noVoice); break; }
    }
    if (readGen.current === gen) setReading(null);
  };
  const stopReading = () => { readGen.current++; speaker?.stop(); setReading(null); };
  const speakerIds = [...new Set(doc.lines.map((l) => l.speakerId).filter((x): x is string => !!x))];

  const list = (title: string, items: string[]) => (
    <View key={title} style={{ gap: 4 }}>
      <Txt size={16} weight="bold" color={th.accentStrong}>{title}</Txt>
      {items.length ? items.map((it, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}><Txt size={17} color={th.textDim}>•</Txt><Txt size={17} style={{ flex: 1 }} selectable>{it}</Txt></View>
      )) : <Txt size={15} color={th.textFaint}>{t.x_notStated}</Txt>}
    </View>
  );

  return (
    <View style={{ flex: 1, maxWidth: 860, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={doc.title} onBack={onBack} right={
        <Pressable testID="doc-fav" accessibilityRole="button" accessibilityLabel={t.d_favourite} onPress={() => void save({ ...doc, favourite: !doc.favourite })} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={doc.favourite ? 'star' : 'star-outline'} size={26} color={doc.favourite ? th.warn : th.textDim} />
        </Pressable>
      } />
      <View style={{ paddingHorizontal: 18, gap: 8 }}>
        <Txt testID="doc-meta" size={13} color={th.textDim}>
          {dateTime(doc.startedAt)}{doc.endedAt ? ` · ${Math.max(1, Math.round((doc.endedAt - doc.startedAt) / 60000))} ${t.x_minutesUnit}` : ''}{doc.location ? ` · ${doc.location}` : ''}{doc.confidential ? ` · ${t.x_confidential}` : ''}
        </Txt>
        <Segmented testID="doc-tab" value={tab} onChange={setTab} options={[{ value: 'summary', label: t.d_tabSummary, icon: 'list' }, { value: 'full', label: t.d_tabFull, icon: 'document-text-outline' }]} />
      </View>
      <ScrollView testID="doc-body" contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 60 }}>
        {error && <Txt testID="doc-error" color={th.danger}>{error}</Txt>}
        {speaker && paragraphs.length > 0 && (
          <View testID="read-aloud" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', backgroundColor: th.accentSoft, borderRadius: 18, padding: 8 }}>
            <Ionicons name="volume-high-outline" size={20} color={th.accentStrong} />
            <Txt size={14} weight="semibold" style={{ flex: 1 }}>{t.ra_title}{reading !== null ? ` · ${reading + 1}/${paragraphs.length}` : ''}</Txt>
            {doc.lines.length > 0 && <Segmented testID="ra-lang" value={readLang} onChange={(v) => { stopReading(); setReadLang(v); }} options={[{ value: 'km', label: t.ra_khmer }, { value: 'src', label: t.ra_original }]} />}
            <Pressable testID="ra-prev" accessibilityRole="button" accessibilityLabel={t.ra_prev} disabled={reading === null} onPress={() => void readFrom((reading ?? 1) - 1)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: reading === null ? 0.4 : 1 }}><Ionicons name="play-skip-back" size={20} color={th.accentStrong} /></Pressable>
            <Pressable testID="ra-play" accessibilityRole="button" accessibilityLabel={reading === null ? t.ra_play : t.ra_pause} onPress={() => (reading === null ? void readFrom(0) : stopReading())} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: th.accent, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={reading === null ? 'play' : 'pause'} size={22} color={th.accentText} /></Pressable>
            <Pressable testID="ra-next" accessibilityRole="button" accessibilityLabel={t.ra_next} disabled={reading === null} onPress={() => void readFrom((reading ?? -1) + 1)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: reading === null ? 0.4 : 1 }}><Ionicons name="play-skip-forward" size={20} color={th.accentStrong} /></Pressable>
          </View>
        )}
        {!!doc.body && !doc.lines.length && tab === 'full' && <Txt testID="doc-text-body" size={18} selectable>{doc.body}</Txt>}
        {busy && <Txt testID="doc-busy" color={th.accentStrong} weight="semibold">{busy}</Txt>}

        {tab === 'summary' && (
          <>
            {m ? (
              <View testID="doc-minutes" style={{ gap: 14 }}>
                {m.provider === 'simulated' && <Txt testID="doc-simulated" size={13} weight="semibold" color={th.warn}>{t.d_simulated}</Txt>}
                <View style={{ gap: 4 }}>
                  <Txt size={16} weight="bold" color={th.accentStrong}>{t.x_summary}</Txt>
                  <Txt size={19} selectable testID="doc-summary">{m.summary || t.x_notStated}</Txt>
                </View>
                {list(t.x_decisions, m.decisions)}
                <View style={{ gap: 4 }}>
                  <Txt size={16} weight="bold" color={th.accentStrong}>{t.x_actions}</Txt>
                  {m.actions.length ? m.actions.map((a, i) => (
                    <View key={i} testID="doc-action" style={{ backgroundColor: th.surface, borderRadius: 12, padding: 10 }}>
                      <Txt size={17} selectable>{a.task}</Txt>
                      <Txt size={13} color={th.textDim}>{t.x_owner}: {a.owner || t.x_notStated} · {t.x_deadline}: {a.deadline || t.x_notStated}</Txt>
                    </View>
                  )) : <Txt size={15} color={th.textFaint}>{t.x_notStated}</Txt>}
                </View>
                {list(t.x_objectives, m.objectives)}
                {list(t.x_keyPoints, m.keyPoints)}
                {list(t.x_statements, m.statements)}
                {list(t.x_agreements, m.agreements)}
                {list(t.x_unresolved, m.unresolved)}
                {list(t.x_followUps, m.followUps)}
                <View style={{ gap: 4, backgroundColor: th.raised, borderRadius: 14, padding: 12 }}>
                  <Txt size={16} weight="bold" color={th.accentStrong}>{t.x_recommendations}</Txt>
                  <Txt testID="doc-reco-note" size={12} color={th.textFaint}>{t.x_recommendationsNote}</Txt>
                  {m.recommendations.length ? m.recommendations.map((it, i) => <Txt key={i} size={16} selectable>• {it}</Txt>) : <Txt size={15} color={th.textFaint}>—</Txt>}
                </View>
                <Txt size={12} color={th.textFaint}>{t.d_madeBy}: {m.provider} · {dateTime(m.generatedAt)}</Txt>
              </View>
            ) : <Txt testID="doc-no-minutes" color={th.textFaint}>{t.d_noMinutes}</Txt>}
            <Button testID="doc-generate" icon="sparkles-outline" label={m ? t.d_regenerate : t.d_generate} onPress={() => void makeMinutes()} disabled={!!busy || !doc.lines.length} kind={m ? 'ghost' : 'primary'} />
          </>
        )}

        {tab === 'full' && (
          <>
            <TextInput testID="doc-search" value={q} onChangeText={setQ} placeholder={t.l_search} placeholderTextColor={th.textFaint} style={input} />
            {lines.map(({ l, i }) => editing === i ? (
              <View key={i} style={{ gap: 8, backgroundColor: th.surface, borderRadius: 14, padding: 12 }}>
                <TextInput testID="line-speaker" value={draft.speaker} onChangeText={(speaker) => setDraft((d) => ({ ...d, speaker }))} placeholder={t.d_speaker} placeholderTextColor={th.textFaint} style={input} />
                <TextInput testID="line-text" value={draft.text} onChangeText={(text) => setDraft((d) => ({ ...d, text }))} multiline style={{ ...input, minHeight: 90, paddingVertical: 10 }} />
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <Button testID="line-save" label={t.d_save} onPress={() => { const next = doc.lines.slice(); next[i] = { ...l, text: draft.text.trim(), speaker: draft.speaker.trim(), edited: true }; setEditing(null); void save({ ...doc, lines: next }); }} />
                  <Button kind="ghost" label={t.d_cancel} onPress={() => setEditing(null)} />
                </View>
              </View>
            ) : (
              <Pressable key={i} testID="doc-line" onPress={() => { setEditing(i); setDraft({ text: l.text, speaker: l.speaker }); }} style={{ gap: 2, borderRadius: 12, padding: reading === i ? 8 : 0, backgroundColor: reading === i ? th.accentSoft : 'transparent' }}>
                <Txt size={12} color={th.textFaint}>{clock(l.at)}{l.speakerId && doc.speakers?.[l.speakerId] ? ` · ${doc.speakers[l.speakerId]}` : l.speakerId ? ` · ${t.spk_label} ${l.speakerId}` : ''}{l.speaker ? ` · ${l.speaker}` : ''} · {langLabel(l.srcLang, ui)}{l.edited ? ` · ${t.d_edit}` : ''}</Txt>
                <Txt size={18} selectable>{l.text || `(${t.failedLine})`}</Txt>
                <Txt size={14} color={th.textDim} selectable>{l.src}</Txt>
              </Pressable>
            ))}
            {!lines.length && <Txt color={th.textFaint} center>{t.historyEmpty}</Txt>}
          </>
        )}

        <Section title={t.d_export}>
          <Label>{t.d_template}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {templates.map((k) => (
              <Pressable key={k} testID={`tpl-${k}`} onPress={() => setTemplate(k)} style={{ minHeight: 44, paddingHorizontal: 14, borderRadius: 22, justifyContent: 'center', backgroundColor: tpl === k ? th.accent : th.raised }}>
                <Txt size={15} weight={tpl === k ? 'semibold' : 'medium'} color={tpl === k ? th.accentText : th.text}>{labels.templateNames[k]}</Txt>
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Button testID="export-docx" icon="document-outline" label={t.d_word} onPress={() => void exportAs('docx')} />
            <Button testID="export-pdf" kind="ghost" icon="print-outline" label={t.d_pdf} onPress={() => void exportAs('pdf')} />
            <Button testID="export-txt" kind="ghost" icon="reader-outline" label={t.d_txt} onPress={() => void exportAs('txt')} />
            <Button testID="export-template" kind="ghost" icon="document-attach-outline" label={t.d_withTemplate} onPress={() => void exportTemplate(false)} />
            <Button testID="export-pma" kind="ghost" icon="share-outline" label={t.d_pma} onPress={() => (doc.confidential ? setPmaAsk(true) : void shareToPma())} />
            {Platform.OS === 'web' && <Button testID="export-preview" kind="ghost" icon="eye-outline" label={t.d_preview} onPress={() => void exportAs('preview')} />}
          </View>
          {pmaAsk && (
            <Banner testID="pma-confidential" tone="warn" text={t.d_pmaConfidential}>
              <Button testID="pma-continue" kind="ghost" label={t.d_pmaContinue} onPress={() => void shareToPma()} />
            </Banner>
          )}
          {!!exportMsg && <Txt testID="export-msg" size={13} color={th.textDim}>{exportMsg}</Txt>}
          <Pressable testID="template-change" onPress={() => void exportTemplate(true)}><Txt size={13} color={th.accentStrong}>{t.d_templateChange}</Txt></Pressable>
        </Section>

        {speakerIds.length > 0 && (
          <Section title={t.spk_title} testID="doc-speakers">
            {speakerIds.map((sid) => (
              <View key={sid} style={{ gap: 4 }}>
                <Label>{t.spk_label} {sid}</Label>
                <TextInput testID={`spk-name-${sid}`} defaultValue={doc.speakers?.[sid] ?? ''} placeholder={t.spk_namePlaceholder} placeholderTextColor={th.textFaint}
                  onEndEditing={(e) => void save({ ...doc, speakers: { ...(doc.speakers ?? {}), [sid]: e.nativeEvent.text.trim() } })} style={input} />
              </View>
            ))}
          </Section>
        )}

        <Section title={t.lib_folders}>
          <Label>{t.lib_move}</Label>
          <TextInput testID="doc-folder" defaultValue={doc.folder ?? ''} placeholder={t.lib_newFolder} placeholderTextColor={th.textFaint} onEndEditing={(e) => void save({ ...doc, folder: e.nativeEvent.text.trim().slice(0, 80) })} style={input} />
          <Label>{t.lib_tags}</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(doc.tags ?? []).map((tg) => (
              <Pressable key={tg} testID={`doc-tag-${tg}`} onPress={() => void save({ ...doc, tags: (doc.tags ?? []).filter((x) => x !== tg) })} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, backgroundColor: th.accentSoft }}>
                <Txt size={13}>#{tg}</Txt><Ionicons name="close" size={14} color={th.textDim} />
              </Pressable>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TextInput testID="doc-tag-input" value={tagDraft} onChangeText={setTagDraft} placeholder={t.lib_addTag} placeholderTextColor={th.textFaint} style={{ ...input, flex: 1 }}
              onSubmitEditing={() => { const v = tagDraft.trim().replace(/^#/, ''); if (v) { void save({ ...doc, tags: [...new Set([...(doc.tags ?? []), v])].slice(0, 20) }); setTagDraft(''); } }} />
            <Button testID="doc-tag-add" kind="ghost" icon="add" label={t.lib_addTag} disabled={!tagDraft.trim()} onPress={() => { const v = tagDraft.trim().replace(/^#/, ''); void save({ ...doc, tags: [...new Set([...(doc.tags ?? []), v])].slice(0, 20) }); setTagDraft(''); }} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
            <Button testID="doc-duplicate" kind="ghost" icon="copy-outline" label={t.lib_duplicate} onPress={() => void library.duplicate(doc.id).then(() => { onChanged(); setExportMsg(t.lib_duplicate + ' ✓'); })} />
            <Button testID="doc-versions" kind="ghost" icon="time-outline" label={`${t.lib_versions}${doc.versions?.length ? ` (${doc.versions.length})` : ''}`} onPress={() => setShowVersions((v) => !v)} />
          </View>
          {showVersions && (
            <View testID="doc-version-list" style={{ gap: 8 }}>
              {!doc.versions?.length ? <Txt size={14} color={th.textFaint}>{t.lib_noVersions}</Txt> : doc.versions.map((v) => (
                <View key={v.at} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Txt size={14} style={{ flex: 1 }}>{dateTime(v.at)} · {v.title}</Txt>
                  <Button testID="doc-version-restore" kind="ghost" label={t.lib_restoreVersion} onPress={() => void library.restoreVersion(doc.id, v.at).then(async () => { setDoc(await library.get(doc.id)); onChanged(); setShowVersions(false); })} />
                </View>
              ))}
            </View>
          )}
        </Section>

        <Section title={t.d_details}>
          <Label>{t.mt_title}</Label>
          <TextInput testID="doc-title" defaultValue={doc.title} onEndEditing={(e) => { const v = e.nativeEvent.text.trim(); if (v && v !== doc.title) void save({ ...doc, title: v }); }} style={input} />
          <Label>{t.mt_location}</Label>
          <TextInput testID="doc-location" defaultValue={doc.location} onEndEditing={(e) => void save({ ...doc, location: e.nativeEvent.text.trim() })} style={input} />
          <Label>{t.mt_participants}</Label>
          <TextInput testID="doc-participants" defaultValue={doc.participants.join(', ')} onEndEditing={(e) => void save({ ...doc, participants: e.nativeEvent.text.split(/[,،;]/).map((p) => p.trim()).filter(Boolean) })} style={input} />
          <Label>{t.mt_notes}</Label>
          <TextInput testID="doc-notes" defaultValue={doc.notes} onEndEditing={(e) => void save({ ...doc, notes: e.nativeEvent.text })} multiline style={{ ...input, minHeight: 80, paddingVertical: 10 }} />
          {confirmDelete ? (
            <View style={{ gap: 8 }}>
              <Txt color={th.danger}>{t.d_deleteAsk}</Txt>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button testID="doc-delete-yes" kind="danger" icon="trash-outline" label={t.d_delete} onPress={() => { void library.trash(doc.id).then(() => { onChanged(); onBack(); }); }} />
                <Button kind="ghost" label={t.d_cancel} onPress={() => setConfirmDelete(false)} />
              </View>
            </View>
          ) : <Button testID="doc-delete" kind="danger" icon="trash-outline" label={t.d_delete} onPress={() => setConfirmDelete(true)} />}
        </Section>
      </ScrollView>

      {preview !== null && Platform.OS === 'web' && (
        <View testID="doc-preview" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: th.bg }}>
          <ScreenHeader title={t.d_preview} onBack={() => setPreview(null)} testID="preview-close" />
          <iframe title="preview" srcDoc={preview} style={{ flex: 1, border: 0, background: '#fff', width: '100%' }} />
        </View>
      )}
    </View>
  );
}
