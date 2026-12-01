// PREVIEW ONLY — entry point of the standalone, single-file preview.
// Runs PDF.js on the main thread (no separate worker file is needed, so it
// works from a single HTML file), disables the service worker, then starts
// the unmodified application code (v1.6.0).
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
    <p>នេះជាកំណែសាកល្បងនៃកម្មវិធី v1.6.0។ ថ្មី៖ របៀប «ប្រៀបធៀប» (គូសខ្លឹមសារ A រួចគូសខ្លឹមសារ B) និងមាតិកាដែលរកចំណងជើងដោយស្វ័យប្រវត្តិ។ «ឯកសាររបស់ខ្ញុំ» (រក្សាទុកក្នុងឧបករណ៍ដោយអ៊ិនគ្រីប — ពេលបើកការរក្សាទុក សូមជ្រើសពាក្យសម្ងាត់មួយ ហើយចងចាំវា) ការស្កេនឯកសារ (ថតរូប កាត់ តម្រង់ ធ្វើឱ្យច្បាស់) ការបើកឯកសារ (PDF, Word, រូបថត…) ការគូសដោយម្រាមដៃ ឬប៊ិច ប៊ិចកត់ត្រា កំណត់ត្រាកិច្ចប្រជុំ ការស្វែងរកពាក្យគន្លឹះ មាតិកា ការជ្រើសរើស A/B និងការរុករក ដំណើរការពិតប្រាកដ។</p>
    <p><b>មុខងារ AI ទាំងអស់ (ចម្លើយ ការប្រៀបធៀប ការស្វែងរក AI សេចក្តីសង្ខេបឯកសារ) គឺជាការសាកល្បង (simulated)</b> — មិនមែនពី Claude ទេ។ គ្មានទិន្នន័យណាមួយត្រូវបានផ្ញើចេញពីទូរស័ព្ទនេះទេ។</p>
    <p class="en">Test version of v1.6.0. New: Compare mode (mark passage A, then passage B — the selection, highlights and saving are real, the comparison text is simulated) and the automatic table of contents. My documents (encrypted on-device library — when you turn saving on, choose a password and remember it; the preview has no server to check it), document scanning (photo, crop, straighten, enhance — the live camera itself only works on the hosted site), opening documents (PDF, Word, photos…), finger/pen drawing, Note Pen, meeting notes, keyword search, outline and navigation are real. All AI features are <b>simulated</b> locally — nothing leaves this device.</p>
    <button type="button" class="btn-primary btn-lg">ចាប់ផ្តើម · Start</button></div>`;
  d.querySelector('button').onclick = () => { d.remove(); try { sessionStorage.setItem('mas.preview.seen', '1'); } catch (_) { /* ignore */ } };
  document.body.appendChild(d);
}

previewNotice();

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
