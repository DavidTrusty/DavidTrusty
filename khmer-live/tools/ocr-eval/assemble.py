#!/usr/bin/env python3
"""Combine eval.py / bench_native.py / bench_js.mjs outputs into the compact results-4.0.json.

usage: python3 assemble.py EVAL.json BENCH_NATIVE.json BENCH_JS.json TESSDATA_PARENT OUT.json
"""
import collections, gzip, hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from eval import fix, FIXES  # noqa: E402


def main(ev, bn, bj, tessparent, out):
    E = json.load(open(ev, encoding="utf-8"))
    td = {}
    for model in ("fast", "best"):
        for lang in ("khm", "tha"):
            p = os.path.join(tessparent, f"tessdata_{model}", f"{lang}.traineddata")
            b = open(p, "rb").read()
            td[f"{lang}_{model}"] = dict(bytes=len(b), mb=round(len(b) / 1e6, 2),
                                         gzip9_bytes=len(gzip.compress(b, 9)),
                                         sha256=hashlib.sha256(b).hexdigest(),
                                         source=f"https://github.com/tesseract-ocr/tessdata_{model}/blob/main/{lang}.traineddata",
                                         licence="Apache-2.0 (LICENSE file of the tessdata_%s repository)" % model)
    configs = []
    for c in E["configs"]:
        configs.append(dict(
            lang=c["lang"], model=c["model"], tess_lang=c["tess_lang"], psm=c["psm"], options=c["options"],
            images=c["images"], by_variant=c["by_variant"],
            by_font={k: dict(clean=v["clean"]["cer_fixed"], camera=v["camera"]["cer_fixed"]) for k, v in c["by_font"].items()},
            by_size={k: dict(clean=v["clean"]["cer_fixed"], camera=v["camera"]["cer_fixed"]) for k, v in c["by_size"].items()},
            by_category={k: dict(clean_cer=v["clean"]["cer_fixed"], clean_word_acc=v["clean"]["word_acc"],
                                 camera_cer=v["camera"]["cer_fixed"]) for k, v in c["by_category"].items()},
            failure_modes_clean=dict(by_category=c["failure_modes_clean"]["by_category"],
                                     truth_counts=c["failure_modes_clean"]["truth_counts"],
                                     top_edits=c["failure_modes_clean"]["top_edits"][:12]),
            failure_modes_camera=dict(by_category=c["failure_modes_camera"]["by_category"],
                                      top_edits=c["failure_modes_camera"]["top_edits"][:8]),
        ))
    # a few misread clean lines per language (tessdata_fast, psm 7), after the safe fixes
    examples = collections.defaultdict(list)
    seen = set()
    for r in E["per_line"]:
        if r["model"] != "fast" or r["psm"] != 7 or r["variant"] != "clean":
            continue
        t, o = r["truth"], r["ocr"]
        if fix(t.replace(" ", "")) != fix(o.replace(" ", "")) and t not in seen:
            seen.add(t)
            examples[r["id"][:3]].append(dict(id=r["id"], truth=t, ocr=o))
    R = dict(
        title="Khmer Live 4.0 - offline Tesseract OCR evaluation (Khmer, Thai)",
        date="2026-12-11",
        machine="shared cloud VM, 4 x86-64 cores (Intel Xeon 2.1 GHz, AVX-512), 15 GB RAM; NOT a phone",
        tesseract=E["tesseract"],
        synthetic_only=True,
        note=("All accuracy figures come from synthetic, rendered images with simulated camera effects. "
              "No real photograph was tested (none with a permissive licence and ground truth was reachable)."),
        dataset=dict(khm_lines=40, tha_lines=25, fonts_per_line=3, sizes_px=[24, 36, 56],
                     variants=list(configs[0]["by_variant"].keys()),
                     images_per_variant=dict(khm=360, tha=225)),
        metrics=dict(cer="Levenshtein / truth length on NFC code points, spaces kept",
                     cer_nospace="same, spaces removed (Khmer/Thai do not separate words with spaces)",
                     cer_fixed="cer_nospace after safe post-processing: " + "; ".join(
                         f"{a.encode('unicode_escape').decode()} -> {b.encode('unicode_escape').decode() or 'removed'}" for a, b in FIXES),
                     exact="share of lines read exactly (after fixes, spaces ignored)",
                     word_acc="1 - token WER over lines whose truth contains spaces"),
        traineddata=td,
        traineddata_finding=("For khm and tha, tessdata_fast has the same network and component sizes as "
                             "tessdata_best converted to integer (lstmtraining --convert_to_int); accuracy of fast and "
                             "best is practically identical here."),
        real_images=json.load(open(os.path.join(HERE, "real_images.json"), encoding="utf-8")),
        configs=configs,
        clean_misread_examples=dict(examples),
        native_speed=json.load(open(bn, encoding="utf-8")),
        tesseract_js=json.load(open(bj, encoding="utf-8")),
    )
    json.dump(R, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("wrote", out, os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:6])
