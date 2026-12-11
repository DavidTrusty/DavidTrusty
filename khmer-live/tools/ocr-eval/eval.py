#!/usr/bin/env python3
"""Run Tesseract (CLI) over the synthetic set and compute CER / word accuracy.

usage: python3 eval.py DATADIR TESSDATA_PARENT OUT.json [--workers 4]
  DATADIR          output of gen.py (contains manifest.json)
  TESSDATA_PARENT  folder with tessdata_fast/ and tessdata_best/ (khm, tha, eng traineddata)

Metrics (all on Unicode NFC code points, whitespace runs collapsed, ends stripped):
  cer          Levenshtein(ocr, truth) / len(truth), spaces kept
  cer_nospace  same with all spaces removed from both (Khmer and Thai do not
               separate words with spaces, and Tesseract inserts spurious ones)
  cer_fixed    cer_nospace after the safe FIXES below (what an app would show)
  exact        share of lines read exactly (spaces ignored, after FIXES)
  word_acc     1 - token WER, only over lines whose truth contains spaces
"""
import argparse, collections, json, os, subprocess, sys, tempfile, time, unicodedata
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lines import VARIANTS  # noqa: E402


def norm(s):
    s = unicodedata.normalize("NFC", s)
    return " ".join(s.split())


# Deterministic clean-up an app can safely apply to Tesseract output. These sequences are
# visually identical to the single code point but are not composed by NFC, so Tesseract's
# split output would otherwise count as errors (and break dictionary lookups / translation).
FIXES = [
    ("\u17c1\u17b6", "\u17c4"),  # Khmer េ + ា -> ោ
    ("\u17c1\u17b8", "\u17be"),  # Khmer េ + ី -> ើ
    ("\u0e4d\u0e32", "\u0e33"),  # Thai nikhahit + sara aa -> sara am
    ("\u0e40\u0e40", "\u0e41"),  # Thai sara e + sara e -> sara ae
    ("\u200b", ""),               # zero-width space
]


def fix(s):
    for a, b in FIXES:
        s = s.replace(a, b)
    return s


def preprocess(src, dst):
    """App-side preprocessing an app could do before Tesseract (also easy in a canvas):
    greyscale; detect light-on-dark text from the skew of (image - local background) and
    invert it; flatten uneven lighting by dividing by the local background (max filter + blur);
    stretch contrast."""
    import numpy as np
    from PIL import Image, ImageFilter, ImageOps

    def background(im):
        k = max(3, (min(im.size) // 3) | 1)
        k = min(k, 31)
        return np.asarray(im.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.GaussianBlur(k)), np.float32)

    im = Image.open(src).convert("L")
    g = np.asarray(im, np.float32)
    d = g - np.asarray(im.filter(ImageFilter.GaussianBlur(max(3, min(im.size) // 3))), np.float32)
    skew = float((d ** 3).mean() / (d.std() ** 3 + 1e-6))
    if skew > 0:  # bright minority pixels: light text on a dark sign
        im = ImageOps.invert(im); g = 255 - g
    flat = np.clip(g / (background(im) + 1.0) * 255.0, 0, 255).astype(np.uint8)
    ImageOps.autocontrast(Image.fromarray(flat), cutoff=1).save(dst)


def lev(a, b):
    """Levenshtein distance between two sequences."""
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def align_ops(ref, hyp):
    """Edit operations (op, ref_char, hyp_char) from a full DP backtrace."""
    n, m = len(ref), len(hyp)
    d = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = i
    for j in range(m + 1):
        d[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] != hyp[j - 1]))
    ops, i, j = [], n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and d[i][j] == d[i - 1][j - 1] + (ref[i - 1] != hyp[j - 1]):
            if ref[i - 1] != hyp[j - 1]:
                ops.append(("sub", ref[i - 1], hyp[j - 1]))
            i, j = i - 1, j - 1
        elif i > 0 and d[i][j] == d[i - 1][j] + 1:
            ops.append(("del", ref[i - 1], "")); i -= 1
        else:
            ops.append(("ins", "", hyp[j - 1])); j -= 1
    return ops


def run_batch(paths, datadir, tessdata, lang, psm, extra=()):
    """One tesseract process over a list of images; returns list of texts."""
    with tempfile.TemporaryDirectory() as td:
        lst = os.path.join(td, "list.txt")
        with open(lst, "w") as f:
            f.write("\n".join(paths) + "\n")
        env = dict(os.environ, OMP_THREAD_LIMIT="1")
        subprocess.run(["tesseract", lst, os.path.join(td, "out"), "--tessdata-dir", tessdata,
                        "-l", lang, "--psm", str(psm), *extra], cwd=datadir, env=env,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        txt = open(os.path.join(td, "out.txt"), encoding="utf-8").read()
    pages = txt.split("\f")
    if len(pages) != len(paths):  # fall back to one process per image
        pages = []
        for p in paths:
            r = subprocess.run(["tesseract", p, "-", "--tessdata-dir", tessdata, "-l", lang, "--psm", str(psm), *extra],
                               cwd=datadir, env=env, capture_output=True, text=True)
            pages.append(r.stdout)
    return pages


def ocr_all(items, datadir, tessdata, lang, psm, workers, extra=()):
    paths = [it["path"] for it in items]
    chunk = max(1, (len(paths) + workers - 1) // workers)
    parts = [paths[i:i + chunk] for i in range(0, len(paths), chunk)]
    with ThreadPoolExecutor(workers) as ex:
        res = list(ex.map(lambda p: run_batch(p, datadir, tessdata, lang, psm, extra), parts))
    return [t for r in res for t in r]


def score(rows):
    e = n = e_ns = n_ns = e_fx = exact = 0
    we = wn = 0
    for r in rows:
        t, o = norm(r["text"]), norm(r["ocr"])
        e += lev(t, o); n += len(t)
        tn, on = t.replace(" ", ""), o.replace(" ", "")
        e_ns += lev(tn, on); n_ns += len(tn)
        e_fx += lev(fix(tn), fix(on))
        exact += fix(tn) == fix(on)
        if " " in t:
            tw, ow = t.split(" "), o.split(" ") if o else []
            we += lev(tw, ow); wn += len(tw)
    return dict(n=len(rows), cer=round(e / n, 4), cer_nospace=round(e_ns / n_ns, 4),
                cer_fixed=round(e_fx / n_ns, 4),
                exact=round(exact / len(rows), 4),
                word_acc=round(max(0.0, 1 - we / wn), 4) if wn else None)


KHM_DIGITS = set("០១២៣៤៥៦៧៨៩"); THA_DIGITS = set("๐๑๒๓๔๕๖๗๘๙")
COENG = "្"; THAI_MARKS = set("ัิีึืุู็่้๊๋์ํ")
KHM_VOWELS = set(chr(c) for c in range(0x17B6, 0x17C6))  # dependent vowels
KHM_SIGNS = set(chr(c) for c in range(0x17C6, 0x17D2)) | {"៓", "៝"}


def failure_modes(rows):
    ops = collections.Counter(); cats = collections.Counter(); total = collections.Counter()
    for r in rows:
        t, o = norm(r["text"]).replace(" ", ""), norm(r["ocr"]).replace(" ", "")
        for ch in t:
            if ch == COENG: total["coeng"] += 1
            elif ch in KHM_DIGITS or ch in THA_DIGITS: total["native_digit"] += 1
            elif ch in KHM_VOWELS: total["khm_vowel"] += 1
            elif ch in KHM_SIGNS: total["khm_sign"] += 1
            elif ch in THAI_MARKS: total["thai_mark"] += 1
        for op, a, b in align_ops(t, o):
            ops[(op, a, b)] += 1
            ch = a or b
            if ch == COENG: cats["coeng_" + op] += 1
            elif ch in KHM_DIGITS or ch in THA_DIGITS: cats["native_digit_" + op] += 1
            elif ch in KHM_VOWELS: cats["khm_vowel_" + op] += 1
            elif ch in KHM_SIGNS: cats["khm_sign_" + op] += 1
            elif ch in THAI_MARKS: cats["thai_mark_" + op] += 1
            else: cats["other_" + op] += 1
    top = [dict(op=k[0], truth=k[1], ocr=k[2], truth_cp=" ".join(f"U+{ord(c):04X}" for c in k[1]),
                ocr_cp=" ".join(f"U+{ord(c):04X}" for c in k[2]), count=v) for k, v in ops.most_common(25)]
    return dict(top_edits=top, by_category=dict(cats.most_common()), truth_counts=dict(total))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("datadir"); ap.add_argument("tessparent"); ap.add_argument("out")
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    manifest = json.load(open(os.path.join(a.datadir, "manifest.json"), encoding="utf-8"))
    tver = subprocess.run(["tesseract", "--version"], capture_output=True, text=True).stdout.splitlines()[0]
    configs = []
    for lang in ("khm", "tha"):
        for model in ("fast", "best"):
            for psm in (7, 6):
                configs.append((lang, model, lang, psm, VARIANTS, ()))
            # Sauvola local thresholding (Tesseract 5 option) instead of the default global Otsu
            configs.append((lang, model, lang, 7, VARIANTS, ("-c", "thresholding_method=2")))
            # app-side preprocessing (polarity, flat-field, contrast), default and Sauvola thresholding
            configs.append((lang, model, lang, 7, VARIANTS, ("PRE",)))
            configs.append((lang, model, lang, 7, VARIANTS, ("PRE", "-c", "thresholding_method=2")))
        # mixed-script menus ($1.50, Latin digits): try adding English, fast only
        configs.append((lang, "fast", lang + "+eng", 7, ["clean", "camera"], ()))
    results = dict(tesseract=tver, configs=[], per_line=[])
    for lang, model, tlang, psm, variants, extra in configs:
        tessdata = os.path.join(a.tessparent, f"tessdata_{model}")
        items = [m for m in manifest if m["lang"] == lang and m["variant"] in variants]
        if extra and extra[0] == "PRE":
            extra = extra[1:]
            items = [dict(m, path=os.path.join("_pre", m["path"]).rsplit(".", 1)[0] + ".png") for m in items]
            for m, src in zip(items, [x["path"] for x in manifest if x["lang"] == lang and x["variant"] in variants]):
                dst = os.path.join(a.datadir, m["path"])
                if not os.path.exists(dst):
                    os.makedirs(os.path.dirname(dst), exist_ok=True)
                    preprocess(os.path.join(a.datadir, src), dst)
            extra_label = ("preprocess " + " ".join(extra)).strip()
        else:
            extra_label = " ".join(extra)
        t0 = time.time()
        texts = ocr_all(items, a.datadir, tessdata, tlang, psm, a.workers, extra)
        wall = time.time() - t0
        rows = [dict(it, ocr=tx) for it, tx in zip(items, texts)]
        cfg = dict(lang=lang, model=model, tess_lang=tlang, psm=psm, options=extra_label, images=len(rows),
                   wall_s=round(wall, 1), by_variant={}, by_size={}, by_font={}, by_category={})
        for v in variants:
            cfg["by_variant"][v] = score([r for r in rows if r["variant"] == v])
        for key, field in (("by_size", "size"), ("by_font", "font"), ("by_category", "category")):
            for val in sorted({r[field] for r in rows}, key=str):
                sub = [r for r in rows if r[field] == val]
                cfg[key][str(val)] = dict(clean=score([r for r in sub if r["variant"] == "clean"]),
                                          camera=score([r for r in sub if r["variant"] == "camera"]))
        cfg["failure_modes_clean"] = failure_modes([r for r in rows if r["variant"] == "clean"])
        cfg["failure_modes_camera"] = failure_modes([r for r in rows if r["variant"] == "camera"])
        results["configs"].append(cfg)
        if tlang == lang and not extra:
            for r in rows:
                if r["variant"] in ("clean", "camera", "textured"):
                    results["per_line"].append(dict(model=model, psm=psm, id=r["id"], variant=r["variant"],
                                                    truth=r["text"], ocr=norm(r["ocr"])))
        bv = cfg["by_variant"]
        print(f"{tlang:8s} {model:4s} psm{psm} {extra_label.replace('thresholding_method=2', 'sauvola'):20s} {len(rows):5d} img {wall:6.1f}s  " +
              "  ".join(f"{v}={bv[v]['cer_fixed']:.3f}" for v in variants), flush=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
