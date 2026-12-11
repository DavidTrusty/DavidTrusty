#!/usr/bin/env python3
"""Translate the 14 FLORES-200 devtest directions (first 100 sentences) and the 24 informal
lines with one CTranslate2 int8 model, sentence by sentence (batch size 1, as an app would),
and record per-sentence wall ms, CPU seconds and peak RSS.

Usage: python3 -I run_eval.py <model-key> <scratch-dir> <intra_threads> <beam> [--speed-only]
Writes <scratch>/runs/<key>-t<threads>-b<beam>.json. Scoring is done by score.py.
"""
import json, os, sys, threading, time
import psutil

LANGS = {  # FLORES file -> per-model codes
    "eng_Latn": {"nllb": "eng_Latn", "m2m": "en"},
    "zho_Hans": {"nllb": "zho_Hans", "m2m": "zh"},
    "fra_Latn": {"nllb": "fra_Latn", "m2m": "fr"},
    "tha_Thai": {"nllb": "tha_Thai", "m2m": "th"},
    "vie_Latn": {"nllb": "vie_Latn", "m2m": "vi"},
    "jpn_Jpan": {"nllb": "jpn_Jpan", "m2m": "ja"},
    "kor_Hang": {"nllb": "kor_Hang", "m2m": "ko"},
    "khm_Khmr": {"nllb": "khm_Khmr", "m2m": "km"},
}
OTHERS = ["eng_Latn", "zho_Hans", "fra_Latn", "tha_Thai", "vie_Latn", "jpn_Jpan", "kor_Hang"]
DIRECTIONS = [(o, "khm_Khmr") for o in OTHERS] + [("khm_Khmr", o) for o in OTHERS]
N = 100

INFORMAL_EN = [
    "Hey, where do you think you're going?",
    "I can't believe you did that to me!",
    "Don't worry, I've got this.",
    "Grandpa, dinner is ready.",
    "The meeting has been moved to 3:30 pm on Friday, 12 December.",
    "Please take two tablets after each meal.",
    "That's not what I meant at all.",
    "We need to leave right now, the police are coming!",
    "His Excellency the Minister will arrive at Phnom Penh airport tomorrow morning.",
    "It costs 25,000 riel, or about six dollars.",
    "Shut up and listen to me.",
    "I love you more than anything in the world.",
]
INFORMAL_ZH = [  # natural Simplified Chinese renderings of the 12 lines above
    "嘿，你以为你要去哪儿？",
    "真不敢相信你竟然这样对我！",
    "别担心，我能搞定。",
    "爷爷，吃饭了。",
    "会议改到了12月12日星期五下午3点半。",
    "请每餐饭后服用两片。",
    "我根本不是那个意思。",
    "我们得马上走，警察来了！",
    "部长阁下将于明天上午抵达金边机场。",
    "价格是25,000瑞尔，大约六美元。",
    "闭嘴，听我说。",
    "我爱你胜过世界上的一切。",
]

FAMILY = {"nllb-600m": "nllb", "nllb-1.3b": "nllb", "m2m100-418m": "m2m",
          "opus-en-mul": "opus-en-mul", "opus-mul-en": "opus-mul-en"}


def load_flores(scratch, lang):
    p = os.path.join(scratch, "flores", "flores200_dataset", "devtest", f"{lang}.devtest")
    with open(p, encoding="utf-8") as fh:
        return [l.rstrip("\n") for l in fh][:N]


class Model:
    def __init__(self, key, scratch, threads, beam):
        import ctranslate2
        from transformers import AutoTokenizer
        self.family = FAMILY[key]
        self.tok = AutoTokenizer.from_pretrained(os.path.join(scratch, "hf", key))
        self.tr = ctranslate2.Translator(os.path.join(scratch, "ct2", key), device="cpu",
                                         inter_threads=1, intra_threads=threads)
        self.beam = beam

    def supports(self, src, tgt):
        if self.family == "opus-en-mul":
            return src == "eng_Latn" and tgt == "khm_Khmr"
        if self.family == "opus-mul-en":
            return src == "khm_Khmr" and tgt == "eng_Latn"
        return True

    def translate(self, text, src, tgt):
        prefix = None
        if self.family in ("nllb", "m2m"):
            self.tok.src_lang = LANGS[src][self.family]
            toks = self.tok.convert_ids_to_tokens(self.tok.encode(text))
            tcode = LANGS[tgt][self.family]
            prefix = [[tcode if self.family == "nllb" else f"__{tcode}__"]]
        elif self.family == "opus-en-mul":
            toks = self.tok.convert_ids_to_tokens(self.tok.encode(">>khm<< " + text))
        else:
            toks = self.tok.convert_ids_to_tokens(self.tok.encode(text))
        res = self.tr.translate_batch([toks], target_prefix=prefix, beam_size=self.beam,
                                      max_decoding_length=256)
        out = res[0].hypotheses[0]
        if prefix:
            out = out[1:]
        return self.tok.decode(self.tok.convert_tokens_to_ids(out), skip_special_tokens=True)


def main():
    key, scratch, threads, beam = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
    speed_only = "--speed-only" in sys.argv
    proc = psutil.Process()
    peak = {"rss": 0}
    stop = threading.Event()

    def sample():
        while not stop.is_set():
            peak["rss"] = max(peak["rss"], proc.memory_info().rss)
            time.sleep(0.02)

    threading.Thread(target=sample, daemon=True).start()
    m = Model(key, scratch, threads, beam)
    dirs = [d for d in DIRECTIONS if m.supports(*d)]
    if speed_only:  # timing subset: en->km and km->en only
        dirs = [d for d in dirs if d in (("eng_Latn", "khm_Khmr"), ("khm_Khmr", "eng_Latn"))]
    out = {"model": key, "intra_threads": threads, "beam": beam, "directions": {}, "informal": {}}
    timings = []
    for src, tgt in dirs:
        hyps, ms, cpu = [], [], []
        for s in load_flores(scratch, src):
            c0, t0 = proc.cpu_times(), time.perf_counter()
            hyps.append(m.translate(s, src, tgt))
            t1, c1 = time.perf_counter(), proc.cpu_times()
            ms.append((t1 - t0) * 1000)
            cpu.append((c1.user + c1.system) - (c0.user + c0.system))
        out["directions"][f"{src}-{tgt}"] = {"hyps": hyps, "ms": ms, "cpu_s": cpu}
        timings += ms
        print(src, tgt, "mean ms %.0f" % (sum(ms) / len(ms)), flush=True)
    if not speed_only:
        for name, lines, src in (("en", INFORMAL_EN, "eng_Latn"), ("zh", INFORMAL_ZH, "zho_Hans")):
            if m.supports(src, "khm_Khmr"):
                out["informal"][name] = [m.translate(l, src, "khm_Khmr") for l in lines]
    stop.set()
    out["peak_rss_bytes"] = peak["rss"]
    os.makedirs(os.path.join(scratch, "runs"), exist_ok=True)
    p = os.path.join(scratch, "runs", f"{key}-t{threads}-b{beam}{'-speed' if speed_only else ''}.json")
    with open(p, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False)
    print("wrote", p)


if __name__ == "__main__":
    main()
