#!/usr/bin/env python3
"""Score the runs written by run_eval.py: chrF++ (word_order=2) and BLEU per direction,
speed statistics, simple automatic failure flags. Writes results-4.0.json next to this file.

Usage: python3 -I score.py <scratch-dir>
BLEU tokenizer: 'flores200' for km/zh/ja/th targets (falls back to 'char'), '13a' otherwise.
"""
import glob, json, os, re, statistics, sys
import sacrebleu
from sacrebleu.metrics import BLEU, CHRF

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from run_eval import load_flores  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
KHMER = re.compile(r"[ក-៿]")
DIGITS = re.compile(r"\d+")
KH_DIGITS = str.maketrans("០១២៣៤៥៦៧៨៩", "0123456789")


def bleu_tok(tgt):
    if tgt in ("khm_Khmr", "zho_Hans", "jpn_Jpan", "tha_Thai"):
        try:
            BLEU(tokenize="flores200").corpus_score(["a"], [["a"]])
            return "flores200"
        except Exception:
            return "char"
    return "13a"


def flags(src, hyp, tgt):
    f = []
    if tgt == "khm_Khmr" and len(KHMER.findall(hyp)) < 0.3 * max(1, len(hyp.replace(" ", ""))):
        f.append("wrong_script_or_untranslated")
    if hyp.strip() == src.strip():
        f.append("copy")
    words = hyp.split()
    if len(hyp) > 3 * max(1, len(src)) or any(hyp.count(w) > 4 for w in set(words) if len(w) > 3):
        f.append("repetition_or_overlong")
    sn = set(DIGITS.findall(src.translate(KH_DIGITS)))
    hn = set(DIGITS.findall(hyp.translate(KH_DIGITS)))
    if sn - hn:
        f.append("dropped_number")
    return f


def pct(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(round(p / 100 * (len(xs) - 1))))]


def main():
    scratch = sys.argv[1]
    res = {"models": {}}
    for p in sorted(glob.glob(os.path.join(scratch, "runs", "*.json"))):
        run = json.load(open(p, encoding="utf-8"))
        m = res["models"].setdefault(run["model"], {"quality": {}, "speed": {}})
        tag = f"t{run['intra_threads']}-b{run['beam']}"
        allms, allcpu = [], []
        for d, v in run["directions"].items():
            allms += v["ms"]; allcpu += v["cpu_s"]
            if run["beam"] == 2 and "speed" not in p and run["intra_threads"] == 4:
                src, tgt = d.split("-")
                refs = load_flores(scratch, tgt)
                srcs = load_flores(scratch, src)
                tok = bleu_tok(tgt)
                fl = [flags(s, h, tgt) for s, h in zip(srcs, v["hyps"])]
                m["quality"][d] = {
                    "chrF++": round(CHRF(word_order=2).corpus_score(v["hyps"], [refs]).score, 1),
                    "BLEU": round(BLEU(tokenize=tok).corpus_score(v["hyps"], [refs]).score, 1),
                    "bleu_tokenize": tok,
                    "flag_counts": {k: sum(k in x for x in fl) for k in
                                    ("wrong_script_or_untranslated", "copy", "repetition_or_overlong", "dropped_number")},
                }
        m["speed"][tag] = {"mean_ms": round(statistics.mean(allms)), "p90_ms": round(pct(allms, 90)),
                           "cpu_s_per_sentence": round(statistics.mean(allcpu), 3),
                           "peak_rss_mb": round(run["peak_rss_bytes"] / 1e6), "n": len(allms)}
    res["sacrebleu_version"] = sacrebleu.__version__
    with open(os.path.join(HERE, "results-4.0.json"), "w", encoding="utf-8") as fh:
        json.dump(res, fh, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
