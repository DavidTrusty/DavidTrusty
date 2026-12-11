#!/usr/bin/env python3
"""Render 1280x720 photo-like scenes with several text blocks (signs, a menu board).

usage: python3 scenes.py OUTDIR
Writes OUTDIR/scenes/<lang>_scene<N>.jpg and OUTDIR/scenes/scenes.json (truth lines per scene).
Used for the full-image speed test and a rough block-level accuracy check.
"""
import json, os, random, sys
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lines import KHM, THA, FONTS  # noqa: E402
from gen import render, textured, perspective, shadow, noise, SIGN_STYLES  # noqa: E402

W, H = 1280, 720


def background(rng):
    g = np.random.default_rng(rng.randint(0, 2**31))
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    base = np.array(rng.choice([(190, 180, 165), (150, 160, 170), (205, 200, 190), (120, 110, 100)]), np.float32)
    small = g.normal(0, 1, (H // 40, W // 40)).astype(np.float32)
    blot = np.asarray(Image.fromarray(small).resize((W, H), Image.BICUBIC)) * 18
    grad = (yy / H) * rng.uniform(-30, 30)
    img = base + (blot + grad + g.normal(0, 5, (H, W)))[..., None]
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8), "RGB")


def panel(lines, font_path, size, rng):
    """A sign / menu board: several lines on one coloured textured panel."""
    rendered = [render(t, font_path, size, fg=255, bg=0) for t in lines]
    pw = max(r.width for r in rendered) + size
    ph = sum(r.height for r in rendered) + size // 2
    mask = Image.new("L", (pw, ph), 0)
    y = size // 4
    for r in rendered:
        mask.paste(r, (size // 2, y)); y += r.height
    style = random.Random(rng.random())
    bg, fg = style.choice(SIGN_STYLES)
    a = np.asarray(textured(" ", font_path, size, random.Random(rng.random())).resize((pw, ph))).astype(np.float32)
    a = a - a.mean(axis=(0, 1)) + np.array(bg, np.float32)  # texture recoloured to this panel's background
    m = (np.asarray(mask).astype(np.float32) / 255.0)[..., None]
    out = a * (1 - m) + np.array(fg, np.float32) * m
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def scene(lang, lines, n, rng):
    img = background(rng)
    fonts = list(FONTS[lang].values())
    truth = []
    blocks = [(1,), (2,), (3, 4, 5, 6)]  # two signs and one menu board (several lines)
    pool = lines[:]
    rng.shuffle(pool)
    y = 30
    for bi, kind in enumerate(blocks):
        k = len(kind)
        chosen = [pool.pop()[1] for _ in range(k)]
        size = rng.choice([26, 30]) if k > 1 else rng.choice([40, 48])
        p = panel(chosen, rng.choice(fonts), size, rng)
        room = H - 20 - y
        scale = min(1.0, (W - 60) / p.width, room / (p.height * 1.08))
        if scale < 1.0:
            p = p.resize((int(p.width * scale), int(p.height * scale)), Image.LANCZOS)
        ang = rng.uniform(-3, 3)
        msk = Image.new("L", p.size, 255).rotate(ang, Image.BICUBIC, expand=True, fillcolor=0)
        p = p.rotate(ang, Image.BICUBIC, expand=True, fillcolor=(0, 0, 0))
        x = rng.randint(20, max(21, W - p.width - 20))
        img.paste(p, (x, y), msk)
        truth.extend(chosen)
        y += p.height + rng.randint(15, 35)
    img = perspective(img, rng, amount=0.03, fill=(90, 90, 90))
    img = img.filter(ImageFilter.GaussianBlur(0.8))
    img = shadow(img, rng, strength=0.3)
    img = noise(img, rng, sigma=6)
    return img, truth


def main(out):
    d = os.path.join(out, "scenes"); os.makedirs(d, exist_ok=True)
    meta = []
    for lang, lines in (("khm", KHM), ("tha", THA)):
        for n in range(4):
            rng = random.Random(f"scene_{lang}_{n}")
            img, truth = scene(lang, lines, n, rng)
            p = f"scenes/{lang}_scene{n}.jpg"
            img.save(os.path.join(out, p), "JPEG", quality=80)
            meta.append(dict(lang=lang, path=p, truth=truth))
    json.dump(meta, open(os.path.join(d, "scenes.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(len(meta), "scenes")


if __name__ == "__main__":
    main(sys.argv[1])
