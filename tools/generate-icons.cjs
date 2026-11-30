// Renders the KH GoPay brand mark to the PNG assets Expo needs. Run: node tools/generate-icons.cjs
const { chromium } = require('playwright');
const { join } = require('node:path');
const out = join(__dirname, '..', 'apps', 'mobile', 'assets', 'images');
const mark = (stroke = '#FFFFFF', accent = '#C6F36B', scale = 1) => `
  <g transform="translate(32 32) scale(${scale}) translate(-32 -32)" fill="none" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M18 28V20a2 2 0 0 1 2-2h8" stroke="${stroke}"/><path d="M18 36v8a2 2 0 0 0 2 2h8" stroke="${stroke}"/>
    <path d="M30 32h16M39 24l8 8-8 8" stroke="${accent}"/></g>`;
const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="100%" height="100%">${bg ? `<rect width="64" height="64" fill="${bg}"/>` : ''}${body}</svg>`;
const files = [
  ['icon.png', 1024, svg(mark(), '#101319'), false],
  ['android-icon-foreground.png', 1024, svg(mark('#FFFFFF', '#C6F36B', 0.62)), true],
  ['android-icon-monochrome.png', 1024, svg(mark('#FFFFFF', '#FFFFFF', 0.62)), true],
  ['android-icon-background.png', 1024, svg('', '#101319'), false],
  ['splash-icon.png', 512, svg(mark()), true],
  ['favicon.png', 96, svg(mark(), '#101319'), false],
];
(async () => {
  const b = await chromium.launch();
  for (const [name, size, markup, transparent] of files) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<body style="margin:0;background:transparent">${markup}</body>`);
    await p.screenshot({ path: join(out, name), omitBackground: transparent });
    await p.close();
    console.log('wrote', name);
  }
  await b.close();
})();
