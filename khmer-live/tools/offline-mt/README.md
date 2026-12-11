# Offline machine translation for Khmer: measurement (4.0 research)

**Status (2026-12-11): INCOMPLETE. No model was run, so this folder contains no quality or speed numbers.**
Downloading the model weights was refused in the session (see "What happened"). The licence and
size data below comes from the Hugging Face API only. The scripts are written and syntax-checked,
but they have **not** been run end to end.

Nothing here changes the app. It is research only.

## What happened
- The FLORES-200 devtest download worked (dl.fbaipublicfiles.com).
- Hugging Face now redirects every weight file to `us.aws.cdn.hf.co`. The session's network
  allowlist did not include that host. The owner approved adding it to the environment.
- The next download attempt was then refused by the session's permission classifier
  ("Unauthorized Access"). The download was not retried any other way. It needs the owner's
  explicit go-ahead.

## Candidates (from the HF API: licence copied from the model card metadata)
| model | licence | fp32 download | Khmer directions |
|---|---|---|---|
| facebook/nllb-200-distilled-600M | `cc-by-nc-4.0` | 2460.5 MB | all 14 |
| facebook/nllb-200-distilled-1.3B | `cc-by-nc-4.0` | 5482.9 MB | all 14 |
| facebook/m2m100_418M | `mit` | 1935.8 MB | all 14 (`km`) |
| Helsinki-NLP/opus-mt-en-mul | `apache-2.0` | 310.3 MB | en→km only (`>>khm<<`). Card's own Tatoeba eng-khm score: BLEU 0.4 / chrF 0.243 |
| Helsinki-NLP/opus-mt-mul-en | `apache-2.0` | 310.4 MB | km→en only. Card's own Tatoeba khm-eng score: BLEU 12.2 / chrF 0.290 |
| google/madlad400-3b-mt (not downloaded) | `apache-2.0` | 11761.6 MB safetensors, 2,940,374,016 params; GGUF q4k 1654.6 / q3k 1264.1 / q2k 965.5 MB | 400+ languages |

Found by searching the HF API and recorded only (not run): CLAck/en-km (no licence, 318.5 MB),
lyfeyvutha/nllb_350M_en_km_v10 (`cc-by-nc-4.0`, 1402 MB), lyfeyvutha/nllb-200-distilled-350M_en-km_v2
(no licence), yonyou-sg/nllb-zh-khmer-100k (no licence, 5.5 GB), cheahour/khmer-translation-v2.3
(no licence, 3.0 GB). The Akkhara models (`apache-2.0`) turn romanised Khmer into Khmer script.
They do not translate.

Ready-made browser ONNX versions exist. Quantized encoder + merged decoder sizes:
Xenova/nllb-200-distilled-600M 419.1 + 475.5 MB (`cc-by-nc-4.0`); Xenova/m2m100_418M 287.9 + 344.1 MB;
Xenova/opus-mt-en-mul and opus-mt-mul-en 52.4 + 59.8 MB each (no licence in the card metadata;
the base models are MIT / Apache-2.0). Full list: `results-4.0.json`.

## Licence implications (no measurement needed)
- NLLB-200 (and its derivatives) is **non-commercial** (CC-BY-NC-4.0). It is acceptable only if
  the owner confirms the app is not used commercially.
- M2M100 (MIT), OPUS-MT (Apache-2.0) and MADLAD-400 (Apache-2.0) permit commercial use.
- Models with no stated licence cannot be used.

## How to finish the measurement (once downloads are allowed)
Run everything with the scratch dir `S` outside the repo, and keep at most about 8 GB there.
`fetch_convert.py` deletes the fp32 weights after converting them.
```bash
pip install ctranslate2 sentencepiece transformers sacrebleu huggingface_hub psutil torch
S=/path/to/scratch/offline-mt   # FLORES extracted into $S/flores
for m in nllb-600m m2m100-418m opus-en-mul opus-mul-en nllb-1.3b; do
  python3 -I fetch_convert.py $m $S
  python3 -I run_eval.py $m $S 4 2                 # quality + 4-thread timing, beam 2
  python3 -I run_eval.py $m $S 1 2 --speed-only    # 1-thread timing (en→km, km→en)
  python3 -I run_eval.py $m $S 4 1 --speed-only    # greedy timing
done
python3 -I score.py $S     # → results-4.0.json (chrF++ word_order=2, BLEU flores200/13a, flags)
```
`samples-4.0.md` (10 FLORES sentences each for en→km, zh→km, km→en, plus the 24 informal lines)
has not been written, because no model produced any output. A human still has to read the Khmer
outputs for hallucination, copied text, wrong script, repetition and lost numbers, dates, prices
and names.

When reporting results, note that the machine is a 4-core x86 cloud VM that may be shared with
other jobs, that phone ARM cores are usually 2–4× slower per thread, and that battery was not
measured (CPU-seconds per sentence is only a proxy).

## Verdict per direction
**None.** Nothing was measured, so no direction can be called "usable offline", "gist only" or
"not reliable". The only evidence is the OPUS-MT model cards' own Tatoeba scores (eng→khm
chrF 0.243, khm→eng chrF 0.290), which suggest those two small models are weak for Khmer. That
is the authors' figure, not ours.
