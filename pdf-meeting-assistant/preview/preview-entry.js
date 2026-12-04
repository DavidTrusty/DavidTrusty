// PREVIEW ONLY — entry point of the standalone, single-file preview.
// Runs PDF.js on the main thread (no separate worker file is needed, so it
// works from a single HTML file), disables the service worker, then starts
// the unmodified application code (v3.4.0, ChandyDocument).
import * as pdfjsWorker from '../public/assets/vendor/pdfjs/pdf.worker.min.js';

import { overrideStrings } from '../public/assets/js/i18n.js';

globalThis.pdfjsWorker = pdfjsWorker;

// Label every AI feature as simulated in this preview.
overrideStrings('km', {
  modeAi: 'ស្វែងរកដោយ AI · សាកល្បង',
  modeAiShort: 'AI · សាកល្បង',
  modeAiNote: 'កំណែសាកល្បង៖ AI ត្រូវបានក្លែង (simulated) — ពាក្យពាក់ព័ន្ធមកពីវចនានុក្រមតូចមួយក្នុងឧបករណ៍ មិនមែនពី Claude ទេ។',
  resultsAi: 'លទ្ធផល {n} · ស្វែងរក AI សាកល្បង (simulated)',
  aiAnswerTag: '⚠️ ចម្លើយសាកល្បង (SIMULATED) — មិនមែនពី Claude',
  aiSearchConsentTitle: 'ការស្វែងរក AI (សាកល្បង)',
  aiSearchConsentBody: '<p><b>កំណែសាកល្បង៖</b> គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញទេ។ ការស្វែងរក AI ត្រូវបានក្លែង។</p><p>ក្នុងកម្មវិធីពិត ប្រអប់នេះនឹងសុំការអនុញ្ញាតមុនពេលផ្ញើសំណួរ និងកថាខណ្ឌប្រហែល ១២ ទៅ Claude (ប្រមាណ US$0.02–0.06)។</p>',
  overviewConsent: 'កំណែសាកល្បង៖ សេចក្តីសង្ខេបនឹងត្រូវក្លែង (simulated) ពីមាតិកា — គ្មានអ្វីផ្ញើចេញទេ។ ក្នុងកម្មវិធីពិត មាតិកា និងផ្នែកដើមនៃមាត្រា (ពី {a}/{p} ទំព័រ) នឹងត្រូវផ្ញើទៅ Claude។',
  costEstimate: 'ក្នុងកម្មវិធីពិត ការចំណាយប្រមាណ US${usd}',
  sendToClaude: 'បង្ហាញការសាកល្បង',
  err_preview_unavailable: 'ការអានទំព័រស្កេនដោយ AI មិនមានក្នុងកំណែសាកល្បងទេ (ត្រូវការ Claude)។',
  scanDenied: '<b>កំណែសាកល្បង៖ កាមេរ៉ាផ្ទាល់ត្រូវបានបិទដោយកម្មវិធីមើល claude.ai។</b><br>ចុច «បើកកាមេរ៉ាទូរស័ព្ទ» ដើម្បីថតឯកសារដោយកាមេរ៉ារបស់ទូរស័ព្ទ ឬ «ជ្រើសរូបថត»។ ការកាត់ ការតម្រង់ និងការធ្វើឱ្យច្បាស់ ដំណើរការដូចកម្មវិធីពិត។ កាមេរ៉ាផ្ទាល់ (មើលឃើញក្នុងកម្មវិធី ពិល) ត្រូវសាកលើគេហទំព័រពិត។',
  scanUnsupported: '<b>កំណែសាកល្បង៖ កាមេរ៉ាផ្ទាល់ត្រូវបានបិទដោយកម្មវិធីមើល claude.ai។</b><br>ចុច «បើកកាមេរ៉ាទូរស័ព្ទ» ដើម្បីថតឯកសារដោយកាមេរ៉ារបស់ទូរស័ព្ទ ឬ «ជ្រើសរូបថត»។ ការកាត់ ការតម្រង់ និងការធ្វើឱ្យច្បាស់ ដំណើរការដូចកម្មវិធីពិត។ កាមេរ៉ាផ្ទាល់ (មើលឃើញក្នុងកម្មវិធី ពិល) ត្រូវសាកលើគេហទំព័រពិត។',
  scanCamFailed: '<b>កំណែសាកល្បង៖ កាមេរ៉ាផ្ទាល់ត្រូវបានបិទដោយកម្មវិធីមើល claude.ai។</b><br>ចុច «បើកកាមេរ៉ាទូរស័ព្ទ» ដើម្បីថតឯកសារដោយកាមេរ៉ារបស់ទូរស័ព្ទ ឬ «ជ្រើសរូបថត»។ ការកាត់ ការតម្រង់ និងការធ្វើឱ្យច្បាស់ ដំណើរការដូចកម្មវិធីពិត។ កាមេរ៉ាផ្ទាល់ (មើលឃើញក្នុងកម្មវិធី ពិល) ត្រូវសាកលើគេហទំព័រពិត។',
  scanNoCamera: '<b>កំណែសាកល្បង៖ កាមេរ៉ាផ្ទាល់ត្រូវបានបិទដោយកម្មវិធីមើល claude.ai។</b><br>ចុច «បើកកាមេរ៉ាទូរស័ព្ទ» ដើម្បីថតឯកសារដោយកាមេរ៉ារបស់ទូរស័ព្ទ ឬ «ជ្រើសរូបថត»។ ការកាត់ ការតម្រង់ និងការធ្វើឱ្យច្បាស់ ដំណើរការដូចកម្មវិធីពិត។ កាមេរ៉ាផ្ទាល់ (មើលឃើញក្នុងកម្មវិធី ពិល) ត្រូវសាកលើគេហទំព័រពិត។',
});
overrideStrings('en', { scanDenied: '<b>Preview: the live camera is blocked by the claude.ai viewer.</b><br>Tap “Open phone camera” to photograph the document with the phone camera, or “Choose an existing photo”. Cropping, straightening and enhancement work exactly as in the real app. The live in-app camera and flashlight must be tested on the hosted website.', scanUnsupported: '<b>Preview: the live camera is blocked by the claude.ai viewer.</b><br>Tap “Open phone camera” to photograph the document with the phone camera, or “Choose an existing photo”. Cropping, straightening and enhancement work exactly as in the real app. The live in-app camera and flashlight must be tested on the hosted website.', scanCamFailed: '<b>Preview: the live camera is blocked by the claude.ai viewer.</b><br>Tap “Open phone camera” to photograph the document with the phone camera, or “Choose an existing photo”. Cropping, straightening and enhancement work exactly as in the real app. The live in-app camera and flashlight must be tested on the hosted website.', scanNoCamera: '<b>Preview: the live camera is blocked by the claude.ai viewer.</b><br>Tap “Open phone camera” to photograph the document with the phone camera, or “Choose an existing photo”. Cropping, straightening and enhancement work exactly as in the real app. The live in-app camera and flashlight must be tested on the hosted website.', modeAi: 'AI search · simulated', aiAnswerTag: '⚠️ SIMULATED answer — not from Claude', resultsAi: '{n} results · simulated AI search', sendToClaude: 'Show simulation', err_preview_unavailable: 'AI reading of scanned pages is not available in the preview (needs Claude).' });

// Notes export (Word/TXT): the claude.ai artifact viewer ignores plain download links,
// so the preview hands files to the viewer's "downloads" capability when it is there.
// Returns false (→ normal download link) when opened as a local file.
globalThis.__masSaveFile = async (blob, filename) => {
  const c = globalThis.claude;
  if (!c || typeof c.use !== 'function') return false;
  const dl = await c.use('downloads');
  if (!dl) return false;
  await dl.save({ filename, data: blob });   // rejects if the viewer declines
  return true;
};

try {
  if (navigator.serviceWorker) {
    Object.defineProperty(navigator.serviceWorker, 'register', { value: () => Promise.reject(new Error('preview')), configurable: true });
  }
} catch (_) { /* ignore */ }

function previewNotice() {
  let seen = false;
  try { seen = sessionStorage.getItem('mas.preview.seen') === '1'; } catch (_) { /* ignore */ }
  try { localStorage.setItem('mas.ack.v1', 'true'); } catch (_) { /* ignore */ }
  const ribbon = document.createElement('div');
  ribbon.className = 'preview-ribbon';
  ribbon.textContent = 'សាកល្បង · PREVIEW';
  document.body.appendChild(ribbon);
  if (seen) return;
  const d = document.createElement('div');
  d.className = 'preview-overlay';
  d.innerHTML = `<div class="preview-card">
    <h2>កំណែសាកល្បង · Preview</h2>
    <p>នេះជាកំណែសាកល្បងនៃ <b>ChandyDocument v3.4.1</b>៖ <b>ថ្មី៖ ថត និងថតរងក្នុង «ឯកសារ» និងរូបថតក្នុង «ព័ត៌មានប្រចាំថ្ងៃ»</b> (រូបភាពគំរូជារាងអរូបីដែលមានស្លាក មិនមែនរូបថតព័ត៌មានទេ) (រឿងទាំងអស់ជា<b>គំរូប្រឌិត</b> មិនមែនព័ត៌មានពិតទេ)។ បណ្ណាល័យឯកសារ ប្រតិទិន «ការងារ» (ថ្ងៃនេះ គម្រោង កិច្ចការ ការសរសេរ) និង «ចំណេះដឹង»។ ការអាន ការគូស កំណត់ត្រា ប្រតិទិន ការរំលឹក ការរក្សាទុកដោយអ៊ិនគ្រីប សេចក្តីសង្ខេបប្រចាំថ្ងៃ គម្រោង កិច្ចការ ការលុបព័ត៌មានសម្ងាត់ ការនាំចេញ Word និងការកំណត់ប៊ិច ដំណើរការពិតប្រាកដ។ ចម្លើយ «សួរ AI» ជាការសាកល្បង ហើយកំណែនេះមិនអានអក្សរដៃពិតទេ។</p>
    <p><b>មុខងារ AI ទាំងអស់ (ចម្លើយ ការប្រៀបធៀប មជ្ឈមណ្ឌលចំណេះដឹង ការស្នើកិច្ចការ ការព្រាងលិខិត ការពិនិត្យពាក្យ ការបកប្រែ កំណត់ហេតុប្រជុំ ការអានកាលវិភាគ) គឺជាការសាកល្បង (SIMULATED)</b> — មិនមែនពី Claude ទេ ហើយមានស្លាក។ គ្មាន Sync គ្មានការថតសំឡេង និងគ្មាន OCR ក្នុងកំណែនេះ។ គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញពីឧបករណ៍នេះទេ។ សូមប្រើតែឯកសារសាកល្បង។</p>
    <p class="en">Test version of <b>ChandyDocument v3.4.1</b>. <b>New: Drive-style library folders (ឯកសារ) and photographs in the daily briefing «ព័ត៌មានប្រចាំថ្ងៃ»</b> (sample pictures are labelled abstract shapes, not news photos). Its stories are <b>fictional samples</b> (invented countries, example.org links), not news: in the real app a server job collects free RSS feeds every morning. library, calendar, Work (Today, projects, tasks, writing) and the Knowledge Centre. Reading, pen, notes, calendar, reminders, encrypted saving, briefings, projects, tasks, redaction, Word export and pen settings are real. <b>All AI features are simulated</b> locally and labelled (answers, comparisons, Knowledge Centre, task suggestions, drafting, wording check, translation, minutes, schedule reading, Ask AI). The preview does not actually read handwriting: the handwriting reading is a labelled sample. No sync, no recording and no OCR in this single-file preview. Nothing leaves this device — please use test documents only.</p>
    <button type="button" class="btn-primary btn-lg">ចាប់ផ្តើម · Start</button></div>`;
  d.querySelector('button').onclick = () => { d.remove(); try { sessionStorage.setItem('mas.preview.seen', '1'); } catch (_) { /* ignore */ } };
  document.body.appendChild(d);
}

previewNotice();

// v3.0: there is no server in the preview. The app asks api/sync.php once after unlocking whether sync exists;
// answer exactly what the real server says when sync is off, without any network request.
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (url, opts) => (/^(\.\/)?api\//.test(String(url))
  ? Promise.resolve(new Response(JSON.stringify({ error: 'sync_off' }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
  : realFetch(url, opts));

// v3.4.1: news photographs come from api/news-img.php on the real server. Here the app's picture addresses are
// swapped for labelled SAMPLE pictures (abstract shapes, see mock-news.js) — no network request is made.
import { samplePicture } from './mock-news.js';
const swapPics = (root) => { for (const im of root.querySelectorAll ? root.querySelectorAll('img[src^="api/news-img.php"]') : []) { const u = new URLSearchParams(im.getAttribute('src').split('?')[1]); im.src = samplePicture(u.get('id'), u.get('s')); } };
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches && n.matches('img[src^="api/news-img.php"]')) swapPics(n.parentNode); else swapPics(n); } }).observe(document.documentElement, { childList: true, subtree: true });

// v1.6: a sample document (fictional, clearly marked "not an official document") so Compare mode
// and the table of contents can be tried without uploading anything.
import sampleB64 from '../tests/fixtures/heldout/prakas.pdf';
function sampleButton() {
  const host = document.querySelector('.home-actions');
  if (!host || document.getElementById('preview-sample')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'preview-sample'; b.className = 'btn-secondary btn-lg';
  b.textContent = 'ឯកសារគំរូ · Sample';
  b.addEventListener('click', () => {
    const bin = atob(sampleB64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const file = new File([u8], 'sample-prakas.pdf', { type: 'application/pdf' });
    const input = document.getElementById('file-input');
    try { const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true })); }
    catch (_) { const v = document.getElementById('viewer'); const ev = new Event('drop', { bubbles: true }); ev.dataTransfer = { files: [file] }; v.dispatchEvent(ev); }
  });
  host.appendChild(b);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sampleButton); else sampleButton();
await import('../public/assets/js/app.js');
