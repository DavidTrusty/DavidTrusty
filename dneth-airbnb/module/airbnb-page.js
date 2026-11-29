/* Airbnb page module as inserted into index.html (inside the main script block, right after const ACT={};) in update 2026-11-29a */
/* ========== 29a: Airbnb / short-term rentals ==========
   A booking is a daily stay (kind 'daily': no electricity/water, no late fee, no monthly rent) with src 'airbnb',
   abTotal (whole stay), abFee (Airbnb service fee) and status booked → active → ended (or cancelled).
   The server saves it in ONE transaction (api.php?a=abbook) after checking overlaps; the screen changes only after the server says OK.
   Invoices are made the usual daily way once the guest has arrived; the Airbnb fee is a minus line, so the invoice = expected payout.
   Income therefore reaches every report once, from the payouts recorded on those invoices. */
var AB={rooms:{}};if(!window.CHANDY_API){try{const j=JSON.parse(localStorage.getItem('dneth-ab-local')||'null');if(j&&j.rooms)AB=j}catch(e){}}
let abLang=(()=>{try{return localStorage.getItem('dneth-ab-lang')==='en'?'en':'km'}catch(e){return 'km'}})();
const ABT={km:{
sub:'ភ្ញៀវ Airbnb និងស្នាក់នៅរយៈពេលខ្លី — ប្រតិទិន ការកក់ ប្រាក់ចំណូល',manage:'គ្រប់គ្រងបន្ទប់ Airbnb',
k_rooms:'បន្ទប់ Airbnb សកម្ម',k_in:'ភ្ញៀវមកដល់ថ្ងៃនេះ',k_out:'ភ្ញៀវចេញថ្ងៃនេះ',k_rev:'ចំណូល Airbnb ខែនេះ',k_rev_s:'តម្លៃកក់ · ទទួលបាន {v}',
cal:'ប្រតិទិនការកក់',prev:'ខែមុន',next:'ខែក្រោយ',room:'បន្ទប់',today:'ថ្ងៃនេះ',tomorrow:'ថ្ងៃស្អែក',
lg_res:'ភ្ញៀវ Airbnb',lg_unk:'ពីប្រតិទិន Airbnb — ខ្វះឈ្មោះ/តម្លៃ',lg_blk:'បិទនៅលើ Airbnb',lg_lt:'ភ្ញៀវផ្សេងទៀត (ប្រចាំខែ/ថ្ងៃ)',lg_rsv:'ភ្ញៀវកក់',lg_free:'ទំនេរ',lg_today:'ថ្ងៃនេះ',
cal_hint:'ចុចលើរបារ ដើម្បីមើល កែ ឬបោះបង់ · ចុចលើថ្ងៃទំនេរ ដើម្បីចាប់ផ្តើមកក់ · ភ្ញៀវថ្មីអាចចូលថ្ងៃដែលភ្ញៀវមុនចេញ',
no_rooms:'មិនទាន់មានបន្ទប់ Airbnb ក្នុងទីតាំងនេះទេ។',no_rooms_a:'ចុច «គ្រប់គ្រងបន្ទប់ Airbnb» ដើម្បីជ្រើសបន្ទប់។',no_rooms_s:'សូមឲ្យអ្នកគ្រប់គ្រងជ្រើសបន្ទប់ Airbnb។',
add:'បន្ថែមភ្ញៀវ Airbnb',sel_room:'ជ្រើសរើសបន្ទប់',choose:'— ជ្រើសរើសបន្ទប់ —',guest:'ឈ្មោះភ្ញៀវ',total:'តម្លៃសរុប ($)',total_hint:'តម្លៃសរុបសម្រាប់ការស្នាក់នៅទាំងមូល',cin:'ថ្ងៃចូល',cout:'ថ្ងៃចេញ',add_btn:'បន្ថែមការកក់ (Add Listing)',
phone:'លេខទូរស័ព្ទ',people:'ចំនួនអ្នកស្នាក់នៅ',note:'ចំណាំ',fee:'ថ្លៃសេវា Airbnb ($)',fee_hint:'Airbnb កាត់ពីប្រាក់ម្ចាស់ផ្ទះ (បើដឹង)',
nights:'យប់',per_night:'ក្នុងមួយយប់',not_ab:'មិនមែនបន្ទប់ Airbnb',
saving:'កំពុងរក្សាទុក…',saving_all:'កំពុងរក្សាទុកការកក់ ទៅក្នុងប្រព័ន្ធ… សូមរង់ចាំ',
saved:'✓ បានរក្សាទុក។ {g} មាននៅក្នុងប្រតិទិន ក្នុង «ភ្ញៀវជួល» (សញ្ញា Airbnb) និងក្នុងសង្ខេបហិរញ្ញវត្ថុ។',
fail:'រក្សាទុកមិនបាន — ការតភ្ជាប់អ៊ីនធឺណិតបរាជ័យ។ ព័ត៌មានរបស់អ្នកនៅតែក្នុងទម្រង់ — សូមចុចប៊ូតុងម្តងទៀត។',
fail_auth:'វគ្គចូលប្រើបានផុតកំណត់។ ព័ត៌មានរបស់អ្នកត្រូវបានរក្សាទុក — សូមចូលម្តងទៀត ហើយចុចប៊ូតុងម្តងទៀត។',
fail_perm:'🔒 គ្មានសិទ្ធិ — សកម្មភាពនេះសម្រាប់អ្នកគ្រប់គ្រង',fail_srv:'Server មិនទទួលការរក្សាទុកទេ ({c})។ គ្មានអ្វីត្រូវបានផ្លាស់ប្តូរទេ។',
restored:'យើងបានរក្សាព័ត៌មានដែលអ្នកមិនទាន់រក្សាទុក ហើយដាក់ត្រលប់ក្នុងទម្រង់វិញ។',
e_room:'សូមជ្រើសរើសបន្ទប់។',e_guest:'សូមវាយឈ្មោះភ្ញៀវ។',e_total:'សូមបញ្ចូលតម្លៃសរុប។',e_fee:'ថ្លៃសេវា Airbnb ត្រូវតិចជាងតម្លៃសរុប។',e_dates:'សូមជ្រើសរើសថ្ងៃចូល និងថ្ងៃចេញ។',e_order:'ថ្ងៃចេញត្រូវតែក្រោយថ្ងៃចូល។',e_long:'ការស្នាក់នៅលើសពី ៣៦៦ យប់ — សូមពិនិត្យកាលបរិច្ឆេទ។',
e_conf:'បន្ទប់ {r} មានការកក់រួចហើយ ({g}, {d})។ សូមជ្រើសថ្ងៃ ឬបន្ទប់ផ្សេង។',e_lt:'បន្ទប់ {r} មានភ្ញៀវប្រចាំខែ ({g}) នៅថ្ងៃទាំងនេះ។',e_rsv:'បន្ទប់ {r} មានភ្ញៀវកក់ ({g}) ចាប់ពី {d}។',
e_blk:'បន្ទប់ {r} បិទនៅលើ Airbnb ({d})។',e_ical:'បន្ទប់ {r} មានការកក់ពីប្រតិទិន Airbnb ({d}) — ចុចលើរបារនោះ ដើម្បីបំពេញឈ្មោះ និងតម្លៃ។',
e_dup:'ការកក់នេះមានរួចហើយ។',e_off:'បន្ទប់ {r} មិនបើកសម្រាប់ Airbnb ឬបិទមិនជួល។',e_dupical:'ការកក់ពីប្រតិទិន Airbnb នេះ ត្រូវបានបញ្ចូលរួចហើយ។',
e_started:'ភ្ញៀវបានចូលស្នាក់នៅហើយ — មិនអាចបោះបង់បានទេ។ ប្រើ «🚪 ភ្ញៀវឈប់ជួល» ជំនួសវិញ។',
dup_guest:'{g} ធ្លាប់ស្នាក់នៅពីមុន — ការស្នាក់នៅនេះនឹងបញ្ចូលក្នុងប្រវត្តិភ្ញៀវដដែល។',
fin:'សង្ខេបហិរញ្ញវត្ថុ',all_loc:'គ្រប់ទីតាំង',all_rooms:'បន្ទប់ Airbnb ទាំងអស់',gross:'ចំណូលសរុប (តម្លៃកក់)',net:'ប្រាក់ទទួលសុទ្ធ (Net payout)',occ:'អត្រាស្នាក់នៅ',adr:'តម្លៃមធ្យម / យប់',
received:'ប្រាក់ទទួលបានពិតប្រាកដ (ចូលរបាយការណ៍)',to_receive:'នៅសល់ត្រូវទទួល',fees:'ថ្លៃសេវា Airbnb',expenses:'ចំណាយ Airbnb (សម្អាត បោកគក់…)',profit:'នៅសល់ក្រោយចំណាយ',
rec_btn:'💵 កត់ត្រាប្រាក់ទទួល / ថ្លៃសេវា / ចំណាយ',rep_note:'ចំណូល Airbnb ចូលរបាយការណ៍ហិរញ្ញវត្ថុ តាមប្រាក់ដែលទទួលបានពិតប្រាកដ តែមួយដង — មិនរាប់ពីរដង។ ចំណូលចែកតាមខែនៃយប់ស្នាក់នៅ (ដូចវិក្កយបត្រ)។',
tasks:'កិច្ចការប្រចាំថ្ងៃ',t_arr:'ភ្ញៀវនឹងមកដល់',t_dep:'ភ្ញៀវនឹងចាកចេញ',t_clean:'បន្ទប់ត្រូវសម្អាត',t_pay:'ប្រាក់មិនទាន់ទទួល',t_flag:'ត្រូវពិនិត្យ (ប្រតិទិន Airbnb)',none:'មិនមានអ្វីទេ។',
arrives:'មកដល់',leaves:'ចាកចេញ',left:'បានចេញ',due:'នៅសល់',mark_clean:'✓ សម្អាតរួច',cleaned:'បានកត់ថាសម្អាតរួច។',checkout:'🚪 ឲ្យចេញ',
paid:'បានទទួល',unpaid:'មិនទាន់ទទួល',partial:'ទទួលខ្លះ',after_in:'ទទួលបានក្រោយភ្ញៀវចូល',
st_booked:'កក់ទុក',st_active:'កំពុងស្នាក់នៅ',st_ended:'បានចេញ',st_cancelled:'បានបោះបង់',st_unk:'ខ្វះព័ត៌មាន',st_blk:'បិទ',
save:'រក្សាទុក',cancel_res:'បោះបង់ការកក់',close:'បិទ',record:'💵 កត់ត្រាប្រាក់ទទួល',open_stay:'👁 ព័ត៌មានភ្ញៀវ (លិខិតឆ្លងដែន FPCS…)',
cancel_q:'បោះបង់ការស្នាក់នៅរបស់ {g} នៅបន្ទប់ {r} ({d})? ថ្ងៃទាំងនោះនឹងទំនេរវិញ។ ប្រវត្តិនៅតែរក្សាទុក ជា «បានបោះបង់»។',
cancelled_ok:'បានបោះបង់ការកក់។',updated_ok:'បានរក្សាទុក។ ប្រតិទិន ភ្ញៀវជួល និងសង្ខេប បានធ្វើបច្ចុប្បន្នភាព។',
unk_note:'ការកក់នេះមកពីតំណប្រតិទិន Airbnb។ តំណនោះមិនមានឈ្មោះភ្ញៀវ ឬតម្លៃទេ — សូមវាយបញ្ចូលនៅទីនេះ។ មុននោះ វាមិនរាប់ជាភ្ញៀវ ឬចំណូលទេ។',
blk_note:'ថ្ងៃទាំងនេះបិទនៅលើ Airbnb (មិនមែនភ្ញៀវ)។ បើពិតជាភ្ញៀវ សូមវាយឈ្មោះ និងតម្លៃខាងក្រោម។',
src_ical:'នាំចូលពីប្រតិទិន Airbnb',src_manual:'បញ្ចូលដោយដៃ',dates_locked:'ថ្ងៃទាំងនេះមកពីប្រតិទិន Airbnb — កែនៅលើ Airbnb',
flag_dates:'⚠ Airbnb បានប្តូរថ្ងៃទៅ {d} ប៉ុន្តែមិនអាចប្តូរដោយស្វ័យប្រវត្តិ (ជាន់ការកក់ផ្សេង ឬភ្ញៀវចូលហើយ)។ សូមពិនិត្យ។',flag_gone:'⚠ ការកក់នេះលែងមាននៅក្នុងប្រតិទិន Airbnb (ប្រហែលត្រូវបានបោះបង់)។ សូមពិនិត្យ ហើយបោះបង់នៅទីនេះ បើពិត។',
money:'ប្រាក់សម្រាប់ការស្នាក់នៅនេះ',booking_val:'តម្លៃកក់សរុប',payout:'ប្រាក់ត្រូវទទួល (ក្រោយកាត់ថ្លៃសេវា)',paid_amt:'បានទទួល',
discard_q:'មានការផ្លាស់ប្តូរមិនទាន់រក្សាទុក។ បិទហើយបាត់វាឬ?',leave_q:'មានព័ត៌មានការកក់មិនទាន់រក្សាទុក។',
r_title:'កត់ត្រាប្រាក់ទទួល ថ្លៃសេវា ឬចំណាយ',r_type:'ប្រភេទ',r_payment:'💵 ប្រាក់ទទួលពី Airbnb (payout)',r_fee:'🏷 ថ្លៃសេវា Airbnb',r_expense:'🧹 ចំណាយ (សម្អាត បោកគក់ ជួសជុល…)',r_res:'ការកក់',r_amount:'ចំនួនទឹកប្រាក់ ($)',r_date:'កាលបរិច្ឆេទ',r_note:'កំណត់ចំណាំ',r_cat:'ប្រភេទចំណាយ',r_room:'បន្ទប់',
rec_ok:'បានកត់ត្រា។',e_amt:'សូមបញ្ចូលចំនួនទឹកប្រាក់។',e_pick:'សូមជ្រើសការកក់។',e_notyet:'ភ្ញៀវមិនទាន់ចូល — ប្រាក់ទទួលកត់ត្រាបាន ចាប់ពីថ្ងៃចូល។',e_noroom:'សូមជ្រើសបន្ទប់។',
xc:['សម្អាត','បោកគក់','សម្ភារៈប្រើប្រាស់','ជួសជុល','ផ្សេងៗ'],
m_title:'គ្រប់គ្រងបន្ទប់ Airbnb',m_intro:'ជ្រើសបន្ទប់សម្រាប់ស្នាក់នៅរយៈពេលខ្លី ហើយភ្ជាប់វាទៅ listing Airbnb។ មិនបាច់មានតំណ ក៏អាចបញ្ចូលការកក់ដោយដៃបានដែរ។',m_pick:'បន្ថែមបន្ទប់',m_add:'+ បន្ថែម',
use_ab:'ប្រើសម្រាប់ Airbnb (បើកទទួលការកក់)',lname:'ឈ្មោះ listing (មិនបង្ខំ)',listing:'តំណ listing Airbnb',ical:'តំណប្រតិទិន Airbnb (iCal)',
ical_help:'នៅក្នុង Airbnb៖ Calendar → Availability → Connect calendars → Export calendar → ចម្លងតំណមកបិទភ្ជាប់នៅទីនេះ។ យើងមិនសួរពាក្យសម្ងាត់ Airbnb ទេ។',
last_sync:'ធ្វើសមកាលកម្មជោគជ័យចុងក្រោយ',sync_ok:'✓ ធម្មតា',sync_err:'⚠ មិនអាចទាញយកប្រតិទិនបាន',sync_no:'មិនទាន់ភ្ជាប់តំណប្រតិទិន',never:'មិនទាន់',sync_now:'🔄 ធ្វើសមកាលកម្មឥឡូវ',syncing:'កំពុងធ្វើ…',
export:'តំណឲ្យ Airbnb នាំចូល (Airbnb → Import calendar) — បង្ហាញថ្ងៃដែលបន្ទប់ជាប់ភ្ញៀវផ្សេង គ្មានឈ្មោះ គ្មានតម្លៃ',copy:'ចម្លង',copied:'បានចម្លង',
bad_ical:'នេះមិនដូចតំណប្រតិទិន Airbnb ទេ (គួរចាប់ផ្តើមដោយ https://www.airbnb.com/calendar/ical/)។',bad_listing:'តំណ listing គួរចាប់ផ្តើមដោយ https://www.airbnb.com/',m_saved:'បានរក្សាទុកការកំណត់បន្ទប់ {r}។',
sync_res:'បន្ទប់ {r}៖ ថ្មី {n} · ប្តូរ {c} · បាត់ {g}{f}',sync_flags:' · ត្រូវពិនិត្យ {n}',sync_fail:'បន្ទប់ {r}៖ មិនអាចទាញយកប្រតិទិនបាន',
g_ab:'🏠 Airbnb',g_all:'ទាំងអស់',airbnb_tag:'Airbnb',booked_tag:'កក់ទុក',ab_hint:'ភ្ញៀវ Airbnb មិនទទួលវិក្កយបត្រជួលប្រចាំខែ ថ្លៃអគ្គិសនី/ទឹក ឬថ្លៃបង់ហួសកាលកំណត់ទេ — ប្រវត្តិនៅតែរក្សាទុកក្រោយចេញ'
},en:{
sub:'Airbnb and short-stay guests: calendar, bookings and income',manage:'Manage Airbnb Rooms',
k_rooms:'Active Airbnb Rooms',k_in:"Today's Arrivals",k_out:"Today's Departures",k_rev:"This Month's Revenue",k_rev_s:'booking value · received {v}',
cal:'Reservation Calendar',prev:'Previous month',next:'Next month',room:'Room',today:'Today',tomorrow:'Tomorrow',
lg_res:'Airbnb guest',lg_unk:'From Airbnb calendar, name/price missing',lg_blk:'Blocked on Airbnb',lg_lt:'Other tenant (monthly/daily)',lg_rsv:'Reservation',lg_free:'Available',lg_today:'Today',
cal_hint:'Tap a bar to view, edit or cancel · tap an empty day to start a booking · a new guest can arrive the day the last one leaves',
no_rooms:'No Airbnb rooms in this location yet.',no_rooms_a:'Use Manage Airbnb Rooms to choose rooms.',no_rooms_s:'Ask an administrator to choose the Airbnb rooms.',
add:'Add Airbnb Tenant',sel_room:'Select Room',choose:'— Choose a room —',guest:'Guest Name',total:'Total Rate ($)',total_hint:'Total price for the whole stay',cin:'Check-in Date',cout:'Check-out Date',add_btn:'Add Listing',
phone:'Phone',people:'Guests',note:'Note',fee:'Airbnb fee ($)',fee_hint:'What Airbnb deducts from the host (if known)',
nights:'nights',per_night:'per night',not_ab:'not an Airbnb room',
saving:'Saving…',saving_all:'Saving the booking to the system… please wait',
saved:'✓ Saved. {g} is in the calendar, in Tenants (marked Airbnb) and in the financial summary.',
fail:'Could not save because the connection failed. Your information is still in the form, so press the button again.',
fail_auth:'Your sign-in expired. Your information was kept: sign in again, then press the button again.',
fail_perm:'🔒 Not allowed: this is for administrators',fail_srv:'The server did not accept the save ({c}). Nothing was changed.',
restored:'We kept information you had not saved yet. It is back in the form.',
e_room:'Please choose a room.',e_guest:"Please type the guest's name.",e_total:'Please enter the total price.',e_fee:'The Airbnb fee must be less than the total.',e_dates:'Please choose check-in and check-out dates.',e_order:'Check-out must be after check-in.',e_long:'More than 366 nights: please check the dates.',
e_conf:'Room {r} is already booked ({g}, {d}). Pick other dates or another room.',e_lt:'Room {r} has a monthly tenant ({g}) on these dates.',e_rsv:'Room {r} has a reservation ({g}) from {d}.',
e_blk:'Room {r} is blocked on Airbnb ({d}).',e_ical:'Room {r} has a booking from the Airbnb calendar ({d}). Tap that bar to fill in the name and price.',
e_dup:'This booking already exists.',e_off:'Room {r} is not open for Airbnb or is closed.',e_dupical:'This Airbnb calendar booking was already entered.',
e_started:'The guest has already arrived, so it cannot be cancelled. Use 🚪 Check out instead.',
dup_guest:'{g} has stayed before. This stay is added to the same guest history.',
fin:'Financial Summary',all_loc:'All locations',all_rooms:'All Airbnb rooms',gross:'Gross Revenue (booking value)',net:'Net Payout',occ:'Occupancy Rate',adr:'Average Nightly Rate',
received:'Money actually received (in reports)',to_receive:'Still to receive',fees:'Airbnb fees',expenses:'Airbnb expenses (cleaning, laundry…)',profit:'Left after expenses',
rec_btn:'💵 Record payout, fee or expense',rep_note:'Airbnb income enters the financial reports once, from money actually received, so nothing is counted twice. Income is split by the month of each night (like the invoices).',
tasks:'Daily Tasks',t_arr:'Upcoming arrivals',t_dep:'Upcoming departures',t_clean:'Rooms requiring cleaning',t_pay:'Outstanding payments',t_flag:'Check (Airbnb calendar)',none:'Nothing here right now.',
arrives:'Arrives',leaves:'Leaves',left:'Left',due:'Still due',mark_clean:'✓ Cleaned',cleaned:'Marked as cleaned.',checkout:'🚪 Check out',
paid:'Received',unpaid:'Not received',partial:'Part received',after_in:'received after check-in',
st_booked:'Booked',st_active:'Staying',st_ended:'Checked out',st_cancelled:'Cancelled',st_unk:'Details missing',st_blk:'Blocked',
save:'Save',cancel_res:'Cancel reservation',close:'Close',record:'💵 Record payout',open_stay:'👁 Guest details (passport, FPCS…)',
cancel_q:"Cancel {g}'s stay in room {r} ({d})? The dates become free again. The stay stays in history as Cancelled.",
cancelled_ok:'Reservation cancelled.',updated_ok:'Saved. Calendar, Tenants and the summary are updated.',
unk_note:'This booking came from the Airbnb calendar link, which has no guest name or price. Type them here. Until then it is not counted as a tenant or as income.',
blk_note:'These dates are blocked on Airbnb (not a guest). If it is really a guest, type the name and price below.',
src_ical:'Imported from Airbnb calendar',src_manual:'Added by hand',dates_locked:'These dates come from the Airbnb calendar: change them on Airbnb',
flag_dates:'⚠ Airbnb moved the dates to {d}, but they could not be moved here automatically (another booking is in the way, or the guest has arrived). Please check.',flag_gone:'⚠ This booking is no longer in the Airbnb calendar (probably cancelled). Please check, and cancel it here if so.',
money:'Money for this stay',booking_val:'Booking value',payout:'Expected payout (after fee)',paid_amt:'Received',
discard_q:'You have unsaved changes. Close and lose them?',leave_q:'There is booking information you have not saved.',
r_title:'Record payout, fee or expense',r_type:'Type',r_payment:'💵 Payout received from Airbnb',r_fee:'🏷 Airbnb fee',r_expense:'🧹 Expense (cleaning, laundry, repair…)',r_res:'Reservation',r_amount:'Amount ($)',r_date:'Date',r_note:'Note',r_cat:'Expense type',r_room:'Room',
rec_ok:'Recorded.',e_amt:'Please enter an amount.',e_pick:'Please choose the reservation.',e_notyet:'The guest has not arrived yet: payouts can be recorded from the check-in day.',e_noroom:'Please choose a room.',
xc:['Cleaning','Laundry','Supplies','Repair','Other'],
m_title:'Manage Airbnb Rooms',m_intro:'Choose rooms for short stays and connect each one to its Airbnb listing. Bookings can be entered by hand even without links.',m_pick:'Add a room',m_add:'+ Add',
use_ab:'Use for Airbnb (open for bookings)',lname:'Listing name (optional)',listing:'Airbnb listing link',ical:'Airbnb calendar link (iCal)',
ical_help:'In Airbnb: Calendar → Availability → Connect calendars → Export calendar, then paste the link here. We never ask for your Airbnb password.',
last_sync:'Last successful sync',sync_ok:'✓ OK',sync_err:'⚠ Could not download the calendar',sync_no:'No calendar link yet',never:'Never',sync_now:'🔄 Sync now',syncing:'Syncing…',
export:'Link for Airbnb to import (Airbnb → Import calendar): shows the dates the room is taken by other guests, no names, no prices',copy:'Copy',copied:'Copied',
bad_ical:'This does not look like an Airbnb calendar link (it should start with https://www.airbnb.com/calendar/ical/).',bad_listing:'The listing link should start with https://www.airbnb.com/',m_saved:'Room {r} settings saved.',
sync_res:'Room {r}: new {n} · changed {c} · gone {g}{f}',sync_flags:' · to check {n}',sync_fail:'Room {r}: could not download the calendar',
g_ab:'🏠 Airbnb',g_all:'All',airbnb_tag:'Airbnb',booked_tag:'Booked',ab_hint:'Airbnb guests never get monthly rent invoices, electricity/water bills or late fees; their history stays after checkout'
}};
const at=(k,v)=>{let s=(ABT[abLang]||ABT.km)[k];if(s==null)s=ABT.km[k];if(s==null)s=k;if(v&&typeof s==='string')for(const x in v)s=s.split('{'+x+'}').join(v[x]);return s};
const ABM={en:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],enF:['January','February','March','April','May','June','July','August','September','October','November','December'],wkm:['អា','ច','អ','ព','ព្រ','សុ','ស'],wen:['Sun','Mon','Tue','Wed','Thu','Fri','Sat']};
const abMon=i=>abLang==='en'?ABM.en[i]:KMM[i];
const abMonF=i=>abLang==='en'?ABM.enF[i]:KMM[i];
const abD=s=>{const d=new Date(s+'T00:00:00');return d.getDate()+' '+abMon(d.getMonth())};
const abRange=(a,b)=>{if(!a)return '';if(!b||b>='9999')return abD(a)+' →';const A=new Date(a+'T00:00:00'),B=new Date(b+'T00:00:00');return A.getMonth()===B.getMonth()&&A.getFullYear()===B.getFullYear()?A.getDate()+'–'+B.getDate()+' '+abMon(A.getMonth()):A.getFullYear()===B.getFullYear()?abD(a)+' – '+abD(b):fdate(a)+' – '+fdate(b)};
const abRel=s=>s===today()?at('today'):s===addDays(today(),1)?at('tomorrow'):abD(s);
const isAB=s=>!!s&&s.src==='airbnb';
const abCfg=rid=>AB.rooms[rid]||{};
const abOn=rid=>!!abCfg(rid).on;
const abRooms=()=>rooms().filter(r=>abOn(r.id));
const abStays=()=>L('stays').filter(isAB);
const abLive=s=>s.status!=='cancelled';
const abN=s=>Math.max(1,diffDays(s.checkIn,s.checkOut||addDays(s.checkIn,1)));
/* the dates a stay holds the room (mirror of the server's ab_span) */
function abSpan(s){const st=s.status,a=s.checkIn;if(!a||st==='ended'||st==='cancelled')return null;const t=today();
 if(s.kind==='daily'){let b=s.checkOut;if(!b||b<=a)b='9999-12-31';if(st==='active'&&b<=t)b=addDays(t,1);return [a,b]}
 const pe=s.planEnd||'';return [a,pe&&pe>t?pe:'9999-12-31']}
const abLinked=uid=>uid?Object.values(S.stays).find(s=>s.icalUid===uid&&s.status!=='cancelled'):null;
const abEv=rid=>(abCfg(rid).ev||[]).filter(e=>!e.gone&&!abLinked(e.uid));
function abConflict(rid,a,b,ignore,ignUid){const r=S.rooms[rid]||{};if(r.blocked)return {type:'off'};
 for(const s of ix('stays','roomId').get(rid)||[]){if(s.id===ignore)continue;const sp=abSpan(s);if(sp&&a<sp[1]&&sp[0]<b)return {type:'stay',name:s.name,from:sp[0],to:sp[1],kind:s.kind}}
 const rv=r.resv;if(rv&&rv.name){const f=rv.from||today(),to=rv.to||'9999-12-31';if(a<to&&f<b)return {type:'resv',name:rv.name,from:f}}
 for(const e of abCfg(rid).ev||[]){if(e.gone||e.uid===ignUid||abLinked(e.uid))continue;if(a<e.to&&e.from<b)return {type:e.blk?'block':'ical',from:e.from,to:e.to}}
 return null}
function abConfMsg(c,rid){const r=roomNo(rid);if(!c)return '';if(c.type==='off')return at('e_off',{r});if(c.type==='resv')return at('e_rsv',{r,g:c.name,d:fdate(c.from)});if(c.type==='block')return at('e_blk',{r,d:abRange(c.from,c.to)});if(c.type==='ical')return at('e_ical',{r,d:abRange(c.from,c.to)});if(c.kind==='monthly')return at('e_lt',{r,g:c.name});return at('e_conf',{r,g:c.name,d:abRange(c.from,c.to)})}
/* money: booking value, fee, payout expected, received (payments on this stay's invoices), still due */
function abMoney(s){const bills=billsAll(s.id).filter(b=>!b.closed),got=r2(bills.reduce((a,b)=>a+payOf(b.id).reduce((x,p)=>x+(+p.amount||0),0),0)),exp=r2(Math.max(0,(+s.abTotal||0)-(+s.abFee||0)));
 const due=s.status==='booked'||s.status==='cancelled'?0:r2(Math.max(0,exp-got));return {total:+s.abTotal||0,fee:+s.abFee||0,exp,got,due,st:s.status==='booked'?'booked':got<=0.004&&exp>0?'unpaid':due<0.005?'paid':'partial'}}
/* validation shared by the add form and the edit dialog */
function abCheck(v,ignore,ignUid){if(!v.roomId)return at('e_room');if(String(v.name||'').trim().length<2)return at('e_guest');if(!(+v.total>0))return at('e_total');if(+v.fee<0||+v.fee>=+v.total)return at('e_fee');
 if(!v.checkIn||!v.checkOut)return at('e_dates');if(v.checkOut<=v.checkIn)return at('e_order');if(diffDays(v.checkIn,v.checkOut)>366)return at('e_long');
 if(!ignore&&(!abOn(v.roomId)||(S.rooms[v.roomId]||{}).blocked))return at('e_off',{r:roomNo(v.roomId)});
 const nm=String(v.name).trim().toLowerCase();if(Object.values(S.stays).some(s=>s.id!==ignore&&s.roomId===v.roomId&&abLive(s)&&s.checkIn===v.checkIn&&s.checkOut===v.checkOut&&String(s.name||'').toLowerCase()===nm))return at('e_dup');
 return abConfMsg(abConflict(v.roomId,v.checkIn,v.checkOut,ignore,ignUid),v.roomId)||null}
async function abPost(a,body){let r;try{r=await fetch(API+'?a='+a,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json','X-CSRF':CSRF},body:JSON.stringify(body)})}catch(e){const x=new Error('net');x.code='net';throw x}
 let j=null;try{j=await r.json()}catch(e){}
 if(r.status===401){ME=null;showLogin();const x=new Error('auth');x.code='auth';throw x}
 if(!r.ok||!j||j.error){const x=new Error(j&&j.error||('HTTP '+r.status));x.code=j&&j.error||(r.status>=500?'server_error':'net');x.j=j;throw x}return j}
function abErr(e,rid){const c=e&&e.code;if(c==='net')return at('fail');if(c==='auth')return at('fail_auth');if(c==='forbidden')return at('fail_perm');
 if(c==='ab_conflict')return abConfMsg(e.j&&e.j.with,rid)||at('e_conf',{r:roomNo(rid),g:'',d:''});if(c==='ab_dup_guest')return at('e_dup');if(c==='ab_dup_ical')return at('e_dupical');if(c==='ab_room_off'||c==='ab_room')return at('e_off',{r:roomNo(rid)});
 if(c==='ab_not_booked')return at('e_started');if(c==='ab_started')return at('dates_locked');if(c==='ab_dates')return at('e_order');if(c==='ab_total')return at('e_total');if(c==='ab_name')return at('e_guest');return at('fail_srv',{c:c||'?'})}
/* save one booking: server first (one transaction), then the screen */
async function abSave(v,id){
 if(mode!=='server'){const old=id?S.stays[id]:null,n=diffDays(v.checkIn,v.checkOut),sid=id||'ab'+uid();
  const st={fpcs:{ok:false,reg:'',exp:''},ppExp:'',entryDate:'',visaType:'',visaExp:'',visaNo:'',idType:'',gender:'',noId:true,idno:'',address:'',addr:{text:''},dob:'',nationality:'',deposit:0,depositDate:'',elecRate:0,elecStart:0,waterRate:0,waterStart:0,planEnd:'',created:today(),...(old||{}),
   id:sid,roomId:v.roomId,kind:'daily',src:'airbnb',name:String(v.name).trim().replace(/\s+/g,' '),phone:v.phone||'',people:+v.people||1,note:v.note||'',checkIn:v.checkIn,billStart:v.checkIn,checkOut:v.checkOut,abTotal:r2(+v.total),abFee:r2(+v.fee||0),abNights:n,rate:r2(+v.total)/n,
   status:old&&['active','ended'].includes(old.status)?old.status:v.checkIn<=today()?'active':'booked'};if(v.icalUid)st.icalUid=v.icalUid;delete st.abFlag;
  await put('stays',st);await abEnsure(st);return st}
 const j=await abPost('abbook',{...v,id:id||''});
 S.stays[j.stay.id]=j.stay;IXV.stays=(IXV.stays||0)+1;
 try{quiet=true;await abEnsure(j.stay)}finally{quiet=false}
 return j.stay}
/* once a guest has arrived: status active, daily invoices (existing syncDaily), Airbnb fee as a minus line on each invoice */
const ABFEE='ថ្លៃសេវា Airbnb';
function abNeeds(s){if(!isAB(s))return false;const t=today();if(s.status==='booked')return s.checkIn<=t;if(s.status!=='active'&&s.status!=='ended')return false;
 const n=abN(s);if(Math.abs((+s.rate||0)-(+s.abTotal||0)/n)>1e-6)return true;
 let m=(s.billStart||s.checkIn).slice(0,7),lastM=addDays(s.checkOut||addDays(t,1),-1).slice(0,7);if(lastM>curMonth())lastM=curMonth();if(lastM<m)lastM=m;
 while(m<=lastM){const b=S.bills[s.id+'_'+m];if(!b)return true;if(!b.closed&&!b.carriedTo&&(b.days!==daysFor(s,m)||b.rate!==+s.rate))return true;if(!b.closed&&abFeeWant(s,b)!==abFeeHas(b))return true;m=nextMonth(m)}
 return false}
const abFeeWant=(s,b)=>-r2((+s.abFee||0)*(+b.days||0)/abN(s));
const abFeeHas=b=>{const x=(b.items||[]).find(i=>i.ab);return x?+x.a:0};
const abStuck=new Set();
async function abEnsure(s){s=S.stays[s.id]||s;if(!isAB(s)||readOnly||abStuck.has(s.id)||!abNeeds(s))return;
 if(s.status==='booked'){s={...s,status:'active'};await put('stays',s)}
 /* the Airbnb total is what Airbnb pays: if the nights changed (early check-out, extension), the nightly rate follows the total */
 const n=abN(s);if(Math.abs((+s.rate||0)-(+s.abTotal||0)/n)>1e-6){s={...s,rate:(+s.abTotal||0)/n,abNights:n};await put('stays',s)}
 await syncDaily(s);
 for(const b0 of billsAll(s.id)){const b=S.bills[b0.id];if(!b||b.closed)continue;const w=abFeeWant(s,b);if(w===abFeeHas(b))continue;
  const items=(b.items||[]).filter(i=>!i.ab);if(w)items.push({n:ABFEE,a:w,ab:1});const nb=calc({...b,items});await put('bills',nb);if(nb.carriedTo)await recarry(s.id,nb.carriedTo)}
 if(abNeeds(S.stays[s.id]||s)){abStuck.add(s.id);console.warn('airbnb: could not settle',s.id)}}
let abBusy=false,abSyncAt=0;
/* after every data load: start the stays that have reached their check-in day, and fetch the Airbnb calendars when due */
async function abAfterLoad(){if(abBusy||mode!=='server'||readOnly)return;abBusy=true;
 try{const need=Object.values(S.stays).filter(abNeeds);if(need.length){quiet=true;try{for(const s of need)await abEnsure(s)}finally{quiet=false}render()}
  const due=Object.values(AB.rooms).some(r=>r.on&&r.hasIcal&&(!r.lastTry||Date.now()-Date.parse(r.lastTry)>30*60e3));
  if(due&&Date.now()-abSyncAt>10*60e3){abSyncAt=Date.now();try{const j=await abPost('absync',{});AB=j.ab||AB;const ch=Object.values(j.rooms||{}).some(x=>x&&(x.new||x.changed||x.gone||x.flags));if(ch)await srvLoad();else if(location.hash==='#airbnb')render()}catch(e){}}
 }catch(e){console.warn('airbnb',e)}finally{abBusy=false}}
/* ---------- page state ---------- */
var abDirty=false;let abCm=curMonth(),abFm=curMonth(),abFr='',abTask='',abSaving=false,abMsg=null;
const AB0={roomId:'',name:'',total:'',checkIn:'',checkOut:''};
let abForm=(()=>{try{const j=JSON.parse(localStorage.getItem('dneth-ab-draft')||'null');if(j&&typeof j==='object')return {...AB0,...j}}catch(e){}return {...AB0}})();
if(Object.values(abForm).some(v=>String(v).trim()))abMsg=['warn','restored'];
const abFormDirty=()=>Object.values(abForm).some(v=>String(v).trim());
const abDraft=()=>{try{abFormDirty()?localStorage.setItem('dneth-ab-draft',JSON.stringify(abForm)):localStorage.removeItem('dneth-ab-draft')}catch(e){}};
const abAdm=()=>!readOnly&&(mode!=='server'||(ME&&ME.role==='admin'));
/* ---------- page ---------- */
function abFinance(m,roomF){const ms=m+'-01',me=nextMonth(m)+'-01',days=dim(m);
 const rs=abRooms().filter(r=>!roomF||r.id===roomF),ids=new Set(rs.map(r=>r.id));
 let gross=0,fees=0,nights=0,occN=0;
 for(const s of abStays())if(abLive(s)&&ids.has(s.roomId)&&s.checkOut){const a=s.checkIn>ms?s.checkIn:ms,b=s.checkOut<me?s.checkOut:me,n=diffDays(a,b);if(n<=0)continue;const tn=abN(s);gross+=(+s.abTotal||0)*n/tn;fees+=(+s.abFee||0)*n/tn;nights+=n;occN+=n}
 for(const r of rs)for(const e of abEv(r.id))if(!e.blk){const a=e.from>ms?e.from:ms,b=e.to<me?e.to:me,n=diffDays(a,b);if(n>0)occN+=n}
 const P=L('payments').filter(p=>ids.has(p.roomId)&&isAB(S.stays[p.stayId])&&payM(p)===m&&!NONCASH.includes(p.method)),received=sum(P,p=>p.amount);
 const B=L('bills').filter(b=>ids.has(b.roomId)&&isAB(S.stays[b.stayId])&&b.month===m&&!b.carriedTo),toRecv=r2(B.reduce((a,b)=>a+Math.max(0,bal(b)),0));
 const X=L('expenses').filter(e=>/^Airbnb/.test(e.category||'')&&(e.date||'').slice(0,7)===m&&(!roomF||e.roomId===roomF)),expenses=sum(X,e=>e.amount);
 const cap=rs.filter(r=>!r.blocked).length*days;
 return {gross:r2(gross),fees:r2(fees),net:r2(gross-fees),occ:cap?occN/cap:0,adr:nights?gross/nights:0,received,toRecv,expenses,profit:r2(received-expenses)}}
function abKpis(){const t=today(),ss=abStays().filter(abLive),f=abFinance(curMonth(),''),ev=abRooms().flatMap(r=>abEv(r.id).filter(e=>!e.blk));
 return [[at('k_rooms'),abRooms().filter(r=>!r.blocked).length,''],[at('k_in'),ss.filter(s=>s.checkIn===t).length+ev.filter(e=>e.from===t).length,''],[at('k_out'),ss.filter(s=>s.checkOut===t&&s.status!=='booked').length+ev.filter(e=>e.to===t).length,''],[at('k_rev'),usd(f.gross),at('k_rev_s',{v:usd(f.received)})]]
  .map(([k,v,s])=>`<div class="kpi"><span>${esc(k)}</span><b>${esc(v)}</b>${s?`<small>${esc(s)}</small>`:''}</div>`).join('')}
function abCalHTML(){const rs=abRooms();if(!rs.length)return `<div class="abempty">${esc(at('no_rooms'))} ${esc(abAdm()?at('no_rooms_a'):at('no_rooms_s'))}</div>`;
 const first=abCm+'-01',md=dim(abCm),days=md+14,end=addDays(first,days),t=today();
 const cells=Array.from({length:days},(_,i)=>{const s=addDays(first,i),d=new Date(s+'T00:00:00'),dw=d.getDay();return {s,we:dw===0||dw===6,td:s===t,wd:i===md?abMon(d.getMonth()):(abLang==='en'?ABM.wen:ABM.wkm)[dw],n:d.getDate(),ms:i===md}});
 const cls=c=>'abcell'+(c.we?' we':'')+(c.td?' td':'')+(c.ms?' ms':'');
 const head=`<div class="abrow abhd"><div class="abroom">${esc(at('room'))}</div><div class="abtrack" style="height:50px">${cells.map(c=>`<div class="${cls(c)}"><span>${c.wd}</span><b>${c.n}</b></div>`).join('')}</div></div>`;
 const bar=(a,b,k,title,sub,attrs)=>{if(!(a<end&&first<b))return '';const cl=a<first,cr=b>end,x=cl?0:diffDays(first,a)+.5,x2=cr?days:Math.min(days,diffDays(first,b)+.5);
  return `<button type="button" class="abbar ${k}${cl?' cl':''}${cr?' cr':''}" style="left:calc(var(--cw)*${x} + 2px);width:calc(var(--cw)*${x2-x} - 4px)" ${attrs} title="${esc(title+' · '+sub)}"><span class="bl"><b>${esc(title)}</b><span>${esc(sub)}</span></span></button>`};
 const rows=rs.map(r=>{let bars='';
  for(const s of (ix('stays','roomId').get(r.id)||[])){if(!abLive(s))continue;
   if(isAB(s)){if(s.checkOut)bars+=bar(s.checkIn,s.checkOut,s.abFlag?'flag':'',s.name,abRange(s.checkIn,s.checkOut)+(s.status==='ended'?' ✓':''),`data-act="abRes" data-id="${s.id}"`)}
   else{const sp=abSpan(s);if(sp)bars+=bar(sp[0],sp[1],'lt',s.name,(s.kind==='monthly'?KIND.monthly:KIND.daily)+(sp[1]<'9999'?' → '+abD(sp[1]):''),`data-act="stay" data-id="${s.id}"`)}}
  for(const e of abEv(r.id))bars+=bar(e.from,e.to,e.blk?'blk':'unk',e.blk?at('st_blk'):'Airbnb · '+at('st_unk'),abRange(e.from,e.to),`data-act="abEv" data-id="${esc(r.id+'|'+e.uid)}"`);
  if(r.resv&&r.resv.name)bars+=bar(r.resv.from||t,r.resv.to||'9999-12-31','rsv',r.resv.name,at('lg_rsv'),'');
  const ac=abCfg(r.id);return `<div class="abrow"><div class="abroom"><b>${esc(r.no)}</b><small>${esc(ac.name||(curLoc==='all'?locName(r.locId):'')||(r.blocked?'⛔':''))}</small></div><div class="abtrack">${cells.map(c=>`<button type="button" class="${cls(c)}" data-act="abDay" data-id="${r.id}|${c.s}" aria-label="${esc(at('room')+' '+r.no+' '+fdate(c.s))}"></button>`).join('')}${bars}</div></div>`}).join('');
 return `<div class="abscroll" id="abscroll"><div class="abcal">${head}${rows}</div></div>`}
function abFormHTML(){const f=abForm,ro=readOnly;
 const opts=rooms().map(r=>{const ok=abOn(r.id)&&!r.blocked;return ok||f.roomId===r.id?`<option value="${r.id}"${f.roomId===r.id?' selected':''}${ok?'':' disabled'}>${esc(at('room'))} ${esc(r.no)}${curLoc==='all'?' · '+esc(locName(r.locId)):''}${abCfg(r.id).name?' · '+esc(abCfg(r.id).name):''}${ok?'':' ('+esc(at('not_ab'))+')'}</option>`:''}).join('');
 return `<form class="abf" id="abaddf" novalidate>
 <label>${esc(at('sel_room'))} <b class="red">*</b><select id="ab-room" name="roomId"${ro?' disabled':''}><option value="">${esc(at('choose'))}</option>${opts}</select></label>
 <label>${esc(at('guest'))} <b class="red">*</b><input id="ab-name" name="name" autocomplete="off" maxlength="120" value="${esc(f.name)}"${ro?' disabled':''}></label>
 <label>${esc(at('total'))} <b class="red">*</b><input id="ab-total" name="total" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(f.total)}" placeholder="${esc(at('total_hint'))}"${ro?' disabled':''}></label>
 <div class="grid2"><label>${esc(at('cin'))} <b class="red">*</b><input id="ab-in" name="checkIn" type="date" value="${esc(f.checkIn)}"${ro?' disabled':''}></label><label>${esc(at('cout'))} <b class="red">*</b><input id="ab-out" name="checkOut" type="date" value="${esc(f.checkOut)}"${f.checkIn?` min="${addDays(f.checkIn,1)}"`:''}${ro?' disabled':''}></label></div>
 <div class="calc" id="ab-nights">${abNightsHTML()}</div><div id="ab-msg" aria-live="polite">${abMsgHTML()}</div>
 ${ro?'':`<button class="btn p" id="ab-add" type="submit"${abSaving?' disabled':''}>${abSaving?`<span class="abspin"></span>${esc(at('saving'))}`:esc(at('add_btn'))}</button>`}</form>`}
function abNightsHTML(){const f=abForm,n=f.checkIn&&f.checkOut?diffDays(f.checkIn,f.checkOut):0;if(n<=0)return `<span class="mut">0 ${esc(at('nights'))}</span>`;const tot=+f.total;return `🌙 <b>${n}</b> ${esc(at('nights'))}${tot>0?` · ${usd(tot/n)} ${esc(at('per_night'))}`:''}`}
function abMsgHTML(){if(!abMsg)return '';const txt=abMsg[1]==='restored'?at('restored'):abMsg[1];return `<div class="abmsg ${abMsg[0]}" role="status">${esc(txt)}</div>`}
function abFinHTML(){const f=abFinance(abFm,abFr);
 return `<div class="abfigs">${[[at('gross'),usd(f.gross)],[at('net'),usd(f.net)],[at('occ'),Math.round(f.occ*100)+'%'],[at('adr'),usd(f.adr)]].map(([k,v])=>`<div class="abfig"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
 <div class="absub"><div><span>${esc(at('received'))}</span><b class="grn">${usd(f.received)}</b></div><div><span>${esc(at('to_receive'))}</span><b class="${f.toRecv>0.004?'red':''}">${usd(f.toRecv)}</b></div><div><span>${esc(at('fees'))}</span><b>${usd(f.fees)}</b></div><div><span>${esc(at('expenses'))}</span><b>${usd(f.expenses)}</b></div><div><span>${esc(at('profit'))}</span><b>${usd(f.profit)}</b></div></div>`}
function abFltHTML(){const ms=[];for(let i=-12;i<=3;i++){let m=curMonth();if(i<0)for(let k=0;k<-i;k++)m=prevMonth(m);else for(let k=0;k<i;k++)m=nextMonth(m);ms.push(m)}if(!ms.includes(abFm))ms.unshift(abFm);
 return `<div class="abflt"><select id="ab-fm" aria-label="${esc(at('r_date'))}">${ms.map(m=>opt(m,abMonF(+m.slice(5)-1)+' '+m.slice(0,4),m===abFm)).join('')}</select>
 <select id="ab-floc" aria-label="Location"${ME&&ME.loc?' disabled':''}>${ME&&ME.loc?opt(ME.loc,locName(ME.loc),true):opt('all',at('all_loc'),curLoc==='all')+locs().map(l=>opt(l.id,l.name,l.id===curLoc)).join('')}</select>
 <select id="ab-froom" aria-label="${esc(at('room'))}">${opt('',at('all_rooms'),!abFr)}${abRooms().map(r=>opt(r.id,at('room')+' '+r.no,abFr===r.id)).join('')}</select></div>`}
function abTaskData(){const t=today(),wk=addDays(t,7),ss=abStays().filter(abLive),ev=abRooms().flatMap(r=>abEv(r.id).filter(e=>!e.blk).map(e=>({e,r})));
 return {arr:[...ss.filter(s=>s.status==='booked'&&s.checkIn<=wk||s.checkIn===t).map(s=>({k:s.checkIn,s,sub:at('arrives')+' '+abRel(s.checkIn)+' · '+abRange(s.checkIn,s.checkOut)})),...ev.filter(x=>x.e.from>=t&&x.e.from<=wk).map(x=>({k:x.e.from,ev:x,sub:at('arrives')+' '+abRel(x.e.from)+' · '+at('st_unk')}))].sort((a,b)=>a.k<b.k?-1:1),
  dep:ss.filter(s=>s.status==='active'&&s.checkOut&&s.checkOut<=wk).sort((a,b)=>a.checkOut<b.checkOut?-1:1).map(s=>({s,sub:(s.checkOut<t?at('left')+' ':at('leaves')+' ')+abRel(s.checkOut),co:s.checkOut<=t})),
  clean:ss.filter(s=>(s.status==='ended'||s.status==='active'&&s.checkOut&&s.checkOut<=t)&&s.checkOut>=addDays(t,-7)&&!s.cleaned).map(s=>({s,sub:at('left')+' '+abRel(s.checkOut),clean:1})),
  pay:ss.filter(s=>s.status!=='booked'&&abMoney(s).due>0.004).sort((a,b)=>a.checkIn<b.checkIn?-1:1).map(s=>{const m=abMoney(s);return {s,sub:at('due')+' '+usd(m.due)+' · '+at(m.st)}}),
  flag:ss.filter(s=>s.abFlag).map(s=>({s,sub:s.abFlag==='gone'?at('st_cancelled')+' ?':at('flag_dates',{d:''}).slice(0,40)+'…'}))}}
function abTasksHTML(){const d=abTaskData(),K=[['arr','t_arr','🛬'],['dep','t_dep','🧳'],['clean','t_clean','🧹'],['pay','t_pay','💵']];if(d.flag.length)K.push(['flag','t_flag','⚠']);
 const item=x=>x.ev?`<div class="abli"><div class="who"><button type="button" class="ablink" data-act="abEv" data-id="${esc(x.ev.r.id+'|'+x.ev.e.uid)}"><span class="proom">${esc(x.ev.r.no)}</span>Airbnb · ${esc(at('st_unk'))}</button><small>${esc(x.sub)}</small></div></div>`
  :`<div class="abli"><div class="who"><button type="button" class="ablink" data-act="abRes" data-id="${x.s.id}"><span class="proom">${esc(roomNo(x.s.roomId))}</span>${esc(x.s.name)}</button><small>${esc(x.sub)}</small></div>${readOnly?'':x.clean?`<button type="button" class="btn s" data-act="abClean" data-id="${x.s.id}">${esc(at('mark_clean'))}</button>`:x.co?`<button type="button" class="btn s" data-act="checkout" data-id="${x.s.id}">${esc(at('checkout'))}</button>`:''}</div>`;
 return `<div class="abtasks">${K.map(([k,l,i])=>`<button type="button" class="abtask${abTask===k?' on':''}${(k==='pay'||k==='flag')&&d[k].length?' hot':''}" data-act="abTask" data-id="${k}" aria-expanded="${abTask===k}"><i>${i}</i><span>${esc(at(l))}</span><b>${d[k].length}</b></button>`).join('')}</div>${abTask&&d[abTask]?`<div class="abtl">${d[abTask].length?d[abTask].map(item).join(''):`<div class="abli"><small>${esc(at('none'))}</small></div>`}</div>`:''}`}
function vAirbnb(){setTimeout(abAfter,0);setTimeout(abAfterLoad,60);
 return `<div class="abw"><section class="exhero ghero"><div class="exh-l"><span class="exh-k">${esc(curLocName())}</span><h1>Airbnb</h1><span class="exh-s">${esc(at('sub'))}</span></div>
 <div class="exh-r abhead"><div class="ablang" role="group" aria-label="Language"><button type="button" data-act="abLang" data-id="km" class="${abLang==='km'?'on':''}">ខ្មែរ</button><button type="button" data-act="abLang" data-id="en" class="${abLang==='en'?'on':''}">EN</button></div>${abAdm()?`<button type="button" class="btn gout" data-act="abManage">⚙ ${esc(at('manage'))}</button>`:''}</div></section>
 <div class="kpis" id="abkpis">${abKpis()}</div>
 <section class="card"><div class="abch"><h2>📅 ${esc(at('cal'))}</h2><div class="abmnav"><button type="button" class="btn s" data-act="abCal" data-id="0">${esc(at('today'))}</button><button type="button" class="abicb" data-act="abCal" data-id="-1" aria-label="${esc(at('prev'))}">‹</button><b id="ab-clabel">${esc(abMonF(+abCm.slice(5)-1)+' '+abCm.slice(0,4))}</b><button type="button" class="abicb" data-act="abCal" data-id="1" aria-label="${esc(at('next'))}">›</button></div></div>
 <div id="abcal">${abCalHTML()}</div>
 <div class="legend" style="margin:10px 0 0"><span><i style="background:var(--abg)"></i>${esc(at('lg_res'))}</span><span><i style="background:repeating-linear-gradient(135deg,var(--abg) 0 4px,#0b3d20 4px 8px)"></i>${esc(at('lg_unk'))}</span><span><i style="background:#7d858e"></i>${esc(at('lg_blk'))}</span><span><i style="background:#3b6fd8"></i>${esc(at('lg_lt'))}</span><span><i style="background:#8b5cf6"></i>${esc(at('lg_rsv'))}</span><span><i style="background:var(--abfree);box-shadow:inset 0 0 0 1px var(--line)"></i>${esc(at('lg_free'))}</span><span><i style="background:#e8890c"></i>${esc(at('lg_today'))}</span></div>
 <p class="ehint">${esc(at('cal_hint'))}</p></section>
 <div class="abtwo"><section class="card" id="abaddp"><h2>➕ ${esc(at('add'))}</h2>${abFormHTML()}</section>
 <section class="card"><h2>💹 ${esc(at('fin'))}</h2>${abFltHTML()}<div id="abfin">${abFinHTML()}</div>${readOnly?'':`<button type="button" class="btn" data-act="abRecord" style="width:100%">${esc(at('rec_btn'))}</button>`}<p class="ehint">${esc(at('rep_note'))}</p></section></div>
 <section class="card"><h2>✅ ${esc(at('tasks'))}</h2><div id="abtasks">${abTasksHTML()}</div></section></div>`}
function abAfter(){const sc=$('#abscroll');if(sc&&abCm===curMonth()&&!sc.dataset.done){sc.dataset.done=1;const cw=parseFloat(getComputedStyle(sc).getPropertyValue('--cw'))||62;sc.scrollLeft=Math.max(0,(+today().slice(8)-(innerWidth<600?2:4))*cw)}}
function abDrawCal(){const c=$('#abcal');if(!c)return;c.innerHTML=abCalHTML();const l=$('#ab-clabel');if(l)l.textContent=abMonF(+abCm.slice(5)-1)+' '+abCm.slice(0,4);abAfter()}
ACT.abCal=d=>{abCm=d==='0'?curMonth():d==='1'?nextMonth(abCm):prevMonth(abCm);abDrawCal()};
ACT.abLang=l=>{abLang=l==='en'?'en':'km';try{localStorage.setItem('dneth-ab-lang',abLang)}catch(e){}render()};
ACT.abTask=k=>{abTask=abTask===k?'':k;const e=$('#abtasks');if(e)e.innerHTML=abTasksHTML()};
ACT.abDay=v=>{if(readOnly)return;const [rid,d]=String(v).split('|');abForm={...abForm,roomId:rid,checkIn:d,checkOut:abForm.checkOut&&abForm.checkOut>d?abForm.checkOut:addDays(d,1)};abMsg=null;abDraft();render();const p=$('#abaddp');if(p)p.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>{const n=$('#ab-name');if(n)n.focus({preventScroll:true})},350)};
ACT.abClean=async sid=>{const s=S.stays[sid];if(!s||readOnly)return;await put('stays',{...s,cleaned:today()});toast(at('cleaned'))};
document.addEventListener('input',e=>{const t=e.target;if(!t.closest||!t.closest('#abaddf'))return;const f=t.form;abForm={roomId:f.roomId.value,name:f.name.value,total:f.total.value,checkIn:f.checkIn.value,checkOut:f.checkOut.value};
 if(t.id==='ab-in'&&abForm.checkIn){f.checkOut.min=addDays(abForm.checkIn,1);if(!abForm.checkOut||abForm.checkOut<=abForm.checkIn){f.checkOut.value=addDays(abForm.checkIn,1);abForm.checkOut=f.checkOut.value}}
 abDraft();$('#ab-nights').innerHTML=abNightsHTML();
 const g=abForm.name.trim().toLowerCase(),ex=g.length>1&&Object.values(S.stays).find(s=>isAB(s)&&String(s.name||'').toLowerCase()===g);abMsg=ex?['info',at('dup_guest',{g:ex.name})]:null;$('#ab-msg').innerHTML=abMsgHTML()});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='ab-fm'){abFm=t.value;$('#abfin').innerHTML=abFinHTML()}else if(t.id==='ab-froom'){abFr=t.value;$('#abfin').innerHTML=abFinHTML()}else if(t.id==='ab-floc'){abFr='';setLoc(t.value)}else if(t.id==='ab-room'){abForm.roomId=t.value;abDraft()}});
document.addEventListener('submit',async e=>{if(e.target.id!=='abaddf')return;e.preventDefault();if(abSaving||readOnly)return;
 const v={...abForm,name:abForm.name.trim(),fee:0,reqId:abForm.reqId||(abForm.reqId=uid()+uid())};abDraft();
 const er=abCheck(v);if(er){abMsg=['err',er];$('#ab-msg').innerHTML=abMsgHTML();return}
 abSaving=true;const b=$('#ab-add');if(b){b.disabled=true;b.innerHTML=`<span class="abspin"></span>${esc(at('saving'))}`}abMsg=['info',at('saving_all')];$('#ab-msg').innerHTML=abMsgHTML();
 try{const st=await abSave(v);abForm={...AB0};abDraft();abCm=st.checkIn.slice(0,7);abMsg=['ok',at('saved',{g:st.name})];abSaving=false;render()}
 catch(x){abSaving=false;abMsg=['err',abErr(x,v.roomId)];if(x&&x.code!=='net'&&x.code!=='auth'&&x.code!=='server_error')delete abForm.reqId;abDraft();
  if(x&&x.code==='ab_conflict'&&mode==='server')srvLoad().catch(()=>{});const bb=$('#ab-add');if(bb){bb.disabled=false;bb.textContent=at('add_btn')}const m=$('#ab-msg');if(m)m.innerHTML=abMsgHTML();else render()}});
window.addEventListener('beforeunload',e=>{if(abSaving||(location.hash==='#airbnb'&&abFormDirty()&&!readOnly)||abDirty){abDraft();e.preventDefault();e.returnValue=at('leave_q')}});
/* ---------- dialogs ---------- */
const abMoneyHTML=s=>{const m=abMoney(s);return `<div class="card" style="margin:0"><h2>💵 ${esc(at('money'))}</h2><div class="absub" style="margin:0"><div><span>${esc(at('booking_val'))}</span><b>${usd(m.total)}</b></div><div><span>${esc(at('fees'))}</span><b>${m.fee?'−'+usd(m.fee):usd(0)}</b></div><div><span>${esc(at('payout'))}</span><b>${usd(m.exp)}</b></div><div><span>${esc(at('paid_amt'))}</span><b class="grn">${usd(m.got)}</b></div><div><span>${esc(at('due'))}</span><b class="${m.due>0.004?'red':''}">${s.status==='booked'?esc(at('after_in')):usd(m.due)}</b></div></div></div>`};
const abFields=(v,o={})=>`<label>${esc(at('sel_room'))}<select name="roomId"${o.lockRoom?' disabled':''}>${rooms().filter(r=>abOn(r.id)||r.id===v.roomId).map(r=>opt(r.id,at('room')+' '+r.no+(curLoc==='all'?' · '+locName(r.locId):''),r.id===v.roomId)).join('')}</select></label>
 <label>${esc(at('guest'))} <b class="red">*</b><input name="name" value="${esc(v.name||'')}" maxlength="120" autocomplete="off"></label>
 <div class="grid2"><label>${esc(at('total'))} <b class="red">*</b><input name="total" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(v.total??'')}"></label><label>${esc(at('fee'))}<input name="fee" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(v.fee||'')}" placeholder="${esc(at('fee_hint'))}"></label></div>
 <div class="grid2"><label>${esc(at('cin'))} <b class="red">*</b><input name="checkIn" type="date" value="${esc(v.checkIn||'')}"${o.lockDates||o.lockIn?' readonly':''}></label><label>${esc(at('cout'))} <b class="red">*</b><input name="checkOut" type="date" value="${esc(v.checkOut||'')}"${o.lockDates?' readonly':''}></label></div>
 ${o.lockDates?`<small class="mut">🔒 ${esc(at('dates_locked'))}</small>`:''}
 <div class="grid2"><label>${esc(at('phone'))}<input name="phone" type="tel" value="${esc(v.phone||'')}"></label><label>${esc(at('people'))}<input name="people" type="number" min="1" step="1" inputmode="numeric" value="${esc(v.people||1)}"></label></div>
 <label>${esc(at('note'))}<input name="note" value="${esc(v.note||'')}" maxlength="500"></label>
 <p class="calc" id="ab-dn"></p><div id="ab-em" aria-live="polite"></div>`;
const abDlgIn=(f)=>{abDirty=true;const n=f.checkIn.value&&f.checkOut.value?diffDays(f.checkIn.value,f.checkOut.value):0,tot=+f.total.value||0,fee=+f.fee.value||0;const e=$('#ab-dn');if(e)e.innerHTML=n>0?`🌙 <b>${n}</b> ${esc(at('nights'))}${tot>0?` · ${usd(tot/n)} ${esc(at('per_night'))} · ${esc(at('payout'))} <b>${usd(tot-fee)}</b>`:''}`:`<span class="mut">0 ${esc(at('nights'))}</span>`};
const abEm=(c,m)=>{const e=$('#ab-em');if(e){e.innerHTML=`<div class="abmsg ${c}">${esc(m)}</div>`;e.scrollIntoView({block:'nearest'})}};
const abFv=(f,base)=>({roomId:f.roomId.value,name:f.name.value.trim(),total:f.total.value,fee:f.fee.value||0,checkIn:f.checkIn.value,checkOut:f.checkOut.value,phone:f.phone.value.trim(),people:f.people.value,note:f.note.value.trim(),...(base||{})});
async function abDlgSave(f,id,extra,okMsg){const v=abFv(f,extra),cur=id?S.stays[id]:null,er=abCheck(v,id,v.icalUid||(cur&&cur.icalUid)||'');if(er){abEm('err',er);return false}
 const b=M.querySelector('button[type=submit]');if(b)b.innerHTML=`<span class="abspin"></span>${esc(at('saving'))}`;
 try{const st=await abSave(v,id);abDirty=false;render();toast(okMsg||at('updated_ok'));return st}catch(x){if(b)b.textContent=at('save');abEm('err',abErr(x,v.roomId));if(x&&x.code==='ab_conflict'&&mode==='server')srvLoad().catch(()=>{});return false}}
ACT.abRes=sid=>{const s=S.stays[sid];if(!s)return;const st=s.status,lock=!!s.icalUid,ro=readOnly||st==='cancelled';
 const flag=s.abFlag?`<div class="abmsg warn">${esc(s.abFlag==='gone'?at('flag_gone'):at('flag_dates',{d:abRange(...s.abFlag.split('|').slice(1))}))}</div>`:'';
 const chips=`<div class="row" style="gap:6px;flex-wrap:wrap"><span class="gk ab">🏠 ${esc(at('airbnb_tag'))}</span><span class="chip ${st==='active'?'ok':st==='booked'?'mon':'car'}">${esc(at('st_'+st))}</span><span class="chip car">${esc(lock?at('src_ical'):at('src_manual'))}</span><span class="chip car">${esc(locName(locOf(s.roomId)))}</span></div>`;
 const left=ro?'':`${st==='booked'?`<button type="button" class="btn x" data-act="abCancel" data-id="${sid}">${esc(at('cancel_res'))}</button>`:''}${st!=='booked'?`<button type="button" class="btn" data-act="abPay" data-id="${sid}">${esc(at('record'))}</button>`:''}<button type="button" class="btn" data-act="abStay" data-id="${sid}">${esc(at('open_stay'))}</button>`;
 open(esc(s.name)+' · '+esc(at('room'))+' '+esc(roomNo(s.roomId)),`${chips}${flag}${abFields({roomId:s.roomId,name:s.name,total:s.abTotal,fee:s.abFee,checkIn:s.checkIn,checkOut:s.checkOut,phone:s.phone,people:s.people,note:s.note},{lockDates:lock||st==='ended',lockIn:st==='active',lockRoom:st!=='booked'})}${abMoneyHTML(s)}`,{wide:1,left,submit:at('save'),
  onIn:(f,t)=>{if(t)abDlgIn(f);else{abDlgIn(f);abDirty=false;if(ro)f.querySelectorAll('input,select').forEach(i=>i.disabled=true)}},
  onSub:ro?null:async(fd,f)=>{const r=await abDlgSave(f,sid,{},at('updated_ok'));return r?undefined:false}})};
ACT.abStay=sid=>{abDirty=false;close();ACT.stay(sid)};
ACT.abPay=sid=>{abDirty=false;close();ACT.pay(sid)};
ACT.abCancel=sid=>{const s=S.stays[sid];if(!s)return;abDirty=false;
 confirmBox(esc(at('cancel_q',{g:s.name,r:roomNo(s.roomId),d:abRange(s.checkIn,s.checkOut)})),async()=>{
  if(mode!=='server'){await put('stays',{...s,status:'cancelled',cancelled:today()});toast(at('cancelled_ok'));return}
  try{const j=await abPost('abcancel',{id:sid});S.stays[sid]=j.stay;IXV.stays=(IXV.stays||0)+1;render();toast(at('cancelled_ok'))}catch(x){toast(abErr(x,s.roomId))}},at('cancel_res'))};
ACT.abEv=v=>{const i=String(v).indexOf('|'),rid=v.slice(0,i),uid0=v.slice(i+1),e=(abCfg(rid).ev||[]).find(x=>x.uid===uid0);if(!e)return;const L0=abLinked(e.uid);if(L0)return ACT.abRes(L0.id);
 open('Airbnb · '+esc(at('room'))+' '+esc(roomNo(rid))+' · '+esc(abRange(e.from,e.to)),`<div class="abmsg ${e.blk?'info':'warn'}">${esc(e.blk?at('blk_note'):at('unk_note'))}</div>${readOnly?'':abFields({roomId:rid,checkIn:e.from,checkOut:e.to},{lockDates:true,lockRoom:true})}`,{wide:1,submit:at('save'),
  onIn:(f,t)=>{if(!readOnly)abDlgIn(f);if(!t)abDirty=false},
  onSub:readOnly?null:async(fd,f)=>{const r=await abDlgSave(f,'',{roomId:rid,checkIn:e.from,checkOut:e.to,icalUid:e.uid,reqId:'ev'+uid()},at('saved',{g:f.name.value.trim()}));return r?undefined:false}})};
ACT.abRecord=sid=>{if(readOnly)return;const ss=abStays().filter(s=>s.status==='active'||s.status==='ended').sort((a,b)=>b.checkIn.localeCompare(a.checkIn)),bk=abStays().filter(s=>s.status==='booked'||s.status==='active'||s.status==='ended').sort((a,b)=>b.checkIn.localeCompare(a.checkIn));
 const so=(list,sel)=>opt('','— '+at('r_res')+' —',!sel)+list.map(s=>opt(s.id,roomNo(s.roomId)+' · '+s.name+' · '+abRange(s.checkIn,s.checkOut)+(s.status==='booked'?'':' · '+at('due')+' '+usd(abMoney(s).due)),s.id===sel)).join('');
 open(esc(at('r_title')),`<label>${esc(at('r_type'))}<select name="type"><option value="pay">${esc(at('r_payment'))}</option><option value="fee">${esc(at('r_fee'))}</option><option value="exp">${esc(at('r_expense'))}</option></select></label>
 <label data-w="pay fee">${esc(at('r_res'))}<select name="sid"></select></label>
 <div class="grid2" data-w="exp"><label>${esc(at('r_room'))}<select name="rid">${opt('','—',true)}${abRooms().map(r=>opt(r.id,at('room')+' '+r.no+(curLoc==='all'?' · '+locName(r.locId):''))).join('')}</select></label><label>${esc(at('r_cat'))}<select name="cat">${at('xc').map((c,i)=>opt(ABT.km.xc[i],c)).join('')}</select></label></div>
 <div class="grid2"><label>${esc(at('r_amount'))} <b class="red">*</b><input name="amount" type="number" inputmode="decimal" min="0" step="0.01"></label><label data-w="pay exp">${esc(at('r_date'))}<input name="date" type="date" value="${today()}"></label></div>
 <label data-w="pay exp">${esc(at('r_note'))}<input name="note" maxlength="200"></label><div id="ab-em" aria-live="polite"></div>`,{submit:at('save'),
  onIn:(f,t)=>{const ty=f.type.value;if(!t||t.name==='type'){f.sid.innerHTML=so(ty==='fee'?bk:ss,sid||'');f.querySelectorAll('[data-w]').forEach(x=>x.hidden=!x.dataset.w.split(' ').includes(ty))}
   if(t&&(t.name==='sid'||t.name==='type')&&f.sid.value){const s=S.stays[f.sid.value];if(s){if(ty==='pay')f.amount.value=abMoney(s).due||'';if(ty==='fee')f.amount.value=s.abFee||''}}if(t)abDirty=true;else abDirty=false},
  onSub:async(fd,f)=>{const ty=fd.type,a=r2(+fd.amount);const em=m=>{abEm('err',m);return false};
   if(ty==='exp'){if(!(a>0))return em(at('e_amt'));const rid=fd.rid||'';const lid=rid?locOf(rid):(curLoc==='all'?'':curLoc);
    await put('expenses',{id:uid(),date:fd.date||today(),category:'Airbnb — '+(fd.cat||'ផ្សេងៗ'),amount:a,cur:'USD',khr:null,fxRate:null,method:methods()[0]||'សាច់ប្រាក់',note:fd.note||'',locId:lid,roomId:rid,acct:'',inv:'',period:'',docs:[]});abDirty=false;toast(at('rec_ok'));return}
   const s=S.stays[fd.sid];if(!s)return em(at('e_pick'));
   if(ty==='fee'){if(!(a>=0)||fd.amount==='')return em(at('e_amt'));if(a>=+s.abTotal)return em(at('e_fee'));const r=await abDlgSave({roomId:{value:s.roomId},name:{value:s.name},total:{value:s.abTotal},fee:{value:a},checkIn:{value:s.checkIn},checkOut:{value:s.checkOut},phone:{value:s.phone||''},people:{value:s.people||1},note:{value:s.note||''}},s.id,{},at('rec_ok'));return r?undefined:false}
   if(!(a>0))return em(at('e_amt'));if(s.status==='booked')return em(at('e_notyet'));
   quiet=true;try{await abEnsure(s);await payOldest(s.id,a,fd.date||today(),'Airbnb',fd.note||'Airbnb payout')}finally{quiet=false}abDirty=false;render();toast(at('rec_ok')+' '+usd(a))}})};
ACT.abManage=()=>{if(!abAdm())return toast(at('fail_perm'));
 const exp=tok=>tok?location.origin+location.pathname.replace(/[^/]*$/,'')+'api.php?a=abical&k='+tok:'';
 const row=r=>{const c=abCfg(r.id),ok=c.lastSync&&!c.syncErr;return `<div class="abmr${c.on?' on':''}" data-rid="${r.id}"><div class="abrowt"><span class="proom">${esc(r.no)}</span><small class="mut">${esc(locName(r.locId))}${r.blocked?' · ⛔':''}</small><span class="gap"></span><label class="chk" style="min-height:36px"><input type="checkbox" name="on_${r.id}"${c.on?' checked':''}>${esc(at('use_ab'))}</label></div>
  <div class="grid2"><label>${esc(at('lname'))}<input name="name_${r.id}" value="${esc(c.name||'')}" maxlength="120"></label><label>${esc(at('listing'))}<input name="listing_${r.id}" type="url" inputmode="url" value="${esc(c.listing||'')}" placeholder="https://www.airbnb.com/rooms/…"></label></div>
  <label>${esc(at('ical'))}<input name="ical_${r.id}" type="url" inputmode="url" value="${esc(c.ical||'')}" placeholder="https://www.airbnb.com/calendar/ical/….ics?s=…"></label>
  <div class="absync"><span>${esc(c.ical?(c.syncErr?at('sync_err'):ok?at('sync_ok'):at('never')):at('sync_no'))}</span><span>· ${esc(at('last_sync'))}: <b>${c.lastSync?fdate(c.lastSync.slice(0,10))+' '+c.lastSync.slice(11,16):esc(at('never'))}</b></span>${c.ical?`<button type="button" class="btn s" data-act="abSyncNow" data-id="${r.id}">${esc(at('sync_now'))}</button>`:''}<button type="button" class="btn s p" data-act="abRoomSave" data-id="${r.id}">${esc(at('save'))}</button></div>
  ${c.token?`<label>${esc(at('export'))}<div class="abcopy"><input readonly value="${esc(exp(c.token))}" aria-label="${esc(at('export'))}"><button type="button" class="btn s" data-act="abCopy" data-id="${esc(exp(c.token))}">${esc(at('copy'))}</button></div></label>`:''}</div>`};
 const list=rooms().filter(r=>AB.rooms[r.id]),rest=rooms().filter(r=>!AB.rooms[r.id]);
 open(esc(at('m_title')),`<p class="mut" style="margin:0">${esc(at('m_intro'))}</p><p class="mut" style="margin:0;font-size:13px">🔐 ${esc(at('ical_help'))}</p>
 <div id="abmrs">${list.map(row).join('')}</div>
 <div class="abrowt"><label style="flex:1">${esc(at('m_pick'))}<select id="abmpick">${opt('','—',true)}${rest.map(r=>opt(r.id,at('room')+' '+r.no+(curLoc==='all'?' · '+locName(r.locId):'')+(activeStayOf(r.id)&&activeStayOf(r.id).kind==='monthly'?' · '+KIND.monthly:''))).join('')}</select></label><button type="button" class="btn" data-act="abMAdd" style="align-self:flex-end">${esc(at('m_add'))}</button></div><div id="ab-em" aria-live="polite"></div>`,{wide:1,foot:`<span class="gap"></span><button type="button" class="btn" data-close>${esc(at('close'))}</button>`,
  onIn:(f,t)=>{if(t&&t.id!=='abmpick')abDirty=true}});
 ACT.abMAdd=()=>{const p=$('#abmpick');if(!p||!p.value)return;const r=S.rooms[p.value];$('#abmrs').insertAdjacentHTML('beforeend',row(r));p.querySelector(`option[value="${p.value}"]`).remove();p.value='';const cb=M.querySelector(`[name="on_${r.id}"]`);if(cb){cb.checked=true;cb.focus()}abDirty=true};
 ACT.abRoomSave=async rid=>{const f=$('#mf'),g=n=>f.querySelector(`[name="${n}_${rid}"]`),ical=g('ical').value.trim(),listing=g('listing').value.trim();
  if(ical&&!/^https:\/\/([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}\/calendar\/ical\/\d+\.ics(\?[\w=&%.-]*)?$/i.test(ical))return abEm('err',at('bad_ical'));
  if(listing&&!/^https:\/\/([a-z0-9-]+\.)*airbnb\.[a-z.]{2,12}\//i.test(listing))return abEm('err',at('bad_listing'));
  const body={roomId:rid,on:g('on').checked,name:g('name').value.trim(),listing,ical};
  try{if(mode==='server'){const j=await abPost('abroom',body);AB.rooms[rid]=j.room}else{AB.rooms[rid]={...abCfg(rid),...body,token:abCfg(rid).token||[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('')};try{localStorage.setItem('dneth-ab-local',JSON.stringify(AB))}catch(e){}}
   abDirty=false;toast(at('m_saved',{r:roomNo(rid)}));const el=M.querySelector(`.abmr[data-rid="${rid}"]`);if(el)el.outerHTML=row(S.rooms[rid]);if(location.hash==='#airbnb')render()}
  catch(x){abEm('err',x.code==='ab_ical_url'?at('bad_ical'):x.code==='ab_listing_url'?at('bad_listing'):abErr(x,rid))}};
 ACT.abSyncNow=async rid=>{const b=M.querySelector(`[data-act="abSyncNow"][data-id="${rid}"]`);if(b){b.disabled=true;b.textContent=at('syncing')}
  try{const j=await abPost('absync',{roomId:rid});AB=j.ab||AB;const x=(j.rooms||{})[rid]||{};abEm(x.ok?'ok':'err',x.ok?at('sync_res',{r:roomNo(rid),n:x.new||0,c:x.changed||0,g:x.gone||0,f:x.flags?at('sync_flags',{n:x.flags}):''}):at('sync_fail',{r:roomNo(rid)}));const el=M.querySelector(`.abmr[data-rid="${rid}"]`);if(el)el.outerHTML=row(S.rooms[rid]);if(x.ok&&(x.new||x.changed||x.gone||x.flags))srvLoad().catch(()=>{})}
  catch(x){abEm('err',abErr(x,rid));if(b){b.disabled=false;b.textContent=at('sync_now')}}};
};
ACT.abCopy=async v=>{try{await navigator.clipboard.writeText(v);toast(at('copied'))}catch(e){const i=M.querySelector('.abcopy input');if(i){i.select();try{document.execCommand('copy');toast(at('copied'))}catch(_){}}}};
/* close a dialog: ask first when it holds unsaved Airbnb changes */
function closeAsk(){if(abDirty&&!M.hidden&&!confirm(at('discard_q')))return;abDirty=false;close()}
