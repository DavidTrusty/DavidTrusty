import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { Library } from '../docs/library';
import { langLabel, useT } from '../i18n';
import { OFFLINE_LANGS, PACKS } from '../offline/catalogue';
import { TranslationMemory } from '../offline/memory';
import { useOnline } from '../offline/online';
import { browserPackEnv, formatBytes, install, isInstalled, packBytes, remove, type Pack, type PackEnv } from '../offline/packs';
import { useTheme } from '../theme';
import { Button, Glass, Label, ScreenHeader, Txt } from '../ui/kit';

const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

/** The app's own folder on the server ("…/" of the page), where the packs are published. */
export function packBase(): string {
  if (typeof location === 'undefined') return '/';
  return location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
}

type PackState = { installed: boolean; progress: number | null; error: boolean };

/**
 * 4.0 Offline languages: what works without internet, the cached translations (with their size and a
 * Delete button), and the optional downloads. Nothing is downloaded unless the user presses Download.
 */
export function OfflineLanguages({ library, historyEnabled, onBack }: { library: Library | null; historyEnabled: boolean; onBack: () => void }) {
  const th = useTheme();
  const { t, ui } = useT();
  const online = useOnline();
  const [env] = useState<PackEnv | null>(() => browserPackEnv(packBase()));
  const [stats, setStats] = useState<{ entries: number; bytes: number } | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [cleared, setCleared] = useState<number | null>(null);
  const [packs, setPacks] = useState<Record<string, PackState>>({});
  const [usage, setUsage] = useState<number | null>(null);

  const refresh = async () => {
    if (library) {
      setStats(await new TranslationMemory(library).stats());
      const travel = (await library.listRecords('travel:')).length;
      const texts = (await library.list()).filter((d) => d.kind === 'text').length;
      setSavedCount(travel + texts);
    }
    if (env) {
      const next: Record<string, PackState> = {};
      for (const p of PACKS) next[p.id] = { installed: await isInstalled(env, p).catch(() => false), progress: null, error: false };
      setPacks((cur) => Object.fromEntries(Object.entries(next).map(([k, v]) => [k, cur[k]?.progress != null ? cur[k]! : v])));
    }
    const est = typeof navigator !== 'undefined' ? await navigator.storage?.estimate?.().catch(() => null) : null;
    setUsage(est?.usage ?? null);
  };
  useEffect(() => { void refresh(); }, [library, env]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async (p: Pack) => {
    if (!env) return;
    setPacks((m) => ({ ...m, [p.id]: { installed: false, progress: 0, error: false } }));
    try {
      await install(env, p, (f) => setPacks((m) => ({ ...m, [p.id]: { installed: false, progress: f, error: false } })));
      setPacks((m) => ({ ...m, [p.id]: { installed: true, progress: null, error: false } }));
    } catch {
      await remove(env, p).catch(() => undefined);
      setPacks((m) => ({ ...m, [p.id]: { installed: false, progress: null, error: true } }));
    }
    void refresh();
  };
  const del = async (p: Pack) => {
    if (!env) return;
    await remove(env, p);
    setPacks((m) => ({ ...m, [p.id]: { installed: false, progress: null, error: false } }));
    void refresh();
  };
  const clearCache = async () => {
    if (!library) return;
    setCleared(await new TranslationMemory(library).clear());
    void refresh();
  };

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={t.ol_title} onBack={onBack} testID="ol-back" />
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 48 }} testID="offline-languages">
        <Glass style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={[{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: online ? (th.prism ? th.prism.tintAqua : th.raised) : th.warnSoft }]}>
              <Ionicons name={online ? 'cloud-done' : 'cloud-offline'} size={22} color={online ? (th.prism ? th.prism.iconAqua : th.text) : th.warn} />
            </View>
            <Txt testID={online ? 'ol-online' : 'ol-offline'} size={16} weight="semibold" style={{ flex: 1 }}>{online ? t.ol_online : t.ol_offline}</Txt>
          </View>
          <Txt size={14} color={th.textDim}>{t.ol_intro}</Txt>
        </Glass>

        <Label>{t.ol_works}</Label>
        <Glass style={{ padding: 16, gap: 14 }}>
          <View style={{ gap: 2 }} testID="ol-saved">
            <Txt size={16} weight="semibold">{t.ol_saved} · {savedCount}</Txt>
            <Txt size={13} color={th.textDim}>{t.ol_savedHint}</Txt>
          </View>
          <View style={{ gap: 4 }} testID="ol-cache">
            <Txt size={16} weight="semibold">{t.ol_cache}</Txt>
            {stats && <Txt testID="ol-cache-stats" size={14}>{fill(t.ol_entries, { n: stats.entries, size: formatBytes(stats.bytes) })}</Txt>}
            <Txt size={13} color={th.textDim}>{historyEnabled ? t.ol_cacheOn : t.ol_cacheOff}</Txt>
            {stats && stats.entries > 0 && <Button testID="ol-cache-clear" kind="ghost" icon="trash-outline" label={t.ol_clear} onPress={() => void clearCache()} />}
            {cleared != null && <Txt testID="ol-cache-cleared" size={13} color={th.textDim}>{fill(t.ol_cleared, { n: cleared })}</Txt>}
          </View>
          <View style={{ gap: 2 }}>
            <Txt size={16} weight="semibold">{t.ol_camera}</Txt>
            <Txt size={13} color={th.textDim}>{t.ol_cameraHint}</Txt>
          </View>
          <View style={{ gap: 2 }}>
            <Txt size={16} weight="semibold">{t.ol_voice}</Txt>
            <Txt size={13} color={th.textDim}>{t.ol_voiceHint}</Txt>
          </View>
        </Glass>

        <Label>{t.ol_packs}</Label>
        <Glass style={{ padding: 16, gap: 14 }} testID="ol-packs">
          {!env && <Txt size={14} color={th.textDim}>{t.ol_noStorage}</Txt>}
          {env && PACKS.length === 0 && <Txt size={14} color={th.textDim}>{t.ol_noPacks}</Txt>}
          {env && PACKS.map((p) => {
            const st = packs[p.id];
            return (
              <View key={p.id} style={{ gap: 4 }} testID={`ol-pack-${p.id}`}>
                <Txt size={16} weight="semibold">{fill(t.ol_packOcr, { lang: langLabel(p.lang, ui) })}</Txt>
                <Txt size={13} color={th.textDim}>{p.quality === 'good' ? t.ol_qGood : t.ol_qFair}</Txt>
                <Txt testID={`ol-pack-${p.id}-size`} size={13} color={th.textDim}>{fill(t.ol_size, { size: formatBytes(packBytes(p)) })}{st?.installed ? ` · ${t.ol_installed}` : ''}</Txt>
                {st?.progress != null ? (
                  <View style={{ gap: 4 }}>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: th.border, overflow: 'hidden' }}>
                      <View style={{ height: 6, width: `${Math.round(st.progress * 100)}%`, backgroundColor: th.accent }} />
                    </View>
                    <Txt testID={`ol-pack-${p.id}-progress`} size={13}>{fill(t.ol_downloading, { p: Math.round(st.progress * 100) })}</Txt>
                  </View>
                ) : st?.installed ? (
                  <Button testID={`ol-pack-${p.id}-delete`} kind="ghost" icon="trash-outline" label={t.ol_delete} onPress={() => void del(p)} />
                ) : (
                  <Button testID={`ol-pack-${p.id}-download`} kind="ghost" icon="cloud-download-outline" label={t.ol_download} disabled={!online} onPress={() => void download(p)} />
                )}
                {st?.error && <Txt testID={`ol-pack-${p.id}-error`} size={13} color={th.warn}>{t.ol_packFail}</Txt>}
              </View>
            );
          })}
          {usage != null && <Txt testID="ol-storage" size={13} color={th.textDim}>{fill(t.ol_storage, { size: formatBytes(usage) })}</Txt>}
        </Glass>

        <Label>{t.ol_langs}</Label>
        <Glass style={{ padding: 16, gap: 10 }} testID="ol-langs">
          {OFFLINE_LANGS.map((c) => {
            const pack = PACKS.find((p) => p.lang === c && packs[p.id]?.installed);
            return (
              <View key={c} style={{ gap: 2, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: th.border }} testID={`ol-lang-${c}`}>
                <Txt size={16} weight="semibold">{langLabel(c, ui)} ⇄ {langLabel('km', ui)}</Txt>
                <Txt size={13} color={th.textDim}>{t.ol_trOnline}</Txt>
                <Txt size={13} color={th.textDim}>{t.ol_trCached}</Txt>
                {pack && <Txt size={13} color={th.textDim}>{fill(t.ol_packOcr, { lang: langLabel(c, ui) })} · {t.ol_installed}</Txt>}
              </View>
            );
          })}
        </Glass>

        <Glass style={{ padding: 16, gap: 6 }} testID="ol-why">
          <Txt size={16} weight="semibold">{t.ol_whyTitle}</Txt>
          <Txt size={14} color={th.textDim}>{t.ol_why}</Txt>
        </Glass>
      </ScrollView>
    </View>
  );
}
