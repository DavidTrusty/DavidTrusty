// PREVIEW ONLY — entry point of the standalone, single-file preview.
// Runs PDF.js on the main thread (no separate worker file is needed, so it
// works from a single HTML file), disables the service worker, then starts
// the unmodified v1.1.0 application code.
import * as pdfjsWorker from '../public/assets/vendor/pdfjs/pdf.worker.min.js';

globalThis.pdfjsWorker = pdfjsWorker;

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
    <p>នេះជាកំណែសាកល្បងនៃកម្មវិធី v1.1.0។ អ្នកអាចបញ្ចូល PDF គូសរង្វង់ គូសបន្ទាត់ និងពង្រីក/អូសទំព័រ ដូចកម្មវិធីពិត។</p>
    <p><b>ចម្លើយ AI គឺជាការសាកល្បង (simulated)</b> — មិនមែនពី Claude ទេ។ គ្មានទិន្នន័យ ឬឯកសារណាមួយត្រូវបានផ្ញើចេញពីទូរស័ព្ទនេះទេ។</p>
    <p class="en">Test version of v1.1.0. Upload, drawing, selection, zoom and the answer panel are real. AI answers are <b>simulated</b> locally — nothing leaves this device.</p>
    <button type="button" class="btn-primary btn-lg">ចាប់ផ្តើម · Start</button></div>`;
  d.querySelector('button').onclick = () => { d.remove(); try { sessionStorage.setItem('mas.preview.seen', '1'); } catch (_) { /* ignore */ } };
  document.body.appendChild(d);
}

previewNotice();
await import('../public/assets/js/app.js');
