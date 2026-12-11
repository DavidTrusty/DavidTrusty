# Separation feasibility benchmark (3.9)

Measures free local dialogue/music separation methods on a desktop CPU (the build container).
It is **not** a phone or browser measurement. Results and conclusions: `docs/PERFORMANCE_FEASIBILITY_3.9.md`.

- Speech: eSpeak-NG (synthetic but real formant speech), English and Mandarin, male- and female-sounding voices.
- Music: synthetic chords, a melody in the voice band, drums (generated in `bench.py`).
- Metric: SI-SDR of the processed signal against the clean speech, compared with the unprocessed mix.

Models (downloaded for measuring only, **not** shipped or committed):
- DTLN `model_1.onnx`, `model_2.onnx` — https://github.com/breizhn/DTLN (MIT)
- UVR MDX-Net `UVR_MDXNET_KARA.onnx`, `Kim_Vocal_2.onnx` — https://github.com/TRvlvr/model_repo/releases (licence for redistribution not checked; measured only)

```bash
python3 -m venv venv && ./venv/bin/pip install numpy scipy onnxruntime psutil
mkdir models   # put the four .onnx files here
./venv/bin/python -I bench.py        # all methods
./venv/bin/python -I dtln_fix.py     # DTLN only, plus clean speech through DTLN
./venv/bin/python -I rss.py dtln|kara|kim|kara1   # memory per model, one process each
```
