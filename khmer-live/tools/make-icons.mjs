// Renders the app icon and the iOS launch (splash) images from one SVG, with headless Chromium.
// Run: node tools/make-icons.mjs   (only needed when the logo changes; the PNGs are committed)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const out = join(root, 'pwa');
const font = readFileSync(join(root, 'node_modules/@expo-google-fonts/kantumruy-pro/700Bold/KantumruyPro_700Bold.ttf')).toString('base64');

/** The mark: a speech bubble holding the Khmer letter "ខ" (as in ខ្មែរ), with sound waves. */
const mark = (s) => `
<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3CE6B4"/><stop offset="1" stop-color="#1FB5C9"/></linearGradient>
  </defs>
  <path d="M150 128h168a62 62 0 0 1 62 62v92a62 62 0 0 1-62 62h-82l-62 54v-54h-24a62 62 0 0 1-62-62v-92a62 62 0 0 1 62-62z" fill="url(#g)"/>
  <text x="234" y="296" text-anchor="middle" font-family="KL" font-weight="700" font-size="168" fill="#06203A">ខ</text>
  <path d="M412 186a82 82 0 0 1 0 100" fill="none" stroke="#3CCBE0" stroke-width="20" stroke-linecap="round"/>
  <path d="M446 152a130 130 0 0 1 0 168" fill="none" stroke="#3CCBE0" stroke-width="20" stroke-linecap="round" opacity=".55"/>
</svg>`;

const page = (w, h, body, bg = 'radial-gradient(120% 90% at 50% 30%,#12305A 0%,#081425 70%)') => `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:KL;src:url(data:font/ttf;base64,${font})}
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
body{background:${bg};display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:KL,sans-serif;color:#F2F7FF}
</style></head><body>${body}</body></html>`;

const browser = await chromium.launch();
async function shot(file, w, h, body, scale = 1, bg) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const p = await ctx.newPage();
  await p.setContent(page(w, h, body, bg));
  await p.evaluate(() => document.fonts.ready);
  mkdirSync(dirname(join(out, file)), { recursive: true });
  await p.screenshot({ path: join(out, file) });
  await ctx.close();
  console.log(file);
}

// icons: "any" has the mark large; "maskable" keeps it inside the safe zone (Android crops to a circle)
for (const s of [192, 512]) await shot(`icons/icon-${s}.png`, s, s, mark(Math.round(s * 0.92)));
for (const s of [192, 512]) await shot(`icons/maskable-${s}.png`, s, s, mark(Math.round(s * 0.66)));
await shot('icons/apple-touch-icon.png', 180, 180, mark(166));
await shot('icons/favicon-48.png', 48, 48, mark(46));
await shot('icons/icon-1024.png', 1024, 1024, mark(940));

// iOS launch images (portrait). iOS shows one only if its size matches the device exactly.
const devices = [
  [375, 667, 2], [414, 896, 2], [375, 812, 3], [414, 896, 3], [390, 844, 3], [393, 852, 3], [428, 926, 3], [430, 932, 3], [402, 874, 3], [440, 956, 3],
  [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1194, 2], [834, 1210, 2], [1024, 1366, 2], [1032, 1376, 2], [744, 1133, 2],
];
const links = [];
for (const [w, h, r] of devices) {
  const m = Math.round(Math.min(w, h) * 0.34);
  const file = `splash/splash-${w * r}x${h * r}.png`;
  await shot(file, w, h, `${mark(m)}<div style="font-size:${Math.round(m * 0.2)}px;font-weight:700;margin-top:${Math.round(m * 0.02)}px">Khmer Live</div>`, r, '#081425'); // flat colour: a gradient would make each image several MB
  links.push(`<link rel="apple-touch-startup-image" media="screen and (device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)" href="./${file}">`);
}
writeFileSync(join(out, 'splash-links.html'), links.join('\n') + '\n');
writeFileSync(join(out, 'icons/logo.svg'), mark(512).trim() + '\n');
await browser.close();
