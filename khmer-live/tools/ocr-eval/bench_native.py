#!/usr/bin/env python3
"""Native Tesseract speed (and a rough accuracy check on full 1280x720 scenes).

usage: python3 bench_native.py DATADIR TESSDATA_PARENT OUT.json
Timings are wall-clock on whatever machine runs this; a phone is slower.
"""
import json, os, subprocess, sys, tempfile, time, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from eval import lev, norm  # noqa: E402


def run(cmd, cwd, threads):
    env = dict(os.environ, OMP_THREAD_LIMIT=str(threads))
    t0 = time.perf_counter()
    p = subprocess.Popen(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    out = p.stdout.read()
    _, status, ru = os.wait4(p.pid, 0)
    return (time.perf_counter() - t0) * 1000, ru.ru_maxrss / 1024, out.decode("utf-8", "replace")


def median(xs):
    xs = sorted(xs); return xs[len(xs) // 2]


def scene_score(truth, text):
    """Per truth line: best no-space CER against any OCR output line (order-free)."""
    outs = [norm(l).replace(" ", "") for l in text.splitlines() if l.strip()]
    res = []
    for t in truth:
        tn = norm(t).replace(" ", "")
        best = min([lev(tn, o) / len(tn) for o in outs] or [1.0])
        res.append(min(best, 1.0))
    return res


def main(datadir, tessparent, out):
    manifest = json.load(open(os.path.join(datadir, "manifest.json"), encoding="utf-8"))
    scenes = json.load(open(os.path.join(datadir, "scenes", "scenes.json"), encoding="utf-8"))
    td = tempfile.mkdtemp()
    from PIL import Image, ImageOps
    blank = os.path.join(td, "blank.png"); Image.new("L", (32, 32), 255).save(blank)
    R = dict(tesseract=subprocess.run(["tesseract", "--version"], capture_output=True, text=True).stdout.splitlines()[0],
             cpu=open("/proc/cpuinfo").read().count("processor\t:"), lines={}, scenes={})
    for lang in ("khm", "tha"):
        sample = [m for m in manifest if m["lang"] == lang and m["variant"] in ("clean", "camera")][::9][:40]
        for model in ("fast", "best"):
            tdir = os.path.join(tessparent, f"tessdata_{model}")
            key = f"{lang}_{model}"
            load = [run(["tesseract", blank, "-", "--tessdata-dir", tdir, "-l", lang, "--psm", "7"], datadir, 1) for _ in range(5)]
            per_proc = [run(["tesseract", m["path"], "-", "--tessdata-dir", tdir, "-l", lang, "--psm", "7"], datadir, 1)
                        for m in sample]
            lst = os.path.join(td, f"{key}.txt"); open(lst, "w").write("\n".join(m["path"] for m in sample) + "\n")
            batch = run(["tesseract", lst, "-", "--tessdata-dir", tdir, "-l", lang, "--psm", "7"], datadir, 1)
            R["lines"][key] = dict(images=len(sample),
                                   mean_line_px=[round(sum(m["w"] for m in sample) / len(sample)),
                                                 round(sum(m["h"] for m in sample) / len(sample))],
                                   startup_ms_median=round(median([x[0] for x in load])),
                                   per_process_ms_median=round(median([x[0] for x in per_proc])),
                                   persistent_ms_per_line=round((batch[0] - median([x[0] for x in load])) / len(sample)),
                                   peak_rss_mb=round(max(x[1] for x in per_proc)))
            print(key, R["lines"][key], flush=True)
            for threads in (1, 4):
                times, rss, cers = [], [], []
                for s in [s for s in scenes if s["lang"] == lang]:
                    ms, mb, txt = run(["tesseract", s["path"], "-", "--tessdata-dir", tdir, "-l", lang, "--psm", "3"],
                                      datadir, threads)
                    times.append(ms); rss.append(mb)
                    if threads == 1:
                        cers += scene_score(s["truth"], txt)
                entry = dict(scenes=len(times), image="1280x720 JPEG, 2 signs + 1 menu board, psm 3",
                             ms_median_incl_startup=round(median(times)),
                             ms_median_excl_startup=round(median(times) - median([x[0] for x in load])),
                             peak_rss_mb=round(max(rss)))
                if cers:
                    entry["accuracy"] = {"psm3": dict(truth_lines=len(cers), line_cer_nospace_mean=round(sum(cers) / len(cers), 3),
                                                      lines_cer_le_10pct=sum(c <= 0.10 for c in cers))}
                    # other strategies (accuracy only). "+inverted" = also OCR the inverted picture and
                    # pool the lines (light-on-dark signs); order-free best match, so slightly optimistic.
                    for name, psm, inv in (("psm11", 11, False), ("psm3+inverted", 3, True), ("psm11+inverted", 11, True)):
                        cs = []
                        for sc in [x for x in scenes if x["lang"] == lang]:
                            txt = run(["tesseract", sc["path"], "-", "--tessdata-dir", tdir, "-l", lang, "--psm", str(psm)], datadir, 4)[2]
                            if inv:
                                ip = os.path.join(td, "inv.png")
                                ImageOps.invert(Image.open(os.path.join(datadir, sc["path"])).convert("L")).save(ip)
                                txt += "\n" + run(["tesseract", ip, "-", "--tessdata-dir", tdir, "-l", lang, "--psm", str(psm)], datadir, 4)[2]
                            cs += scene_score(sc["truth"], txt)
                        entry["accuracy"][name] = dict(truth_lines=len(cs), line_cer_nospace_mean=round(sum(cs) / len(cs), 3),
                                                       lines_cer_le_10pct=sum(c <= 0.10 for c in cs))
                R["scenes"][f"{key}_threads{threads}"] = entry
                print(f"{key}_threads{threads}", entry, flush=True)
    json.dump(R, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main(*sys.argv[1:4])
