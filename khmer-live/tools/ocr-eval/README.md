# Offline Tesseract OCR for Khmer and Thai: evaluation (4.0)

This folder holds a measurement only. Nothing in the app was changed. The question was whether free, offline
Tesseract (Apache-2.0) with the `khm` and `tha` language data can read Khmer and Thai text from camera photos
well enough for the Camera and image section. The app uses Google ML Kit on Android for other scripts, and ML Kit
has neither Khmer nor Thai.

> **Read this first.** Every accuracy figure below comes from **synthetic** images: lines rendered with real
> fonts, then degraded to imitate a phone camera. **No real photograph was tested.** None that is openly licensed
> and has ground truth could be reached from the test machine (see "Real photographs"). Synthetic results are an
> upper bound. Real signs have other fonts, glare, curvature, motion blur and clutter. The speeds come from a shared
> 4-core x86 cloud VM, not from a phone.

Run on 2026-12-11. Machine: shared cloud VM with 4 × Intel Xeon 2.1 GHz cores (AVX-512) and 15 GB RAM.
Software: Tesseract 5.3.4 (Ubuntu 24.04 package `tesseract-ocr`), tesseract.js 7.0.0 in Node 22.

## Files

| File | What it is |
|---|---|
| `lines.py` | Ground truth: 40 Khmer lines and 25 Thai lines (signs, menu items with prices, notices, sentences full of coeng/vowel signs, Khmer/Thai and Latin digits), fonts, sizes, variants |
| `gen.py` | Renders the line test set: each line in 3 fonts (rotating over 4 per language) × 3 sizes (24/36/56 px) × 10 variants |
| `scenes.py` | Renders 1280×720 photo-like scenes, each with 2 signs and a menu board, for the speed test and a page-level check |
| `eval.py` | Runs the Tesseract CLI over the set and computes CER, word accuracy and failure modes. Also holds the post-processing (`FIXES`) and the preprocessing (`preprocess`) that were evaluated |
| `bench_native.py` | Native Tesseract speed (line images, full scenes) and memory |
| `bench_js.mjs` | tesseract.js (WASM) speed and memory in Node, standing in for the browser / Android WebView path. Language data comes from local files, no CDN |
| `eval_real.py` | The same metrics for a folder of **real** photos (image + `.txt`, or LabelMe JSON such as the EKYC benchmark). Only smoke-tested on synthetic files |
| `assemble.py` | Builds `results-4.0.json` from the raw outputs |
| `real_images.json` | What was searched for real photos, and why nothing was used |
| `results-4.0.json` | All results: per configuration, variant, font, size and category, plus failure modes, misread examples, speeds and traineddata sizes, hashes and licences |
| `examples/` | 9 sample images from the synthetic set (clean, camera mix, textured sign, shadow, perspective, 1280×720 scenes) |

### Reproduce

```bash
sudo apt-get install -y tesseract-ocr fonts-khmeros fonts-noto-core fonts-noto-extra fonts-thai-tlwg libraqm0
W=/some/scratch/dir; mkdir -p $W/tessdata_fast $W/tessdata_best
for v in fast best; do for l in khm tha eng; do
  curl -sSfL -o $W/tessdata_$v/$l.traineddata https://raw.githubusercontent.com/tesseract-ocr/tessdata_$v/main/$l.traineddata
done; done
python3 gen.py $W/data && python3 scenes.py $W/data          # Pillow with raqm is required (correct Khmer/Thai shaping)
python3 eval.py $W/data $W $W/eval.json                       # about 10 minutes on 4 cores
python3 bench_native.py $W/data $W $W/bench_native.json
(cd $W && mkdir -p tjs && cd tjs && npm init -y && npm install tesseract.js@7.0.0)
node bench_js.mjs $W/tjs $W/data $W $W/bench_js.json
python3 assemble.py $W/eval.json $W/bench_native.json $W/bench_js.json $W results-4.0.json
# real photos, once you have some:  python3 eval_real.py FOLDER $W/tessdata_fast khm --preprocess
```

## Language data: sizes and licence

| File | Size | gzip -9 | Licence |
|---|---|---|---|
| tessdata_fast `khm.traineddata` | 1.45 MB | 1.08 MB | Apache-2.0 |
| tessdata_fast `tha.traineddata` | 1.07 MB | 0.90 MB | Apache-2.0 |
| tessdata_best `khm.traineddata` | 8.10 MB | 7.52 MB | Apache-2.0 |
| tessdata_best `tha.traineddata` | 7.61 MB | 7.23 MB | Apache-2.0 |

Sources: github.com/tesseract-ocr/tessdata_fast and tessdata_best (each repository has an Apache-2.0 `LICENSE`).
The SHA-256 hashes are in `results-4.0.json`. Tesseract and tesseract.js / tesseract.js-core are also Apache-2.0.

**Finding:** for `khm` and `tha`, *fast* has the same network as *best* converted to integers
(`lstmtraining --convert_to_int` on the best model gives the same architecture and component sizes as the fast
file). That explains why the two scored almost the same here: within 0.3 CER points on clean and on preprocessed
images, and at most 2.4 points apart on the unpreprocessed camera mix, where both fail. *best* is 5–7 times larger
and buys nothing. tesseract.js 7 also **cannot load the float *best* models**: the WASM core aborts with
`missing function: tesseract::DotProductSSE`.

## Test set and metrics

Khmer: 40 lines × 3 fonts × 3 sizes = 360 images per variant. Thai: 25 × 3 × 3 = 225. 5 850 line images in total.
- Khmer fonts: Khmer OS Battambang, Khmer OS Siemreap, Noto Sans Khmer Bold, and **Khmer OS Muol Light** (the
  decorative Muol style used on many shop and government signs).
- Thai fonts: Noto Sans Thai Regular/Bold, Loma, Kinnari.

Variants:
- `clean`: black on white.
- `rotate`: ±1.5–5°.
- `perspective`.
- `blur`: Gaussian, σ = 0.035 × size.
- `noise`: Gaussian, σ = 20.
- `jpeg60`.
- `shadow`: lighting gradient down to 45 % plus a soft dark blob.
- `lowcontrast`: grey 118 text on grey 172.
- `textured`: coloured, wood/brushed sign backgrounds, often light text on dark.
- `camera`: a realistic mix of tinted paper, ±3° tilt, perspective, mild blur, shading, noise and JPEG q60.

CER is the Levenshtein distance on Unicode NFC code points divided by the length of the truth. The tables use
**`cer_fixed`**: spaces are removed (Khmer and Thai do not separate words with spaces, and Tesseract inserts spurious
ones), and then a few safe, lossless clean-ups an app would apply anyway are made, because Tesseract emits sequences
that look identical but that NFC does not compose:
- Khmer េ+ា → ោ and េ+ី → ើ;
- Thai ํ+า → ำ and เ+เ → แ;
- zero-width spaces are dropped.

The raw `cer` and `cer_nospace` figures are in the JSON. They are within about 0.5 points for Khmer, and about
2 points higher for Thai because of ำ. Word accuracy (1 − token WER) is computed only on lines whose truth contains
spaces.

## Results: CER % on line images (lower is better)

`psm 7` = one text line, `psm 6` = one block. In the `options` column:
- `default` = Tesseract's global Otsu binarisation;
- `Sauvola` = `-c thresholding_method=2`;
- `preprocess` = the app-side step in `eval.py`. It turns the image to grey, detects light-on-dark text from the
  skew of (image − local background) and inverts it, divides by a max-filter + blur background estimate (flat
  field), and stretches the contrast. This is easy to do in a canvas or on Android.

| lang | model | psm | options | clean | rotate | persp. | blur | noise | jpeg60 | shadow | low contrast | textured | **camera** |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| khm | fast | 7 | default | 3.9 | 4.6 | 6.1 | 3.9 | 4.0 | 4.1 | 18.3 | 3.9 | 5.8 | **37.6** |
| khm | fast | 6 | default | 5.5 | 5.3 | 7.4 | 4.1 | 5.2 | 5.5 | 19.8 | 5.6 | 8.5 | 35.3 |
| khm | fast | 7 | Sauvola | 4.0 | 4.4 | 6.1 | 3.8 | 4.0 | 4.0 | 4.3 | 40.0 | 43.8 | 5.4 |
| khm | fast | 7 | **preprocess** | 3.9 | 4.7 | 6.2 | 3.9 | 3.9 | 4.0 | 4.0 | 3.8 | 4.0 | **5.1** |
| khm | best | 7 | default | 3.9 | 4.4 | 5.9 | 3.9 | 3.9 | 4.0 | 17.9 | 3.9 | 5.8 | 35.2 |
| khm | best | 7 | preprocess | 3.9 | 4.7 | 6.0 | 3.9 | 3.9 | 4.0 | 4.0 | 3.8 | 4.0 | 4.9 |
| khm+eng | fast | 7 | default | 5.6 | | | | | | | | | 39.8 |
| tha | fast | 7 | default | 8.4 | 9.6 | 8.3 | 6.8 | 8.4 | 8.6 | 27.2 | 8.2 | 13.7 | **50.6** |
| tha | fast | 6 | default | 10.7 | 11.0 | 9.7 | 8.6 | 11.1 | 10.8 | 30.2 | 10.7 | 15.1 | 55.3 |
| tha | fast | 7 | Sauvola | 8.3 | 9.6 | 8.0 | 6.9 | 8.2 | 8.3 | 8.8 | 57.1 | 57.4 | 8.6 |
| tha | fast | 7 | **preprocess** | 8.5 | 9.3 | 8.4 | 7.3 | 8.1 | 8.4 | 8.2 | 8.2 | 8.9 | **8.0** |
| tha | best | 7 | default | 8.1 | 9.7 | 8.4 | 6.7 | 8.1 | 8.3 | 25.4 | 8.2 | 12.1 | 49.7 |
| tha | best | 7 | preprocess | 8.1 | 9.7 | 8.4 | 7.1 | 8.0 | 8.4 | 8.3 | 8.2 | 8.7 | 7.8 |
| tha+eng | fast | 7 | default | 8.4 | | | | | | | | | 52.4 |

(`preprocess + Sauvola` and `best psm 6` are in the JSON and close to the rows shown.)

Lines read exactly, and word accuracy, with tessdata_fast, psm 7 and preprocessing:

| | Khmer clean | Khmer camera | Thai clean | Thai camera |
|---|---|---|---|---|
| CER (after fixes) | 3.9 % | 5.1 % | 8.5 % | 8.0 % |
| lines exactly right | 68 % | 61 % | 72 % | 66 % |
| word accuracy (lines with spaces) | 74 % | 69 % | 66 % | 64 % |

Breakdown (fast, psm 7, preprocess; clean → camera CER):
- **Khmer by font:**
  - Battambang 1.1 → 1.4 %
  - Siemreap 1.5 → 2.0 %
  - Noto Sans Bold 3.7 → 5.8 %
  - **Muol Light 9.3 → 11.1 %**
- **Khmer by category:**
  - signs 2.3 → 2.4 %
  - sentences 2.5 → 4.0 %
  - notices 2.7 → 4.1 %
  - digits line 1.5 → 2.4 %
  - **menu with prices 10.2 → 11.7 %**
- **Thai by category:**
  - signs 1.3 → 2.3 %
  - sentences 0.3 → 0.7 %
  - **notices with times 14.3 → 11.7 %**
  - **menu 14.5 → 14.0 %**
  - **phone number in Thai digits 31 → 28 %**

Text size (24/36/56 px) made little difference.

### Common failure modes (from the edit operations in `results-4.0.json`)

- **Without preprocessing, uneven light destroys the result.** Tesseract's global threshold blacks out the shaded part
  of the line. Khmer `camera` falls to 35–38 % CER. The errors are deletions of whole stretches of text, and 215 of
  639 coeng signs are lost with them. Sauvola alone fixes shadows but breaks low-contrast and light-on-dark signs
  (40–57 %). The simple preprocessing above fixes all three in this synthetic set. **Any integration must
  preprocess.**
- **Khmer riel sign ៛** is read as ៖ or រ in every price line, in all fonts. That causes most of the Khmer menu error.
  The number itself is read correctly.
- **Khmer pre-base vowels in visual order** with the Muol font: េ ែ ៃ are output before the consonant, as in
  `ច្រកេចញ` for `ច្រកចេញ` and `ផ្លូវេលខ` for `ផ្លូវលេខ`. This changes the word and would mislead the translator.
  The same error appears on the full scenes. Split vowels (េ+ា for ោ) also occur, and the safe fix repairs them.
- Khmer **ុ/ូ confusion** in Noto Sans Bold (`កម្ពូជា`), and occasional consonant confusions: ច/ប, ធ/ជ, គ/អ.
  Coeng on clean text was rarely lost (6 insertions, no deletions in 639).
- **Latin digits inside Khmer lines** are sometimes turned into Khmer ០ (`$1.50` → `០០.០០`). Adding English
  (`khm+eng`) made things worse (5.6 % against 3.9 % clean). Khmer digits ០–៩ were read well (digits line 1.5 %).
- **Thai: Latin digits are mostly unreadable by the `tha` model in Noto Sans Thai.** `120` came out as `ปีปิปี`
  and `08:30` as garbage. `tha+eng` did not help. Thai digits were also misread: `๔๕๖๗` → `๕๕๒`, `๖๐` → `๒๐`.
  Prices, opening hours and phone numbers are therefore unreliable.
- Thai ำ is output as ํ+า, which the safe fix repairs, or loses its ring (`น้ำ` → `น้า`, in Loma and Kinnari). Thai
  words without digits were close to perfect: signs 1.3 %, sentences 0.3 %.

### Full 1280×720 scenes (4 per language, two signs + a menu board, mixed dark and light panels)

Per truth line, the best match among the output lines (no spaces):

| | Khmer fast | Khmer best | Thai fast | Thai best |
|---|---|---|---|---|
| psm 3 (automatic layout), mean line CER | 18 % | 21 % | 54 % | 55 % |
| psm 3, lines with CER ≤ 10 % | 14/24 | 12/24 | 10/24 | 9/24 |
| psm 11 + inverted copy pooled, mean line CER | 11 % | 11 % | 23 % | 23 % |
| psm 11 + inverted, lines with CER ≤ 10 % | 19/24 | 19/24 | 14/24 | 15/24 |

Tesseract's page layout analysis misses whole light-on-dark panels: in one Thai scene only 1 of 6 lines was found.
On a whole picture with mixed signs, many lines are missed or garbled. A real integration needs text detection or a
user crop, followed by line OCR with preprocessing. "+ inverted" doubles the time, and its order-free pooling is
slightly optimistic.

## Speed and memory (shared 4-core x86 VM; a phone's ARM cores will be several times slower: measure on the device)

Native Tesseract 5.3.4, one thread (`OMP_THREAD_LIMIT=1`):

| | khm fast | khm best | tha fast | tha best |
|---|---|---|---|---|
| process start + model load | 22 ms | 43–45 ms | 23 ms | 45 ms |
| one line image (about 230×80 px), new process | 26 ms | 54 ms | 26 ms | 51 ms |
| one line image, model already loaded | 9–11 ms | 18–19 ms | 9 ms | 16–17 ms |
| 1280×720 scene, psm 3, without start-up | 169–180 ms | 257–270 ms | 79–89 ms | 96–111 ms |
| 1280×720 scene with 4 threads | 172–190 ms | 196–204 ms | 90–95 ms | 74–96 ms |
| peak RSS | 26–34 MB | 39 MB | 26–33 MB | 38–39 MB |

tesseract.js 7.0.0 (WASM, Node 22; the relaxed-SIMD LSTM-only core was picked automatically), fast models from
local files:

| | khm fast | tha fast |
|---|---|---|
| worker creation + model load | 108 ms | 94 ms |
| one line image (median of 40) | 19 ms | 18 ms |
| 1280×720 scene, psm 3 (median of 4) | 286 ms | 136 ms |
| peak process RSS (Node itself is about 50 MB) | 172 MB | 169 MB |
| best (float) models | **abort** (`DotProductSSE` missing) | **abort** |

WASM was about 1.5–2× slower than native, and its memory was dominated by the WASM heap. For the WebView path
the app would also have to bundle tesseract.js-core: about 2.9 MB of `.wasm` plus an 89 KB loader per build.
Node 22 supports relaxed SIMD, so that build was used. A WebView without relaxed SIMD would load the plain-SIMD build
instead, so ship both builds or test on the device. The core was not downloaded from a CDN in this test.

## Real photographs

**None tested.** Searched on GitHub and Hugging Face (details in `real_images.json`):
- **EKYCSolutions/khmer-ocr-benchmark-dataset** (MIT) describes 2 × 400 iPhone 13 photos of printed Khmer scene
  text (good and low light) with labels. It is the right real-photo benchmark, but the images are on Google Drive,
  which this environment cannot reach.
- **SoyVitou/Khmer-Text-Detection-0.2k** has about 200 Khmer scene images with transcriptions but **no licence**,
  so it was not used.
- Other sets were synthetic, gated, documents with maths, or unlicensed.
- No Thai real-photo set was searched in depth.

**Next step:** download EKYC Level 2 by hand, then run
`python3 eval_real.py <folder> <tessdata_fast> khm --preprocess`. Do this, and a test on the owner's phone,
before any quality label is shown.

## Verdict

**Khmer**
- (a) **Clean printed text: usable.** CER is about 4 % overall and 1–2 % in ordinary text fonts (Battambang,
  Siemreap). Two thirds of lines are exactly right, and the remaining errors usually leave the line understandable.
  Exceptions are decorative Muol lettering (about 9–11 %, with vowel-order errors that change words) and the riel
  sign.
- (b) **Camera photos of signs and menus: promising, not proven.** With app-side preprocessing, the synthetic camera
  mix stays at about 5 % CER for a single cropped line. Without it, CER is 35–38 %. A whole picture with automatic
  layout gives about 11–18 % CER and misses some lines. Real photos (glare, curved or embossed letters, motion blur,
  handwriting-like shop lettering) will be worse by an amount that has **not** been measured.

**Thai**
- (a) **Clean printed text: good for words, poor for numbers.** Words and sentences are at about 0–2 % CER, but
  Latin and Thai digits fail often (14–31 % CER on price, time and phone lines). The overall figure is about 8 %.
- (b) **Camera photos:** the same picture as Khmer. Single cropped lines with preprocessing reach about 8 %, but
  whole-picture layout is weak (about 23 % even with the inverted pass). Prices and times are unreliable.

**Recommendation.** Offering Tesseract as an **optional, downloadable "Khmer / Thai text reading" pack** is
reasonable, under these conditions:
- Use **tessdata_fast** only:
  - `khm` 1.45 MB (1.08 MB gzipped) and `tha` 1.07 MB (0.90 MB gzipped);
  - *best* is 5–7× larger, no better here, and does not load in tesseract.js;
  - the WebView path also needs the tesseract.js-core WASM (about 3 MB);
  - per rule 28, serve the files from the app's own server, size- and hash-checked, with the Apache-2.0 notice.
- Always apply the **preprocessing** and the **safe output fixes** measured here. Prefer a **user crop or a line
  detector** with psm 7 over whole-picture psm 3.
- Show an **honest label**, for example "Experimental: reads clear printed Khmer/Thai; signs and menus may contain
  mistakes; numbers in Thai and the ៛ sign are often wrong". Always show the recognised text so the user can
  correct it before translating.
- **Do not claim** Khmer or Thai camera OCR quality in release notes until two things have been done: the EKYC real
  photos are measured with `eval_real.py`, and the pack is run on the owner's phone for speed and accuracy
  (CLAUDE.md rule 26). Not evaluated: native Android bindings (for example a Tesseract Android library), the
  battery cost, and the time on ARM.
