#!/usr/bin/env python3
"""Render the synthetic, camera-like Khmer/Thai line test set.

usage: python3 gen.py OUTDIR
Writes OUTDIR/<lang>/<variant>/<id>.png|jpg and OUTDIR/manifest.json.
Synthetic images are NOT real photographs; see README.md.
"""
import json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, features

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lines import KHM, THA, FONTS, SIZES, VARIANTS  # noqa: E402

assert features.check("raqm"), "Pillow needs libraqm for correct Khmer/Thai shaping"

# Per language: 3 fonts per line, rotating through the 4 available fonts,
# so every font is used and every line is seen in 3 fonts x 3 sizes.


def render(text, font_path, size, fg=0, bg=255, mode="L"):
    font = ImageFont.truetype(font_path, size, layout_engine=ImageFont.Layout.RAQM)
    l, t, r, b = font.getbbox(text)
    pad = int(size * 0.6)
    w, h = r - l + 2 * pad, b - t + 2 * pad
    im = Image.new(mode, (w, h), bg)
    ImageDraw.Draw(im).text((pad - l, pad - t), text, font=font, fill=fg)
    return im


def persp_coeffs(src, dst):
    # coefficients mapping output (dst) to input (src) for Image.transform
    A, B = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


def perspective(im, rng, amount=0.08, fill=255):
    w, h = im.size
    dx, dy = w * amount * 0.5, h * amount * 2.0
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    dst = [(rng.uniform(0, dx), rng.uniform(0, dy)), (w - rng.uniform(0, dx), rng.uniform(0, dy)),
           (w - rng.uniform(0, dx), h - rng.uniform(0, dy)), (rng.uniform(0, dx), h - rng.uniform(0, dy))]
    return im.transform((w, h), Image.PERSPECTIVE, persp_coeffs(src, dst), Image.BICUBIC, fillcolor=fill)


def rotate(im, rng, maxdeg=5, fill=255):
    a = rng.uniform(1.5, maxdeg) * rng.choice([-1, 1])
    return im.rotate(a, Image.BICUBIC, expand=True, fillcolor=fill)


def blur(im, size, k=0.035):
    return im.filter(ImageFilter.GaussianBlur(max(0.8, size * k)))


def noise(im, rng, sigma=20):
    a = np.asarray(im).astype(np.float32)
    a += np.random.default_rng(rng.randint(0, 2**31)).normal(0, sigma, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), im.mode)


def shadow(im, rng, strength=0.55):
    a = np.asarray(im).astype(np.float32)
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ang = rng.uniform(0, 2 * math.pi)
    g = (xx / w) * math.cos(ang) + (yy / h) * math.sin(ang)
    g = (g - g.min()) / (g.max() - g.min() + 1e-6)
    light = 1.0 - strength * g  # uneven lighting gradient
    # soft dark blob (hand / phone shadow)
    cx, cy = rng.uniform(0, w), rng.uniform(0, h)
    r = rng.uniform(0.3, 0.6) * max(w, h)
    blob = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r)))
    light *= 1.0 - 0.35 * blob
    if a.ndim == 3:
        light = light[..., None]
    return Image.fromarray(np.clip(a * light, 0, 255).astype(np.uint8), im.mode)


SIGN_STYLES = [  # (background RGB, text RGB)
    ((176, 32, 36), (255, 255, 255)),   # red shop sign, white text
    ((20, 70, 150), (255, 255, 255)),   # blue street sign
    ((232, 214, 170), (70, 40, 20)),    # beige menu board, brown text
    ((250, 200, 30), (20, 20, 20)),     # yellow sign, black text
    ((25, 110, 60), (255, 240, 200)),   # green board, cream text
    ((40, 40, 40), (250, 210, 60)),     # dark board, yellow text
]


def textured(text, font_path, size, rng):
    bg, fg = rng.choice(SIGN_STYLES)
    mask = render(text, font_path, size, fg=255, bg=0)
    w, h = mask.size
    g = np.random.default_rng(rng.randint(0, 2**31))
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    # wood/brushed texture: low-frequency stripes + grain + low-frequency blotches
    stripes = np.sin(yy / rng.uniform(2.5, 6) + np.sin(xx / rng.uniform(30, 80)) * 2) * 12
    small = g.normal(0, 1, (max(2, h // 16), max(2, w // 16))).astype(np.float32)
    blot = np.asarray(Image.fromarray(small).resize((w, h), Image.BICUBIC)) * 14
    grain = g.normal(0, 6, (h, w))
    tex = (stripes + blot + grain)[..., None]
    base = np.ones((h, w, 3), np.float32) * np.array(bg, np.float32) + tex
    m = (np.asarray(mask).astype(np.float32) / 255.0)[..., None]
    out = base * (1 - m) + np.array(fg, np.float32) * m
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")


def make_variant(variant, text, font_path, size, rng):
    if variant == "textured":
        return textured(text, font_path, size, rng)
    if variant == "lowcontrast":
        return render(text, font_path, size, fg=118, bg=172)
    im = render(text, font_path, size)
    if variant == "clean":
        return im
    if variant == "rotate":
        return rotate(im, rng)
    if variant == "perspective":
        return perspective(im, rng)
    if variant == "blur":
        return blur(im, size)
    if variant == "noise":
        return noise(im, rng)
    if variant == "jpeg60":
        return im  # compressed once, at q=60, when saved
    if variant == "shadow":
        return shadow(im, rng)
    if variant == "camera":  # realistic mix: paper tint, small tilt, perspective, mild blur, shadow, noise, JPEG
        im = render(text, font_path, size, fg=35, bg=225)
        im = rotate(im, rng, maxdeg=3, fill=225)
        im = perspective(im, rng, amount=0.05, fill=225)
        im = blur(im, size, k=0.022)
        im = shadow(im, rng, strength=0.35)
        return noise(im, rng, sigma=9)  # JPEG q=60 applied when saved
    raise ValueError(variant)


def main(out):
    manifest = []
    for lang, lines in (("khm", KHM), ("tha", THA)):
        fonts = list(FONTS[lang].items())
        for li, (cat, text) in enumerate(lines):
            chosen = [fonts[(li + k) % len(fonts)] for k in range(3)]
            for fname, fpath in chosen:
                for size in SIZES:
                    for variant in VARIANTS:
                        iid = f"{lang}_{li:02d}_{fname}_{size}"
                        rng = random.Random(f"{iid}_{variant}")
                        im = make_variant(variant, text, fpath, size, rng)
                        ext = "jpg" if variant in ("jpeg60", "camera") else "png"
                        rel = f"{lang}/{variant}/{iid}.{ext}"
                        os.makedirs(os.path.join(out, lang, variant), exist_ok=True)
                        p = os.path.join(out, rel)
                        if ext == "jpg":
                            im.convert("RGB").save(p, "JPEG", quality=60)
                        else:
                            im.save(p)
                        manifest.append(dict(id=iid, lang=lang, line=li, category=cat, text=text,
                                             font=fname, size=size, variant=variant, path=rel,
                                             w=im.size[0], h=im.size[1]))
    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=0)
    print(len(manifest), "images")


if __name__ == "__main__":
    main(sys.argv[1])
