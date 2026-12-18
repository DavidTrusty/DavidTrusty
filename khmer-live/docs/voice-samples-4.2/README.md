# Offline Khmer voice samples (4.2 research)

These files were generated on the build computer (x86 CPU, not a phone) on 18 Dec 2026 for `docs/VOICE_QUALITY_4.2.md`. Each model speaks the same four sentences from the Compare voices list. **They are synthetic speech**, not recordings of people. The four sentences are:

| id | Kind | Text |
|---|---|---|
| everyday2 | everyday | ថ្ងៃនេះ ខ្ញុំនឹងទៅផ្សារជាមួយកូនស្រីរបស់ខ្ញុំ។ |
| news1 | news | រដ្ឋាភិបាលបានប្រកាសថា ផ្លូវជាតិលេខ៥ នឹងត្រូវបើកឡើងវិញនៅសប្តាហ៍ក្រោយ។ |
| movie2 | film dialogue | ខ្ញុំមិនដែលភ្លេចអ្នកទេ ទោះបីជាយើងនៅឆ្ងាយពីគ្នាក៏ដោយ។ |
| formal1 | formal | សូមគោរពជូនចំពោះឯកឧត្តម លោកជំទាវ និងភ្ញៀវកិត្តិយសទាំងអស់។ |

| Files | Model | Voice used | Licence of the model (and therefore of these outputs' use) |
|---|---|---|---|
| `zio-female-*.ogg`, `zio-male-*.ogg` | Zio TTS v2 ONNX (`sombochea/zio-tts`, Hugging Face) | `ddd_f-adt1-0002__neutral`, `ddd_m-adt1-0003__neutral` | CC BY-SA 4.0 (code Apache-2.0). Credit: Sombochea / Zio project; training data OpenSLR 42, seanghay/km-speech-corpus, DDD-Cambodia |
| `khmer-vits-female-*.ogg`, `khmer-vits-male-*.ogg` | Khmer VITS TTS v1 (`Lykheang/khmer_vits_tts_v1`) | `f-adt1-0001`, `m-adt1-0001` | CC BY-SA 4.0. Credit: Lykheang Peng; data DDD-Cambodia khm-asr-cultural |
| `mms-*.ogg` | Meta MMS-TTS Khmer (`facebook/mms-tts-khm`) | its only voice | **CC BY-NC 4.0: non-commercial use only.** Credit: Meta AI, Massively Multilingual Speech |

How they were made:

- Default settings: noise 0.667, noise_w 0.8, speed 1.0; MMS with seed 0.
- Converted to Opus 24 kbit/s mono.
- Scripts: `tools/voice-eval/`.

The Azure (Piseth, Sreymom) and Gemini voices are **not** included: no key was used in this work. Compare them on the phone in Settings → Voice → Compare voices.
