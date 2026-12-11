#!/usr/bin/env python3
"""Download one HF checkpoint into the scratch folder, convert it to CTranslate2 int8,
record the converted size, then delete the fp32 checkpoint.

Usage: python3 -I fetch_convert.py <model-key> <scratch-dir>
Model keys are defined in MODELS below. Nothing is written inside the repo.
"""
import json, os, shutil, subprocess, sys

MODELS = {
    "nllb-600m": "facebook/nllb-200-distilled-600M",
    "nllb-1.3b": "facebook/nllb-200-distilled-1.3B",
    "m2m100-418m": "facebook/m2m100_418M",
    "opus-en-mul": "Helsinki-NLP/opus-mt-en-mul",
    "opus-mul-en": "Helsinki-NLP/opus-mt-mul-en",
}


def du(path):
    return sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(path) for f in fs)


def main():
    key, scratch = sys.argv[1], sys.argv[2]
    from huggingface_hub import snapshot_download
    repo = MODELS[key]
    hf_dir = os.path.join(scratch, "hf", key)
    ct2_dir = os.path.join(scratch, "ct2", key)
    snapshot_download(repo, local_dir=hf_dir,
                      allow_patterns=["*.json", "*.model", "*.spm", "pytorch_model.bin",
                                      "model.safetensors", "vocab*", "*.txt"])
    fp32 = du(hf_dir)
    if os.path.exists(ct2_dir):
        shutil.rmtree(ct2_dir)
    subprocess.run(["ct2-transformers-converter", "--model", hf_dir, "--output_dir", ct2_dir,
                    "--quantization", "int8", "--copy_files",
                    *[f for f in os.listdir(hf_dir) if f.endswith((".model", ".spm", ".json"))
                      and f not in ("config.json",)]], check=True)
    info = {"key": key, "repo": repo, "fp32_download_bytes": fp32, "ct2_int8_bytes": du(ct2_dir)}
    # Keep only tokenizer files from the HF folder; drop fp32 weights to stay under the disk allowance.
    for f in os.listdir(hf_dir):
        if f in ("pytorch_model.bin", "model.safetensors"):
            os.remove(os.path.join(hf_dir, f))
    with open(os.path.join(ct2_dir, "size.json"), "w") as fh:
        json.dump(info, fh)
    print(json.dumps(info))


if __name__ == "__main__":
    main()
