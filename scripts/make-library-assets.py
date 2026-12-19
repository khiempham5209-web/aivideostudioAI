"""Draws the shape stickers and synthesises the extra sound effects of the Edit
screen's library. Everything here is generated, so there is no licence to track.
Run from the repo root: python scripts/make-library-assets.py  (needs Pillow, numpy, ffmpeg)
"""
import math, subprocess, wave, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent / "public" / "assets"
Q = 3  # supersampling


def canvas(w, h):
    im = Image.new("RGBA", (w * Q, h * Q), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def save(im, name, shadow=True):
    if shadow:
        a = im.getchannel("A").filter(ImageFilter.GaussianBlur(6 * Q))
        base = Image.new("RGBA", im.size, (0, 0, 0, 0))
        base.paste((0, 0, 0, 110), (0, 4 * Q), a.point(lambda v: v * 110 // 255))
        im = Image.alpha_composite(base, im)
    im.resize((im.width // Q, im.height // Q), Image.LANCZOS).save(ROOT / "stickers" / f"{name}.png", optimize=True)


def P(pts):
    return [(x * Q, y * Q) for x, y in pts]


RED, YEL, WHITE, GREEN, BLUE, PINK = (239, 68, 68, 255), (250, 204, 21, 255), (255, 255, 255, 255), (34, 197, 94, 255), (59, 130, 246, 255), (244, 63, 94, 255)


def poly(d, pts, fill, edge=WHITE, w=12):
    p = P(pts)
    d.line(p + p[:2], fill=edge, width=w * 2 * Q, joint="curve")
    for x, y in p:
        d.ellipse([x - w * Q, y - w * Q, x + w * Q, y + w * Q], fill=edge)
    d.polygon(p, fill=fill)


def stroke(d, pts, fill, w):
    p = P(pts)
    d.line(p, fill=fill, width=w * Q, joint="curve")
    for x, y in (p[0], p[-1]):
        r = w * Q / 2
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def shapes():
    arrow = [(50, 200), (270, 200), (270, 120), (462, 256), (270, 392), (270, 312), (50, 312)]
    im, d = canvas(512, 512); poly(d, arrow, RED); save(im, "shape-arrow-right")
    im, d = canvas(512, 512); poly(d, [(512 - y, x) for x, y in arrow], RED); save(im, "shape-arrow-down")

    im, d = canvas(512, 512)
    curve = [(70 + 300 * t, 420 - 330 * math.sin(t * math.pi * 0.5) ** 0.9 + 40 * t) for t in np.linspace(0, 1, 60)]
    x1, y1 = curve[-1]
    for w, c in ((46, WHITE), (26, YEL)):
        stroke(d, curve, c, w); stroke(d, [(x1 - 80, y1 - 85), (x1 + 10, y1), (x1 - 80, y1 + 85)], c, w)
    save(im, "shape-arrow-curve")

    im, d = canvas(600, 420)
    ring = [(300 + (262 - 8 * t) * math.cos(t), 210 + (172 - 6 * t) * math.sin(t)) for t in np.linspace(-2.6, 4.1, 160)]
    stroke(d, ring, RED, 16); save(im, "shape-circle")
    im, d = canvas(600, 420); d.rounded_rectangle([20 * Q, 20 * Q, 580 * Q, 400 * Q], 28 * Q, outline=YEL, width=14 * Q); save(im, "shape-rect")
    im, d = canvas(700, 220); d.rounded_rectangle([16 * Q, 16 * Q, 684 * Q, 204 * Q], 40 * Q, fill=(17, 24, 39, 215)); save(im, "shape-solid", False)
    im, d = canvas(700, 90)
    stroke(d, [(30 + 640 * t, 48 + 14 * math.sin(t * 7) * (1 - t * 0.4)) for t in np.linspace(0, 1, 90)], YEL, 18); save(im, "shape-underline")

    def star(n, r1, r2, c=256, turn=-math.pi / 2):
        return [(c + (r1 if i % 2 == 0 else r2) * math.cos(turn + i * math.pi / n), c + (r1 if i % 2 == 0 else r2) * math.sin(turn + i * math.pi / n)) for i in range(2 * n)]
    im, d = canvas(512, 512); poly(d, star(14, 230, 172), RED, YEL, 8); save(im, "shape-burst")
    im, d = canvas(512, 512); poly(d, star(5, 218, 92), YEL); save(im, "shape-star")
    im, d = canvas(512, 512)
    poly(d, [(256 + 12.6 * 16 * math.sin(t) ** 3 * 1.0, 240 - 12.6 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))) for t in np.linspace(0, 2 * math.pi, 120)[:-1]], PINK)
    save(im, "shape-heart")

    im, d = canvas(640, 460)
    d.rounded_rectangle([20 * Q, 20 * Q, 620 * Q, 340 * Q], 70 * Q, fill=WHITE); d.polygon(P([(130, 320), (270, 320), (110, 440)]), fill=WHITE); save(im, "shape-bubble")
    for name, c, marks in (("shape-check", GREEN, [[(150, 262), (228, 340), (368, 180)]]), ("shape-cross", RED, [[(172, 172), (340, 340)], [(340, 172), (172, 340)]])):
        im, d = canvas(512, 512); d.ellipse([36 * Q, 36 * Q, 476 * Q, 476 * Q], fill=c, outline=WHITE, width=14 * Q)
        for m in marks: stroke(d, m, WHITE, 46)
        save(im, name)
    im, d = canvas(760, 220)
    for s in (1, -1):
        f = (lambda x: x) if s == 1 else (lambda x: 760 - x)
        d.polygon(P([(f(14), 70), (f(150), 70), (f(150), 204), (f(14), 204), (f(56), 137)]), fill=(153, 27, 27, 255)); d.polygon(P([(f(100), 170), (f(150), 204), (f(150), 170)]), fill=(80, 10, 10, 255))
    d.rectangle([100 * Q, 24 * Q, 660 * Q, 170 * Q], fill=RED); save(im, "shape-ribbon")
    im, d = canvas(512, 512)
    for x, y, sx, sy in ((30, 30, 1, 1), (482, 30, -1, 1), (30, 482, 1, -1), (482, 482, -1, -1)): stroke(d, [(x, y + 110 * sy), (x, y), (x + 110 * sx, y)], WHITE, 18)
    stroke(d, [(226, 256), (286, 256)], WHITE, 8); stroke(d, [(256, 226), (256, 286)], WHITE, 8); save(im, "shape-focus")
    im, d = canvas(512, 512)
    for cx, cy, r in ((220, 270, 190), (410, 110, 85), (420, 410, 60)):
        d.polygon(P([(cx + (r * abs(math.cos(t)) ** 3) * np.sign(math.cos(t)), cy + (r * abs(math.sin(t)) ** 3) * np.sign(math.sin(t))) for t in np.linspace(0, 2 * math.pi, 200)]), fill=(255, 236, 153, 255))
    save(im, "shape-sparkle")


SR = 44100
rng = np.random.default_rng(7)
T = lambda s: np.arange(int(SR * s)) / SR


def band(x, lo, hi):
    f = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(f * (1 / (1 + (lo / np.maximum(q, 1)) ** 4)) * (1 / (1 + (q / hi) ** 4)), len(x))


def sweep(f):
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def put(out, at, x):
    i = int(at * SR); n = min(len(x), len(out) - i)
    out[i:i + n] += x[:n]
    return out


def sounds():
    out = {}
    t = T(0.45); n = rng.standard_normal(len(t)); env = np.exp(-((t - 0.2) / 0.09) ** 2)
    out["swoosh"] = (band(n, 300, 1500) * (1 - t / 0.45) + band(n, 1500, 7000) * (t / 0.45)) * env
    t = T(2.0); u = t / 2
    out["riser"] = (sweep(180 * 2 ** (u * 3)) * 0.35 + sweep(181.5 * 2 ** (u * 3)) * 0.35 + band(rng.standard_normal(len(t)), 800, 9000) * 0.5 * u) * u ** 1.6
    t = T(1.6); out["boom"] = sweep(38 + 90 * np.exp(-t * 14)) * np.exp(-t * 3) + band(rng.standard_normal(len(t)), 30, 260) * np.exp(-t * 6)
    o = np.zeros(int(SR * 0.4)); k = lambda d: band(rng.standard_normal(int(SR * 0.05)), 1200, 8000) * np.exp(-T(0.05) * d)
    out["shutter"] = put(put(put(o, 0.01, k(110)), 0.06, k(160) * 0.6), 0.16, k(90) * 0.9)
    tone = lambda f, s, d: (np.sin(2 * np.pi * f * T(s)) + 0.35 * np.sin(4 * np.pi * f * T(s))) * np.exp(-T(s) * d)
    o = np.zeros(int(SR * 0.8)); out["coin"] = put(put(o, 0, tone(988, 0.09, 4)), 0.085, tone(1319, 0.7, 6))
    o = np.zeros(int(SR * 1.6)); at = 0.02
    while at < 1.5:
        put(o, at, band(rng.standard_normal(int(SR * 0.04)), 900, 5500) * np.exp(-T(0.04) * 150) * rng.uniform(0.6, 1)); at += rng.uniform(0.07, 0.15)
    out["typing"] = o
    t = T(0.9); out["beep"] = np.sin(2 * np.pi * 1000 * t) * np.minimum(1, np.minimum(t, 0.9 - t) / 0.008)
    thud = lambda a: sweep(45 + 40 * np.exp(-T(0.3) * 30)) * np.exp(-T(0.3) * 16) * a
    o = np.zeros(int(SR * 2.4))
    for b in (0.02, 0.82, 1.62): put(put(o, b, thud(1)), b + 0.24, thud(0.65))
    out["heartbeat"] = o
    o = np.zeros(int(SR * 1.3))
    for i, f in enumerate((1568, 1976, 2349, 2637, 3136, 3951)): put(o, i * 0.07, tone(f, 0.8, 7) * 0.6)
    out["sparkle"] = o
    o = np.zeros(int(SR * 1.3)); snare = lambda a: (band(rng.standard_normal(int(SR * 0.2)), 500, 8000) * np.exp(-T(0.2) * 22) + sweep(170 + 60 * np.exp(-T(0.2) * 40)) * np.exp(-T(0.2) * 20) * 1.4) * a
    put(o, 0.0, snare(0.8)); put(o, 0.18, snare(0.8)); put(o, 0.42, thud(1.6)); put(o, 0.42, band(rng.standard_normal(int(SR * 0.85)), 3000, 14000) * np.exp(-T(0.85) * 5) * 0.8)
    out["drum"] = o
    o = np.zeros(int(SR * 3.0))
    for i in range(6): put(o, 0.02 + i * 0.5, (band(rng.standard_normal(int(SR * 0.05)), 1500 if i % 2 else 2300, 4200) * np.exp(-T(0.05) * 120)))
    out["countdown"] = o
    o = np.zeros(int(SR * 0.6)); at = 0.0
    while at < 0.55:
        s = rng.uniform(0.015, 0.06); n = int(SR * s); put(o, at, rng.choice([0, 1, 1]) * (np.sign(np.sin(2 * np.pi * rng.uniform(120, 2600) * np.arange(n) / SR)) * 0.4 + rng.standard_normal(n) * 0.25)); at += s
    out["glitch"] = o
    for name, x in out.items():
        x = x / np.abs(x).max() * 0.8; f = int(SR * 0.012); x[-f:] *= np.linspace(1, 0, f)
        tmp = ROOT / "sfx" / f"{name}.wav"
        with wave.open(str(tmp), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype("<i2").tobytes())
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-b:a", "128k", str(tmp.with_suffix(".mp3"))], check=True)
        tmp.unlink()


shapes()
sounds()
