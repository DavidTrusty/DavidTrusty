# Offline Khmer TTS evaluation (4.2)

These scripts produced `docs/VOICE_QUALITY_4.2.md`. Research only: nothing here is part of the app.

Setup (Python 3.12+, any OS):

```
python -m venv venv && venv/bin/pip install onnxruntime numpy soundfile soxr torch transformers huggingface_hub
git clone https://github.com/sombochea/zio-tts && venv/bin/pip install -e ./zio-tts          # Zio's text normaliser + word splitter
git clone https://github.com/LykheangPeng/Khmer_VITs_TTS kvits-src
# models (Hugging Face): sombochea/zio-tts, Lykheang/khmer_vits_tts_v1, facebook/mms-tts-khm,
# and for scoring facebook/mms-1b-all (model.safetensors + adapter.khm.safetensors + vocabs/khm.txt)
```

Run (from a folder that has `bench/` = this folder and `models/`):

```
SENT=fleurs30.json venv/bin/python bench/zio_bench.py models/zio bench/f-zio 2 ddd_f-adt1-0002__neutral,ddd_m-adt1-0003__neutral
SENT=fleurs30.json venv/bin/python bench/torch_bench.py kvits bench/f-kvits 2 models/kvits/G_latest.pt kvits-src f-adt1-0001,m-adt1-0001
SENT=fleurs30.json venv/bin/python bench/torch_bench.py mms bench/f-mms 2 models/mms
venv/bin/python bench/asr_cer.py bench/out-human bench/f-mms bench/f-kvits bench/f-zio
```

`out-human` holds the FLEURS km_kh dev recordings of the same 30 sentences (`google/fleurs`, CC BY 4.0).

Measured on an x86 server CPU, not a phone. Battery, temperature and phone timing need a real device.
