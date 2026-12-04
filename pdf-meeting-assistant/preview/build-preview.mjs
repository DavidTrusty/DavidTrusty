// Builds preview/dist/meeting-assistant-preview.html — one self-contained file
// (app code, PDF.js incl. worker, CSS, Khmer fonts, icons) for UX testing with
// SIMULATED answers. Does not modify the production app in public/.
//
// Usage:  node preview/build-preview.mjs   (needs php and the esbuild npm package)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '..');
const pub = path.join(root, 'public');
const require = createRequire(process.env.ESBUILD_FROM || import.meta.url);
const esbuild = require('esbuild');

// 1) Bundle the real app with the simulated API layer swapped in.
const mockAi = path.join(here, 'mock-ai.js');
const result = await esbuild.build({
  entryPoints: [path.join(here, 'preview-entry.js')],
  bundle: true,
  format: 'esm',
  target: ['safari15', 'chrome100'],
  minify: true,
  write: false,
  legalComments: 'none',
  charset: 'ascii',      // keep non-ASCII escaped (e.g. \uFFFD stays an escape)
  logLevel: 'warning',
  loader: { '.pdf': 'base64' },   // v1.6: the sample document offered on the preview's home screen
  plugins: [{
    name: 'preview-mock-ai',
    setup(b) {
      b.onResolve({ filter: /^\.\/ai\.js$/ }, (a) => (a.importer.includes(path.join('public', 'assets', 'js')) ? { path: mockAi } : undefined));
      // v1.3: the HEIC decoder normally runs from a separate worker file. In the
      // single-file preview the worker is created from an inlined Blob instead.
      b.onLoad({ filter: /assets[\\/]js[\\/]doclibs\.js$/ }, (a) => {
        const src = fs.readFileSync(a.path, 'utf8');
        const heicDir = path.join(pub, 'assets', 'vendor', 'heic');
        const workerSrc = fs.readFileSync(path.join(heicDir, 'libheif-bundle.js'), 'utf8') + '\n' +
          fs.readFileSync(path.join(heicDir, 'heic-worker.js'), 'utf8').replace(/importScripts\([^)]*\);?/, '');
        const out = src.replace(/export function makeHeicWorker\(\) \{[^\n]*\}/,
          `const HEIC_WORKER_SRC = ${JSON.stringify(workerSrc)};\nlet heicUrl = null;\nexport function makeHeicWorker() { heicUrl ||= URL.createObjectURL(new Blob([HEIC_WORKER_SRC], { type: 'text/javascript' })); return new Worker(heicUrl); }`);
        if (out === src) throw new Error('makeHeicWorker not found');
        return { contents: out, loader: 'js' };
      });
    },
  }],
});
let js = result.outputFiles[0].text.replace(/\uFFFD/g, '\\ufffd').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// 2) Render the real HTML shell from index.php.
let html = execFileSync('php', [path.join(pub, 'index.php')], {
  env: { ...process.env, APP_ENV: 'test', APP_TEST_CONFIG: JSON.stringify({ force_https: false, storage_dir: '/tmp/mas-preview-build' }) },
  cwd: pub,
}).toString();

// 3) Inline CSS with fonts as data URIs.
let css = fs.readFileSync(path.join(pub, 'assets/css/app.css'), 'utf8');
css = css.replace(/url\(\.\.\/fonts\/([^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(pub, 'assets/fonts', f)).toString('base64')})`);
css += `
/* preview-only */
.preview-ribbon { position: fixed; right: calc(10px + env(safe-area-inset-right, 0px)); top: calc(var(--tb-h) + env(safe-area-inset-top, 0px) + 8px); z-index: 80; background: #b3261e; color: #fff; font-size: 11px; line-height: 18px; padding: 0 10px; border-radius: 9px; pointer-events: none; opacity: .9; }
body:has(#nav:not([hidden])) .preview-ribbon, body:has(.workspace.layout-panel) .preview-ribbon, body:has(.chat.hw-full) .preview-ribbon { display: none; }
.preview-overlay { position: fixed; inset: 0; z-index: 200; background: rgba(10,20,40,.55); display: flex; padding: 16px; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.preview-card { margin: auto; background: #fff; color: #1a2333; border-radius: 18px; padding: 22px; max-width: 460px; box-shadow: 0 20px 60px rgba(0,0,0,.3); }
.preview-card h2 { margin: 0 0 8px; color: #14284b; font-size: 20px; }
.preview-card p { margin: 0 0 10px; font-size: 15px; }
.preview-card .en { color: #5f6b7e; font-size: 13px; }
.preview-card button { width: 100%; margin-top: 6px; }`;

const iconSvg = fs.readFileSync(path.join(pub, 'assets/icons/icon.svg'));
const touchIcon = fs.readFileSync(path.join(pub, 'assets/icons/apple-touch-icon.png')).toString('base64');

html = html
  .replace(/<link rel="manifest"[^>]*>\n?/, '')
  .replace(/<script src="assets\/js\/update\.js[^"]*"><\/script>\n?/, '')   // v1.8.1+: the update keeper is for the hosted app only
  .replace(/<link rel="apple-touch-startup-image"[^>]*>\n?/g, '')
  .replaceAll('src="assets/icons/icon.svg"', `src="data:image/svg+xml;base64,${iconSvg.toString('base64')}"`)
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="data:image/svg+xml;base64,${iconSvg.toString('base64')}">`)
  .replace(/<link rel="apple-touch-icon"[^>]*>/, `<link rel="apple-touch-icon" href="data:image/png;base64,${touchIcon}">`)
  // If JavaScript is not running (e.g. iPhone Files / Quick Look), the static sign-in screen explains why.
  .replace(/<p class="lock-sub" id="lock-sub"[^>]*>[^<]*<\/p>/, '<p class="lock-sub" id="lock-sub">កំណែសាកល្បង៖ បើអ្នកបានបើកការរក្សាទុកឯកសារ សូមបញ្ចូលពាក្យសម្ងាត់ដែលអ្នកបានជ្រើស។ បើមិនទាន់ទេ វាយអ្វីក៏បាន។ បើអ្នកឃើញអេក្រង់នេះ ហើយវាមិនបន្ត មានន័យថាកម្មវិធីមិនដំណើរការទេ — សូមបើកតំណក្នុង Safari។<br><small>Preview: if you turned on document saving, enter the password you chose; otherwise any text works. If this screen does not continue, the app is not running here (e.g. iPhone Files viewer). Open the link in Safari instead. If the app locks later, any text unlocks it.</small></p>')
  .replace(/<title>[^<]*<\/title>/, '<title>ChandyDocument · សាកល្បង v3.4.1</title>')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="[^"]*"><\/script>/, () => `<script type="module">\n${js}\n</script>`);

fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
const out = path.join(here, 'dist', process.env.PREVIEW_NAME || 'chandydocument-preview-v3.4.1.html');
fs.writeFileSync(out, html);
console.log(`${out}  ${(fs.statSync(out).size / 1048576).toFixed(2)} MB`);
