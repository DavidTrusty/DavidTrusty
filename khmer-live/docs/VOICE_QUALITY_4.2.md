# Khmer voice quality comparison — 4.2 (18 Dec 2026)

What was measured, how, and on what. **Nothing here was measured on a phone. No real Azure or Gemini request was made**: no key was used in this work. Sound quality as a listener hears it is your father's judgement: use Settings → Voice → Compare voices on his phone.

## 1. Candidates

| Voice | Kind | Male / female | Runs | Licence | Status in 4.2 |
|---|---|---|---|---|---|
| **Azure** `km-KH-PisethNeural` / `km-KH-SreymomNeural` | Cloud neural | Piseth (male), Sreymom (female) | Microsoft's servers; the phone gets a 10-minute token | Microsoft terms; free tier F0 = 0.5 million characters a month per resource | **Default, first in order.** Your father's test found these the most comfortable. |
| **Gemini TTS** `gemini-3.8-flash-tts`, `gemini-3.8-flash-lite-tts` | Cloud generative | 30 prebuilt voices with no gender labels: the user picks which one is "male" and which "female" | Google's servers, through `api/voice.php` | Google's free tier ("Free of charge"); free-tier text **may be used by Google to improve its products** | Second in order, Live media only, free tier only. **Not heard or measured**: Khmer is on Google's supported-language list, but quality is unknown until your father listens. |
| Meta MMS-TTS Khmer | Offline VITS | **One voice only** | Would run on the phone | **CC BY-NC 4.0 (non-commercial only)** | Research only |
| Khmer VITS TTS v1 (Lykheang) | Offline VITS, 10 voices | 4 female, 6 male | Would run on the phone | Model CC BY-SA 4.0, code MIT. The training dataset (DDD-Cambodia khm-asr-cultural) is gated on Hugging Face, so its own licence could not be read | Research only |
| Zio TTS v2 | Offline VITS, 23 voices | Several of each | Would run on the phone (ONNX provided) | CC BY-SA 4.0, code Apache-2.0 | Research only |
| Device voice | Phone's own text-to-speech | One voice | On the phone | — | Always last |

Sources:
- Model and licence facts: Hugging Face model cards and API, read 18 Dec 2026.
- Gemini facts: Google's speech-generation, models and pricing pages, read 18 Dec 2026.
- Azure facts: Microsoft's pricing, quotas and language-support pages, read 18 Dec 2026.

## 2. Pronunciation accuracy (automatic, a proxy)

**Method.**
- Every offline model read the **same 30 sentences** from Google's FLEURS Khmer dev set (CC BY 4.0). Those sentences have human recordings, used as the baseline.
- Meta's MMS-1b-all speech recogniser, with its Khmer adapter, wrote down what it heard. We counted the share of Khmer letters it got wrong (character error rate, CER).
- A lower CER means easier to understand. Spaces, punctuation and digits are ignored.
- The recogniser itself makes mistakes, so the human recordings show its floor.

| Voice | Sentences | Mean CER | Median CER |
|---|---:|---:|---:|
| **Human speakers (FLEURS recordings)** | 30 | **11.6 %** | 9.6 % |
| MMS-TTS Khmer (one voice) | 30 | 24.5 % | 25.6 % |
| Khmer VITS, female `f-adt1-0001` | 30 | 25.8 % | 25.2 % |
| Khmer VITS, male `m-adt1-0001` | 30 | 33.5 % | 33.0 % |
| Zio, female `ddd_f-adt1-0002` | 30 | 60.0 % | 59.6 % |
| Zio, male `ddd_m-adt1-0003` | 30 | 62.3 % | 61.1 % |

The short Compare-voices sentences (everyday / news / film / formal) gave the same ranking:

| Voice | Sentences | Mean CER |
|---|---:|---:|
| MMS | 8 | 18.6 % |
| Khmer VITS | 16 | 34.6 % |
| Zio | 24 | 69.7 % |

**Check of the method.**
- Zio's **own published samples** (made by its author) score 44–70 % as well. Zio's low score is therefore the model, not our setup. Its model card calls it "a research release … some mispronunciations".
- The recogniser belongs to the same MMS family as MMS-TTS, which may favour MMS a little.

**Reading.**
- Every offline voice makes **two to five times** the errors of a human reading the same text.
- The listener would hear noticeably wrong words in many sentences.
- That is not good enough to be the voice of hours of translation for your father, and certainly not a replacement for Piseth/Sreymom.

Azure and Gemini could not be put through the same test without a key. They can be: run `tools/voice-eval/asr_cer.py` on their recordings of the FLEURS sentences.

## 3. Speed and size (build computer: x86 server CPU, NOT a phone)

| Voice | Download | Seconds of computing per second of speech, 1 thread | 2 threads | Time to first sound, first sentence, 2 threads | Peak memory of the test process |
|---|---:|---:|---:|---:|---:|
| Zio (ONNX Runtime) | 121 MB (`zio-tts.onnx`) | 0.58 | 0.31 | 0.8 s | 480 MB (includes Python and the Khmer word splitter) |
| Khmer VITS (PyTorch) | 159 MB (`G_latest.pt`) | 0.59 | 0.35 | — | ≈ 1.5 GB (mostly PyTorch itself) |
| MMS (PyTorch) | 145 MB (`model.safetensors`) | 0.48 | 0.27 | 0.9 s | ≈ 1.5 GB (mostly PyTorch itself) |

- VITS models make a whole sentence before the first sound. A phone core is typically 2–4 times slower than this server core, which would put them near or **above** real time on one thread, with 1–3 s before each sentence starts. **This is an expectation, not a measurement.**
- Battery use, temperature, phone memory and performance during continuous translation were **not measured**: no phone was available.
- **Android runtime.** ONNX Runtime for Android 1.32.0 (Maven) adds a 36 MB native library for 64-bit ARM phones alone (59 MB package across four phone types). A reduced custom build could be much smaller but must be compiled from source.
  - **Not integrated.** It is not worth it for voices that fail §2. The models themselves would be downloaded on the user's tap from the app's own server, never bundled in the APK (rule 28).

## 4. Decision for 4.2

- **No offline Khmer voice is shipped in 4.2.** All three mispronounce far more than a human reading, and their timing on a phone is unproven.
  - MMS also has one voice only, which breaks male/female matching, and its licence is non-commercial.
  - Zio is clearly the weakest today.
- The **Smart Voice Manager keeps a `local` slot**. A voice pack can be added later without changing the routing.
- **The most promising for a later trial is Khmer VITS, female voice** (25.8 % CER, close to MMS, with real male and female voices, CC BY-SA). A 4.3 trial would:
  1. export it to ONNX;
  2. measure first-sound time, battery and temperature on your father's own phone during a one-hour session;
  3. ship it only as an optional, clearly labelled experimental download.
- **Listen yourself.** `docs/voice-samples-4.2/` holds four sentences from each offline voice (Opus files, playable on any phone). If your father finds one acceptable, that changes the decision; the numbers above are only a proxy.

## 5. Reproduce

```
tools/voice-eval/zio_bench.py     # ONNX Runtime timing + audio
tools/voice-eval/torch_bench.py   # MMS / Khmer VITS timing + audio (PyTorch)
tools/voice-eval/asr_cer.py       # CER with MMS-1b-all (khm adapter)
tools/voice-eval/sentences.json   # the 8 Compare-voices sentences
tools/voice-eval/fleurs30.json    # the 30 FLEURS sentences (CC BY 4.0)
tools/voice-eval/results/         # every number in this report
```

Models are downloaded from Hugging Face by the scripts' user, not stored in the repository.
