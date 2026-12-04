import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import type { Library } from '../docs/library';
import type { SavedDoc } from '../docs/model';
import type { Api } from '../engine/phpProviders';
import { useT } from '../i18n';
import { SyncClient, type DeviceInfo, type SyncStatus } from '../sync/client';
import { deviceLabel } from '../sync/device';
import { indexedDbSyncStore, memorySyncStore } from '../sync/store';
import { syncErrorText, useSyncStrings } from '../sync/strings';
import { TOUCH, font, useTheme } from '../theme';
import { Backdrop, Banner, Button, EmptyState, Label, Row, ScreenHeader, Section, Skeleton, ToggleRow, Txt } from '../ui/kit';

/**
 * Settings → Sync between devices. Reached only from Settings (never from a main path).
 * Pass `client` to share the app-wide SyncClient (background sync); otherwise one is made here.
 */
export function SyncSettings({ api, library, onBack, client: given, saveToken }: { api: Api; library: Library; onBack: () => void; client?: SyncClient; saveToken?: (token: string) => Promise<void> }) {
  const th = useTheme();
  const s = useSyncStrings();
  const { ui } = useT();
  const client = useMemo(
    () => given ?? new SyncClient({ api, library, store: typeof indexedDB !== 'undefined' ? indexedDbSyncStore() : memorySyncStore(), saveToken, deviceLabel: () => deviceLabel() }),
    [given, api, library, saveToken],
  );
  const [st, setSt] = useState<SyncStatus>(client.status());
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[] | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [ask, setAsk] = useState<{ text: string; tone: 'warn' | 'error'; run: () => Promise<void> } | null>(null);
  const [secret, setSecret] = useState<SavedDoc[]>([]);
  const [note, setNote] = useState('');

  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.bg, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const when = (t: number | null) => (t ? new Date(t).toLocaleString(ui === 'km' ? 'km-KH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : s.never);
  const mb = (b: number) => (b / 1048576).toFixed(1) + ' MB';

  const loadDevices = useCallback(async () => {
    try { setDevices((await client.devices()).devices); } catch { setDevices([]); }
  }, [client]);
  const loadSecret = useCallback(async () => setSecret((await library.list()).filter((d) => d.confidential)), [library]);

  useEffect(() => {
    const off = client.onStatus(setSt);
    void client.init().then((x) => {
      if (x.phase !== 'unavailable' && x.phase !== 'unknown') void loadDevices();
    });
    void loadSecret();
    return () => { off(); };
  }, [client, loadDevices, loadSecret]);

  /** Runs an action with a busy state; errors are shown in Khmer/English, never thrown. */
  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(null); setNote('');
    try { await fn(); } catch (e) { setErr((e as { code?: string }).code ?? 'unknown'); }
    finally { setBusy(false); }
  };

  const enable = () => act(async () => {
    if (pass1.length < 8) { setErr('passphrase_short'); return; }
    if (pass1 !== pass2) { setErr('mismatch'); return; }
    await client.setup(pass1);
    setPass1(''); setPass2('');
    await client.syncNow();
  });
  const unlock = () => act(async () => { await client.unlock(pass1); setPass1(''); await client.syncNow(); });

  const toggleDoc = (d: SavedDoc, on: boolean) => {
    const apply = async () => { await client.setDocSync(d.id, on); await loadSecret(); };
    if (on) setAsk({ text: s.confidentialWarn, tone: 'warn', run: apply });
    else void act(apply);
  };

  const phaseText = s[`phase_${st.phase}` as const];
  const errText = err === 'mismatch' ? s.passMismatch : syncErrorText(s, err) || syncErrorText(s, st.error);
  const on = st.phase === 'idle' || st.phase === 'syncing' || st.phase === 'offline' || (st.phase === 'error' && !!st.lastSyncAt);

  return (
    <Backdrop>
      <View style={{ flex: 1, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
        <ScreenHeader testID="sync-back" title={s.title} onBack={onBack} />
        <ScrollView contentContainerStyle={{ padding: 18, gap: 22, paddingBottom: 48 }}>
          <Txt size={15} color={th.textDim}>{s.intro}</Txt>

          {ask && (
            <Banner testID="sync-confirm" tone={ask.tone} text={ask.text}>
              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                <Button testID="sync-confirm-yes" kind={ask.tone === 'error' ? 'danger' : 'primary'} label={s.confirm} onPress={() => { const a = ask; setAsk(null); void act(a.run); }} />
                <Button testID="sync-confirm-no" kind="ghost" label={s.cancel} onPress={() => setAsk(null)} />
              </View>
            </Banner>
          )}

          <Section title={s.status} testID="sync-status">
            {st.phase === 'unknown' ? <Skeleton height={22} /> : (
              <Row icon={st.phase === 'idle' ? 'cloud-done-outline' : st.phase === 'syncing' ? 'sync-outline' : st.phase === 'offline' ? 'cloud-offline-outline' : st.phase === 'locked' ? 'lock-closed-outline' : 'cloud-outline'} title={phaseText} testID="sync-phase" />
            )}
            {on && (
              <>
                <Txt size={15} color={th.textDim} testID="sync-last">{s.lastSync}: {when(st.lastSyncAt)}</Txt>
                <Txt size={15} color={th.textDim} testID="sync-pending">{s.pending}: {st.pending}</Txt>
                {st.quota > 0 && <Txt size={15} color={th.textDim}>{s.storage}: {mb(st.used)} / {mb(st.quota)}</Txt>}
                {st.conflicts > 0 && <Banner tone="info" text={s.conflicts} />}
                <Button testID="sync-now" icon="sync" label={s.syncNow} disabled={busy || st.phase === 'syncing'} onPress={() => void act(async () => { await client.syncNow(); })} />
              </>
            )}
            {busy && <Txt size={14} color={th.textDim}>{s.working}</Txt>}
            {errText ? <Banner testID="sync-error" tone="error" text={errText} /> : null}
            {note ? <Banner tone="success" text={note} /> : null}
          </Section>

          {st.phase === 'off' && (
            <Section title={s.enableTitle} testID="sync-enable">
              <Banner tone="warn" text={s.warning} />
              <Label>{s.passphrase}</Label>
              <TextInput testID="sync-pass1" value={pass1} onChangeText={setPass1} secureTextEntry autoCapitalize="none" autoCorrect={false} style={input} />
              <Label>{s.passphraseAgain}</Label>
              <TextInput testID="sync-pass2" value={pass2} onChangeText={setPass2} secureTextEntry autoCapitalize="none" autoCorrect={false} style={input} />
              <Button testID="sync-enable-go" icon="lock-closed" label={s.enable} disabled={busy || !pass1 || !pass2} onPress={() => void enable()} />
            </Section>
          )}

          {st.phase === 'locked' && (
            <Section title={s.unlockTitle} testID="sync-unlock">
              <Txt size={15} color={th.textDim}>{s.unlockHint}</Txt>
              <TextInput testID="sync-pass-unlock" value={pass1} onChangeText={setPass1} secureTextEntry autoCapitalize="none" autoCorrect={false} style={input} />
              <Button testID="sync-unlock-go" icon="key" label={s.unlock} disabled={busy || !pass1} onPress={() => void unlock()} />
              <Txt size={15} weight="semibold">{s.forgotTitle}</Txt>
              <Txt size={14} color={th.textDim}>{s.forgotHint}</Txt>
              <Button testID="sync-reset" kind="danger" label={s.resetServer} onPress={() => setAsk({ text: s.forgotConfirm, tone: 'error', run: () => client.resetServer() })} />
            </Section>
          )}

          {(on || st.phase === 'locked' || st.phase === 'off' || st.phase === 'disabled') && (
            <Section title={s.devices} testID="sync-devices">
              {devices === null ? <Skeleton height={42} /> : devices.length === 0 ? <EmptyState icon="phone-portrait-outline" text={s.devicesEmpty} /> : devices.map((d) => (
                <View key={d.id} style={{ gap: 8 }}>
                  <Row icon={d.current ? 'phone-portrait' : 'phone-portrait-outline'} testID={`device-${d.id}`}
                    title={(d.label || d.agent || '—') + (d.current ? ` · ${s.thisDevice}` : '')}
                    subtitle={`${d.agent ? d.agent + ' · ' : ''}${s.lastSeen}: ${when(d.lastSeenAt * 1000)}`} />
                  {renaming?.id === d.id ? (
                    <View style={{ gap: 8 }}>
                      <Label>{s.deviceName}</Label>
                      <TextInput testID={`device-name-${d.id}`} value={renaming.label} onChangeText={(label) => setRenaming({ id: d.id, label })} maxLength={60} style={input} />
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Button testID={`device-save-${d.id}`} label={s.save} disabled={!renaming.label.trim()} onPress={() => void act(async () => { await client.renameDevice(d.id, renaming.label.trim()); setRenaming(null); await loadDevices(); })} />
                        <Button kind="ghost" label={s.cancel} onPress={() => setRenaming(null)} />
                      </View>
                    </View>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                      <Button testID={`device-rename-${d.id}`} kind="ghost" icon="create-outline" label={s.rename} onPress={() => setRenaming({ id: d.id, label: d.label })} />
                      <Button testID={`device-revoke-${d.id}`} kind="danger" icon="close-circle-outline" label={s.revoke}
                        onPress={() => setAsk({ text: d.current ? s.revokeSelfConfirm : s.revokeConfirm, tone: 'error', run: async () => { await client.revokeDevice(d.id, d.current); if (!d.current) await loadDevices(); } })} />
                    </View>
                  )}
                </View>
              ))}
              {devices && devices.length > 1 && (
                <Button testID="device-revoke-others" kind="danger" label={s.revokeOthers}
                  onPress={() => setAsk({ text: s.revokeConfirm, tone: 'error', run: async () => { const n = await client.revokeOthers(); setNote(`${s.revokedOthers}: ${n}`); await loadDevices(); } })} />
              )}
            </Section>
          )}

          {on && (
            <Section title={s.docsTitle} testID="sync-docs">
              <Txt size={15} color={th.textDim}>{s.docsNote}</Txt>
              {secret.length === 0 ? <Txt size={15} color={th.textFaint}>{s.docsNone}</Txt> : secret.map((d) => (
                <ToggleRow key={d.id} testID={`doc-sync-${d.id}`} label={d.title} hint={s.allowSync} value={d.syncAllowed === true} onChange={(v) => toggleDoc(d, v)} />
              ))}
              <Txt size={13} color={th.textFaint}>{s.privacy}</Txt>
            </Section>
          )}

          {on && (
            <Section title={s.forget}>
              <Txt size={14} color={th.textDim}>{s.forgetHint}</Txt>
              <Button testID="sync-forget" kind="ghost" icon="log-out-outline" label={s.forget} onPress={() => void act(() => client.forget())} />
            </Section>
          )}
        </ScrollView>
      </View>
    </Backdrop>
  );
}
