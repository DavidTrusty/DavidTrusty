// ChandyDocument v2.0 — personal calendar (ប្រតិទិន).
// Events are stored only in the encrypted on-device library (vault kv 'calendar'), saved through
// Library like notes and conversations. Nothing is sent anywhere. Reminders run while the app is open
// (in-app banner + system notification where permitted); for reminders while closed the user exports
// events to the device's own calendar (.ics).
import { getLang, num } from './i18n.js';
import * as C from './calcore.js';
import * as F from './foldercore.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = {
  km: {
    hol: 'ថ្ងៃឈប់សម្រាក', holMenu: 'ថ្ងៃឈប់សម្រាកសាធារណៈ…', holAdd: 'បញ្ចូល', holFile: 'ឬជ្រើសឯកសារ .ics / .txt', holNone: 'មិនទាន់មានបញ្ជីទេ។', holHave: 'មានរួចហើយ៖ {y}',
    holIntro: 'បញ្ចូលបញ្ជីផ្លូវការប្រចាំឆ្នាំ (ពីសេចក្តីជូនដំណឹងរបស់រាជរដ្ឋាភិបាល)។ មួយបន្ទាត់មួយថ្ងៃ ឧ. «2027-01-01 ទិវាចូលឆ្នាំសកល» ឬ «2027-04-14..2027-04-16 ពិធីបុណ្យចូលឆ្នាំខ្មែរ»។ កម្មវិធីមិនទាយកាលបរិច្ឆេទតាមចន្ទគតិទេ។',
    holReplace: 'បញ្ជីឆ្នាំ {y} ({n}) នឹងត្រូវជំនួសដោយបញ្ជីថ្មី ({m})។', holDone: 'បានបញ្ចូលថ្ងៃឈប់សម្រាក {n}', holBad: 'បន្ទាត់ {n} មិនអាចអានបាន ហើយត្រូវបានរំលង៖', holEmpty: 'រកមិនឃើញថ្ងៃឈប់សម្រាកទេ។',
    taskDue: 'កិច្ចការ', privateTask: 'អ្នកមានកិច្ចការដល់ពេលកំណត់', holRemove: 'លុបបញ្ជីឆ្នាំ {y}', holRemoved: 'បានលុបបញ្ជីឆ្នាំ {y}', holWarn: '{d} ជាថ្ងៃឈប់សម្រាក ({h})។ ចុច «រក្សាទុក» ម្តងទៀត ដើម្បីរក្សាទុកដដែល។',
    travel: 'រយៈពេលធ្វើដំណើរ (នាទី)', leaveBy: 'ចេញដំណើរនៅម៉ោង {t} (ធ្វើដំណើរ {n} នាទី)', leaveNow: 'ដល់ពេលចេញដំណើរ', outcome: 'លទ្ធផលការប្រជុំ',
    mapOpen: 'បើកផែនទី', mapNotice: 'អាសយដ្ឋាន «{a}» នឹងត្រូវផ្ញើទៅសេវាផែនទី ({s})។ ចំណងជើង និងព័ត៌មានផ្សេងទៀតនៃការប្រជុំមិនត្រូវផ្ញើទេ។',
    calendar: 'ប្រតិទិន', month: 'ខែ', week: 'សប្តាហ៍', day: 'ថ្ងៃ', upcoming: 'ខាងមុខ', today: 'ថ្ងៃនេះ', add: 'បន្ថែម', scan: 'ស្កេនកាលវិភាគ',
    search: 'ស្វែងរកការប្រជុំ…', prev: 'មុន', next: 'បន្ទាប់', none: 'គ្មានការប្រជុំ', noneUpcoming: 'គ្មានការប្រជុំខាងមុខ', allDay: 'ពេញមួយថ្ងៃ', more: 'ច្រើនទៀត {n}',
    title: 'ចំណងជើង', date: 'កាលបរិច្ឆេទ', endDate: 'ដល់ថ្ងៃ (បើច្រើនថ្ងៃ)', start: 'ម៉ោងចាប់ផ្តើម', end: 'ម៉ោងបញ្ចប់', location: 'ទីកន្លែង', room: 'បន្ទប់ប្រជុំ',
    organizer: 'អង្គភាពរៀបចំ', chair: 'អធិបតីភាព', chairName: 'ឈ្មោះ', chairTitle: 'តួនាទី និងមុខតំណែង', chairHint: 'ដូចមានក្នុងលិខិត៖ ងារ ឈ្មោះ និងមុខតំណែង', participants: 'អ្នកចូលរួម (មួយបន្ទាត់ម្នាក់)', agenda: 'របៀបវារៈ (មួយបន្ទាត់មួយចំណុច)', instructions: 'ការណែនាំសំខាន់ៗ',
    refNo: 'លេខលិខិត', notes: 'កំណត់សម្គាល់', category: 'ប្រភេទ', recur: 'ធ្វើម្តងទៀត', until: 'រហូតដល់', reminders: 'រំលឹក', doc: 'ឯកសារដើម',
    relDocs: 'ឯកសារពាក់ព័ន្ធ', mFolder: 'ថតកិច្ចប្រជុំ', mFolderOpen: 'បើកថតកិច្ចប្រជុំ', mFolderMake: 'បង្កើតថតសម្រាប់កិច្ចប្រជុំនេះ', mFolderMakeBody: 'បង្កើតថត «{f}» ហើយដាក់លិខិតអញ្ជើញ និងឯកសារពាក់ព័ន្ធទៅក្នុងនោះ?', mFolderMade: 'បានបង្កើតថតកិច្ចប្រជុំ «{f}»។', mFolderHint: 'រក្សាលិខិតអញ្ជើញ កំណត់ត្រា របាយការណ៍ និងកំណត់ហេតុ នៅកន្លែងតែមួយ។', mAddDoc: 'ភ្ជាប់ឯកសារពីបណ្ណាល័យ', mAddNotes: 'បញ្ចូលកំណត់ត្រា ឬកំណត់ហេតុ', mPickDocs: 'ជ្រើសឯកសារដែលពាក់ព័ន្ធនឹងកិច្ចប្រជុំនេះ', mLinked: 'បានភ្ជាប់ឯកសារ {n}។', mUnlink: 'ដកការភ្ជាប់', mInFolder: 'ក្នុងថត', mNoLib: 'សូមបើកការរក្សាទុកឯកសារក្នុងឧបករណ៍ជាមុនសិន។', mGone: 'ឯកសារនេះមិនមានក្នុងបណ្ណាល័យទៀតទេ',
    cat_meeting: 'ការប្រជុំ', cat_event: 'ព្រឹត្តិការណ៍', cat_personal: 'ផ្ទាល់ខ្លួន', cat_deadline: 'ផុតកំណត់',
    r_none: 'មិនធ្វើម្តងទៀត', r_daily: 'រៀងរាល់ថ្ងៃ', r_weekly: 'រៀងរាល់សប្តាហ៍', r_monthly: 'រៀងរាល់ខែ', r_yearly: 'រៀងរាល់ឆ្នាំ',
    m0: 'ពេលចាប់ផ្តើម', m15: '១៥ នាទីមុន', m30: '៣០ នាទីមុន', m60: '១ ម៉ោងមុន', m120: '២ ម៉ោងមុន', m1440: '១ ថ្ងៃមុន (ម៉ោងដដែល)', m2880: '២ ថ្ងៃមុន', m10080: '១ សប្តាហ៍មុន',
    remDay0: 'នៅថ្ងៃប្រជុំ ម៉ោង {t}', remDay1: 'ល្ងាចមុនមួយថ្ងៃ ម៉ោង {t}', remDayN: '{n} ថ្ងៃមុន ម៉ោង {t}', remMin: '{n} នាទីមុន', remHour: '{n} ម៉ោងមុន', remDays: '{n} ថ្ងៃមុន',
    remOther: 'ការរំលឹកផ្សេងទៀត', remAdd: 'បន្ថែម', unitMin: 'នាទីមុន', unitHour: 'ម៉ោងមុន', unitDay: 'ថ្ងៃមុន', onDay: 'នៅថ្ងៃប្រជុំ', daysBefore: '{n} ថ្ងៃមុន', atTime: 'ម៉ោង',
    remHow: 'ការរំលឹកដំណើរការយ៉ាងដូចម្តេចលើឧបករណ៍នេះ?', remDefault: 'ការរំលឹកលំនាំដើមសម្រាប់ការប្រជុំថ្មី', remDefaultNote: 'ប្រើសម្រាប់ការប្រជុំថ្មី និងការប្រជុំដែល AI អានពីលិខិត។', remBad: 'ការរំលឹកនេះមិនត្រឹមត្រូវ', late: '(យឺត — កម្មវិធីត្រូវបានបិទ)',
    dressCode: 'សម្លៀកបំពាក់', addPhone: 'បញ្ចូលទៅប្រតិទិនទូរស័ព្ទ (.ics)', thisDevice: 'ឧបករណ៍នេះ', permNow: 'ការជូនដំណឹងលើឧបករណ៍នេះ៖ {s}', permGranted: 'បានបើក', permDenied: 'ត្រូវបានបិទក្នុងការកំណត់កម្មវិធីរុករក', permDefault: 'មិនទាន់បើក', permNone: 'មិនគាំទ្រ',
    save: 'រក្សាទុក', edit: 'កែ', del: 'លុបចេញ', cancelEv: 'សម្គាល់ថាលុបចោល', restore: 'ស្តារការប្រជុំវិញ', openDoc: 'បើកឯកសារដើម', exportOne: 'បញ្ចូលទៅប្រតិទិនទូរស័ព្ទ (.ics)',
    exportAll: 'នាំចេញការប្រជុំខាងមុខ (.ics)', close: 'បិទ', newEvent: 'ការប្រជុំថ្មី', editEvent: 'កែការប្រជុំ', cancelled: 'បានលុបចោល',
    prep: 'រៀបចំ',
    conflict: 'ជាន់ម៉ោងជាមួយ៖ {t}', aiMade: 'បង្កើតដោយ AI ពីឯកសារ — សូមពិនិត្យជាមួយឯកសារដើម', uncertain: 'ព័ត៌មានមិនច្បាស់៖ {f}', fromDoc: 'ពីឯកសារ',
    needTitle: 'សូមបញ្ចូលចំណងជើង', needDate: 'សូមបញ្ចូលកាលបរិច្ឆេទ', endBeforeStart: 'ម៉ោងបញ្ចប់មុនម៉ោងចាប់ផ្តើម', delConfirm: 'លុបការប្រជុំនេះចេញពីប្រតិទិនទាំងស្រុង?',
    cancelConfirm: 'សម្គាល់ការប្រជុំនេះថាបានលុបចោល? វានៅតែបង្ហាញក្នុងប្រវត្តិ។', saved: 'បានរក្សាទុកក្នុងប្រតិទិន', deleted: 'បានលុបចេញ', history: 'ប្រវត្តិផ្លាស់ប្តូរ',
    h_created: 'បានបង្កើត', h_edited: 'បានកែ', h_cancelled: 'បានលុបចោល', h_restored: 'បានស្តារវិញ', h_rescheduled: 'បានផ្លាស់ពី {d}', h_updated: 'បានបន្ថែមព័ត៌មានពីលិខិតថ្មី',
    needLib: 'ប្រតិទិនរក្សាទុកការប្រជុំក្នុងឧបករណ៍នេះ ដោយអ៊ិនគ្រីប។ សូមបើកការរក្សាទុកក្នុងឧបករណ៍ជាមុនសិន។', enableLib: 'បើកការរក្សាទុកក្នុងឧបករណ៍នេះ',
    notifOn: 'បើកការជូនដំណឹង', notifOnDone: 'ការជូនដំណឹងបានបើក', notifBlocked: 'ឧបករណ៍នេះមិនអនុញ្ញាតការជូនដំណឹង។ ការរំលឹកនឹងបង្ហាញក្នុងកម្មវិធីពេលបើក។',
    notifTitles: 'បង្ហាញចំណងជើងការប្រជុំក្នុងការជូនដំណឹង', remindHelp: 'ការរំលឹកដំណើរការពេល ChandyDocument បើកនៅលើឧបករណ៍។ ដើម្បីទទួលការរំលឹកពេលបិទកម្មវិធី សូមបញ្ចូលការប្រជុំទៅប្រតិទិនទូរស័ព្ទ (.ics)។',
    soon: 'ការប្រជុំឆាប់ៗ', at: 'ម៉ោង {t}', inMin: 'ក្នុងរយៈពេល {n} នាទីទៀត', startsNow: 'ចាប់ផ្តើមឥឡូវនេះ', tomorrow: 'ថ្ងៃស្អែក', privateNotif: 'អ្នកមានការប្រជុំនៅម៉ោង {t}',
    menu: 'ជម្រើសប្រតិទិន', loadFailed: 'មិនអាចអានប្រតិទិនដែលបានរក្សាទុកបានទេ។ ទិន្នន័យនៅដដែល មិនត្រូវបានលុបឡើយ។ សូមចាក់សោ ហើយបើកម្តងទៀត។', results: 'លទ្ធផល {n}', noResults: 'រកមិនឃើញការប្រជុំ', past: 'កន្លងផុត', open: 'បើក', dismiss: 'យល់ហើយ', now: 'ឥឡូវនេះ',
  },
  en: {
    hol: 'Public holiday', holMenu: 'Public holidays…', holAdd: 'Add', holFile: 'or choose an .ics / .txt file', holNone: 'No list entered yet.', holHave: 'Already entered: {y}',
    holIntro: 'Paste the official list for a year (from the government announcement). One line per holiday, e.g. "2027-01-01 International New Year" or "2027-04-14..2027-04-16 Khmer New Year". The app never guesses lunar-calendar dates.',
    holReplace: 'The {y} list ({n}) will be replaced by the new list ({m}).', holDone: '{n} holidays added', holBad: '{n} lines could not be read and were skipped:', holEmpty: 'No holidays found.',
    taskDue: 'Task', privateTask: 'You have a task due', holRemove: 'Remove the {y} list', holRemoved: 'The {y} list was removed', holWarn: '{d} is a public holiday ({h}). Tap Save again to keep this date.',
    travel: 'Travel time (minutes)', leaveBy: 'Leave by {t} ({n} min travel)', leaveNow: 'time to leave', outcome: 'Meeting outcome',
    mapOpen: 'Open in maps', mapNotice: 'The address "{a}" will be sent to the maps service ({s}). The meeting title and other details are not sent.',
    calendar: 'Calendar', month: 'Month', week: 'Week', day: 'Day', upcoming: 'Upcoming', today: 'Today', add: 'Add', scan: 'Scan a schedule',
    search: 'Search meetings…', prev: 'Previous', next: 'Next', none: 'No meetings', noneUpcoming: 'No upcoming meetings', allDay: 'All day', more: '{n} more',
    title: 'Title', date: 'Date', endDate: 'Until (multi-day)', start: 'Start time', end: 'End time', location: 'Location', room: 'Meeting room',
    organizer: 'Organiser', chair: 'Presiding (អធិបតីភាព)', chairName: 'Name', chairTitle: 'Position and title', chairHint: 'As printed in the letter: honorific, name and position', participants: 'Participants (one per line)', agenda: 'Agenda (one item per line)', instructions: 'Important instructions',
    refNo: 'Reference number', notes: 'Notes', category: 'Category', recur: 'Repeat', until: 'Until', reminders: 'Remind me', doc: 'Original document',
    relDocs: 'Related documents', mFolder: 'Meeting folder', mFolderOpen: 'Open meeting folder', mFolderMake: 'Create a folder for this meeting', mFolderMakeBody: 'Create the folder “{f}” and put the invitation and linked documents in it?', mFolderMade: 'Meeting folder “{f}” created.', mFolderHint: 'Keep the invitation, notes, reports and minutes in one place.', mAddDoc: 'Link documents from the library', mAddNotes: 'Add notes or minutes', mPickDocs: 'Choose the documents related to this meeting', mLinked: '{n} document(s) linked.', mUnlink: 'Unlink', mInFolder: 'in the folder', mNoLib: 'Turn on saving documents on this device first.', mGone: 'This document is no longer in the library',
    cat_meeting: 'Meeting', cat_event: 'Event', cat_personal: 'Personal', cat_deadline: 'Deadline',
    r_none: 'Does not repeat', r_daily: 'Every day', r_weekly: 'Every week', r_monthly: 'Every month', r_yearly: 'Every year',
    m0: 'At start', m15: '15 minutes before', m30: '30 minutes before', m60: '1 hour before', m120: '2 hours before', m1440: '1 day before (same time)', m2880: '2 days before', m10080: '1 week before',
    remDay0: 'On the day, at {t}', remDay1: 'The evening before, at {t}', remDayN: '{n} days before, at {t}', remMin: '{n} minutes before', remHour: '{n} hours before', remDays: '{n} days before',
    remOther: 'Other reminder', remAdd: 'Add', unitMin: 'minutes before', unitHour: 'hours before', unitDay: 'days before', onDay: 'On the day', daysBefore: '{n} days before', atTime: 'at',
    remHow: 'How do reminders work on this device?', remDefault: 'Default reminders for new meetings', remDefaultNote: 'Used for new meetings and for meetings the AI reads from letters.', remBad: 'This reminder is not valid', late: '(late — the app was closed)',
    dressCode: 'Dress code', addPhone: 'Add to the phone calendar (.ics)', thisDevice: 'this device', permNow: 'Notifications on this device: {s}', permGranted: 'on', permDenied: 'blocked in the browser settings', permDefault: 'not turned on yet', permNone: 'not supported',
    save: 'Save', edit: 'Edit', del: 'Delete', cancelEv: 'Mark as cancelled', restore: 'Restore meeting', openDoc: 'Open original document', exportOne: 'Add to phone calendar (.ics)',
    exportAll: 'Export upcoming meetings (.ics)', close: 'Close', newEvent: 'New meeting', editEvent: 'Edit meeting', cancelled: 'Cancelled',
    prep: 'Prepare',
    conflict: 'Overlaps with: {t}', aiMade: 'Created by AI from a document — please check against the original', uncertain: 'Uncertain: {f}', fromDoc: 'From document',
    needTitle: 'Please enter a title', needDate: 'Please enter a date', endBeforeStart: 'End time is before start time', delConfirm: 'Delete this meeting from the calendar completely?',
    cancelConfirm: 'Mark this meeting as cancelled? It stays visible in the history.', saved: 'Saved to the calendar', deleted: 'Deleted', history: 'Change history',
    h_created: 'Created', h_edited: 'Edited', h_cancelled: 'Cancelled', h_restored: 'Restored', h_rescheduled: 'Moved from {d}', h_updated: 'Details added from a new letter',
    needLib: 'The calendar keeps meetings on this device, encrypted. Please switch on saving on this device first.', enableLib: 'Switch on saving on this device',
    notifOn: 'Turn on notifications', notifOnDone: 'Notifications are on', notifBlocked: 'This device does not allow notifications. Reminders will show inside the app while it is open.',
    notifTitles: 'Show meeting titles in notifications', remindHelp: 'Reminders work while ChandyDocument is open on the device. To be reminded while it is closed, add meetings to the phone calendar (.ics).',
    soon: 'Meeting soon', at: 'at {t}', inMin: 'in {n} minutes', startsNow: 'starting now', tomorrow: 'Tomorrow', privateNotif: 'You have a meeting at {t}',
    menu: 'Calendar options', loadFailed: 'The saved calendar could not be read. It is kept, not deleted. Please lock and unlock again.', results: '{n} results', noResults: 'No meetings found', past: 'Past', open: 'Open', dismiss: 'OK', now: 'Now',
  },
};
const T = (k, v) => { let s = (S[getLang()] || S.km)[k] ?? S.km[k] ?? k; if (v) for (const [a, b] of Object.entries(v)) s = s.replace('{' + a + '}', b); return s; };
const DAYS = { km: ['អាទិត្យ', 'ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'], en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] };
const DSHORT = { km: ['អា', 'ច', 'អ', 'ព', 'ព្រ', 'សុ', 'ស'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
const MONTHS = { km: ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };
const L = () => (getLang() === 'en' ? 'en' : 'km');

// What reminders can and cannot do on each kind of device (shown from the reminder settings).
const PLATFORM_HELP = {
  km: {
    android: ['Android (Chrome, Samsung Internet, កម្មវិធីដែលបានដំឡើង)', 'ការរំលឹកបង្ហាញ (ផ្ទាំងក្នុងកម្មវិធី និងការជូនដំណឹងប្រព័ន្ធ បើបានអនុញ្ញាត) ពេល ChandyDocument បើក ឬទើបតែដាក់នៅខាងក្រោយ។ Android អាចបញ្ឈប់កម្មវិធីដែលនៅខាងក្រោយយូរ ហើយពេលបិទទាំងស្រុង គ្មានការរំលឹកទេ។'],
    ios: ['iPhone / iPad (Safari, កម្មវិធីលើអេក្រង់ដើម)', 'ផ្ទាំងរំលឹកបង្ហាញក្នុងកម្មវិធីពេលវាបើក។ Safari មិនអនុញ្ញាតឱ្យគេហទំព័របង្ហាញការជូនដំណឹងពេលបិទទេ (ត្រូវការសេវា push ពីម៉ាស៊ីនមេ ដែលមិនទាន់មានក្នុង v2.0)។ មិនទាន់បានសាកល្បងលើ iPhone ពិតទេ។'],
    desktop: ['កុំព្យូទ័រ (Windows, Mac)', 'ការជូនដំណឹងបង្ហាញពេលផ្ទាំង ChandyDocument បើក (ទោះនៅខាងក្រោយក៏ដោយ) ហើយកម្មវិធីរុករកកំពុងដំណើរការ។ របៀប «កុំរំខាន» របស់ប្រព័ន្ធអាចលាក់វា។'],
    inapp: ['កម្មវិធីរុករកក្នុង Telegram / Facebook / Messenger', 'គ្មានការជូនដំណឹងទេ — មានតែផ្ទាំងក្នុងកម្មវិធីពេលបើក។ សូមបើកក្នុង Chrome ឬ Safari ឬដំឡើងកម្មវិធី។'],
    all: ['គ្រប់ឧបករណ៍', 'ការរំលឹកដែលខកខានពេលកម្មវិធីបិទ នឹងបង្ហាញពេលបើកវិញ (យឺតបំផុត ៦ ម៉ោង និងមិនក្រោយការប្រជុំចាប់ផ្តើម)។ ដើម្បីទទួលការរំលឹកជានិច្ច ទោះបិទកម្មវិធី៖ ប៊ូតុង «បញ្ចូលទៅប្រតិទិនទូរស័ព្ទ (.ics)» — ប្រតិទិនទូរស័ព្ទនឹងរំលឹកតាមពេលដូចគ្នា។'],
  },
  en: {
    android: ['Android (Chrome, Samsung Internet, installed app)', 'Reminders show (banner in the app, and a system notification if allowed) while ChandyDocument is open or was recently in the background. Android may stop an app that stays in the background for long, and when it is fully closed there is no reminder.'],
    ios: ['iPhone / iPad (Safari, home-screen app)', 'The reminder banner shows inside the app while it is open. Safari does not let web pages notify while closed (that needs a push service on the server, not part of v2.0). Not yet tested on a real iPhone.'],
    desktop: ['Computer (Windows, Mac)', 'Notifications show while a ChandyDocument tab is open (also in the background) and the browser is running. The system\'s Do Not Disturb / Focus can hide them.'],
    inapp: ['Telegram / Facebook / Messenger built-in browser', 'No notifications — only the banner inside the app while it is open. Open it in Chrome or Safari, or install the app.'],
    all: ['Every device', 'Reminders missed while the app was closed are shown when it opens again (up to 6 hours late, never after the meeting started). To be reminded even when the app is closed: "Add to the phone calendar (.ics)" — the phone\'s own calendar then reminds at the same times.'],
  },
};
export function platformKind(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  if (/FBAN|FBAV|FB_IAB|Telegram|Messenger|Instagram|Line\//i.test(ua)) return 'inapp';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}
/** Human label of one reminder. */
export function remLabel(r) {
  if (typeof r === 'string') {
    const m = /^d(\d)@(\d\d:\d\d)$/.exec(r); if (!m) return r;
    const t = fmtTime(m[2]);
    return +m[1] === 0 ? T('remDay0', { t }) : +m[1] === 1 ? T('remDay1', { t }) : T('remDayN', { n: L() === 'km' ? num(+m[1]) : m[1], t });
  }
  if (S.km['m' + r]) return T('m' + r);
  const n = (v) => (L() === 'km' ? num(v) : String(v));
  if (r % 1440 === 0) return T('remDays', { n: n(r / 1440) });
  if (r % 60 === 0) return T('remHour', { n: n(r / 60) });
  return T('remMin', { n: n(r) });
}
const DEFAULT_REM = [1440, 60, 30];
const REM_PRESETS = [0, 15, 30, 60, 120, 1440, 2880, 10080, 'd1@19:00', 'd0@07:00'];
/** Reminder chooser: preset and custom chips (checkboxes named "rem") + two "add" rows. */
function remPicker(current, idp = 'rem') {
  const cur = C.normalizeReminders(current || []);
  const all = [...REM_PRESETS, ...cur.filter((r) => !REM_PRESETS.includes(r))];
  const chip = (r) => `<label class="chk rem-chip"><input type="checkbox" name="rem" value="${esc(String(r))}"${cur.includes(r) ? ' checked' : ''}> ${esc(remLabel(r))}</label>`;
  const opts = (vals, sel) => vals.map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(l)}</option>`).join('');
  return `<div class="rem-chips" id="${idp}-chips">${all.map(chip).join('')}</div>
    <div class="rem-add"><span>${esc(T('remOther'))}:</span>
      <input type="number" id="${idp}-n" min="1" max="999" inputmode="numeric" value="45" aria-label="${esc(T('remOther'))}">
      <select id="${idp}-u">${opts([['1', T('unitMin')], ['60', T('unitHour')], ['1440', T('unitDay')]], '1')}</select>
      <button type="button" class="btn-secondary" data-rem-add="rel">${esc(T('remAdd'))}</button></div>
    <div class="rem-add"><select id="${idp}-d">${opts([['0', T('onDay')], ...[1, 2, 3, 7].map((d) => [String(d), T('daysBefore', { n: L() === 'km' ? num(d) : d })])], '1')}</select>
      <span>${esc(T('atTime'))}</span><input type="time" id="${idp}-t" value="18:00">
      <button type="button" class="btn-secondary" data-rem-add="abs">${esc(T('remAdd'))}</button></div>`;
}
/** Wire the "add" buttons of a reminder chooser inside root. */
function bindRemPicker(root, idp = 'rem', onErr = () => {}) {
  root.querySelectorAll('[data-rem-add]').forEach((b) => b.addEventListener('click', () => {
    let r;
    if (b.dataset.remAdd === 'rel') { const n = parseInt($(idp + '-n').value, 10); r = Number.isFinite(n) && n > 0 ? n * +$(idp + '-u').value : NaN; }
    else { const t = $(idp + '-t').value; r = C.isHM(t) ? `d${$(idp + '-d').value}@${t}` : ''; }
    if (!C.isReminder(r)) { onErr(T('remBad')); return; }
    onErr('');
    const box = $(idp + '-chips');
    const ex = [...box.querySelectorAll('input[name=rem]')].find((i) => i.value === String(r));
    if (ex) { ex.checked = true; return; }
    box.insertAdjacentHTML('beforeend', `<label class="chk rem-chip"><input type="checkbox" name="rem" value="${esc(String(r))}" checked> ${esc(remLabel(r))}</label>`);
  }));
}
const readRem = (root) => C.normalizeReminders([...root.querySelectorAll('input[name=rem]:checked')].map((i) => i.value));
export const fmtTime = (hm) => (hm ? (L() === 'km' ? num(hm) : hm) : '');
export function fmtDate(ymd, { weekday = true, year = true } = {}) {
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-').map(Number), w = C.weekday(ymd);
  if (L() === 'km') return `${weekday ? 'ថ្ងៃ' + DAYS.km[w] + ' ' : ''}ទី${num(d)} ខែ${MONTHS.km[m - 1]}${year ? ' ឆ្នាំ' + num(y) : ''}`;
  return `${weekday ? DAYS.en[w] + ', ' : ''}${d} ${MONTHS.en[m - 1]}${year ? ' ' + y : ''}`;
}
// v3.3: the presiding official (អធិបតីភាព), shown as printed. The name/position split is used only when together they
// are exactly the full text; otherwise the full text is shown unchanged.
const chairLabel = () => T('chair').replace(/ \(.*\)/, '');
function chairHtml(e, cls) {
  const c = C.chairOf(e);
  if (!c) return '';
  const squash = (x) => x.replace(/\s+/g, '');
  const split = c.name && c.title && squash(c.name + c.title) === squash(c.text);
  const body = split ? `<b>${esc(c.name)}</b> <span class="pos">${esc(c.title)}</span>` : `<b>${esc(c.text)}</b>`;
  const unc = e.uncertain && e.uncertain.includes('chair') ? ' unc' : '';
  if (cls === 'cal-chair-s') return `<small class="cal-chair-s${unc}"><span class="k">${esc(chairLabel())} ៖</span> ${body}</small>`;
  return `<p class="${cls}${unc}"><span class="k">${esc(chairLabel())}</span><span class="v">${body}</span></p>`;
}
/** The three presiding-official fields of the meeting form; parts that no longer match an edited full text are dropped. */
function chairFromForm(f, e) {
  let chair = f.chair.value.trim(), chairName = f.chairName.value.trim(), chairTitle = f.chairTitle.value.trim();
  if (chair !== (e.chair || '')) {
    if (chairName && chairName === (e.chairName || '') && !chair.includes(chairName)) chairName = '';
    if (chairTitle && chairTitle === (e.chairTitle || '') && !chair.includes(chairTitle)) chairTitle = '';
  }
  if (!chair && (chairName || chairTitle)) chair = [chairName, chairTitle].filter(Boolean).join(' ');
  return { chair, chairName, chairTitle };
}
const timeRange = (e) => (e.start ? fmtTime(e.start) + (e.end ? '–' + fmtTime(e.end) : '') : T('allDay'));

export class Calendar {
  /**
   * @param {object} c {library, dialog, toast, openDoc(id,page), scanSchedule(), onChange()}
   */
  constructor(c) {
    this.c = c;
    this.events = [];
    this.holidays = [];
    this.fired = {};
    this.prefs = { notifTitles: false, defaultRem: [...DEFAULT_REM] };
    this.loaded = false;
    this.view = 'month';
    this.cursor = C.todayIn();
    this.selected = C.todayIn();
    this.query = '';
    this.lastCheck = Date.now();
    this.alerts = [];
    this._bind();
  }

  // ------------------------------------------------------------------ storage (through Library, encrypted)
  get ready() { return !!(this.c.library && this.c.library.active); }
  /** What Library saves; null (= write nothing) if the stored calendar could not be read, so it is never overwritten. */
  snapshot() { return this.loadFailed || !this.loaded ? null : { v: 1, events: this.events, fired: this.fired, prefs: this.prefs, holidays: this.holidays, at: Date.now() }; }
  load(data, failed = false) {
    this.loadFailed = !!failed;
    if (failed) this.c.toast(T('loadFailed'), 8000);
    this.events = data && Array.isArray(data.events) ? data.events.map((e) => C.normalizeEvent(e)) : [];
    this.fired = data && data.fired && typeof data.fired === 'object' ? data.fired : {};
    this.holidays = C.normalizeHolidays(data && data.holidays);
    const dp = data && data.prefs;
    this.prefs = { notifTitles: !!(dp && dp.notifTitles), defaultRem: dp && Array.isArray(dp.defaultRem) ? C.normalizeReminders(dp.defaultRem) : [...DEFAULT_REM] };
    this.loaded = true;
    this.render();
    if (this.c.onChange) this.c.onChange();
  }
  onLock() { this.events = []; this.holidays = []; this.fired = {}; this.loaded = false; this.close(); this._hideAlert(); }
  _dirty() { if (this.c.library) this.c.library.markCalDirty(); this.render(); if (this.c.onChange) this.c.onChange(); }

  /** Add or replace an event; records a history line. Returns the stored event. */
  upsert(e, histKey = null, histArg = null) {
    if (this.loadFailed || !this.loaded) { this.c.toast(T('loadFailed'), 6000); return null; }
    const now = Date.now();
    const i = this.events.findIndex((x) => x.id === e.id);
    const ev = C.normalizeEvent({ ...e, updatedAt: now, createdAt: i >= 0 ? this.events[i].createdAt : now });
    ev.history = [...(i >= 0 ? this.events[i].history || [] : []), { at: now, k: histKey || (i >= 0 ? 'h_edited' : 'h_created'), a: histArg }].slice(-30);
    if (i >= 0) this.events[i] = ev; else this.events.push(ev);
    this._dirty();
    return ev;
  }
  remove(id) { this.events = this.events.filter((e) => e.id !== id); this._dirty(); }
  get(id) { return this.events.find((e) => e.id === id) || null; }
  occurrencesOn(ymd) { return C.expand(this.events, ymd, ymd); }
  upcoming(days = 30, from = C.todayIn()) {
    const now = C.nowHMIn();
    return C.expand(this.events, from, C.addDays(from, days), { includeCancelled: false })
      .filter((o) => o.date > from || !o.ev.start || (C.minutes(o.ev.end) ?? (C.minutes(o.ev.start) + 60)) > C.minutes(now));
  }

  // ------------------------------------------------------------------ view
  open(opts = {}) {
    if (opts.date) { this.cursor = opts.date; this.selected = opts.date; }
    if (opts.view) this.view = opts.view;
    $('calview').hidden = false;
    document.getElementById('app').classList.add('view-cal');
    this.render();
    if (opts.eventId) { const ev = this.get(opts.eventId); if (ev) this.showEvent(ev, opts.date || ev.date); }
  }
  close() {
    if ($('calview')) $('calview').hidden = true;
    document.getElementById('app')?.classList.remove('view-cal');
    this._closeSheet();
  }
  get isOpen() { return !!$('calview') && !$('calview').hidden; }

  render() {
    if (!this.isOpen) return;
    const lib = this.c.library;
    $('cal-need-lib').hidden = this.ready;
    $('cal-main').hidden = !this.ready;
    if (!this.ready) { $('cal-need-lib-text').textContent = T('needLib'); $('cal-enable').textContent = T('enableLib'); $('cal-enable').hidden = !!(lib && lib.exists); return; }
    this._renderHead();
    const body = $('cal-body');
    if (this.query.trim()) body.innerHTML = this._renderSearch();
    else if (this.view === 'month') body.innerHTML = this._renderMonth();
    else if (this.view === 'week') body.innerHTML = this._renderWeek();
    else if (this.view === 'day') body.innerHTML = this._renderDayList(this.selected, true);
    else body.innerHTML = this._renderUpcoming(60);
    body.dataset.view = this.query.trim() ? 'search' : this.view;
    $('cal-side').innerHTML = `<h3>${esc(fmtDate(this.selected))}</h3>${this._renderDayList(this.selected, false)}`;
  }

  _renderHead() {
    $('cal-title').textContent = T('calendar');
    $('cal-mode').querySelectorAll('button').forEach((b) => { b.textContent = T(b.dataset.v); b.setAttribute('aria-pressed', String(b.dataset.v === this.view && !this.query.trim())); });
    $('cal-today').textContent = T('today');
    $('cal-prev').setAttribute('aria-label', T('prev')); $('cal-next').setAttribute('aria-label', T('next'));
    $('cal-add-label').textContent = T('add'); $('cal-scan-label').textContent = T('scan');
    $('cal-search').placeholder = T('search');
    $('cal-menu').setAttribute('aria-label', T('menu'));
    const [y, m] = this.cursor.split('-').map(Number);
    let label = '';
    if (this.view === 'month') label = L() === 'km' ? `ខែ${MONTHS.km[m - 1]} ${num(y)}` : `${MONTHS.en[m - 1]} ${y}`;
    else if (this.view === 'week') { const s = this._weekStart(this.cursor), e = C.addDays(s, 6); label = `${fmtDate(s, { weekday: false, year: false })} – ${fmtDate(e, { weekday: false })}`; }
    else if (this.view === 'day') label = fmtDate(this.selected);
    else label = T('upcoming');
    $('cal-label').textContent = label;
    const nav = this.view !== 'upcoming';
    $('cal-prev').hidden = !nav; $('cal-next').hidden = !nav;
  }

  _weekStart(ymd) { return C.addDays(ymd, -((C.weekday(ymd) + 6) % 7)); }   // weeks start on Monday

  _evButton(o, { compact = false } = {}) {
    const e = o.ev, conflict = this._conflictOf(o);
    const cls = `cal-ev cat-${e.category}${e.status === 'cancelled' ? ' is-cancelled' : ''}${conflict ? ' has-conflict' : ''}${e.uncertain.length ? ' is-uncertain' : ''}`;
    if (compact) return `<button type="button" class="${cls} compact" data-id="${esc(e.id)}" data-date="${o.date}"><span>${e.start && o.first ? esc(fmtTime(e.start)) + ' ' : ''}${esc(e.title || '—')}</span></button>`;
    const where = [e.location, e.room].filter(Boolean).join(' · ');
    return `<button type="button" class="${cls}" data-id="${esc(e.id)}" data-date="${o.date}">
      <span class="t">${o.first ? esc(e.start ? fmtTime(e.start) : T('allDay')) : '⋯'}${e.end && o.last ? `<small>${esc(fmtTime(e.end))}</small>` : ''}</span>
      <span class="b"><b>${esc(e.title || '—')}</b>${e.status === 'cancelled' ? `<em class="cal-tag cancelled">${esc(T('cancelled'))}</em>` : ''}${conflict ? `<em class="cal-tag conflict">${esc(T('conflict', { t: conflict.title }))}</em>` : ''}
      ${chairHtml(e, 'cal-chair-s')}${where ? `<small>${esc(where)}</small>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</span></button>`;
  }
  _conflictOf(o) {
    if (o.ev.status === 'cancelled' || !o.ev.start) return null;
    for (const x of this.occurrencesOn(o.date)) if (C.overlaps(o, x)) return x.ev;
    return null;
  }

  _renderMonth() {
    const [y, m] = this.cursor.split('-').map(Number);
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    const start = this._weekStart(first);
    const today = C.todayIn();
    const occ = C.expand(this.events, start, C.addDays(start, 41));
    const byDay = {};
    for (const o of occ) (byDay[o.date] ||= []).push(o);
    const heads = [1, 2, 3, 4, 5, 6, 0].map((w) => `<div class="cal-dh" aria-hidden="true">${esc(DSHORT[L()][w])}</div>`).join('');
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = C.addDays(start, i), list = byDay[d] || [], inMonth = +d.slice(5, 7) === m;
      if (i === 35 && !inMonth) break;   // drop a sixth week that lies wholly in the next month
      const shown = list.slice(0, 3).map((o) => this._evButton(o, { compact: true })).join('');
      const hol = C.holidaysOn(this.holidays, d);
      cells += `<div class="cal-cell${inMonth ? '' : ' out'}${hol.length ? ' hol' : ''}${d === today ? ' today' : ''}${d === this.selected ? ' sel' : ''}" data-date="${d}" role="button" tabindex="0" aria-label="${esc(fmtDate(d))}${list.length ? ' · ' + list.length : ''}">
        <span class="n">${esc(L() === 'km' ? num(+d.slice(8)) : +d.slice(8))}</span>${hol.length ? `<span class="cal-hol" title="${esc(hol.map((h) => h.name).join(' · '))}">${esc(hol[0].name)}</span>` : ''}${shown}${list.length > 3 ? `<span class="cal-more">${esc(T('more', { n: L() === 'km' ? num(list.length - 3) : list.length - 3 }))}</span>` : ''}</div>`;
    }
    return `<div class="cal-month">${heads}${cells}</div>`;
  }

  _renderWeek() {
    const s = this._weekStart(this.cursor), today = C.todayIn();
    let out = '<div class="cal-week">';
    for (let i = 0; i < 7; i++) {
      const d = C.addDays(s, i), list = this.occurrencesOn(d);
      out += `<section class="cal-wday${d === today ? ' today' : ''}" data-date="${d}"><h4>${esc(fmtDate(d, { year: false }))}</h4>${this._holLine(d)}${list.length ? list.map((o) => this._evButton(o)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`}</section>`;
    }
    return out + '</div>';
  }

  _renderDayList(d, big) {
    const list = this.occurrencesOn(d);
    return `<div class="cal-day${big ? ' big' : ''}">${this._holLine(d)}${list.length ? list.map((o) => this._evButton(o)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`}</div>`;
  }

  _holLine(d) { return C.holidaysOn(this.holidays, d).map((h) => `<p class="cal-hol-line">${esc(T('hol'))}: ${esc(h.name)}</p>`).join(''); }

  /** v3.1 public holidays: the owner pastes or imports the official list; nothing is computed or guessed. */
  async holidaysMenu() {
    if (!this.ready || this.loadFailed) return;
    const years = [...new Set(this.holidays.map((h) => h.date.slice(0, 4)))].sort();
    const items = [['add', T('holAdd') + '…'], ...years.map((y) => ['rm:' + y, T('holRemove', { y: L() === 'km' ? num(+y) : y })])];
    const k = await this.c.actionSheet(T('holMenu'), items, years.length ? T('holHave', { y: years.map((y) => `${L() === 'km' ? num(+y) : y} (${this.holidays.filter((h) => h.date.startsWith(y)).length})`).join(', ') }) : T('holNone'));
    if (!k) return;
    if (k.startsWith('rm:')) {
      const y = k.slice(3);
      const r = await this.c.dialog({ title: T('holMenu'), html: `<p>${esc(T('holRemove', { y }))}?</p>`, ok: T('del'), danger: true });
      if (!r.ok) return;
      this.holidays = this.holidays.filter((h) => !h.date.startsWith(y));
      this._dirty(); this.c.toast(T('holRemoved', { y }));
      return;
    }
    let fileText = '';
    const p = this.c.dialog({ title: T('holMenu'), html: `<p>${esc(T('holIntro'))}</p><textarea id="hol-text" rows="8" dir="auto" style="width:100%;box-sizing:border-box" placeholder="2027-01-01 …"></textarea><p><label class="linkish">${esc(T('holFile'))} <input type="file" id="hol-file" accept=".ics,.txt,text/calendar,text/plain"></label></p><p class="muted" id="hol-file-msg"></p>`, ok: T('holAdd') });
    const fi = document.getElementById('hol-file');
    if (fi) fi.onchange = async () => { const f = fi.files[0]; if (!f || f.size > 1024 * 1024) return; fileText = await f.text(); const m = document.getElementById('hol-file-msg'); if (m) m.textContent = f.name; };
    const r = await p;
    const typed = (document.getElementById('hol-text') || {}).value || '';
    if (!r.ok) return;
    return this.importHolidays(fileText || typed);
  }
  /** Add parsed holidays; a year already present is replaced only after the user confirms. Returns the number added. */
  async importHolidays(text) {
    const { list, bad } = C.parseHolidays(text);
    if (!list.length) { await this.c.dialog({ title: T('holMenu'), html: `<p>${esc(T('holEmpty'))}</p>${bad.length ? `<p>${esc(T('holBad', { n: bad.length }))}</p><ul>${bad.slice(0, 8).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}`, cancel: null }); return 0; }
    const years = [...new Set(list.map((h) => h.date.slice(0, 4)))];
    const clash = years.filter((y) => this.holidays.some((h) => h.date.startsWith(y)));
    const lines = clash.map((y) => T('holReplace', { y, n: this.holidays.filter((h) => h.date.startsWith(y)).length, m: list.filter((h) => h.date.startsWith(y)).length }));
    if (clash.length || bad.length) {
      const r = await this.c.dialog({ title: T('holMenu'), html: `${lines.map((l) => `<p>${esc(l)}</p>`).join('')}${bad.length ? `<p class="warn-line">${esc(T('holBad', { n: bad.length }))}</p><ul>${bad.slice(0, 8).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}`, ok: T('holAdd') });
      if (!r.ok) return 0;
    }
    this.holidays = C.normalizeHolidays([...this.holidays.filter((h) => !years.includes(h.date.slice(0, 4))), ...list]);
    this._dirty();
    this.c.toast(T('holDone', { n: L() === 'km' ? num(list.length) : list.length }));
    return list.length;
  }

  _renderUpcoming(days) {
    const list = this.upcoming(days);
    if (!list.length) return `<p class="cal-none big">${esc(T('noneUpcoming'))}</p>`;
    return this._grouped(list);
  }
  _grouped(list) {
    const today = C.todayIn(), tomorrow = C.addDays(today, 1);
    let out = '', cur = '';
    for (const o of list) {
      if (o.date !== cur) {
        if (cur) out += '</section>';
        cur = o.date;
        out += `<section class="cal-group" data-date="${o.date}"><h4>${o.date === today ? esc(T('today')) + ' · ' : o.date === tomorrow ? esc(T('tomorrow')) + ' · ' : ''}${esc(fmtDate(o.date))}</h4>`;
      }
      out += this._evButton(o);
    }
    return out + '</section>';
  }

  _renderSearch() {
    const q = C.asciiDigits(this.query.trim().toLowerCase());
    const hit = (e) => [e.title, e.location, e.room, e.organizer, e.chair, e.refNo, e.notes, e.instructions, ...(e.agenda || []), ...(e.participants || []), e.doc && e.doc.name]
      .some((v) => v && C.asciiDigits(String(v).toLowerCase()).includes(q));
    const evs = this.events.filter(hit).sort((a, b) => (a.date || '') < (b.date || '') ? 1 : -1);
    if (!evs.length) return `<p class="cal-none big">${esc(T('noResults'))}</p>`;
    const today = C.todayIn();
    const occ = evs.map((ev) => ({ ev, date: ev.date, first: true, last: true, key: ev.id }));
    const up = occ.filter((o) => o.date >= today).reverse(), past = occ.filter((o) => o.date < today);
    return `<p class="cal-count">${esc(T('results', { n: L() === 'km' ? num(evs.length) : evs.length }))}</p>${up.length ? this._grouped(up) : ''}${past.length ? `<h3 class="cal-past">${esc(T('past'))}</h3>` + this._grouped(past) : ''}`;
  }

  // ------------------------------------------------------------------ event details
  // ------------------------------------------------------------------ v3.4.1 meeting folders and linked documents
  /** Library documents of a meeting: the invitation, linked documents and everything in its folder (and below). */
  relatedDocs(ev) {
    const lib = this.c.library;
    const all = lib && lib.active ? lib.docs : [];
    const out = new Map();
    const add = (id, name, why) => { if (!id || out.has(id)) return; const d = all.find((x) => x.id === id); out.set(id, { id, name: d ? (d.title || d.name) : name, why, gone: !d }); };
    if (ev.doc) add(ev.doc.id, ev.doc.name, 'doc');
    for (const x of ev.docs || []) add(x.id, x.name, 'link');
    if (ev.folder) for (const d of all) { const f = d.folder || ''; if (f === ev.folder || f.startsWith(ev.folder + '/')) add(d.id, d.title || d.name, 'folder'); }
    return [...out.values()];
  }
  _relatedHtml(ev) {
    const lib = this.c.library;
    if (!lib || !lib.active) return '';
    const rel = this.relatedDocs(ev);
    const folderExists = ev.folder && lib.x && lib.x.tree().has(ev.folder);
    return `<section class="cal-rel"><h4>${esc(T('relDocs'))}</h4>
      ${rel.length ? `<ul class="cal-rel-list">${rel.map((r) => `<li>${r.gone ? `<span class="muted">▤ ${esc(r.name || '—')} · ${esc(T('mGone'))}</span>` : `<button type="button" class="link-btn" data-a="rdoc:${esc(r.id)}">▤ ${esc(r.name || '—')}</button>`}
        <small class="muted">${esc(r.why === 'doc' ? T('doc') : r.why === 'folder' ? T('mInFolder') : '')}</small>${r.why === 'link' ? ` <button type="button" class="link-btn small" data-a="unlink:${esc(r.id)}">${esc(T('mUnlink'))}</button>` : ''}</li>`).join('')}</ul>` : ''}
      <p class="cal-rel-acts">${folderExists ? `<button type="button" class="btn-secondary" data-a="mfolder">📁 ${esc(T('mFolderOpen'))}</button>` : `<button type="button" class="btn-secondary" data-a="mfolder-make">📁 ${esc(T('mFolderMake'))}</button>`}
        <button type="button" class="btn-secondary" data-a="madd">${esc(T('mAddDoc'))}</button>
        <button type="button" class="btn-secondary" data-a="mnotes">${esc(T('mAddNotes'))}</button></p>
      ${folderExists ? `<p class="muted small">📁 ${esc(ev.folder)}</p>` : `<p class="muted small">${esc(T('mFolderHint'))}</p>`}</section>`;
  }
  /** Folder for a meeting, under the folder of meeting documents (a starter folder or one the owner marked so). */
  meetingFolderPath(ev) {
    const lib = this.c.library;
    const tree = lib.x.tree();
    let base = '';
    for (const n of tree.values()) if (F.kindOf(n) === 'meetings' && (!base || n.depth < tree.get(base).depth)) base = n.path;
    if (!base) { const st = F.STARTERS.find((x) => x.key === 'meetings'); base = getLang() === 'en' ? st.en : st.km; }
    const name = F.cleanName(`${ev.date || ''} ${ev.title || T('mFolder')}`).slice(0, 60).trim();
    return F.join(base, name);
  }
  /** Create (after confirmation) the meeting folder and put the invitation and linked documents in it. */
  async makeMeetingFolder(ev) {
    const lib = this.c.library;
    if (!lib || !lib.active) { this.c.toast(T('mNoLib')); return null; }
    const path = this.meetingFolderPath(ev);
    const r = await this.c.dialog({ title: T('mFolderMake'), html: `<p>${esc(T('mFolderMakeBody', { f: path }))}</p>`, ok: T('save') });
    if (!r.ok) return null;
    const tree = lib.x.tree();
    const base = path.slice(0, path.lastIndexOf('/'));
    if (base && !tree.has(base)) { const st = F.STARTERS.find((x) => x.key === 'meetings'); await lib.x._setRec(base, { icon: st.icon, color: st.color, key: 'meetings' }, 'synced'); }
    if (!lib.x.tree().has(path)) await lib.x._setRec(path, { icon: 'meeting' }, 'synced');
    const ids = this.relatedDocs(ev).filter((x) => !x.gone && x.why !== 'folder').map((x) => x.id);
    if (ids.length) await lib.x.moveDocs(ids, path);
    const n = this.upsert({ ...ev, folder: path });
    this.c.toast(T('mFolderMade', { f: path }));
    return n;
  }
  /** Link library documents to the meeting (they stay where they are). */
  async linkDocs(ev) {
    const lib = this.c.library;
    if (!lib || !lib.active) { this.c.toast(T('mNoLib')); return null; }
    const have = new Set(this.relatedDocs(ev).map((x) => x.id));
    const cands = lib.docs.filter((d) => !have.has(d.id)).slice(0, 200);
    const r = await this.c.dialog({ title: T('mAddDoc'), ok: T('save'),
      html: `<p class="muted">${esc(T('mPickDocs'))}</p><div class="cal-pick">${cands.map((d) => `<label class="dm-row"><input type="checkbox" data-ln="${esc(d.id)}"> <span dir="auto">${esc(d.title || d.name)}${d.folder ? ` <small class="muted">📁 ${esc(d.folder)}</small>` : ''}</span></label>`).join('')}</div>` });
    if (!r.ok) return null;
    const pick = cands.filter((d) => document.querySelector(`#dialog-body [data-ln="${d.id}"]:checked`)).map((d) => ({ id: d.id, name: d.title || d.name }));
    if (!pick.length) return null;
    const n = this.upsert({ ...ev, docs: [...(ev.docs || []), ...pick] });
    this.c.toast(T('mLinked', { n: L() === 'km' ? num(pick.length) : pick.length }));
    return n;
  }

  showEvent(ev, date) {
    const conflicts = C.conflictsFor(ev, this.events).slice(0, 3);
    const rows = [
      [T('date'), ev.endDate ? `${fmtDate(ev.date)} – ${fmtDate(ev.endDate)}` : fmtDate(date && ev.recur ? date : ev.date)],
      [T('start'), timeRange(ev)],
      [T('location'), [ev.location, ev.room].filter(Boolean).join(' · ')],
      [T('organizer'), ev.organizer], [T('refNo'), ev.refNo],
      [T('recur'), ev.recur ? T('r_' + ev.recur.freq) + (ev.recur.until ? ' · ' + T('until') + ' ' + fmtDate(ev.recur.until, { weekday: false }) : '') : ''],
      [T('dressCode'), ev.dressCode],
      [T('travel').replace(/ \(.*\)/, ''), C.leaveBy(ev) ? T('leaveBy', { t: fmtTime(C.leaveBy(ev)), n: L() === 'km' ? num(ev.travelMin) : ev.travelMin }) : ''],
      [T('hol'), C.holidaysOn(this.holidays, date || ev.date).map((h) => h.name).join(' · ')],
      [T('reminders'), (ev.reminders || []).map(remLabel).join(' · ')],
    ].filter(([, v]) => v);
    const list = (title, items) => (items && items.length ? `<h4>${esc(title)}</h4><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
    const html = `<div class="cal-detail cat-${ev.category}">
      <h2 class="cal-dtitle">${esc(ev.title || '—')}</h2>
      ${ev.status === 'cancelled' ? `<p class="cal-tag cancelled big">${esc(T('cancelled'))}</p>` : ''}
      ${chairHtml(ev, 'cal-chair')}
      ${ev.ai ? `<p class="cal-note ai">${esc(T('aiMade'))}</p>` : ''}
      ${ev.uncertain.length ? `<p class="cal-note warn">${esc(T('uncertain', { f: ev.uncertain.map((f) => T(f) || f).join(', ') }))}</p>` : ''}
      ${conflicts.map((c) => `<p class="cal-note warn">${esc(T('conflict', { t: c.with.title }))} · ${esc(fmtDate(c.date, { weekday: false }))}</p>`).join('')}
      <dl class="cal-dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${list(T('participants').replace(/ \(.*\)/, ''), ev.participants)}${list(T('agenda').replace(/ \(.*\)/, ''), ev.agenda)}
      ${ev.instructions ? `<h4>${esc(T('instructions'))}</h4><p class="cal-pre">${esc(ev.instructions)}</p>` : ''}
      ${ev.notes ? `<h4>${esc(T('notes'))}</h4><p class="cal-pre">${esc(ev.notes)}</p>` : ''}
      ${ev.outcome ? `<h4>${esc(T('outcome'))}</h4><p class="cal-pre cal-outcome">${esc(ev.outcome)}</p>` : ''}
      ${ev.source && ev.source.quote ? `<h4>${esc(T('fromDoc'))}${ev.source.page ? ' · ' + (L() === 'km' ? 'ទំព័រ ' + num(ev.source.page) : 'page ' + ev.source.page) : ''}</h4><blockquote class="cal-quote">${esc(ev.source.quote)}</blockquote>` : ''}
      ${this._relatedHtml(ev)}
      ${ev.history.length ? `<details class="cal-hist"><summary>${esc(T('history'))}</summary><ul>${ev.history.map((h) => `<li>${esc(new Date(h.at).toLocaleString(L() === 'km' ? 'km-KH' : 'en-GB'))} — ${esc(T(h.k, { d: h.a ? fmtDate(h.a.date, { weekday: false }) + (h.a.start ? ' ' + fmtTime(h.a.start) : '') : '' }))}</li>`).join('')}</ul></details>` : ''}
      <div class="cal-actions">
        ${ev.doc ? `<button type="button" class="btn-primary" data-a="doc">▤ ${esc(T('openDoc'))}</button>` : ''}
        ${this.c.prep && ev.status !== 'cancelled' ? `<button type="button" class="btn-secondary" data-a="prep">${esc(T('prep'))}</button>` : ''}
        <button type="button" class="btn-secondary" data-a="edit">${esc(T('edit'))}</button>
        ${ev.location ? `<button type="button" class="btn-secondary" data-a="map">${esc(T('mapOpen'))}</button>` : ''}
        <button type="button" class="btn-secondary" data-a="ics">${esc(T('addPhone'))}</button>
        ${ev.status === 'cancelled' ? `<button type="button" class="btn-secondary" data-a="restore">${esc(T('restore'))}</button>` : `<button type="button" class="btn-secondary" data-a="cancel">${esc(T('cancelEv'))}</button>`}
        <button type="button" class="btn-danger-soft" data-a="delete">${esc(T('del'))}</button>
      </div></div>`;
    this._openSheet(html, async (a) => {
      if (a === 'doc') { this._closeSheet(); this.close(); this.c.openDoc(ev.doc.id, ev.source && ev.source.page ? ev.source.page - 1 : ev.doc.page); }
      else if (a === 'prep') { this._closeSheet(); this.c.prep(ev.id); }
      else if (a.startsWith('rdoc:')) { this._closeSheet(); this.close(); this.c.openDoc(a.slice(5), 0); }
      else if (a.startsWith('unlink:')) { const id = a.slice(7); const n = this.upsert({ ...ev, docs: (ev.docs || []).filter((x) => x.id !== id) }); this.showEvent(n, date); }
      else if (a === 'mfolder') { this._closeSheet(); this.close(); if (this.c.openFolder) this.c.openFolder(ev.folder); }
      else if (a === 'mfolder-make') { const n = await this.makeMeetingFolder(ev); this.showEvent(n || ev, date); }
      else if (a === 'madd') { const n = await this.linkDocs(ev); this.showEvent(n || ev, date); }
      else if (a === 'mnotes') { let n = ev; if (!n.folder) n = (await this.makeMeetingFolder(ev)) || ev; if (n.folder && this.c.uploadTo) { this._closeSheet(); this.c.uploadTo(n.folder); } }
      else if (a === 'edit') this.edit(ev);
      else if (a === 'map') this.openMap(ev.location);
      else if (a === 'ics') this.exportICS([ev], ev.title);
      else if (a === 'cancel') { const r = await this.c.dialog({ title: ev.title, html: `<p>${esc(T('cancelConfirm'))}</p>`, ok: T('cancelEv'), danger: true }); if (r.ok) { const n = this.upsert({ ...ev, status: 'cancelled' }, 'h_cancelled'); this.showEvent(n, date); } }
      else if (a === 'restore') { const n = this.upsert({ ...ev, status: 'scheduled' }, 'h_restored'); this.showEvent(n, date); }
      else if (a === 'delete') { const r = await this.c.dialog({ title: ev.title, html: `<p>${esc(T('delConfirm'))}</p>`, ok: T('del'), danger: true }); if (r.ok) { this.remove(ev.id); this._closeSheet(); this.c.toast(T('deleted')); } }
    });
  }

  // ------------------------------------------------------------------ editor
  edit(ev = null, preset = {}) {
    if (!this.ready) { this.open(); return; }
    const e = ev ? { ...ev } : C.normalizeEvent({ date: this.selected || C.todayIn(), start: '08:00', end: '09:00', reminders: this.defaultReminders(), ...preset });
    const opt = (v, cur, label) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
    const html = `<form class="cal-form" id="cal-form" novalidate><div class="cal-fields sheet-scroll">
      <h2>${esc(T(ev ? 'editEvent' : 'newEvent'))}</h2>
      <label class="full">${esc(T('title'))}<input name="title" required maxlength="300" value="${esc(e.title)}" autocomplete="off"></label>
      <label>${esc(T('date'))}<input type="date" name="date" required value="${esc(e.date || '')}"></label>
      <label>${esc(T('endDate'))}<input type="date" name="endDate" value="${esc(e.endDate || '')}"></label>
      <label>${esc(T('start'))}<input type="time" name="start" value="${esc(e.start || '')}"></label>
      <label>${esc(T('end'))}<input type="time" name="end" value="${esc(e.end || '')}"></label>
      <label>${esc(T('location'))}<input name="location" maxlength="500" value="${esc(e.location)}"></label>
      <label>${esc(T('room'))}<input name="room" maxlength="200" value="${esc(e.room)}"></label>
      <label>${esc(T('organizer'))}<input name="organizer" maxlength="300" value="${esc(e.organizer)}"></label>
      <fieldset class="full cal-chairset"><legend>${esc(T('chair'))}</legend>
        <label class="full">${esc(T('chairHint'))}<input name="chair" maxlength="300" value="${esc(e.chair)}" dir="auto" autocomplete="off"></label>
        <label>${esc(T('chairName'))}<input name="chairName" maxlength="200" value="${esc(e.chairName || '')}" dir="auto" autocomplete="off"></label>
        <label>${esc(T('chairTitle'))}<input name="chairTitle" maxlength="250" value="${esc(e.chairTitle || '')}" dir="auto" autocomplete="off"></label>
      </fieldset>
      <label class="full">${esc(T('dressCode'))}<input name="dressCode" maxlength="300" value="${esc(e.dressCode || '')}"></label>
      <label>${esc(T('travel'))}<input type="number" name="travelMin" min="0" max="600" step="5" inputmode="numeric" value="${e.travelMin || ''}"></label>
      <label>${esc(T('refNo'))}<input name="refNo" maxlength="120" value="${esc(e.refNo)}"></label>
      <label>${esc(T('category'))}<select name="category">${['meeting', 'event', 'personal', 'deadline'].map((c) => opt(c, e.category, T('cat_' + c))).join('')}</select></label>
      <label>${esc(T('recur'))}<select name="recur">${opt('', e.recur ? e.recur.freq : '', T('r_none'))}${['daily', 'weekly', 'monthly', 'yearly'].map((f) => opt(f, e.recur ? e.recur.freq : '', T('r_' + f))).join('')}</select></label>
      <label>${esc(T('until'))}<input type="date" name="until" value="${esc(e.recur && e.recur.until ? e.recur.until : '')}"></label>
      <fieldset class="full cal-rem"><legend>${esc(T('reminders'))}</legend>${remPicker(e.reminders)}<button type="button" class="linkish" data-a="remhow">ⓘ ${esc(T('remHow'))}</button></fieldset>
      <label class="full">${esc(T('participants'))}<textarea name="participants" rows="2">${esc((e.participants || []).join('\n'))}</textarea></label>
      <label class="full">${esc(T('agenda'))}<textarea name="agenda" rows="3">${esc((e.agenda || []).join('\n'))}</textarea></label>
      <label class="full">${esc(T('instructions'))}<textarea name="instructions" rows="2">${esc(e.instructions)}</textarea></label>
      <label class="full">${esc(T('notes'))}<textarea name="notes" rows="2">${esc(e.notes)}</textarea></label>
      <label class="full">${esc(T('outcome'))}<textarea name="outcome" rows="2">${esc(e.outcome || '')}</textarea></label>
      </div>
      <p class="cal-err" id="cal-err" role="alert"></p>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="submit" class="btn-primary">${esc(T('save'))}</button></div>
    </form>`;
    this._openSheet(html, (a) => { if (a === 'close') { if (ev) this.showEvent(this.get(ev.id) || ev, ev.date); else this._closeSheet(); } else if (a === 'remhow') this.reminderHelp(); });
    const f = $('cal-form');
    bindRemPicker(f, 'rem', (m) => { $('cal-err').textContent = m; });
    // only if he has not already tapped a field: a late focus would move his typing into the title
    setTimeout(() => { if (!ev && !f.contains(document.activeElement)) f.title.focus(); }, 60);
    f.addEventListener('submit', (x) => {
      x.preventDefault();
      const lines = (s) => s.split('\n').map((v) => v.trim()).filter(Boolean);
      const v = {
        ...e, title: f.title.value.trim(), date: f.date.value, endDate: f.endDate.value || null, start: f.start.value || null, end: f.end.value || null,
        location: f.location.value, room: f.room.value, organizer: f.organizer.value, ...chairFromForm(f, e), refNo: f.refNo.value, category: f.category.value,
        recur: f.recur.value ? { freq: f.recur.value, interval: 1, until: f.until.value || null } : null,
        reminders: readRem(f), dressCode: f.dressCode.value,
        participants: lines(f.participants.value), agenda: lines(f.agenda.value), instructions: f.instructions.value, notes: f.notes.value,
        travelMin: +f.travelMin.value || 0, outcome: f.outcome.value,
        // fields the user has now checked are no longer "uncertain"
        uncertain: (e.uncertain || []).filter((k) => String(f[k] ? f[k].value : '') === String(e[k] || '')),
      };
      const err = !v.title ? T('needTitle') : !C.isYMD(v.date) ? T('needDate') : (v.start && v.end && !v.endDate && v.end < v.start) ? T('endBeforeStart') : '';
      if (err) { $('cal-err').textContent = err; return; }
      const hol = C.holidaysOn(this.holidays, v.date);
      if (hol.length && (!ev || ev.date !== v.date) && f.dataset.holOk !== v.date) {
        // a warning, not a block: some official events do fall on holidays
        $('cal-err').textContent = T('holWarn', { d: fmtDate(v.date, { weekday: false }), h: hol.map((h) => h.name).join(', ') });
        f.dataset.holOk = v.date;
        return;
      }
      let hist = null, arg = null;
      if (ev && (ev.date !== v.date || ev.start !== v.start)) { hist = 'h_rescheduled'; arg = { date: ev.date, start: ev.start }; }
      const saved = this.upsert(v, hist, arg);
      this.selected = saved.date; this.cursor = saved.date;
      this.c.toast(T('saved'));
      this.showEvent(saved, saved.date);
    });
  }

  // ------------------------------------------------------------------ sheet plumbing
  _openSheet(html, onAction) {
    $('cal-sheet-body').innerHTML = html;
    $('cal-sheet').hidden = false;
    this._sheetAction = onAction;
    $('cal-sheet-body').scrollTop = 0;
  }
  _closeSheet() { if ($('cal-sheet')) $('cal-sheet').hidden = true; this._sheetAction = null; }

  // ------------------------------------------------------------------ export
  exportICS(events, name = 'ChandyDocument') {
    const ics = C.toICS(events, { name });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    // plain ASCII file name: some browsers replace a Khmer name with "download" (and then drop the .ics)
    a.download = events.length === 1 && events[0].date ? `ChandyDocument-${events[0].date}${events[0].start ? '-' + events[0].start.replace(':', '') : ''}.ics` : 'ChandyDocument-calendar.ics';
    a.rel = 'noopener'; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    // keep the link until the browser has read the file name (some browsers name it "download" otherwise)
    setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 4000);
  }

  async menu() {
    const items = [['ics', T('exportAll')]];
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    if (perm === 'default') items.push(['notif', T('notifOn')]);
    items.push(['titles', (this.prefs.notifTitles ? '☑ ' : '☐ ') + T('notifTitles')]);
    items.push(['defrem', T('remDefault')], ['remhow', T('remHow')], ['hol', T('holMenu')]);
    const k = await this.c.actionSheet(T('menu'), items, T('remindHelp') + (perm === 'denied' || perm === 'unsupported' ? ' ' + T('notifBlocked') : perm === 'granted' ? ' ' + T('notifOnDone') + '.' : ''));
    if (k === 'ics') { const evs = [...new Map(this.upcoming(365).map((o) => [o.ev.id, o.ev])).values()]; if (evs.length) this.exportICS(evs); else this.c.toast(T('noneUpcoming')); }
    else if (k === 'notif') { try { const r = await Notification.requestPermission(); this.c.toast(T(r === 'granted' ? 'notifOnDone' : 'notifBlocked'), 5000); } catch (_) { this.c.toast(T('notifBlocked'), 5000); } }
    else if (k === 'titles') { this.prefs.notifTitles = !this.prefs.notifTitles; this._dirty(); }
    else if (k === 'defrem') this.editDefaultReminders();
    else if (k === 'remhow') this.reminderHelp();
    else if (k === 'hol') this.holidaysMenu();
  }
  defaultReminders() { return [...(this.prefs.defaultRem || DEFAULT_REM)]; }
  editDefaultReminders() {
    const html = `<form class="cal-form" id="cal-defrem" novalidate><div class="sheet-scroll"><h2>${esc(T('remDefault'))}</h2>
      <p class="muted">${esc(T('remDefaultNote'))}</p>${remPicker(this.defaultReminders(), 'drem')}</div>
      <p class="cal-err" id="drem-err" role="alert"></p>
      <div class="cal-actions"><button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button><button type="submit" class="btn-primary">${esc(T('save'))}</button></div></form>`;
    this._openSheet(html, (a) => { if (a === 'close') this._closeSheet(); });
    const f = $('cal-defrem');
    bindRemPicker(f, 'drem', (m) => { $('drem-err').textContent = m; });
    f.addEventListener('submit', (x) => { x.preventDefault(); this.prefs.defaultRem = readRem(f); this._dirty(); this._closeSheet(); this.c.toast(T('saved')); });
  }
  /** What reminders can do on this kind of device, and on the others. */
  reminderHelp() {
    const P = PLATFORM_HELP[L()], kind = platformKind();
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    const ps = { granted: T('permGranted'), denied: T('permDenied'), default: T('permDefault') }[perm] || T('permNone');
    const sec = (k) => `<div class="rem-plat${k === kind ? ' here' : ''}"><h4>${esc(P[k][0])}${k === kind ? ' · ' + esc(T('thisDevice')) : ''}</h4><p>${esc(P[k][1])}</p></div>`;
    const html = `<div class="cal-detail rem-help"><h2>${esc(T('remHow'))}</h2>
      <p class="cal-note ${perm === 'granted' ? 'ok' : 'warn'}">${esc(T('permNow', { s: ps }))}</p>
      ${[kind, ...['android', 'ios', 'desktop', 'inapp'].filter((k) => k !== kind)].map(sec).join('')}${sec('all')}
      <div class="cal-actions">${perm === 'default' ? `<button type="button" class="btn-primary" data-a="notif">${esc(T('notifOn'))}</button>` : ''}
        <button type="button" class="btn-secondary" data-a="close">${esc(T('close'))}</button></div></div>`;
    this._openSheet(html, async (a) => {
      if (a === 'close') this._closeSheet();
      else if (a === 'notif') { try { const r = await Notification.requestPermission(); this.c.toast(T(r === 'granted' ? 'notifOnDone' : 'notifBlocked'), 5000); } catch (_) { this.c.toast(T('notifBlocked'), 5000); } this.reminderHelp(); }
    });
  }

  /** v3.1: only on an explicit tap, after a notice, and only the address leaves the device. */
  async openMap(address) {
    const a = String(address || '').trim().slice(0, 300);
    if (!a) return null;
    const apple = /iPad|iPhone|Macintosh/.test(navigator.userAgent);
    const service = apple ? 'Apple Maps' : 'Google Maps';
    const r = await this.c.dialog({ title: T('mapOpen'), html: `<p>${esc(T('mapNotice', { a, s: service }))}</p>`, ok: T('mapOpen') });
    if (!r.ok) return null;
    const url = apple ? 'https://maps.apple.com/?q=' + encodeURIComponent(a) : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a);
    window.open(url, '_blank', 'noopener');
    return url;
  }

  // ------------------------------------------------------------------ reminders
  start() {
    clearInterval(this._tick);
    this._tick = setInterval(() => this.checkReminders(), 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.checkReminders(); });
  }
  checkReminders(now = Date.now()) {
    if (!this.loaded || !this.ready) { this.lastCheck = now; return; }
    const due = C.dueReminders(this.events, this.fired, this.lastCheck - 1, now);
    // v3.1 task reminders share the banner, the notifications and the "fired once" record (synced with the calendar)
    const tasks = this.c.taskReminders ? this.c.taskReminders(this.fired, this.lastCheck - 1, now) : [];
    this.lastCheck = now;
    if (tasks.length) {
      for (const d of tasks) this.fired[d.key] = now;
      if (this.c.library) this.c.library.markCalDirty();
      for (const d of tasks) this._notifyTask(d);
    }
    if (!due.length) return;
    for (const d of due) this.fired[d.key] = now;
    // forget fired keys older than 10 days
    for (const [k, v] of Object.entries(this.fired)) if (now - v > 10 * 86400000) delete this.fired[k];
    if (this.c.library) this.c.library.markCalDirty();
    for (const d of due) this._notify(d);
  }
  _notify(d) {
    const e = d.occ.ev;
    const when = d.leave ? T('leaveNow') + ' · ' + T('leaveBy', { t: fmtTime(C.leaveBy(e)), n: L() === 'km' ? num(e.travelMin) : e.travelMin }) : (d.minutesBefore === 0 ? T('startsNow') : d.minutesBefore < 120 ? T('inMin', { n: L() === 'km' ? num(d.minutesBefore) : d.minutesBefore }) : fmtDate(d.occ.date, { year: false }) + (e.start ? ' ' + fmtTime(e.start) : '')) + (d.late ? ' ' + T('late') : '');
    this.alerts.push({ id: e.id, date: d.occ.date, title: e.title, when, time: e.start, chair: e.chair || '' });
    this._showAlert();
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const body = this.prefs.notifTitles ? `${e.title} — ${when}${e.chair ? '\n' + T('chair').replace(/ \(.*\)/, '') + ' ៖ ' + e.chair : ''}` : T('privateNotif', { t: fmtTime(e.start) || fmtDate(d.occ.date, { year: false }) });
        const opts = { body, tag: d.key, icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', data: { eventId: e.id, date: d.occ.date } };
        if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification('ChandyDocument', opts)).catch(() => {});
        else new Notification('ChandyDocument', opts);
      }
    } catch (_) { /* the in-app banner is enough */ }
  }
  _notifyTask(d) {
    const k = d.task;
    const when = (k.time ? fmtTime(k.time) + ' · ' : '') + fmtDate(k.due, { year: false }) + (d.late ? ' ' + T('late') : '');
    this.alerts.push({ id: 'task:' + k.id, date: k.due, title: T('taskDue') + ': ' + k.title, when });
    this._showAlert();
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const body = this.prefs.notifTitles ? `${k.title} — ${when}` : T('privateTask');
        const opts = { body, tag: d.key, icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', data: { taskId: k.id } };
        if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.ready.then((r) => r.showNotification('ChandyDocument', opts)).catch(() => {});
        else new Notification('ChandyDocument', opts);
      }
    } catch (_) { /* the in-app banner is enough */ }
  }
  _showAlert() {
    const a = this.alerts[0];
    if (!a) { this._hideAlert(); return; }
    $('cal-alert-title').textContent = T('soon');
    $('cal-alert-text').textContent = `${a.title} — ${a.when}` + (a.chair ? ` · ${T('chair').replace(/ \(.*\)/, '')} ៖ ${a.chair}` : '');
    $('cal-alert-open').textContent = T('open'); $('cal-alert-ok').textContent = T('dismiss');
    $('cal-alert').hidden = false;
  }
  _hideAlert() { if ($('cal-alert')) $('cal-alert').hidden = true; this.alerts = []; }

  // ------------------------------------------------------------------ home dashboard widgets
  /** Today's schedule and the next meetings, for the home screen. */
  homeLists() {
    const today = C.todayIn();
    const todays = this.upcoming(0, today).filter((o) => o.date === today);
    const allToday = this.occurrencesOn(today).filter((o) => o.ev.status !== 'cancelled');
    const later = this.upcoming(14, C.addDays(today, 1)).filter((o) => o.first).slice(0, 4);
    return { today, todays, allToday, later };
  }
  renderHome(todayEl, laterEl) {
    if (!todayEl || !laterEl) return;
    const { allToday, later } = this.homeLists();
    const nowM = C.minutes(C.nowHMIn());
    const row = (o, showDate) => {
      const e = o.ev, live = !showDate && e.start && C.minutes(e.start) <= nowM && (C.minutes(e.end) ?? C.minutes(e.start) + 60) > nowM;
      if (showDate) return `<button type="button" class="hs-ev dated cat-${e.category}" data-id="${esc(e.id)}" data-date="${o.date}">
        <span class="d">${esc(fmtDate(o.date, { year: false }))} · ${esc(timeRange(e))}</span>
        <b>${esc(e.title || '—')}</b>${chairHtml(e, 'cal-chair-s')}${[e.location, e.room].filter(Boolean).length ? `<small>${esc([e.location, e.room].filter(Boolean).join(' · '))}</small>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</button>`;
      return `<button type="button" class="hs-ev cat-${e.category}${live ? ' live' : ''}" data-id="${esc(e.id)}" data-date="${o.date}">
        <span class="t">${esc(e.start ? fmtTime(e.start) : T('allDay')) + (e.end ? '<small>' + esc(fmtTime(e.end)) + '</small>' : '')}</span>
        <span class="b"><b>${esc(e.title || '—')}</b>${chairHtml(e, 'cal-chair-s')}${[e.location, e.room].filter(Boolean).length ? `<small>${esc([e.location, e.room].filter(Boolean).join(' · '))}</small>` : ''}${live ? `<em class="cal-tag live">${esc(T('now'))}</em>` : ''}${e.doc ? `<small class="cal-doclink">▤ ${esc(e.doc.name || T('doc'))}</small>` : ''}</span></button>`;
    };
    todayEl.innerHTML = allToday.length ? allToday.map((o) => row(o, false)).join('') : `<p class="cal-none">${esc(T('none'))}</p>`;
    laterEl.innerHTML = later.length ? later.map((o) => row(o, true)).join('') : `<p class="cal-none">${esc(T('noneUpcoming'))}</p>`;
  }

  // ------------------------------------------------------------------ events of the static markup
  _bind() {
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on('cal-mode', 'click', (e) => { const b = e.target.closest('button[data-v]'); if (!b) return; this.view = b.dataset.v; this.query = ''; $('cal-search').value = ''; if (this.view === 'day') this.cursor = this.selected; this.render(); });
    on('cal-today', 'click', () => { this.cursor = this.selected = C.todayIn(); this.render(); });
    const step = (k) => {
      if (this.view === 'month') this.cursor = C.addMonths(this.cursor.slice(0, 8) + '01', k);
      else if (this.view === 'week') this.cursor = C.addDays(this.cursor, 7 * k);
      else if (this.view === 'day') this.selected = this.cursor = C.addDays(this.selected, k);
      this.render();
    };
    on('cal-prev', 'click', () => step(-1));
    on('cal-next', 'click', () => step(1));
    on('cal-search', 'input', (e) => { this.query = e.target.value; this.render(); });
    on('cal-add', 'click', () => this.edit());
    on('cal-scan', 'click', () => this.c.scanSchedule());
    on('cal-menu', 'click', () => this.menu());
    on('cal-enable', 'click', async () => { if (await this.c.library.enable()) this.render(); });
    const pick = (e) => {
      const b = e.target.closest('.cal-ev, .hs-ev');
      if (b) { const ev = this.get(b.dataset.id); if (ev) { if (!this.isOpen && b.classList.contains('hs-ev')) this.open({ date: b.dataset.date }); this.showEvent(ev, b.dataset.date); } return true; }
      return false;
    };
    on('cal-body', 'click', (e) => {
      if (pick(e)) return;
      const cell = e.target.closest('.cal-cell, .cal-wday');
      if (cell) {
        this.selected = cell.dataset.date;
        if (window.innerWidth < 1000 || this.view === 'week') { this.view = 'day'; this.cursor = this.selected; }
        this.render();
      }
    });
    on('cal-body', 'keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('cal-cell')) { e.preventDefault(); e.target.click(); } });
    on('cal-side', 'click', pick);
    on('home-today', 'click', pick);
    on('home-later', 'click', pick);
    on('cal-sheet', 'click', (e) => {
      if (e.target.id === 'cal-sheet') { this._closeSheet(); return; }
      const b = e.target.closest('[data-a]');
      if (b && this._sheetAction) this._sheetAction(b.dataset.a);
    });
    on('cal-sheet-close', 'click', () => this._closeSheet());
    on('cal-alert-ok', 'click', () => { this.alerts.shift(); this._showAlert(); });
    on('cal-alert-open', 'click', () => { const a = this.alerts.shift(); this._showAlert(); if (a) this.c.showEventFromAlert(a.id, a.date); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('cal-sheet') && !$('cal-sheet').hidden) this._closeSheet(); });
  }
}
