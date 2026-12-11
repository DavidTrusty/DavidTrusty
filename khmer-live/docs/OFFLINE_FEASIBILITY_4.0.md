# Khmer Live 4.0 — offline translation, speech and OCR: feasibility report (11 December 2026)

**Question (owner, 4.0 §1, §3):** can free models translate, recognise, speak and read Khmer on an ordinary phone
or computer without internet — well enough to put in the app?

**Short answer**

| Capability | Verdict for 4.0 | Shipped |
|---|---|---|
| Offline **translation** to/from Khmer (en, zh, fr, th, vi, ja, ko) | **Not offered.** Every free model that knows Khmer is 630–900 MB (browser/ONNX form) or more, the small one is weak for Khmer by its own authors' figures, the best-known one is non-commercial. **Quality was NOT measured by us** (model download refused in this session — §1.3). | no model; an **offline layer** instead: saved phrases + cached translations, always labelled |
| Offline **speech recognition** of Khmer | Not offered (no small, reliable free Khmer recogniser known; not measured) | no |
| Offline **Khmer voice** | Only the phone's own text-to-speech, if a Khmer voice is installed; the natural voice stays online | no change |
| Offline **OCR** (Khmer, Thai) | Tesseract measured on 5 850 synthetic images: good on clean print and on a cropped line after preprocessing (Khmer ≈ 4–5 %, Thai ≈ 8 % character errors), weak on whole photos, prices and Thai numbers; **real photos not tested** → not offered yet | no (pack system ready) |
| Existing on-device OCR (ML Kit: Latin, Chinese, Japanese, Korean, Devanagari) | kept unchanged | yes (3.8) |

Kinds of evidence are kept apart: **measured here** (on this build machine), **published by the model's
authors**, **metadata** (licence, size from the Hugging Face API), **not measured**.

## 1. Offline translation

### 1.1 Candidates (metadata from the Hugging Face API, licence as on the model card)

| Model | Licence | Download (original) | Ready browser/ONNX (quantized enc + dec) | Khmer directions |
|---|---|---|---|---|
| NLLB-200 distilled 600M (Meta) | **CC-BY-NC-4.0 (non-commercial)** | 2 460 MB | 419 + 476 MB ≈ **895 MB** | all 14 |
| NLLB-200 distilled 1.3B | CC-BY-NC-4.0 | 5 483 MB | — | all 14 |
| M2M-100 418M (Meta) | MIT | 1 936 MB | 288 + 344 MB ≈ **632 MB** | all 14 |
| OPUS-MT en→mul / mul→en (Helsinki) | Apache-2.0 | 310 MB each | 52 + 60 MB ≈ **112 MB** each | en→km and km→en only (no zh/fr/th/vi/ja/ko ↔ km) |
| MADLAD-400 3B (Google) | Apache-2.0 | 11 762 MB; GGUF 4-bit 1 655 MB, 2-bit 966 MB | — | all |
| Community Khmer fine-tunes (CLAck/en-km, several NLLB-350M en-km, zh-km) | none stated or CC-BY-NC | 0.3–5.5 GB | — | some | 

Models without a stated licence cannot be used. NLLB and its fine-tunes would be acceptable only if the owner
confirms the app is never used commercially.

### 1.2 Published quality figures (the authors', not ours)
- OPUS-MT model cards (Tatoeba test): **eng→khm chrF 0.243 (BLEU 0.4)**, khm→eng chrF 0.290 (BLEU 12.2). A BLEU of
  0.4 means the English→Khmer output almost never matches a reference translation: not usable.
- NLLB and M2M-100 publish FLORES scores for many directions; we did not copy figures we could not verify here.

### 1.3 Our own measurement — not completed
A measurement harness was written (`tools/offline-mt/`: CTranslate2 int8 conversion, FLORES-200 devtest 100
sentences × 14 directions, 24 informal/movie lines incl. numbers, dates, prices and names, chrF++/BLEU, ms per
sentence at 1 and 4 threads, peak RAM, CPU-seconds as a battery proxy). FLORES-200 was downloaded. **Downloading
the model weights was refused by this session's permission check**, so no model was run and **no quality, speed or
RAM number exists from us**. `tools/offline-mt/README.md` has the exact commands to finish it (≈ 1–2 h of CPU) once
the owner allows the download.

### 1.4 Why no model is put in the app now
Even without our quality numbers, the practical limits decide it for ordinary phones:
- **Size:** the smallest multi-language model with Khmer is ≈ 632 MB to download (M2M-100) and ≈ 895 MB for NLLB;
  "packs per language" are not possible because one shared model covers all languages.
- **Memory:** running an encoder–decoder of this size inside the app (WebView/browser, WASM) needs roughly as much
  working memory as the model plus the page; on 4–6 GB phones that risks the page being killed during Live Media.
  *(Estimate from model size; not measured on a phone.)*
- **Quality:** the only small option (OPUS-MT, 112 MB) is very weak for Khmer by its own authors' figures; M2M-100
  418M is generally reported as weak for low-resource languages; NLLB is better but non-commercial and large.
- **Rule:** offline must never silently replace the online quality path (roadmap 4.0). A large download that gives
  clearly worse Khmer than the online path would mainly advertise a feature.

**Decision:** retain the online translation system; add an honest offline layer (§2). Re-evaluate when the harness
can run, or if a small, permissively licensed Khmer model appears.

## 2. What 4.0 ships for offline use (the offline layer)

- **Text translation without internet** answers only from what is already on the device, best first:
  1. **Saved phrase** — a translation the user saved, or a travel phrase translated once;
  2. **Cached translation** — the offline translation memory: earlier online answers for exactly the same text
     (Unicode-normalised, case/space/final-punctuation insensitive), same target language, same style first.
- **Every result is labelled**: *Online AI* / *Cached translation* / *Saved phrase* / (*Offline model* — reserved,
  unused in 4.0), with a note that an offline answer is an earlier translation, not a new one.
- **Nothing is invented:** an unknown text offline gets "not on this device yet; it will be translated when the
  internet is back".
- **Automatic return online:** when the browser/WebView reports the connection is back, the waiting text is sent to
  the online AI once and the label changes to *Online AI*.
- **A failed connection** while the phone thinks it is online (weak signal) falls back to the device answer after
  one attempt.
- **Privacy:** the memory is written only with translation history on (default off), never for confidential texts or
  simulated output; encrypted in the Library; **device-only** (never synchronised); ≤ 500 entries, ≤ 600 characters;
  deletable.
- **Offline languages screen** (Profile → Offline languages; also from Text translation): online/offline status,
  saved phrases, cached translations with size and Delete, camera reading on the phone, device voice note, optional
  downloads with size/progress/installed/storage/delete, the seven priority languages with their real offline status,
  and the explanation above.
- **Pack manager** (`offline/packs.ts`): downloads only from the app's own server on the user's tap, verifies the size,
  never leaves a half-installed pack, shows progress, deletes. Used only for packs that pass §3.

Tests: 9 unit tests (`app/src/offline/offline.test.ts`) and 32 browser checks (`tools/e2e-40.mjs`) — automated,
fake text service, Chromium offline emulation.

## 3. Offline OCR (Khmer, Thai)

**Measured here** (`tools/ocr-eval/`, full write-up in its README): Tesseract 5.3.4 (Apache-2.0) with `tessdata_fast` / `tessdata_best`
`khm` and `tha` (Apache-2.0), natively and as tesseract.js 7 (WASM, the browser/WebView path), on **synthetic** images only:
40 Khmer and 25 Thai lines × 3 fonts × 3 sizes × 10 variants (clean, rotation, perspective, blur, noise, JPEG, shadow, low
contrast, textured sign, a combined "camera" variant) = 5 850 images, plus 8 photo-like 1280×720 scenes.
**No real photograph was tested**: the one openly licensed real Khmer scene-text set found (EKYC khmer-ocr-benchmark, MIT,
800 iPhone photos) is on Google Drive, which this environment cannot reach; another had no licence.

| Character error rate % (fast, one line per image) | clean | shadow | textured | camera mix |
|---|---|---|---|---|
| Khmer, as is | 3.9 | 18.3 | 5.8 | **37.6** |
| Khmer, with app-side preprocessing (invert light-on-dark, even out lighting, stretch contrast) | 3.9 | 4.0 | 4.0 | **5.1** |
| Thai, as is | 8.4 | 27.2 | 13.7 | **50.6** |
| Thai, with preprocessing | 8.5 | 8.2 | 8.9 | **8.0** |

- Whole 1280×720 scenes with automatic layout: Khmer 18 % (14 of 24 lines good), Thai 54 % (10 of 24) — weak.
- Typical errors: the riel sign ៛ read as ៖/រ on every price; Muol (sign) lettering puts vowels before the consonant
  (9–11 % vs 1–2 % for Battambang/Siemreap); Thai **numbers** largely wrong (price/time/phone lines 14–31 %) while Thai words are
  0–2 %.
- Sizes (Apache-2.0): khm fast 1.45 MB, tha fast 1.07 MB (≈ 2 MB gzipped together); `best` 8 MB each and does not load in
  tesseract.js at all. The WebView path would also need the tesseract WASM core (≈ 2.9 MB) in the website.
- Speed on the build machine: one line ≈ 10 ms native / ≈ 19 ms tesseract.js; one 1280×720 scene ≈ 180 ms / ≈ 290 ms (Khmer);
  tesseract.js ≈ 120 MB working memory. A phone is slower — not measured.

**Verdict:** promising for **clean print and a cropped single line with preprocessing**; unreliable for whole photos, for
prices (៛) and for Thai numbers; **quality on real camera photos is unmeasured**. Under the owner's rule "do not add unreliable
models simply to advertise offline functionality", **no OCR pack is offered in 4.0**. The pack manager and the Offline languages
screen are ready for it. Recommended next step (4.1, with the owner's approval): run `tools/ocr-eval/eval_real.py` on the EKYC
photos (downloaded by the owner) and on 20–30 of the owner's own sign/menu photos; if Khmer stays ≲ 10 % CER on cropped lines,
ship an **Experimental** Khmer/Thai pack (tessdata_fast, ≈ 2 MB, from the app's own server) used only after the user crops a
line, with the recognised text always shown and editable, and a warning about prices and Thai numbers. Existing ML Kit reading
(Latin, Chinese, Japanese, Korean, Devanagari) and the *Other languages (AI)* online path for Khmer/Thai stay as they are.

## 4. Offline speech (not measured; from public documentation and the existing app)

| Item | Status |
|---|---|
| Khmer speech recognition offline | Whisper-family models list Khmer, but their own published error rates for Khmer are among the worst of all languages; usable sizes are 75–1 500 MB. Android's on-device recogniser offers languages through downloadable packs; whether Khmer is offered must be checked on the owner's phone (acceptance checklist). **Not added.** |
| Khmer text-to-speech offline | The natural voices (Azure `km-KH`) are online. Meta's MMS-TTS Khmer is CC-BY-NC and has no Android integration here. The phone's own engine may have a Khmer voice (Google TTS); the app already uses it as the labelled fallback. **No change.** |
| Foreign-language pronunciation offline | The phone's own TTS voices for English, Chinese, French, Thai, etc. work offline when installed; "Read the original" already uses the device voice first. **No change.** |

## 5. What would change the decision
1. Running `tools/offline-mt` and finding a model ≤ ~300 MB with chrF++ close to the online path on FLORES and on the
   informal lines (numbers, dates and names intact) under a permissive licence.
2. Android native inference (e.g. ONNX Runtime in the APK, outside the WebView) measured on the owner's phones for RAM,
   speed and battery — a new native dependency, therefore a new owner decision.
