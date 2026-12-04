import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import type { Library } from '../docs/library';
import { useT } from '../i18n';
import { native, type UpdateInfo } from '../native/bridge';
import { enrolLock, lockSupport, type LockSupport } from '../security/lock';
import { termsToGlossary, type AppSettings, type Term } from '../store';
import { PALETTE, RADIUS, TOUCH, font, useTheme, type Appearance } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, Label, Row, ScreenHeader, Section, Segmented, ToggleRow, Txt } from '../ui/kit';
import { useNavInset } from '../ui/Nav';
import { APP_VERSION } from '../version';
import { pickFile, readText, saveOrShare } from '../web';

export type ProfilePage = 'root' | 'appearance' | 'security' | 'updates' | 'dictionary' | 'about';

type Props = {
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  library: Library | null;
  onLibraryChanged: () => void;
  page: ProfilePage;
  setPage: (p: ProfilePage) => void;
  openGeneral: () => void;
  openUsage: () => void;
  openDeviceTest: () => void;
  openDiagnostics?: () => void;
  /** account & devices (sync) screen, when the sync module is present */
  openSync?: () => void;
};

/** PROFILE tab: appearance, security, account and devices, updates, dictionary, general settings, about. */
export function Profile(p: Props) {
  const { t } = useT();
  const back = () => p.setPage('root');
  if (p.page === 'appearance') return <Page title={t.p_appearance} onBack={back} testID="appearance"><AppearancePage {...p} /></Page>;
  if (p.page === 'security') return <Page title={t.p_security} onBack={back} testID="security"><SecurityPage {...p} /></Page>;
  if (p.page === 'updates') return <Page title={t.p_updates} onBack={back} testID="updates"><UpdatesPage /></Page>;
  if (p.page === 'dictionary') return <Page title={t.p_dictionary} onBack={back} testID="dictionary"><DictionaryPage {...p} /></Page>;
  if (p.page === 'about') return <Page title={t.p_about} onBack={back} testID="about"><AboutPage /></Page>;
  return <ProfileRoot {...p} />;
}

function Page({ title, onBack, children, testID }: { title: string; onBack: () => void; children: ReactNode; testID: string }) {
  const inset = useNavInset();
  return (
    <View testID={testID} style={{ flex: 1, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={title} onBack={onBack} testID={`${testID}-back`} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: inset + 10, gap: 14 }}>{children}</ScrollView>
    </View>
  );
}

function ProfileRoot({ setPage, openGeneral, openUsage, openDeviceTest, openDiagnostics, openSync, settings }: Props) {
  const th = useTheme();
  const { t } = useT();
  const inset = useNavInset();
  const apName: Record<Appearance, string> = { hybrid: t.ap_hybrid, glacier: t.ap_glacier, titanium: t.ap_titanium, system: t.ap_system };
  return (
    <ScrollView testID="profile" contentContainerStyle={{ padding: 18, paddingBottom: inset + 10, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <Txt size={26} weight="bold">{t.p_title}</Txt>
      <Glass tone="hero" style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: th.hero.raised, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="language" size={30} color={th.hero.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt size={20} weight="bold" color={th.hero.text}>Khmer Live</Txt>
          <Txt size={13} color={th.hero.textDim}>{t.up_current}: {APP_VERSION}</Txt>
        </View>
      </Glass>
      <Section title={t.p_general}>
        <Row testID="profile-appearance" icon="color-palette-outline" title={t.p_appearance} subtitle={apName[settings.appearance]} onPress={() => setPage('appearance')} />
        <Row testID="profile-general" icon="options-outline" title={t.settings} onPress={openGeneral} />
        <Row testID="profile-dictionary" icon="book-outline" title={t.p_dictionary} subtitle={settings.terms.length ? String(settings.terms.length) : undefined} onPress={() => setPage('dictionary')} />
      </Section>
      <Section title={t.p_security}>
        <Row testID="profile-security" icon="lock-closed-outline" title={t.p_security} subtitle={settings.appLock ? '🔒' : undefined} onPress={() => setPage('security')} />
        {openSync && <Row testID="profile-sync" icon="sync-outline" title={t.p_sync} onPress={openSync} />}
      </Section>
      <Section title={t.p_about}>
        <Row testID="profile-updates" icon="cloud-download-outline" title={t.p_updates} onPress={() => setPage('updates')} />
        <Row testID="profile-usage" icon="speedometer-outline" title={t.u_title} onPress={openUsage} />
        {openDiagnostics && <Row testID="profile-diagnostics" icon="pulse-outline" title={t.dg_open} onPress={openDiagnostics} />}
        <Row testID="profile-devicetest" icon="hardware-chip-outline" title={t.d_open} onPress={openDeviceTest} />
        <Row testID="profile-about" icon="information-circle-outline" title={t.p_about} onPress={() => setPage('about')} />
      </Section>
    </ScrollView>
  );
}

/** Four appearances with a live miniature of each (colours from the approved palette only). */
function AppearancePage({ settings, update }: Props) {
  const th = useTheme();
  const { t } = useT();
  const opts: { id: Appearance; name: string; hint: string; page: string; panel: string; card: string }[] = [
    { id: 'hybrid', name: t.ap_hybrid, hint: t.ap_hybridHint, page: PALETTE.bg, panel: PALETTE.heroTitanium, card: PALETTE.surface },
    { id: 'glacier', name: t.ap_glacier, hint: t.ap_glacierHint, page: PALETTE.bg, panel: PALETTE.ice, card: PALETTE.surface },
    { id: 'titanium', name: t.ap_titanium, hint: t.ap_titaniumHint, page: PALETTE.charcoal, panel: PALETTE.heroTitanium, card: PALETTE.darkSurface },
    { id: 'system', name: t.ap_system, hint: t.ap_systemHint, page: PALETTE.bg, panel: PALETTE.charcoal, card: PALETTE.darkSurface },
  ];
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' }}>
        {opts.map((o) => {
          const on = settings.appearance === o.id;
          return (
            <Pressable key={o.id} testID={`ap-${o.id}`} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => { tap(); update({ appearance: o.id }); }}
              style={{ width: '48%', borderRadius: RADIUS.lg, borderWidth: 2, borderColor: on ? th.accentStrong : th.border, backgroundColor: th.surface, padding: 10, gap: 8 }}>
              <View style={{ height: 96, borderRadius: 14, backgroundColor: o.page, padding: 8, gap: 6, overflow: 'hidden' }}>
                {o.id === 'system' && <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '50%', backgroundColor: PALETTE.charcoal }} />}
                <View style={{ height: 44, borderRadius: 10, backgroundColor: o.panel, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: PALETTE.steel }} />
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[0, 1, 2].map((i) => <View key={i} style={{ flex: 1, height: 26, borderRadius: 8, backgroundColor: o.card, borderWidth: 1, borderColor: PALETTE.glassBorder }} />)}
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? th.accentStrong : th.textFaint} />
                <Txt size={16} weight="semibold">{o.name}</Txt>
              </View>
              <Txt size={12} color={th.textDim}>{o.hint}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Section title={t.p_general}>
        <ToggleRow testID="ap-solid" label={t.ap_solid} hint={t.ap_solidHint} value={settings.solidSurfaces} onChange={(solidSurfaces) => update({ solidSurfaces })} />
        <ToggleRow testID="ap-motion" label={t.ap_motion} value={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} />
        <ToggleRow testID="ap-large" label={t.ap_largeText} value={settings.largeText} onChange={(largeText) => update({ largeText })} />
        <ToggleRow testID="ap-haptics" label={t.ap_haptics} value={settings.haptics} onChange={(haptics) => update({ haptics })} />
      </Section>
    </>
  );
}

function SecurityPage({ settings, update, library, onLibraryChanged }: Props) {
  const th = useTheme();
  const { t } = useT();
  const [support, setSupport] = useState<LockSupport | null>(null);
  const [msg, setMsg] = useState('');
  const [askErase, setAskErase] = useState(false);
  useEffect(() => { void lockSupport().then(setSupport); }, []);
  const toggleLock = async (on: boolean) => {
    setMsg('');
    if (!on) { update({ appLock: false, lockCredential: '' }); return; }
    const id = await enrolLock(t.sec_locked);
    if (id === null) { setMsg(t.sec_unlockFailed); return; }
    update({ appLock: true, lockCredential: id });
  };
  const erase = async () => {
    if (!library) return;
    for (const d of await library.list()) await library.remove(d.id);
    for (const d of await library.bin()) await library.remove(d.id);
    onLibraryChanged(); setAskErase(false);
  };
  return (
    <>
      <Section title={t.sec_lock}>
        {support === 'none' ? <Banner testID="lock-unavailable" tone="info" text={t.sec_unavailable} /> : (
          <ToggleRow testID="app-lock" label={t.sec_lock} hint={t.sec_lockHint} value={settings.appLock} onChange={(v) => void toggleLock(v)} />
        )}
        {settings.appLock && (
          <>
            <Label>{t.sec_lockAfter}</Label>
            <Segmented testID="lock-after" value={String(settings.lockAfterMin)} onChange={(v) => update({ lockAfterMin: Number(v) })}
              options={[{ value: '0', label: t.sec_immediately }, { value: '1', label: '1′' }, { value: '5', label: '5′' }, { value: '15', label: '15′' }]} />
          </>
        )}
        {msg ? <Txt size={14} color={th.danger}>{msg}</Txt> : null}
      </Section>
      <Section title={t.sec_bin}>
        <Segmented testID="bin-days" value={String(settings.binDays)} onChange={(v) => update({ binDays: Number(v) })}
          options={[{ value: '7', label: `7 ${t.sec_days}` }, { value: '30', label: `30 ${t.sec_days}` }, { value: '90', label: `90 ${t.sec_days}` }, { value: '0', label: t.sec_binNever }]} />
      </Section>
      <Section title={t.sec_privacy}>
        <Txt testID="privacy-text" size={15} color={th.textDim}>{t.sec_privacyText}</Txt>
        {!askErase ? (
          <Button testID="erase-all" kind="danger" icon="trash-outline" label={t.sec_eraseAll} onPress={() => setAskErase(true)} disabled={!library} />
        ) : (
          <Banner testID="erase-confirm" tone="error" text={t.sec_eraseAsk}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button testID="erase-yes" kind="danger" label={t.vc_yes} onPress={() => void erase()} />
              <Button testID="erase-no" kind="ghost" label={t.vc_no} onPress={() => setAskErase(false)} />
            </View>
          </Banner>
        )}
      </Section>
    </>
  );
}

/**
 * Updates. Android app: the native updater (signed manifest, SHA-256 + signing-certificate check,
 * the system installer asks the user — never silent). PWA: the service worker fetches the new
 * version; the user chooses when to reload.
 */
function UpdatesPage() {
  const th = useTheme();
  const { t, ui } = useT();
  const [info, setInfo] = useState<UpdateInfo | null>(() => (native.available ? native.updateStatus() : null));
  const [web, setWeb] = useState<'idle' | 'checking' | 'none' | 'ready' | 'unavailable'>('idle');
  useEffect(() => {
    if (!native.available) return;
    return native.on((e) => { if (e.event === 'update') setInfo(e.data); });
  }, []);
  const checkWeb = async () => {
    setWeb('checking');
    try {
      const sw = (globalThis as { navigator?: Navigator }).navigator?.serviceWorker;
      const reg = await sw?.getRegistration();
      if (!reg) { setWeb('unavailable'); return; }
      const before = reg.active?.scriptURL;
      await reg.update();
      setWeb(reg.installing || reg.waiting || (reg.active && reg.active.scriptURL !== before) ? 'ready' : 'none');
    } catch { setWeb('unavailable'); }
  };
  const busy = info && (info.state === 'checking' || info.state === 'downloading' || info.state === 'verifying' || info.state === 'installing');
  return (
    <>
      <Glass style={{ padding: 16, gap: 6 }}>
        <Txt size={14} color={th.textDim}>{t.up_current}</Txt>
        <Txt testID="app-version" size={22} weight="bold">{native.available ? native.info()?.versionName ?? APP_VERSION : APP_VERSION}</Txt>
      </Glass>
      {native.available ? (
        <Section title={t.p_updates}>
          {info?.available ? (
            <>
              <Banner testID="update-available" tone="info" text={`${t.up_available}: ${info.versionName ?? ''}`} />
              {(ui === 'km' ? info.notesKm : info.notesEn) ? <Txt size={15}>{ui === 'km' ? info.notesKm : info.notesEn}</Txt> : null}
              {busy ? <Txt testID="update-progress" size={15} color={th.textDim}>{info.state === 'verifying' ? t.up_verifying : `${t.up_progress} ${Math.round(info.progress * 100)}%`}</Txt>
                : <Button testID="update-install" icon="download-outline" label={t.up_install} onPress={() => native.startUpdate()} />}
            </>
          ) : info?.state === 'idle' && info.current ? <Txt testID="update-none" size={15} color={th.textDim}>{t.up_none}</Txt> : null}
          {info?.error ? <Txt size={14} color={th.danger}>{info.error}</Txt> : null}
          <Button testID="update-check" kind="ghost" icon="refresh" label={t.up_check} onPress={() => native.checkUpdate()} disabled={!!busy} />
        </Section>
      ) : (
        <Section title={t.p_updates}>
          <Txt size={15} color={th.textDim}>{t.up_web}</Txt>
          {web === 'none' && <Txt testID="update-none" size={15}>{t.up_none}</Txt>}
          {web === 'ready' && <Button testID="update-reload" icon="refresh" label={t.up_reload} onPress={() => { if (Platform.OS === 'web') location.reload(); }} />}
          <Button testID="update-check" kind="ghost" icon="refresh" label={t.up_check} onPress={() => void checkWeb()} disabled={web === 'checking'} />
        </Section>
      )}
    </>
  );
}

const CATS = ['gov', 'title', 'admin', 'legal', 'diplo', 'politics', 'econ', 'org', 'name', 'tech', 'other'] as const;

/** Personal terminology dictionary: structured terms, flattened into the server prompt's glossary. */
function DictionaryPage({ settings, update }: Props) {
  const th = useTheme();
  const { t } = useT();
  const [src, setSrc] = useState('');
  const [km, setKm] = useState('');
  const [cat, setCat] = useState<string>('gov');
  const [msg, setMsg] = useState('');
  const save = (terms: Term[]) => update({ terms, glossary: termsToGlossary(terms) });
  const add = () => {
    if (!src.trim() || !km.trim()) return;
    const rest = settings.terms.filter((x) => x.src.trim().toLowerCase() !== src.trim().toLowerCase());
    save([{ src: src.trim(), km: km.trim(), category: cat }, ...rest].slice(0, 500));
    setSrc(''); setKm('');
  };
  const catLabel = (c: string) => (t as unknown as Record<string, string>)[`dict_cat_${c}`] ?? c;
  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const exportCsv = () => {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const csv = ['source,khmer,category', ...settings.terms.map((x) => [x.src, x.km, x.category].map(q).join(','))].join('\n');
    void saveOrShare('﻿' + csv, 'khmer-live-terms.csv', 'text/csv', false);
  };
  const importCsv = async () => {
    const f = await pickFile('.csv,text/csv,text/plain');
    if (!f) return;
    const rows = (await readText(f)).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    const parsed: Term[] = [];
    for (const r of rows) {
      const cells = r.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()) ?? [];
      const [s, k, c] = cells;
      if (!s || !k || s.toLowerCase() === 'source') continue;
      parsed.push({ src: s, km: k, category: CATS.includes(c as (typeof CATS)[number]) ? c! : 'other' });
    }
    const keys = new Set(parsed.map((x) => x.src.toLowerCase()));
    save([...parsed, ...settings.terms.filter((x) => !keys.has(x.src.toLowerCase()))].slice(0, 500));
    setMsg(`${t.dict_imported}: ${parsed.length}`);
  };
  return (
    <>
      <Section title={t.dict_add}>
        <TextInput testID="dict-src" value={src} onChangeText={setSrc} placeholder={t.dict_src} placeholderTextColor={th.textFaint} style={input} />
        <TextInput testID="dict-km" value={km} onChangeText={setKm} placeholder={t.dict_km} placeholderTextColor={th.textFaint} style={input} />
        <Label>{t.dict_category}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {CATS.map((c) => (
            <Pressable key={c} testID={`dict-cat-${c}`} onPress={() => setCat(c)} style={{ paddingHorizontal: 12, minHeight: 40, justifyContent: 'center', borderRadius: RADIUS.pill, borderWidth: 1, borderColor: cat === c ? th.accentStrong : th.border, backgroundColor: cat === c ? th.accentSoft : 'transparent' }}>
              <Txt size={13} weight={cat === c ? 'semibold' : 'regular'}>{catLabel(c)}</Txt>
            </Pressable>
          ))}
        </View>
        <Button testID="dict-save" icon="add" label={t.dict_add} onPress={add} disabled={!src.trim() || !km.trim()} />
      </Section>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button testID="dict-import" kind="ghost" icon="download-outline" label={t.dict_import} onPress={() => void importCsv()} />
        <Button testID="dict-export" kind="ghost" icon="share-outline" label={t.dict_export} onPress={exportCsv} disabled={!settings.terms.length} />
      </View>
      {msg ? <Txt testID="dict-msg" size={14} color={th.success}>{msg}</Txt> : null}
      <Section title={t.p_dictionary} testID="dict-list">
        {settings.terms.length === 0 ? <Txt size={15} color={th.textDim}>{t.dict_empty}</Txt> : settings.terms.map((x, i) => (
          <View key={x.src + i} testID={`dict-term-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH }}>
            <View style={{ flex: 1 }}>
              <Txt size={16} weight="semibold">{x.src} → {x.km}</Txt>
              <Txt size={12} color={th.textDim}>{catLabel(x.category)}</Txt>
            </View>
            <Pressable testID={`dict-del-${i}`} accessibilityRole="button" accessibilityLabel={t.lib_deleteForever} onPress={() => save(settings.terms.filter((_, j) => j !== i))} style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="close-circle-outline" size={24} color={th.textFaint} />
            </Pressable>
          </View>
        ))}
      </Section>
    </>
  );
}

function AboutPage() {
  const th = useTheme();
  const { t } = useT();
  return (
    <>
      <Txt size={16}>{t.s_about}</Txt>
      <Txt size={15} color={th.textDim}>{t.sec_privacyText}</Txt>
      <Txt size={13} color={th.textFaint}>Khmer Live {APP_VERSION}</Txt>
    </>
  );
}
