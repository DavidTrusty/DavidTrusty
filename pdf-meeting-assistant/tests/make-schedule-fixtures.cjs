// TEST-ONLY: builds SYNTHETIC Khmer meeting documents for the v2.0 schedule tests (tests/fixtures/schedule/).
// The layouts imitate the kinds of letters the user receives (label-table invitation, letter-style invitation
// with reference and reply-by note, workshop invitation, programme, postponement, cancellation), but every
// institution, name, number and date is INVENTED. No real document is stored in this repository.
// Also writes expected.json: the correct answer for each document (used by the mock and by tests/schedule-eval.mjs).
//   node tests/make-schedule-fixtures.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, 'fixtures', 'schedule');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const f = (n) => 'file://' + path.join(__dirname, '..', 'public', 'assets', 'fonts', n);
const css = `@font-face{font-family:K;src:url(${f('noto-sans-khmer-khmer-400-normal.woff2')})}@font-face{font-family:K;font-weight:700;src:url(${f('noto-sans-khmer-khmer-700-normal.woff2')})}
@font-face{font-family:K;src:url(${f('noto-sans-khmer-latin-400-normal.woff2')});unicode-range:U+0000-00FF}@font-face{font-family:K;font-weight:700;src:url(${f('noto-sans-khmer-latin-700-normal.woff2')});unicode-range:U+0000-00FF}
body{font-family:K,sans-serif;font-size:14.5px;line-height:1.85;margin:48px 60px;color:#111;background:#fff}
.c{text-align:center}.h{font-weight:700;font-size:16px}.r{text-align:right}.b{font-weight:700}.hand{color:#2340b8;font-style:italic}
.blue{color:#1d3c9e}.sm{font-size:12.5px}.ft{font-size:11px;color:#555;text-align:center;margin-top:30px}
table.kv{border-collapse:collapse;width:100%}table.kv td{padding:2px 6px;vertical-align:top}table.kv td:first-child{font-weight:700;white-space:nowrap;width:34%}table.kv td:nth-child(2){width:14px}
table.g{border-collapse:collapse;width:100%}table.g td,table.g th{border:1px solid #333;padding:5px 7px;text-align:left;vertical-align:top}
.stamp{display:inline-block;border:3px solid #c22;color:#c22;border-radius:50%;width:110px;height:110px;text-align:center;line-height:110px;font-weight:700;transform:rotate(-12deg);opacity:.7}`;
const page = (body) => `<!doctype html><html lang="km"><head><meta charset="utf-8"><style>${css}</style></head><body>${body}<p class="ft">ឯកសារសាកល្បងសម្រាប់តេស្តកម្មវិធី — មិនមែនជាឯកសារផ្លូវការ (SYNTHETIC TEST DOCUMENT)</p></body></html>`;
const crest = '<p class="c h blue">ព្រះរាជាណាចក្រកម្ពុជា<br>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>';
const office = (no, lunar, issue) => `<p class="b blue">ទីស្តីការសាកល្បង<br>គណៈកម្មការសាកល្បងកែទម្រង់<br>អគ្គលេខាធិការដ្ឋាន</p>
<p class="blue">លេខ ៖ <span class="hand">${no}</span> អ.ស.ក. &nbsp;&nbsp; ${lunar}<br><span style="margin-left:40%">រាជធានីភ្នំពេញ ថ្ងៃទី <span class="hand">${issue[0]}</span> ខែ <span class="hand">${issue[1]}</span> ឆ្នាំ២០២៦</span></p>`;
const recipients = `<p class="c b">សូមគោរពជូន</p><p>- ឯកឧត្តមប្រធានគណៈកម្មការជំនាញសាកល្បង<br>- ឯកឧត្តម លោកជំទាវ សមាជិក សមាជិកា នៃគណៈកម្មការជំនាញសាកល្បង<br>- លោក លោកស្រី ក្រុមជំនួយការ នៃគណៈកម្មការជំនាញសាកល្បង</p>`;
const sign = `<p class="r b">រដ្ឋលេខាធិការទីស្តីការសាកល្បង<br>អគ្គលេខាធិការ</p><p class="r"><span class="stamp">ត្រា</span></p><p class="r b">សាកល្បង ចន្ទតារា</p>`;

const docs = {
  // A — label-table invitation (afternoon time written in 24-hour form with "រសៀល")
  'invite-table': page(`${crest}<p class="b">ក្រសួងសាកល្បងអធិការកិច្ច<br>ខុទ្ទកាល័យរដ្ឋមន្ត្រី</p>
<p class="c h">លិខិតអញ្ជើញ</p>
<table class="kv">
<tr><td>សូមគោរពអញ្ជើញ</td><td>៖</td><td><b>ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ</b></td></tr>
<tr><td>ដើម្បីចូលរួម</td><td>៖</td><td>ដើម្បីពិនិត្យ និងពិភាក្សាលើការរៀបចំសេចក្តីព្រាងឯកសារទស្សនាទាននៃច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ។</td></tr>
<tr><td>ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់</td><td>៖</td><td><b>ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច</b></td></tr>
<tr><td>កាលបរិច្ឆេទ</td><td>៖</td><td>ថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:៣០នាទីរសៀល។</td></tr>
<tr><td>ទីកន្លែង</td><td>៖</td><td>បន្ទប់ប្រជុំអគារB ជាន់ទី២ នៃទីស្តីការក្រសួងសាកល្បងអធិការកិច្ច។</td></tr>
<tr><td>សម្លៀកបំពាក់</td><td>៖</td><td>បុរស ៖ អាវធំ អត់ក្រវ៉ាត់ក។<br>ស្ត្រី ៖ សមរម្យ។</td></tr></table>
<p class="r">ថ្ងៃ<span class="hand">សុក្រ ៣រោច</span> ខែ<span class="hand">កត្តិក</span> ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០<br>រាជធានីភ្នំពេញ ថ្ងៃទី <span class="hand">២៧</span> ខែ <span class="hand">វិច្ឆិកា</span> ឆ្នាំ២០២៦<br><b>រដ្ឋលេខាធិការ និងជានាយកខុទ្ទកាល័យ</b></p>`),
  // B — letter-style invitation: reference with another date, reply-by date and contact in "បញ្ជាក់"
  'invite-letter': page(`${crest}${office('៣៣៦/២៦', 'ថ្ងៃ<span class="hand">ចន្ទ ៦រោច</span> ខែ<span class="hand">កត្តិក</span> ឆ្នាំមមី អដ្ឋស័ក ព.ស. ២៥៧០', ['៣០', 'វិច្ឆិកា'])}${recipients}
<p><b>កម្មវត្ថុ ៖</b> សូមអញ្ជើញចូលរួមកិច្ចប្រជុំរបស់គណៈកម្មការជំនាញសាកល្បង ដើម្បីពិនិត្យ និងពិភាក្សាលើការរៀបចំសេចក្តីព្រាងអនុក្រឹត្យស្តីពីការរៀបចំឯកសាររដ្ឋបាល។</p>
<p><b>យោង ៖</b> សេចក្តីសម្រេចលេខ ២៤ សសក ចុះថ្ងៃទី២១ ខែកក្កដា ឆ្នាំ២០២៦ ស្តីពីការបង្កើតគណៈកម្មការជំនាញសាកល្បង។</p>
<p style="text-indent:40px">សេចក្តីដូចមានចែងក្នុងកម្មវត្ថុ និងយោងខាងលើ ខ្ញុំសូមអញ្ជើញ <b>ឯកឧត្តម លោកជំទាវ លោក លោកស្រី</b> ចូលរួមកិច្ចប្រជុំខាងលើ ដែលនឹងប្រព្រឹត្តទៅនៅ<b>ថ្ងៃសុក្រ ទី១៨ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០នាទីព្រឹក</b> នៅ<b>ទីស្តីការសាកល្បង (អគារមិត្តភាព សាល D ជាន់ទី៣)</b>។</p>
<p style="text-indent:40px">សេចក្តីដូចបានជម្រាបជូនខាងលើ សូម ឯកឧត្តម លោកជំទាវ លោក លោកស្រី មេត្តាចូលរួមកិច្ចប្រជុំខាងលើកុំបីអាក់ខានឡើយ។</p>${sign}
<p class="sm"><b>បញ្ជាក់ ៖</b><br>-សូមមេត្តាផ្តល់ព័ត៌មានអំពីការចូលរួម ត្រឹមថ្ងៃទី១៥ ខែធ្នូ ឆ្នាំ២០២៦<br>-លោកស្រី សាកល្បង ទំនាក់ទំនង &nbsp; ០១២ ៣៤៥ ៦៧៨</p>`),
  // C — workshop invitation: quoted title, reference letter dated earlier, chair, reply-by date
  'workshop-letter': page(`${crest}${office('១០៨/២៦', 'ថ្ងៃ<span class="hand">ពុធ ២រោច</span> ខែ<span class="hand">អស្សុជ</span> ឆ្នាំមមី អដ្ឋស័ក ព.ស. ២៥៧០', ['២៨', 'តុលា'])}<p class="c b">សូមជម្រាបជូន</p><p>- ឯកឧត្តមប្រធានគណៈកម្មការជំនាញសាកល្បង<br>- លោក លោកស្រី ក្រុមជំនួយការ នៃគណៈកម្មការជំនាញសាកល្បង</p>
<p><b>កម្មវត្ថុ ៖</b> សូមអញ្ជើញចូលរួមសិក្ខាសាលាស្តីពី "គោលការណ៍ណែនាំស្តីពីការវាយតម្លៃផលប៉ះពាល់នៃឯកសារសាកល្បង"។</p>
<p><b>យោង ៖</b> លិខិតអញ្ជើញលេខ ០៧៩/២៦ ចុះថ្ងៃទី១៩ ខែតុលា ឆ្នាំ២០២៦ របស់អគ្គលេខាធិការដ្ឋានក្រុមប្រឹក្សាសាកល្បង។</p>
<p style="text-indent:40px">ក្នុងន័យនេះ ខ្ញុំសូមអញ្ជើញ ឯកឧត្តម លោកជំទាវ លោក លោកស្រី ចូលរួមសិក្ខាសាលាខាងលើ ដែលនឹងប្រព្រឹត្តទៅនៅ<b>ថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០នាទីព្រឹក</b> នៅទីស្តីការសាកល្បង (អគារមិត្តភាព សាល C ជាន់ទី១) ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់របស់ <b>ឯកឧត្តម វង្ស សាកល្បង ឧបនាយករដ្ឋមន្ត្រី</b>។</p>${sign}
<p class="sm"><b>បញ្ជាក់ ៖</b><br>-សូមមេត្តាផ្តល់ព័ត៌មានអំពីការចូលរួម ត្រឹមថ្ងៃទី១៨ ខែធ្នូ ឆ្នាំ២០២៦<br>-លោកស្រី សាកល្បង ទំនាក់ទំនង &nbsp; ០១២ ៣៤៥ ៦៧៨</p>`),
  // D — two-day programme (three separately timed sessions); clashes with B on 18 December
  'programme': page(`${crest}<p class="c h">កម្មវិធីសិក្ខាសាលា<br>ស្តីពីការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក</p><p>ទីកន្លែង ៖ សណ្ឋាគារសាកល្បង រាជធានីភ្នំពេញ (សាលធំ)</p>
<table class="g"><tr><th>កាលបរិច្ឆេទ</th><th>ម៉ោង</th><th>សកម្មភាព</th></tr>
<tr><td>ថ្ងៃព្រហស្បតិ៍ ទី១៧ ខែធ្នូ ឆ្នាំ២០២៦</td><td>០៨:០០ – ១១:៣០</td><td>ពិធីបើក និងបទបង្ហាញស្តីពីគោលនយោបាយ</td></tr>
<tr><td>ថ្ងៃព្រហស្បតិ៍ ទី១៧ ខែធ្នូ ឆ្នាំ២០២៦</td><td>ម៉ោង ២:០០ រសៀល</td><td>សិក្ខាសាលាក្រុមការងារ</td></tr>
<tr><td>ថ្ងៃសុក្រ ទី១៨ ខែធ្នូ ឆ្នាំ២០២៦</td><td>០៨:៣០ – ១២:០០</td><td>ការពិភាក្សា និងពិធីបិទ</td></tr></table>`),
  // E — postponement of B
  'postpone': page(`${crest}${office('៣៥១/២៦', '', ['៨', 'ធ្នូ'])}<p class="c h">សេចក្តីជូនដំណឹង</p>
<p><b>កម្មវត្ថុ ៖</b> ការពន្យារពេលកិច្ចប្រជុំរបស់គណៈកម្មការជំនាញសាកល្បង ស្តីពីការរៀបចំសេចក្តីព្រាងអនុក្រឹត្យស្តីពីការរៀបចំឯកសាររដ្ឋបាល។</p>
<p><b>យោង ៖</b> លិខិតអញ្ជើញលេខ ៣៣៦/២៦ អ.ស.ក. ចុះថ្ងៃទី៣០ ខែវិច្ឆិកា ឆ្នាំ២០២៦</p>
<p style="text-indent:40px">កិច្ចប្រជុំខាងលើ ដែលគ្រោងប្រព្រឹត្តទៅនៅថ្ងៃសុក្រ ទី១៨ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០នាទីព្រឹក ត្រូវបានពន្យារពេលទៅ<b>ថ្ងៃពុធ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:០០នាទីរសៀល</b> នៅទីកន្លែងដដែល។</p>${sign}`),
  // F — cancellation of A
  'cancel': page(`${crest}<p class="b">ក្រសួងសាកល្បងអធិការកិច្ច<br>ខុទ្ទកាល័យរដ្ឋមន្ត្រី</p><p class="c h">សេចក្តីជូនដំណឹង</p>
<p>កិច្ចប្រជុំពិនិត្យ និងពិភាក្សាលើការរៀបចំសេចក្តីព្រាងឯកសារទស្សនាទាននៃច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ ដែលគ្រោងធ្វើនៅថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:៣០នាទីរសៀល ត្រូវបានលុបចោល។ កាលបរិច្ឆេទថ្មីនឹងជូនដំណឹងជាក្រោយ។</p>`),
  // G — not a schedule
  'report': page(`${crest}<p class="c h">របាយការណ៍សង្ខេបប្រចាំខែ</p><p>ក្នុងខែវិច្ឆិកា ឆ្នាំ២០២៦ នាយកដ្ឋានបានអនុវត្តការងារសំខាន់ៗ ដូចជា ការពិនិត្យឯកសារ ការរៀបចំរបាយការណ៍ និងការសម្របសម្រួលជាមួយអង្គភាពពាក់ព័ន្ធ។ របាយការណ៍នេះមិនមានការអញ្ជើញប្រជុំទេ។</p>`),
  // H — urgent same-day meeting: the meeting date really IS the issue date (the app must still ask to check it)
  'sameday': page(`${crest}${office('៣៦២/២៦', '', ['១០', 'ធ្នូ'])}${recipients}
<p><b>កម្មវត្ថុ ៖</b> សូមអញ្ជើញចូលរួមកិច្ចប្រជុំបន្ទាន់ ស្តីពីការត្រៀមរៀបចំសន្និសីទបូកសរុបប្រចាំឆ្នាំ។</p>
<p style="text-indent:40px">ខ្ញុំសូមគោរពអញ្ជើញ ឯកឧត្តម លោកជំទាវ លោក លោកស្រី ចូលរួមកិច្ចប្រជុំបន្ទាន់ ដែលនឹងប្រព្រឹត្តទៅនៅ <b>ថ្ងៃនេះ ថ្ងៃព្រហស្បតិ៍ ទី១០ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៣:០០ រសៀល</b> នៅបន្ទប់ប្រជុំជាន់ទី៥ នៃទីស្តីការសាកល្បង។</p>
<p><b>សម្លៀកបំពាក់ ៖</b> ឯកសណ្ឋានរាជការ។</p>${sign}`),
  // I — only the issue date and a vague month: the meeting date must stay EMPTY (not the issue date, not the deadline)
  'no-date': page(`${crest}${office('៣៧០/២៦', '', ['១១', 'ធ្នូ'])}<p class="c h">សេចក្តីជូនដំណឹង</p>
<p style="text-indent:40px">កិច្ចប្រជុំបូកសរុបលទ្ធផលការងារឆ្នាំ២០២៦ នឹងប្រព្រឹត្តទៅនៅដើមខែមករា ឆ្នាំ២០២៧ នៅទីស្តីការសាកល្បង។ កាលបរិច្ឆេទ និងម៉ោងពិតប្រាកដ នឹងជូនដំណឹងជាក្រោយ។</p>
<p style="text-indent:40px">សូមអង្គភាពនីមួយៗ ផ្ញើរបាយការណ៍សង្ខេបមកអគ្គលេខាធិការដ្ឋាន ឱ្យបានមុនថ្ងៃទី២៤ ខែធ្នូ ឆ្នាំ២០២៦។</p>${sign}`),
  // J — the printed weekday does not match the date (23 December 2026 is a Wednesday, the letter says Monday)
  'weekday-mismatch': page(`${crest}<p class="b">ក្រសួងសាកល្បងអធិការកិច្ច<br>នាយកដ្ឋានរដ្ឋបាល</p><p class="c h">លិខិតអញ្ជើញ</p>
<table class="kv">
<tr><td>កម្មវត្ថុ</td><td>៖</td><td>កិច្ចប្រជុំពិនិត្យវឌ្ឍនភាពគម្រោងឌីជីថលូបនីយកម្មឯកសារ</td></tr>
<tr><td>កាលបរិច្ឆេទ</td><td>៖</td><td>ថ្ងៃច័ន្ទ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៩:០០ ព្រឹក</td></tr>
<tr><td>ទីកន្លែង</td><td>៖</td><td>បន្ទប់ប្រជុំលេខ ៣ នៃក្រសួងសាកល្បងអធិការកិច្ច</td></tr></table>
<p class="r">រាជធានីភ្នំពេញ ថ្ងៃទី១២ ខែធ្នូ ឆ្នាំ២០២៦</p>`),
  // K — unfamiliar layout: an English e-mail printout, time range in am/pm, dress code and reply-by
  'email-en': page(`<div style="font-family:Arial,sans-serif;font-size:13.5px;line-height:1.6">
<p><b>From:</b> Secretariat of the Test Working Group &lt;secretariat@example.org&gt;<br><b>Sent:</b> Friday, 11 December 2026 16:05<br><b>To:</b> H.E. Test Member<br><b>Subject:</b> Joint working group — 2nd meeting</p><hr>
<p>Dear Excellency,</p>
<p>On behalf of the Secretariat, we are pleased to invite you to the second meeting of the Joint Working Group on Records Management, to be held on <b>Tuesday, 29 December 2026, from 2:00 pm to 4:30 pm</b> at <b>Conference Room A, Test Riverside Hotel, Phnom Penh</b>.</p>
<p>Dress code: business attire.</p>
<p>Kindly confirm your attendance by 22 December 2026 to Ms. Test Dara (tel. 012 000 000).</p>
<p>Best regards,<br>Secretariat</p></div>`),
  // L — numbered memo with Khmer numerals: two meetings on one day (morning / evening) and a cancellation
  'numbered-multi': page(`${crest}${office('៣៨៤/២៦', '', ['១៤', 'ធ្នូ'])}<p class="c h">សេចក្តីជូនដំណឹង<br>ស្តីពីកម្មវិធីចុងឆ្នាំ</p>
<p>១. កិច្ចប្រជុំគណៈកម្មការដឹកនាំ នៅថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៧:៣០ ព្រឹក នៅសាលប្រជុំធំ ទីស្តីការសាកល្បង។</p>
<p>២. ពិធីជប់លៀងអបអរចុងឆ្នាំ នៅថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៦:៣០ ល្ងាច នៅភោជនីយដ្ឋានសាកល្បង។ សម្លៀកបំពាក់ ៖ សម្លៀកបំពាក់ប្រពៃណីខ្មែរ។</p>
<p>៣. កិច្ចប្រជុំត្រួតពិនិត្យថវិកា ដែលគ្រោងប្រព្រឹត្តទៅនៅថ្ងៃច័ន្ទ ទី២៨ ខែធ្នូ ឆ្នាំ២០២៦ ត្រូវបានលុបចោល។</p>${sign}`),
};

// correct answers (what a careful reader would put in the calendar)
const ev = (o) => ({ title: '', date: '', end_date: '', date_text: '', start_time: '', end_time: '', time_text: '', location: '', room: '', organizer: '', chair: '', chair_name: '', chair_position: '', chair_quote: '', participants: [], agenda: [], instructions: '', dress_code: '', ref_no: '', status: 'scheduled', previous_date: '', previous_start_time: '', rsvp_date: '', rsvp_text: '', contact: '', source_page: 1, source_quote: '', confidence: 'high', uncertain_fields: [], ...o });
const expected = {
  'invite-table': { is_schedule: true, events: [ev({ title: 'ពិនិត្យ និងពិភាក្សាលើការរៀបចំសេចក្តីព្រាងឯកសារទស្សនាទាននៃច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ', date: '2026-12-16', start_time: '14:30', location: 'ទីស្តីការក្រសួងសាកល្បងអធិការកិច្ច', room: 'បន្ទប់ប្រជុំអគារB ជាន់ទី២', organizer: 'ក្រសួងសាកល្បងអធិការកិច្ច', chair: 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', chair_name: 'ឯកឧត្តម ចាន់ សាកល្បង', chair_position: 'រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', chair_quote: 'ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់ ៖ ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រីក្រសួងសាកល្បងអធិការកិច្ច', participants: ['ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ'], dress_code: 'បុរស ៖ អាវធំ អត់ក្រវ៉ាត់ក · ស្ត្រី ៖ សមរម្យ', source_quote: 'កាលបរិច្ឆេទ ៖ ថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:៣០នាទីរសៀល។' })] },
  'invite-letter': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំគណៈកម្មការជំនាញសាកល្បង ស្តីពីសេចក្តីព្រាងអនុក្រឹត្យស្តីពីការរៀបចំឯកសាររដ្ឋបាល', date: '2026-12-18', start_time: '08:30', location: 'ទីស្តីការសាកល្បង', room: 'អគារមិត្តភាព សាល D ជាន់ទី៣', organizer: 'អគ្គលេខាធិការដ្ឋាន គណៈកម្មការសាកល្បងកែទម្រង់', ref_no: 'លេខ ៣៣៦/២៦ អ.ស.ក.', rsvp_date: '2026-12-15', rsvp_text: 'សូមមេត្តាផ្តល់ព័ត៌មានអំពីការចូលរួម ត្រឹមថ្ងៃទី១៥ ខែធ្នូ ឆ្នាំ២០២៦', contact: 'លោកស្រី សាកល្បង ០១២ ៣៤៥ ៦៧៨', source_quote: 'ដែលនឹងប្រព្រឹត្តទៅនៅថ្ងៃសុក្រ ទី១៨ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០នាទីព្រឹក នៅទីស្តីការសាកល្បង (អគារមិត្តភាព សាល D ជាន់ទី៣)' })] },
  'workshop-letter': { is_schedule: true, events: [ev({ title: 'សិក្ខាសាលាស្តីពី «គោលការណ៍ណែនាំស្តីពីការវាយតម្លៃផលប៉ះពាល់នៃឯកសារសាកល្បង»', date: '2026-12-22', start_time: '08:30', location: 'ទីស្តីការសាកល្បង', room: 'អគារមិត្តភាព សាល C ជាន់ទី១', organizer: 'អគ្គលេខាធិការដ្ឋាន គណៈកម្មការសាកល្បងកែទម្រង់', chair: 'ឯកឧត្តម វង្ស សាកល្បង ឧបនាយករដ្ឋមន្ត្រី', chair_name: 'ឯកឧត្តម វង្ស សាកល្បង', chair_position: 'ឧបនាយករដ្ឋមន្ត្រី', chair_quote: 'ក្រោមអធិបតីភាពដ៏ខ្ពង់ខ្ពស់របស់ ឯកឧត្តម វង្ស សាកល្បង ឧបនាយករដ្ឋមន្ត្រី', ref_no: 'លេខ ១០៨/២៦ អ.ស.ក.', rsvp_date: '2026-12-18', rsvp_text: 'សូមមេត្តាផ្តល់ព័ត៌មានអំពីការចូលរួម ត្រឹមថ្ងៃទី១៨ ខែធ្នូ ឆ្នាំ២០២៦', contact: 'លោកស្រី សាកល្បង ០១២ ៣៤៥ ៦៧៨', source_quote: 'ដែលនឹងប្រព្រឹត្តទៅនៅថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ០៨:៣០នាទីព្រឹក នៅទីស្តីការសាកល្បង (អគារមិត្តភាព សាល C ជាន់ទី១)' })] },
  'programme': { is_schedule: true, events: [
    ev({ title: 'សិក្ខាសាលាស្តីពីការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក — ពិធីបើក និងបទបង្ហាញស្តីពីគោលនយោបាយ', date: '2026-12-17', start_time: '08:00', end_time: '11:30', location: 'សណ្ឋាគារសាកល្បង រាជធានីភ្នំពេញ', room: 'សាលធំ', source_quote: 'ថ្ងៃព្រហស្បតិ៍ ទី១៧ ខែធ្នូ ឆ្នាំ២០២៦ ០៨:០០ – ១១:៣០ ពិធីបើក និងបទបង្ហាញស្តីពីគោលនយោបាយ' }),
    ev({ title: 'សិក្ខាសាលាស្តីពីការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក — សិក្ខាសាលាក្រុមការងារ', date: '2026-12-17', start_time: '14:00', location: 'សណ្ឋាគារសាកល្បង រាជធានីភ្នំពេញ', room: 'សាលធំ', source_quote: 'ថ្ងៃព្រហស្បតិ៍ ទី១៧ ខែធ្នូ ឆ្នាំ២០២៦ ម៉ោង ២:០០ រសៀល សិក្ខាសាលាក្រុមការងារ' }),
    ev({ title: 'សិក្ខាសាលាស្តីពីការគ្រប់គ្រងឯកសារអេឡិចត្រូនិក — ការពិភាក្សា និងពិធីបិទ', date: '2026-12-18', start_time: '08:30', end_time: '12:00', location: 'សណ្ឋាគារសាកល្បង រាជធានីភ្នំពេញ', room: 'សាលធំ', source_quote: 'ថ្ងៃសុក្រ ទី១៨ ខែធ្នូ ឆ្នាំ២០២៦ ០៨:៣០ – ១២:០០ ការពិភាក្សា និងពិធីបិទ' }),
  ] },
  'postpone': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំគណៈកម្មការជំនាញសាកល្បង ស្តីពីសេចក្តីព្រាងអនុក្រឹត្យស្តីពីការរៀបចំឯកសាររដ្ឋបាល', date: '2026-12-23', start_time: '14:00', status: 'rescheduled', previous_date: '2026-12-18', previous_start_time: '08:30', ref_no: 'លេខ ៣៣៦/២៦ អ.ស.ក.', source_quote: 'ត្រូវបានពន្យារពេលទៅថ្ងៃពុធ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:០០នាទីរសៀល' })] },
  'cancel': { is_schedule: true, events: [ev({ title: 'ពិនិត្យ និងពិភាក្សាលើការរៀបចំសេចក្តីព្រាងឯកសារទស្សនាទាននៃច្បាប់ស្តីពីការគ្រប់គ្រងឯកសារ', date: '2026-12-16', start_time: '14:30', status: 'cancelled', source_quote: 'ដែលគ្រោងធ្វើនៅថ្ងៃពុធ ទី១៦ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ១៤:៣០នាទីរសៀល ត្រូវបានលុបចោល' })] },
  'sameday': { is_schedule: true, document_date: '2026-12-10', events: [ev({ title: 'កិច្ចប្រជុំបន្ទាន់ ស្តីពីការត្រៀមរៀបចំសន្និសីទបូកសរុបប្រចាំឆ្នាំ', date: '2026-12-10', date_text: 'ថ្ងៃនេះ ថ្ងៃព្រហស្បតិ៍ ទី១០ ខែធ្នូ ឆ្នាំ២០២៦', start_time: '15:00', time_text: 'ម៉ោង ៣:០០ រសៀល', location: 'ទីស្តីការសាកល្បង', room: 'បន្ទប់ប្រជុំជាន់ទី៥', organizer: 'ទីស្តីការសាកល្បង', dress_code: 'ឯកសណ្ឋានរាជការ', ref_no: 'លេខ ៣៦២/២៦ អ.ស.ក.', source_quote: 'ថ្ងៃនេះ ថ្ងៃព្រហស្បតិ៍ ទី១០ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៣:០០ រសៀល' })] },
  'no-date': { is_schedule: true, document_date: '2026-12-11', events: [ev({ title: 'កិច្ចប្រជុំបូកសរុបលទ្ធផលការងារឆ្នាំ២០២៦', date_text: 'ដើមខែមករា ឆ្នាំ២០២៧', location: 'ទីស្តីការសាកល្បង', organizer: 'ទីស្តីការសាកល្បង', instructions: 'ផ្ញើរបាយការណ៍សង្ខេបមុនថ្ងៃទី២៤ ខែធ្នូ ឆ្នាំ២០២៦', ref_no: 'លេខ ៣៧០/២៦ អ.ស.ក.', confidence: 'low', uncertain_fields: ['date', 'start_time'], source_quote: 'នឹងប្រព្រឹត្តទៅនៅដើមខែមករា ឆ្នាំ២០២៧ នៅទីស្តីការសាកល្បង។ កាលបរិច្ឆេទ និងម៉ោងពិតប្រាកដ នឹងជូនដំណឹងជាក្រោយ។' })] },
  'weekday-mismatch': { is_schedule: true, document_date: '2026-12-12', events: [ev({ title: 'កិច្ចប្រជុំពិនិត្យវឌ្ឍនភាពគម្រោងឌីជីថលូបនីយកម្មឯកសារ', date: '2026-12-23', date_text: 'ថ្ងៃច័ន្ទ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦', start_time: '09:00', time_text: 'ម៉ោង ៩:០០ ព្រឹក', location: 'ក្រសួងសាកល្បងអធិការកិច្ច', room: 'បន្ទប់ប្រជុំលេខ ៣', organizer: 'ក្រសួងសាកល្បងអធិការកិច្ច', confidence: 'medium', uncertain_fields: ['date'], source_quote: 'ថ្ងៃច័ន្ទ ទី២៣ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៩:០០ ព្រឹក' })] },
  'email-en': { is_schedule: true, document_date: '2026-12-11', events: [ev({ title: 'Joint Working Group on Records Management — 2nd meeting', date: '2026-12-29', date_text: 'Tuesday, 29 December 2026', start_time: '14:00', end_time: '16:30', time_text: 'from 2:00 pm to 4:30 pm', location: 'Test Riverside Hotel, Phnom Penh', room: 'Conference Room A', organizer: 'Secretariat of the Test Working Group', dress_code: 'business attire', rsvp_date: '2026-12-22', rsvp_text: 'Kindly confirm your attendance by 22 December 2026', contact: 'Ms. Test Dara (tel. 012 000 000)', source_quote: 'Tuesday, 29 December 2026, from 2:00 pm to 4:30 pm at Conference Room A, Test Riverside Hotel, Phnom Penh' })] },
  'numbered-multi': { is_schedule: true, document_date: '2026-12-14', events: [
    ev({ title: 'កិច្ចប្រជុំគណៈកម្មការដឹកនាំ', date: '2026-12-22', date_text: 'ថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦', start_time: '07:30', time_text: 'ម៉ោង ៧:៣០ ព្រឹក', location: 'ទីស្តីការសាកល្បង', room: 'សាលប្រជុំធំ', source_quote: '១. កិច្ចប្រជុំគណៈកម្មការដឹកនាំ នៅថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៧:៣០ ព្រឹក' }),
    ev({ title: 'ពិធីជប់លៀងអបអរចុងឆ្នាំ', date: '2026-12-22', date_text: 'ថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦', start_time: '18:30', time_text: 'ម៉ោង ៦:៣០ ល្ងាច', location: 'ភោជនីយដ្ឋានសាកល្បង', dress_code: 'សម្លៀកបំពាក់ប្រពៃណីខ្មែរ', source_quote: '២. ពិធីជប់លៀងអបអរចុងឆ្នាំ នៅថ្ងៃអង្គារ ទី២២ ខែធ្នូ ឆ្នាំ២០២៦ វេលាម៉ោង ៦:៣០ ល្ងាច' }),
    ev({ title: 'កិច្ចប្រជុំត្រួតពិនិត្យថវិកា', date: '2026-12-28', date_text: 'ថ្ងៃច័ន្ទ ទី២៨ ខែធ្នូ ឆ្នាំ២០២៦', status: 'cancelled', source_quote: '៣. កិច្ចប្រជុំត្រួតពិនិត្យថវិកា ដែលគ្រោងប្រព្រឹត្តទៅនៅថ្ងៃច័ន្ទ ទី២៨ ខែធ្នូ ឆ្នាំ២០២៦ ត្រូវបានលុបចោល។' }),
  ] },
  'report': { is_schedule: false, events: [] },
  // v3.3 presiding-official checks (answers only, used by tests/schedule-chair.mjs through the mock; no document file)
  'chair-signatory': { is_schedule: true, signatory: 'ស៊ាង សាកល្បង', events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00', chair: 'ស៊ាង សាកល្បង', chair_name: 'ស៊ាង សាកល្បង', chair_quote: 'ស៊ាង សាកល្បង' })] },
  'chair-invitee': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00', chair: 'ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ', chair_name: 'ឯកឧត្តម សុខ សាកល្បង', chair_position: 'រដ្ឋលេខាធិការ', participants: ['ឯកឧត្តម សុខ សាកល្បង រដ្ឋលេខាធិការ'] })] },
  'chair-missed': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00' })] },
  'chair-none': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00' })] },
  'chair-leadership': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00', chair: 'ក្រោមការដឹកនាំរបស់ លោកស្រី គឹម សាកល្បង ប្រធាននាយកដ្ឋានសាកល្បង', chair_name: 'លោកស្រី គឹម សាកល្បង', chair_position: 'ប្រធាននាយកដ្ឋានសាកល្បង', chair_quote: 'ក្រោមការដឹកនាំរបស់ លោកស្រី គឹម សាកល្បង ប្រធាននាយកដ្ឋានសាកល្បង' })] },
  'chair-badparts': { is_schedule: true, events: [ev({ title: 'កិច្ចប្រជុំសាកល្បង', date: '2026-12-21', start_time: '09:00', chair: 'ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រី', chair_name: 'ឯកឧត្តម ចន សាកល្បង', chair_position: 'រដ្ឋមន្ត្រី', chair_quote: 'ក្រោមអធិបតីភាព ៖ ឯកឧត្តម ចាន់ សាកល្បង រដ្ឋមន្ត្រី' })] },
};

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  const p = await b.newPage();
  for (const [name, html] of Object.entries(docs)) {
    const tmp = path.join(out, name + '.html');
    fs.writeFileSync(tmp, html);
    await p.setViewportSize({ width: 820, height: 1160 });
    await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready);
    await p.pdf({ path: path.join(out, name + '.pdf'), format: 'A4', printBackground: true });
    if (['invite-table', 'invite-letter', 'workshop-letter'].includes(name)) {
      // a phone "scan": slightly rotated, warm paper, noise, JPEG — image only, no text layer
      const png = await p.screenshot({ fullPage: true });
      const jpg = await p.evaluate(async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width + 40; c.height = img.height + 40;
        const x = c.getContext('2d'); x.fillStyle = '#d8d2c4'; x.fillRect(0, 0, c.width, c.height);
        x.translate(c.width / 2, c.height / 2); x.rotate(-0.9 * Math.PI / 180); x.drawImage(img, -img.width / 2, -img.height / 2);
        x.setTransform(1, 0, 0, 1, 0, 0);
        const d = x.getImageData(0, 0, c.width, c.height); let s = 7;
        for (let i = 0; i < d.data.length; i += 4) { s = (s * 16807) % 2147483647; const n = (s % 23) - 11; d.data[i] = Math.min(255, d.data[i] * 0.97 + n + 4); d.data[i + 1] = Math.min(255, d.data[i + 1] * 0.96 + n + 2); d.data[i + 2] = Math.min(255, d.data[i + 2] * 0.92 + n); }
        x.putImageData(d, 0, 0);
        return c.toDataURL('image/jpeg', 0.8).split(',')[1];
      }, png.toString('base64'));
      fs.writeFileSync(path.join(out, name + '-scan.jpg'), Buffer.from(jpg, 'base64'));
      expected[name + '-scan'] = JSON.parse(JSON.stringify(expected[name]));
    }
    fs.unlinkSync(tmp);
  }
  await b.close();
  fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 1));
  console.log('written to', out + ':', fs.readdirSync(out).join(' '));
})();
