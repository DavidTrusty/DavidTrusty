// Builds the uploadable package:  release/khmer-live-cpanel.zip  (and release/khmerlive/ unpacked).
//   node tools/build-pwa.mjs            full build (exports the web app first)
//   node tools/build-pwa.mjs --no-export reuse app/dist
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// --preview: the interface preview (simulated engines, no PHP, no service worker) into release/preview/
const PREVIEW = process.argv.includes('--preview');
const app = join(root, 'app');
const out = join(root, 'release', PREVIEW ? 'preview' : 'khmerlive');
const zip = join(root, 'release', 'khmer-live-cpanel.zip');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

if (!process.argv.includes('--no-export')) {
  rmSync(join(app, 'dist'), { recursive: true, force: true });
  execFileSync(npx, ['expo', 'export', '--platform', 'web'], { cwd: app, stdio: 'inherit', env: { ...process.env, EXPO_PUBLIC_BACKEND: PREVIEW ? 'preview' : 'php' }, shell: process.platform === 'win32' });
}
if (!existsSync(join(app, 'dist', 'index.html'))) throw new Error('app/dist is missing: run without --no-export');

rmSync(out, { recursive: true, force: true });
if (!PREVIEW) rmSync(zip, { force: true });
mkdirSync(out, { recursive: true });

// 1. the web app. Only the icon font that is used is shipped (the export contains every icon set).
cpSync(join(app, 'dist'), out, {
  recursive: true,
  filter: (src) => {
    const rel = relative(join(app, 'dist'), src).replace(/\\/g, '/');
    if (rel === 'metadata.json' || rel === 'favicon.ico') return false;
    if (/vector-icons.*\.ttf$/.test(rel) && !/Ionicons\./.test(rel)) return false;
    if (/kantumruy-pro.*\.ttf$/.test(rel) && !/KantumruyPro_(400Regular|500Medium|600SemiBold|700Bold)\./.test(rel)) return false;
    return true;
  },
});

// 2. PWA files
cpSync(join(app, 'pwa', 'icons'), join(out, 'icons'), { recursive: true, filter: (s) => !/icon-1024|logo\.svg/.test(s) });
cpSync(join(app, 'pwa', 'splash'), join(out, 'splash'), { recursive: true });
cpSync(join(app, 'pwa', 'manifest.webmanifest'), join(out, 'manifest.webmanifest'));
mkdirSync(join(out, 'vendor'));
cpSync(join(app, 'node_modules/microsoft-cognitiveservices-speech-sdk/distrib/browser/microsoft.cognitiveservices.speech.sdk.bundle-min.js'), join(out, 'vendor', 'speech-sdk.js'));
cpSync(join(app, 'node_modules/microsoft-cognitiveservices-speech-sdk/LICENSE'), join(out, 'vendor', 'speech-sdk.LICENSE.txt'));
// HarfBuzz text shaper (MIT) for real Khmer PDF files; fetched the first time a PDF is made
cpSync(join(app, 'node_modules/harfbuzzjs/dist/harfbuzz.wasm'), join(out, 'vendor', 'harfbuzz.wasm'));
for (const lic of ['LICENSE', 'COPYING']) { const f = join(app, 'node_modules/harfbuzzjs', lic); if (existsSync(f)) cpSync(f, join(out, 'vendor', 'harfbuzz.LICENSE.txt')); }

// 3. index.html: Khmer language, install tags, launch images, boot screen, service worker
let html = readFileSync(join(out, 'index.html'), 'utf8');
const head = readFileSync(join(app, 'pwa', 'head.html'), 'utf8').replace('__SPLASH__', readFileSync(join(app, 'pwa', 'splash-links.html'), 'utf8').trim().split('\n').map((l) => '    ' + l).join('\n'));
html = html
  .replace('<html lang="en">', '<html lang="km">')
  .replace(/\s*<meta httpEquiv[^>]*>/, '')
  .replace(/\s*<meta name="viewport"[^>]*>/, '')
  .replace(/\s*<link rel="icon"[^>]*>/, '')
  .replace('</head>', head + '  </head>')
  .replace('<div id="root"></div>', '<div id="root"></div>\n' + readFileSync(join(app, 'pwa', 'body.html'), 'utf8').trimEnd());
if (!html.includes('rel="manifest"') || !html.includes('id="boot"')) throw new Error('index.html was not patched: the export format changed');
writeFileSync(join(out, 'index.html'), html);

if (PREVIEW) {
  // no backend, no installability: just the interface. The viewer's frame forbids service workers.
  let h = readFileSync(join(out, 'index.html'), 'utf8');
  h = h.replace(/<script>\s*if \('serviceWorker'[\s\S]*?<\/script>/, '').replace(/\s*<link rel="manifest"[^>]*>/, '').replace(/\s*<link rel="apple-touch-startup-image"[^>]*>/g, '').replace('viewport-fit=cover, ', '');
  writeFileSync(join(out, 'index.html'), h);
  rmSync(join(out, 'splash'), { recursive: true, force: true });
  // no Speech SDK in the preview (no server); the PDF shaper stays so PDF export works
  for (const f of ['speech-sdk.js', 'speech-sdk.LICENSE.txt']) rmSync(join(out, 'vendor', f), { force: true });
  rmSync(join(out, 'manifest.webmanifest'), { force: true });
  // the preview host reserves names starting with "_": move the bundle to app/app.js
  const js = /src="\.\/(_expo\/[^"]+\.js)"/.exec(h)[1];
  mkdirSync(join(out, 'app'));
  cpSync(join(out, js), join(out, 'app', 'app.js'));
  rmSync(join(out, '_expo'), { recursive: true, force: true });
  writeFileSync(join(out, 'index.html'), h.replace('./' + js, './app/app.js'));
  console.log('Preview built in release/preview');
  process.exit(0);
}

// 4. PHP backend (config.php is never created or overwritten: the installer copies the sample once)
const php = join(root, 'server-php');
cpSync(join(php, 'api'), join(out, 'api'), { recursive: true });
cpSync(join(php, 'data'), join(out, 'data'), { recursive: true, filter: (s) => !s.endsWith('.json') });
cpSync(join(php, '.htaccess'), join(out, '.htaccess'));
cpSync(join(php, 'config.sample.php'), join(out, 'config.sample.php'));
// 3.0 optional database: installer, and the update folder (only its .htaccess and the sample manifest:
// updates/android.json and the APKs are the owner's, never shipped or overwritten by the zip)
cpSync(join(php, 'install.php'), join(out, 'install.php'));
cpSync(join(php, 'download'), join(out, 'download'), { recursive: true }); // 3.1 public APK download page
cpSync(join(php, 'updates'), join(out, 'updates'), { recursive: true, filter: (s) => statSync(s).isDirectory() || /(\.htaccess|\.sample)$/.test(s) });
cpSync(join(root, 'docs', 'INSTALL_CPANEL.txt'), join(out, 'INSTALL.txt'));
for (const d of ['API_SETUP.md', 'GEMINI_LIVE_SETUP.md', 'BROWSER_LIMITS.md', 'SECURITY.md', 'DATABASE.md', 'ACCOUNTS_SYNC.md']) cpSync(join(root, 'docs', d), join(out, d)); // not served: .htaccess blocks *.md

// 5. service worker: list of files to keep on the phone, and a version that changes with them
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(out, p).replace(/\\/g, '/'));
  }
})(out);
const shell = files.filter((f) => /^(_expo\/|assets\/|icons\/|manifest\.webmanifest$)/.test(f)); // vendor/ is fetched on first use, splash is iOS-only
const version = createHash('sha256').update(shell.join('|') + html).digest('hex').slice(0, 12);
// read by api/update.php?platform=web (not part of the service-worker shell)
writeFileSync(join(out, 'version.json'), JSON.stringify({ version, versionName: JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version, builtAt: new Date().toISOString() }));
writeFileSync(join(out, 'sw.js'), readFileSync(join(app, 'pwa', 'sw.js'), 'utf8').replace('__VERSION__', version).replace('__SHELL__', JSON.stringify(['./', ...shell.map((f) => './' + f)])));

// 6. zip (the folder "khmerlive" is the top-level entry, so extracting never mixes with other files)
try {
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${out}' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' });
  else execFileSync('zip', ['-r', '-q', '-X', zip, 'khmerlive'], { cwd: join(root, 'release'), stdio: 'inherit' });
} catch (e) { console.error('Could not create the zip automatically; zip the folder release/khmerlive yourself.', e.message); }
const size = (p) => (statSync(p).size / 1048576).toFixed(1) + ' MB';
console.log(`\nBuilt ${files.length + 1} files, version ${version}`);
if (existsSync(zip)) console.log(`Package: ${relative(root, zip)} (${size(zip)})`);
