// v3.2 read aloud through the real screens. Test browsers have no voices, so window.speechSynthesis is replaced by a
// stand-in that records what would be spoken and finishes each piece after 30 ms. It offers a LOCAL Khmer voice, a
// local English voice and a NETWORK Khmer voice (which must never be chosen: it would send the text to a vendor).
// A second context offers only the network Khmer voice → the app must say there is no Khmer voice and speak nothing.
// SYNTHETIC text only.
const { chromium, devices } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8370/';
const PW = 'meeting-pass-2026';
let passed = 0, failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) { try { const r = await fn(); console.log(`PASS  ${name}${r ? '  — ' + r : ''}`); passed++; } catch (e) { console.log(`FAIL  ${name}  — ${e.message.split('\n').slice(0, 4).join(' / ')}`); failed++; } }

function fakeSpeech(withLocalKhmer) {
  const voices = [{ name: 'SYNTHETIC network Khmer', lang: 'km-KH', localService: false, default: false }, { name: 'SYNTHETIC local English', lang: 'en-US', localService: true, default: true }];
  if (withLocalKhmer) voices.push({ name: 'SYNTHETIC local Khmer', lang: 'km-KH', localService: true, default: false });
  window.__spoken = []; window.__cancels = 0;
  let timer = null;
  const synth = {
    speaking: false, paused: false,
    getVoices: () => voices,
    speak(u) { window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name, lang: u.lang }); this.speaking = true; timer = setTimeout(() => { this.speaking = false; u.onend && u.onend({}); }, 30); },
    cancel() { window.__cancels++; clearTimeout(timer); this.speaking = false; },
    pause() { this.paused = true; }, resume() { this.paused = false; },
    addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (withLocalKhmer) => {
    const ctx = await browser.newContext({ ...devices['Galaxy Tab S4 landscape'] });
    await ctx.addInitScript(() => { localStorage.setItem('mas.debug', 'true'); localStorage.setItem('mas.ack.v1', 'true'); localStorage.setItem('mas.lang', '"en"'); });
    await ctx.addInitScript(fakeSpeech, withLocalKhmer);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => window.__mas && !document.getElementById('lock-submit').disabled, null, { timeout: 30000 });
    await page.fill('#lock-password', PW); await page.click('#lock-submit'); await page.waitForSelector('#lock', { state: 'hidden' });
    return page;
  };
  let A;

  await step('1. Settings names the device voices: the LOCAL Khmer voice, never the network one', async () => {
    A = await open(true);
    await A.click('#btn-settings');
    await A.waitForFunction(() => /Khmer:/.test(document.getElementById('speak-voices').textContent));
    const txt = await A.textContent('#speak-voices');
    assert(/Khmer: SYNTHETIC local Khmer/.test(txt) && /English: SYNTHETIC local English/.test(txt) && !/network/.test(txt), txt);
    return txt;
  });

  await step('2. "Test" speaks a Khmer sample with the local Khmer voice', async () => {
    await A.click('#btn-speak-test');
    await A.waitForFunction(() => window.__spoken.length >= 1);
    const s = await A.evaluate(() => window.__spoken);
    assert(s[0].voice === 'SYNTHETIC local Khmer' && /ChandyDocument/.test(s[0].text), JSON.stringify(s));
    await A.click('#settings-close');
    return s[0].text;
  });

  await step('3. Writing: a long Khmer draft is read in sentence-sized pieces, all with the local Khmer voice; the button turns into "Stop reading" and back', async () => {
    const body = Array.from({ length: 6 }, (_, i) => `SYNTHETIC ប្រយោគទី ${i + 1} អំពីកិច្ចប្រជុំប្រចាំសប្តាហ៍ និងការត្រៀមឯកសារសម្រាប់ក្រសួង។`).join(' ');
    await A.evaluate(() => { window.__spoken = []; });
    await A.click('#lib-enable'); await A.waitForSelector('#lib:not([hidden])');   // drafts live in the encrypted library
    await A.evaluate(() => window.__mas.writer.load());
    await A.evaluate((text) => window.__mas.writer.putDraft({ id: 'dsp1', title: 'SYNTHETIC draft', kind: 'letter', text }), body);
    await A.evaluate(() => window.__mas.writer.open({ draft: 'dsp1' }));
    await A.waitForSelector('#d-speak');
    await A.click('#d-speak');
    await A.waitForFunction(() => document.getElementById('d-speak').textContent === 'Stop reading');
    await A.waitForFunction(() => document.getElementById('d-speak').textContent !== 'Stop reading', null, { timeout: 10000 });
    const s = await A.evaluate(() => window.__spoken);
    assert(s.length === 6 && s.every((x) => x.voice === 'SYNTHETIC local Khmer' && x.text.length <= 220) && s.map((x) => x.text).join(' ') === body, JSON.stringify(s.map((x) => x.text.length)));
    return s.length + ' pieces, local Khmer voice';
  });

  await step('4. Tapping again while reading stops it at once', async () => {
    await A.evaluate(() => { window.__spoken = []; window.__cancels = 0; });
    await A.click('#d-speak');
    await A.waitForFunction(() => document.getElementById('d-speak').textContent === 'Stop reading');
    await A.click('#d-speak');
    await A.waitForFunction(() => document.getElementById('d-speak').textContent !== 'Stop reading');
    await A.waitForTimeout(300);
    const r = await A.evaluate(() => ({ n: window.__spoken.length, c: window.__cancels }));
    assert(r.n < 6 && r.c >= 1, JSON.stringify(r));
    return `stopped after ${r.n} piece(s)`;
  });

  await step('5. Only a network Khmer voice on the device: nothing is spoken, the app says there is no Khmer voice (no fallback)', async () => {
    const B = await open(false);
    await B.click('#btn-settings');
    await B.waitForFunction(() => /Khmer: none/.test(document.getElementById('speak-voices').textContent));
    await B.click('#btn-speak-test');
    await B.waitForFunction(() => [...document.querySelectorAll('.toast')].some((t) => /no Khmer voice/.test(t.textContent)), null, { timeout: 5000 });
    const n = await B.evaluate(() => window.__spoken.length);
    assert(n === 0, 'spoke ' + n);
    return 'nothing spoken, explained';
  });

  await step('6. No JavaScript errors', async () => { assert(!errors.length, errors.join(' | ')); });
  await browser.close();
  console.log(`\n${passed}/${passed + failed} read-aloud steps passed`);
  process.exit(failed ? 1 : 0);
})();
