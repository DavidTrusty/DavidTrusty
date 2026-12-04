import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { itemsOn, monthGrid, upcoming, weekDays } from '../calendar/grid';
import { toIcs } from '../calendar/ics';
import { deleteItem, dismissSuggestion, dismissedSuggestions, listItems, newItemId, saveItem, type CalendarItem } from '../calendar/model';
import { askNotificationPermission, notificationsAllowed, notificationsSupported, startReminders } from '../calendar/reminders';
import { confirmSuggestion, suggestItems, type Suggestion } from '../calendar/suggest';
import { addDays, dmy, hm, longDate, monthName, parseDeadline, startOfDay, weekdayName } from '../intel/dates';
import type { IntelProps } from '../intel/props';
import { useIntelT } from '../intel/strings';
import { TOUCH, font, useTheme } from '../theme';
import { tap } from '../ui/haptics';
import { Banner, Button, Glass, IconButton, ScreenHeader, Section, ToggleRow, Txt, type IconName } from '../ui/kit';
import { saveOrShare } from '../web';
import { Pill } from './Assistant';

type View_ = 'month' | 'week' | 'day' | 'upcoming' | 'tasks' | 'inbox';

interface Draft {
  id: string | null;
  title: string;
  kind: CalendarItem['kind'];
  date: string;
  time: string;
  notes: string;
  done: boolean;
  docId?: string;
  lineIndex?: number;
  suggestion?: Suggestion;
  reviewed: boolean;
}

const KIND_ICON: Record<CalendarItem['kind'], IconName> = { event: 'calendar-outline', deadline: 'flag-outline', task: 'checkbox-outline' };

/** Calendar and tasks, stored encrypted on this device. Suggestions from meetings need the user's confirmation. */
export function Calendar({ library, openDoc, onBack }: IntelProps) {
  const th = useTheme();
  const { s, lang } = useIntelT();
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [view, setView] = useState<View_>('month');
  const [day, setDay] = useState(() => startOfDay(Date.now()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [remind, setRemind] = useState(() => notificationsAllowed());
  const [note, setNote] = useState('');

  const reload = useCallback(async () => {
    if (!library) return;
    const list = await listItems(library);
    setItems(list);
    const exclude = [...(await dismissedSuggestions(library)), ...list.map((i) => i.suggestionId).filter((x): x is string => !!x)];
    setSuggestions(suggestItems(await library.list(), { exclude }));
  }, [library]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => (library && remind ? startReminders(library, s.c_reminderTitle) : undefined), [library, remind, s.c_reminderTitle]);

  const input = { minHeight: TOUCH, borderRadius: 14, borderWidth: 1, borderColor: th.border, backgroundColor: th.surface, color: th.text, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 17 } as const;
  const kindLabel = (k: CalendarItem['kind']) => (k === 'event' ? s.c_kEvent : k === 'deadline' ? s.c_kDeadline : s.c_kTask);

  const openNew = () => setDraft({ id: null, title: '', kind: 'event', date: dmy(day), time: '', notes: '', done: false, reviewed: false });
  const openEdit = (i: CalendarItem) => setDraft({ id: i.id, title: i.title, kind: i.kind, date: dmy(i.start), time: i.allDay ? '' : hm(i.start), notes: i.notes, done: i.done, docId: i.docId, lineIndex: i.lineIndex, reviewed: true });
  const openSuggestion = (sg: Suggestion) => setDraft({ id: null, title: sg.title, kind: sg.kind, date: sg.start !== undefined ? dmy(sg.start) : '', time: '', notes: sg.sourceText, done: false, docId: sg.docId, lineIndex: sg.lineIndex, suggestion: sg, reviewed: false });

  const saveDraft = async () => {
    if (!library || !draft) return;
    setErr('');
    const date = parseDeadline(draft.date);
    const t = draft.time.trim() ? /^(\d{1,2})[:.](\d{2})$/.exec(draft.time.trim()) : null;
    if (date === undefined || (draft.time.trim() && (!t || +t[1]! > 23 || +t[2]! > 59)) || !draft.title.trim()) { setErr(s.c_badDate); return; }
    const start = t ? date + (+t[1]! * 60 + +t[2]!) * 60_000 : date;
    try {
      let item: CalendarItem;
      if (draft.suggestion) {
        item = confirmSuggestion(draft.suggestion, { title: draft.title, start, allDay: !t, notes: draft.notes, kind: draft.kind, reviewed: draft.reviewed });
      } else {
        const prev = items.find((i) => i.id === draft.id);
        item = { id: draft.id ?? newItemId(), title: draft.title, kind: draft.kind, start, allDay: !t, done: draft.done, notes: draft.notes, createdFrom: prev?.createdFrom ?? 'manual', createdAt: prev?.createdAt ?? Date.now(),
          ...(draft.docId ? { docId: draft.docId } : {}), ...(draft.lineIndex !== undefined ? { lineIndex: draft.lineIndex } : {}), ...(prev?.suggestionId ? { suggestionId: prev.suggestionId } : {}) };
      }
      await saveItem(library, item);
      setDraft(null); setDay(startOfDay(start));
      await reload();
    } catch { setErr(draft.suggestion?.tentative && !draft.reviewed ? s.c_tentativeHint : s.c_badDate); }
  };

  const toggleDone = async (i: CalendarItem) => { if (library) { await saveItem(library, { ...i, done: !i.done }); await reload(); } };
  const remove = async (id: string) => { if (library) { await deleteItem(library, id); setConfirmDelete(null); setDraft(null); await reload(); } };
  const dismiss = async (sg: Suggestion) => { if (library) { await dismissSuggestion(library, sg.id); await reload(); } };
  const exportIcs = async () => {
    const r = await saveOrShare(toIcs(items, { name: s.c_title }), 'khmer-live-calendar.ics', 'text/calendar;charset=utf-8', true);
    if (r === 'downloaded' || r === 'shared') setNote(s.c_exportIcs);
  };
  const toggleRemind = async (on: boolean) => {
    if (!on) { setRemind(false); return; }
    const ok = await askNotificationPermission();
    setRemind(ok);
    if (!ok) setErr(s.c_remindersOff);
  };

  const row = (i: CalendarItem) => (
    <View key={i.id} testID="cal-item" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH }}>
      {i.kind === 'task'
        ? <Pressable testID="cal-item-done" accessibilityRole="checkbox" accessibilityState={{ checked: i.done }} onPress={() => { tap(); void toggleDone(i); }} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={i.done ? 'checkbox' : 'square-outline'} size={26} color={th.accentStrong} />
          </Pressable>
        : <View style={{ width: 44, alignItems: 'center' }}><Ionicons name={KIND_ICON[i.kind]} size={22} color={th.accentStrong} /></View>}
      <Pressable testID="cal-item-open" accessibilityRole="button" onPress={() => openEdit(i)} style={{ flex: 1 }}>
        <Txt size={16} weight="semibold" numberOfLines={2} style={i.done ? { textDecorationLine: 'line-through', color: th.textDim } : undefined}>{i.title}</Txt>
        <Txt size={13} color={th.textDim}>{kindLabel(i.kind)} · {dmy(i.start)}{i.allDay ? ` · ${s.c_allDay}` : ` ${hm(i.start)}`}{i.createdFrom === 'suggestion' ? ` · ${s.c_fromMeeting}` : ''}</Txt>
      </Pressable>
      {i.docId && <IconButton compact icon="link-outline" label={s.c_openSource} testID="cal-item-source" onPress={() => openDoc(i.docId!, i.lineIndex)} />}
    </View>
  );
  const list = (l: CalendarItem[]) => (l.length ? l.map(row) : <Txt color={th.textFaint} testID="cal-empty">{s.c_empty}</Txt>);

  const month = useMemo(() => { const d = new Date(day); return { y: d.getFullYear(), m: d.getMonth(), grid: monthGrid(d.getFullYear(), d.getMonth()) }; }, [day]);
  const today = startOfDay(Date.now());
  const weekHeader = [1, 2, 3, 4, 5, 6, 0].map((d) => weekdayName(d, lang));
  const shift = (dir: number) => {
    const d = new Date(day);
    if (view === 'month') setDay(new Date(d.getFullYear(), d.getMonth() + dir, 1).getTime());
    else setDay(addDays(day, view === 'week' ? 7 * dir : dir));
  };

  const VIEWS: { v: View_; label: string; icon: IconName }[] = [
    { v: 'month', label: s.c_month, icon: 'calendar-outline' }, { v: 'week', label: s.c_week, icon: 'calendar-number-outline' }, { v: 'day', label: s.c_day, icon: 'today-outline' },
    { v: 'upcoming', label: s.c_upcoming, icon: 'time-outline' }, { v: 'tasks', label: s.c_tasks, icon: 'checkbox-outline' },
    { v: 'inbox', label: `${s.c_inbox}${suggestions.length ? ` (${suggestions.length})` : ''}`, icon: 'mail-unread-outline' },
  ];

  if (!library) return (
    <View style={{ flex: 1 }}><ScreenHeader title={s.c_title} onBack={onBack} /><Banner tone="error" text={s.a_noLibrary} testID="cal-unavailable" /></View>
  );

  return (
    <View style={{ flex: 1, maxWidth: 820, width: '100%', alignSelf: 'center' }}>
      <ScreenHeader title={s.c_title} onBack={onBack} right={<IconButton compact icon="add" label={s.c_add} testID="cal-add" onPress={openNew} />} />
      <View style={{ paddingHorizontal: 18 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 4 }}>
          {VIEWS.map((x) => <Pill key={x.v} testID={`cal-view-${x.v}`} icon={x.icon} label={x.label} on={view === x.v} onPress={() => setView(x.v)} />)}
        </ScrollView>
      </View>
      <ScrollView testID="calendar" contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 40 }}>
        {err ? <Banner tone="warn" text={err} testID="cal-error" /> : null}
        {note ? <Banner tone="success" text={note} /> : null}

        {draft && (
          <Glass style={{ padding: 16, gap: 10 }} testID="cal-editor">
            <Txt size={18} weight="bold">{draft.id ? s.c_edit : draft.suggestion ? s.c_inbox : s.c_add}</Txt>
            {draft.suggestion && (
              <View style={{ gap: 4 }}>
                <Txt size={13} color={th.textDim}>{s.c_source}: {draft.suggestion.docTitle} · {dmy(draft.suggestion.meetingAt)}</Txt>
                <Txt size={14} color={th.textDim} selectable>«{draft.suggestion.sourceText}»</Txt>
              </View>
            )}
            {draft.suggestion?.tentative && (
              <Banner tone="warn" text={s.c_tentativeHint} testID="cal-tentative">
                <ToggleRow testID="cal-reviewed" label={s.c_confirm} value={draft.reviewed} onChange={(v) => setDraft({ ...draft, reviewed: v })} />
              </Banner>
            )}
            <TextInput testID="cal-title" value={draft.title} onChangeText={(v) => setDraft({ ...draft, title: v })} placeholder={s.c_itemTitle} placeholderTextColor={th.textFaint} style={input} />
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {(['event', 'deadline', 'task'] as const).map((k) => <Pill key={k} testID={`cal-kind-${k}`} icon={KIND_ICON[k]} label={kindLabel(k)} on={draft.kind === k} onPress={() => setDraft({ ...draft, kind: k })} />)}
            </View>
            <TextInput testID="cal-date" value={draft.date} onChangeText={(v) => setDraft({ ...draft, date: v })} placeholder={draft.suggestion && !draft.date ? s.c_noDate : s.c_date} placeholderTextColor={th.textFaint} style={input} inputMode="numeric" />
            <TextInput testID="cal-time" value={draft.time} onChangeText={(v) => setDraft({ ...draft, time: v })} placeholder={s.c_time} placeholderTextColor={th.textFaint} style={input} inputMode="numeric" />
            <TextInput testID="cal-notes" value={draft.notes} onChangeText={(v) => setDraft({ ...draft, notes: v })} placeholder={s.c_notes} placeholderTextColor={th.textFaint} multiline style={{ ...input, minHeight: 80, paddingVertical: 10 }} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button testID="cal-save" icon="checkmark" label={draft.suggestion ? s.c_confirm : s.c_save} disabled={!!draft.suggestion?.tentative && !draft.reviewed} onPress={() => void saveDraft()} />
              <Button testID="cal-cancel" kind="ghost" label={s.c_cancel} onPress={() => { setDraft(null); setErr(''); }} />
              {draft.docId && <Button testID="cal-open-source" kind="ghost" icon="link-outline" label={s.c_openSource} onPress={() => openDoc(draft.docId!, draft.lineIndex)} />}
              {draft.id && <Button testID="cal-delete" kind="danger" icon="trash-outline" label={s.c_delete} onPress={() => setConfirmDelete(draft.id)} />}
            </View>
            {confirmDelete && confirmDelete === draft.id && (
              <Banner tone="error" text={s.c_deleteConfirm} testID="cal-delete-confirm">
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Button testID="cal-delete-yes" kind="danger" label={s.c_yesDelete} onPress={() => void remove(confirmDelete)} />
                  <Button testID="cal-delete-no" kind="ghost" label={s.c_cancel} onPress={() => setConfirmDelete(null)} />
                </View>
              </Banner>
            )}
          </Glass>
        )}

        {(view === 'month' || view === 'week' || view === 'day') && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <IconButton compact icon="chevron-back" label={s.c_prev} testID="cal-prev" onPress={() => shift(-1)} />
            <Txt size={18} weight="bold" center style={{ flex: 1 }} testID="cal-heading">
              {view === 'month' ? `${lang === 'km' ? 'ខែ' : ''}${monthName(month.m, lang)} ${month.y}` : view === 'week' ? `${dmy(weekDays(day)[0]!)} – ${dmy(weekDays(day)[6]!)}` : longDate(day, lang)}
            </Txt>
            <IconButton compact icon="chevron-forward" label={s.c_next} testID="cal-next" onPress={() => shift(1)} />
            <Button testID="cal-today" kind="ghost" label={s.c_today} onPress={() => setDay(today)} />
          </View>
        )}

        {view === 'month' && (
          <Glass style={{ padding: 8 }} testID="cal-month">
            <View style={{ flexDirection: 'row' }}>
              {weekHeader.map((w, i) => <Txt key={i} size={12} weight="semibold" color={th.textDim} center style={{ flex: 1 }} numberOfLines={1}>{w}</Txt>)}
            </View>
            {month.grid.map((week, wi) => (
              <View key={wi} style={{ flexDirection: 'row' }}>
                {week.map((d) => {
                  const inMonth = new Date(d).getMonth() === month.m, sel = d === day, n = itemsOn(items, d).length;
                  return (
                    <Pressable key={d} testID="cal-day" accessibilityRole="button" accessibilityLabel={longDate(d, lang)} onPress={() => { tap(); setDay(d); }}
                      style={{ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: sel ? th.accent : d === today ? th.accentSoft : 'transparent' }}>
                      <Txt size={15} weight={sel || d === today ? 'bold' : 'regular'} color={sel ? th.accentText : inMonth ? th.text : th.textFaint}>{new Date(d).getDate()}</Txt>
                      <View style={{ flexDirection: 'row', gap: 2, height: 6 }}>
                        {Array.from({ length: Math.min(n, 3) }, (_, k) => <View key={k} testID="cal-dot" style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: sel ? th.accentText : th.accentStrong }} />)}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </Glass>
        )}
        {(view === 'month' || view === 'day') && <Section title={longDate(day, lang)} testID="cal-daylist">{list(itemsOn(items, day))}</Section>}
        {view === 'week' && weekDays(day).map((d) => <Section key={d} title={longDate(d, lang)} testID="cal-weekday">{list(itemsOn(items, d))}</Section>)}
        {view === 'upcoming' && <Section title={s.c_upcoming} testID="cal-upcoming">{list(upcoming(items))}</Section>}
        {view === 'tasks' && <Section title={s.c_tasks} testID="cal-tasks">{list(items.filter((i) => i.kind === 'task').sort((a, b) => Number(a.done) - Number(b.done) || a.start - b.start))}</Section>}
        {view === 'inbox' && (
          <Section title={s.c_inbox} testID="cal-inbox">
            {suggestions.length ? suggestions.map((sg) => (
              <View key={sg.id} testID="cal-suggestion" style={{ gap: 6, paddingBottom: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Ionicons name={KIND_ICON[sg.kind]} size={20} color={th.accentStrong} />
                  <Txt size={16} weight="semibold" style={{ flex: 1 }} numberOfLines={3}>{sg.title}</Txt>
                </View>
                <Txt size={13} color={th.textDim}>{kindLabel(sg.kind)} · {sg.start !== undefined ? dmy(sg.start) : s.c_noDate} · {s.c_fromMeeting}: {sg.docTitle} ({dmy(sg.meetingAt)})</Txt>
                {sg.tentative && <Txt size={13} weight="semibold" color={th.warn} testID="cal-suggestion-tentative">{s.c_tentative}</Txt>}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Button testID="cal-suggestion-review" icon="create-outline" label={s.c_edit} onPress={() => openSuggestion(sg)} />
                  <Button testID="cal-suggestion-dismiss" kind="ghost" label={s.c_dismiss} onPress={() => void dismiss(sg)} />
                  <Button testID="cal-suggestion-source" kind="ghost" icon="link-outline" label={s.c_openSource} onPress={() => openDoc(sg.docId, sg.lineIndex)} />
                </View>
              </View>
            )) : <Txt color={th.textFaint}>{s.c_noSuggestions}</Txt>}
          </Section>
        )}

        <Section title={s.c_reminders} testID="cal-reminder-settings">
          {notificationsSupported()
            ? <ToggleRow testID="cal-reminders" label={s.c_reminders} hint={s.c_remindersHint} value={remind} onChange={(v) => void toggleRemind(v)} />
            : <Txt color={th.textDim}>{s.c_remindersOff} {s.c_remindersHint}</Txt>}
          <Button testID="cal-export-ics" kind="ghost" icon="download-outline" label={s.c_exportIcs} disabled={!items.length} onPress={() => void exportIcs()} />
        </Section>
      </ScrollView>
    </View>
  );
}
