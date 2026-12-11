// tesseract.js (WASM) speed and memory in Node, as a proxy for the browser / Android WebView path.
// usage: node bench_js.mjs NODE_PROJECT_DIR DATADIR TESSDATA_PARENT OUT.json
//   NODE_PROJECT_DIR: a folder where `npm install tesseract.js` was run (kept out of the repo)
// Language data is read from local files (langPath = a directory, gzip:false, no cache): no CDN.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [projectDir, dataDir, tessParent, outFile] = process.argv.slice(2);
const require = createRequire(join(projectDir, 'package.json'));
const Tesseract = require('tesseract.js');
const tjsVersion = require('tesseract.js/package.json').version;

const manifest = JSON.parse(readFileSync(join(dataDir, 'manifest.json'), 'utf8'));
const scenes = JSON.parse(readFileSync(join(dataDir, 'scenes', 'scenes.json'), 'utf8'));

let peak = 0;
const sampler = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 20);
const mb = (b) => Math.round(b / 1048576);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const norm = (s) => s.normalize('NFC').split(/\s+/).filter(Boolean).join(' ');
function lev(a, b) {
  a = [...a]; b = [...b];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1])));
    prev = cur;
  }
  return prev[b.length];
}

const result = { tesseract_js: tjsVersion, node: process.version, runs: {} };
for (const lang of ['khm', 'tha']) {
  const sample = manifest.filter((m) => m.lang === lang && (m.variant === 'clean' || m.variant === 'camera'))
    .filter((_, i) => i % 9 === 0).slice(0, 40);
  for (const model of ['fast', 'best']) {
    if (model === 'best') {
      // Observed with tesseract.js 7.0.0 in Node 22: the float tessdata_best models abort the WASM core
      // ("missing function: tesseract::DotProductSSE"); tesseract.js uses integer models. Run it in a
      // child process so the abort is recorded instead of killing this benchmark.
      const { spawnSync } = await import('node:child_process');
      const code = `const T=require('tesseract.js');(async()=>{const w=await T.createWorker('${lang}',1,{langPath:${JSON.stringify(join(tessParent, 'tessdata_best'))},gzip:false,cacheMethod:'none'});const r=await w.recognize(${JSON.stringify(join(dataDir, sample[0].path))});console.log('OK',r.data.text.trim());await w.terminate();})()`;
      const r = spawnSync(process.execPath, ['-e', code], { cwd: projectDir, encoding: 'utf8', timeout: 120000 });
      const msg = `${r.stdout}${r.stderr}`.split('\n').find((l) => /OK|Aborted|Error/.test(l)) || `exit ${r.status}`;
      result.runs[`${lang}_best`] = { status: r.status === 0 ? 'ok' : 'failed', message: msg.slice(0, 200) };
      console.log(`${lang}_best`, JSON.stringify(result.runs[`${lang}_best`]));
      continue;
    }
    peak = process.memoryUsage().rss;
    const base = process.memoryUsage().rss;
    const t0 = performance.now();
    const worker = await Tesseract.createWorker(lang, 1, {
      langPath: join(tessParent, `tessdata_${model}`), gzip: false, cacheMethod: 'none',
    });
    const initMs = performance.now() - t0;
    await worker.setParameters({ tessedit_pageseg_mode: '7' });
    const lineMs = []; let e = 0; let n = 0;
    for (const m of sample) {
      const t = performance.now();
      const { data } = await worker.recognize(join(dataDir, m.path));
      lineMs.push(performance.now() - t);
      const truth = norm(m.text).replace(/ /g, ''); const ocr = norm(data.text).replace(/ /g, '');
      e += lev(truth, ocr); n += [...truth].length;
    }
    await worker.setParameters({ tessedit_pageseg_mode: '3' });
    const sceneMs = [];
    for (const s of scenes.filter((x) => x.lang === lang)) {
      const t = performance.now();
      await worker.recognize(join(dataDir, s.path));
      sceneMs.push(performance.now() - t);
    }
    await worker.terminate();
    const key = `${lang}_${model}`;
    result.runs[key] = {
      init_ms: Math.round(initMs),
      lines: sample.length, line_ms_median: Math.round(median(lineMs)),
      line_sample_cer_nospace: +(e / n).toFixed(4),
      scenes: sceneMs.length, scene_1280x720_ms_median: Math.round(median(sceneMs)),
      process_rss_before_mb: mb(base), process_peak_rss_mb: mb(peak),
    };
    console.log(key, JSON.stringify(result.runs[key]));
  }
}
clearInterval(sampler);
writeFileSync(outFile, JSON.stringify(result, null, 1));
