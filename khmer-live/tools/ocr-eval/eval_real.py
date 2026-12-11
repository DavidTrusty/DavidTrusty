#!/usr/bin/env python3
"""Evaluate Tesseract on a folder of REAL photos with ground truth (not run on real photos yet).

usage: python3 eval_real.py FOLDER TESSDATA_DIR LANG [--psm 7] [--preprocess] [--out results.json]

FOLDER may contain either
  * image files (png/jpg) each with a same-name .txt file holding the truth text (one line), or
  * LabelMe .json files (e.g. the EKYC Khmer OCR benchmark, MIT): every shape's `label` is the
    truth text; the shape's bounding box is cropped from the image named in `imagePath`.
Prints and optionally writes CER (spaces kept / removed / after the safe fixes in eval.py).
"""
import argparse, glob, json, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from eval import fix, lev, norm, preprocess  # noqa: E402
from PIL import Image  # noqa: E402


def samples(folder, tmp):
    for js in sorted(glob.glob(os.path.join(folder, "**", "*.json"), recursive=True)):
        try:
            d = json.load(open(js, encoding="utf-8"))
        except (ValueError, UnicodeDecodeError):
            continue
        if "shapes" not in d or "imagePath" not in d:
            continue
        im = Image.open(os.path.join(os.path.dirname(js), d["imagePath"])).convert("RGB")
        for i, s in enumerate(d["shapes"]):
            xs = [p[0] for p in s["points"]]; ys = [p[1] for p in s["points"]]
            box = (max(0, int(min(xs))), max(0, int(min(ys))), int(max(xs)) + 1, int(max(ys)) + 1)
            if box[2] - box[0] < 4 or box[3] - box[1] < 4 or not s.get("label", "").strip():
                continue
            p = os.path.join(tmp, f"{len(os.listdir(tmp))}.png")
            im.crop(box).save(p)
            yield f"{os.path.basename(js)}#{i}", p, s["label"]
    for img in sorted(glob.glob(os.path.join(folder, "**", "*.*"), recursive=True)):
        if img.lower().endswith((".png", ".jpg", ".jpeg")):
            txt = os.path.splitext(img)[0] + ".txt"
            if os.path.exists(txt):
                yield os.path.basename(img), img, open(txt, encoding="utf-8").read().strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder"); ap.add_argument("tessdata"); ap.add_argument("lang")
    ap.add_argument("--psm", default="7"); ap.add_argument("--preprocess", action="store_true")
    ap.add_argument("--out")
    a = ap.parse_args()
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        crops = os.path.join(tmp, "crops"); os.makedirs(crops)
        for sid, path, truth in samples(a.folder, crops):
            if a.preprocess:
                pp = os.path.join(tmp, "pre.png"); preprocess(path, pp); path = pp
            r = subprocess.run(["tesseract", path, "-", "--tessdata-dir", a.tessdata, "-l", a.lang, "--psm", a.psm],
                               capture_output=True, text=True)
            rows.append(dict(id=sid, truth=norm(truth), ocr=norm(r.stdout)))
    if not rows:
        sys.exit("no labelled images found")
    def cer(f):
        e = sum(lev(f(r["truth"]), f(r["ocr"])) for r in rows); n = sum(len(f(r["truth"])) for r in rows)
        return round(e / max(1, n), 4)
    res = dict(samples=len(rows), lang=a.lang, psm=a.psm, preprocess=a.preprocess,
               cer=cer(lambda s: s), cer_nospace=cer(lambda s: s.replace(" ", "")),
               cer_fixed=cer(lambda s: fix(s.replace(" ", ""))), rows=rows)
    print(json.dumps({k: v for k, v in res.items() if k != "rows"}, ensure_ascii=False))
    if a.out:
        json.dump(res, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
