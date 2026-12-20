"""Second set for the Edit screen's library: animated stickers, label stickers,
more sound effects and background music. Everything is drawn or synthesised
here, so there is no licence to track. From the repo root:
  python scripts/make-library-extra.py [stickers|gifs|sfx|music [song ...]]
Needs Pillow, numpy, ffmpeg and the Windows fonts (letters are drawn as pictures).
"""
import math, subprocess, sys, wave, pathlib
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent / "public" / "assets"
FONTS = "C:/Windows/Fonts/"
TAU = math.pi * 2
RED, YEL, WHITE, GREEN, BLUE, PINK, ORANGE, DARK, PURPLE, CYAN = "#ef4444", "#facc15", "#ffffff", "#22c55e", "#3b82f6", "#f43f5e", "#f97316", "#111827", "#8b5cf6", "#22d3ee"


def ease(u):
    u = min(1, max(0, u)); return 1 - (1 - u) ** 3


def back(u):
    u = min(1, max(0, u)); return 1 + 2.7 * (u - 1) ** 3 + 1.7 * (u - 1) ** 2


class Pen:
    """Draws in the final size; `q` times larger underneath."""
    def __init__(self, w, h, q):
        self.im = Image.new("RGBA", (w * q, h * q), (0, 0, 0, 0)); self.q = q; self.w, self.h = w, h
        self.d = ImageDraw.Draw(self.im); self.m = (1, 0, 0, 1, 0, 0)

    def at(self, x=0, y=0, s=1, r=0, sx=None, sy=None):
        c, n = math.cos(math.radians(r)), math.sin(math.radians(r)); a, b = (s if sx is None else sx), (s if sy is None else sy)
        self.m = (c * a, n * a, -n * b, c * b, x, y); self.s = math.sqrt(abs(a * b)); return self

    def p(self, pts):
        a, b, c, d, e, f = self.m
        return [((a * x + c * y + e) * self.q, (b * x + d * y + f) * self.q) for x, y in pts]

    def poly(self, pts, fill, edge=None, w=0):
        v = self.p(pts)
        if edge and w: self.line(list(pts) + [pts[0], pts[1]], edge, w * 2)
        self.d.polygon(v, fill=fill)

    def line(self, pts, fill, w):
        v = self.p(pts); k = max(1, w * self.q * self.s)
        self.d.line(v, fill=fill, width=round(k), joint="curve")
        for x, y in (v[0], v[-1]): self.d.ellipse([x - k / 2, y - k / 2, x + k / 2, y + k / 2], fill=fill)

    def oval(self, x, y, rx, ry, fill, edge=None, w=0):
        self.poly([(x + rx * math.cos(t), y + ry * math.sin(t)) for t in np.linspace(0, TAU, 72)[:-1]], fill, edge, w)

    def ring(self, x, y, r, fill, w, a0=0, a1=360):
        n = max(3, int(abs(a1 - a0) / 5) + 1)
        self.line([(x + r * math.cos(math.radians(t)), y + r * math.sin(math.radians(t))) for t in np.linspace(a0, a1, n)], fill, w)

    def box(self, x0, y0, x1, y1, r, fill, edge=None, w=0):
        pts = []
        for cx, cy, a in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
            pts += [(cx + r * math.cos(math.radians(a + t)), cy + r * math.sin(math.radians(a + t))) for t in range(0, 91, 9)]
        self.poly(pts, fill, edge, w)

    def text(self, x, y, s, size, fill, edge=None, w=0, font="seguibl.ttf", fit=0):
        """Letters on their own picture, so they can be turned and scaled."""
        q = self.q * 2
        f = ImageFont.truetype(FONTS + font, int(size * q)); sw = int(w * q)
        l, t, r, b = f.getbbox(s, stroke_width=sw)
        if fit and (r - l) / q > fit: return self.text(x, y, s, size * fit / ((r - l) / q), fill, edge, w, font)
        im = Image.new("RGBA", (r - l + 8, b - t + 8), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=fill, stroke_width=sw, stroke_fill=edge or fill)
        a, bb, c, d, e, g = self.m; px, py = self.p([(x, y)])[0]
        det = a * d - bb * c
        if abs(det) < 1e-5: return
        # Screen pixel -> pixel of the letters' picture (which is twice as fine).
        ia, ib, ic, id_ = 2 * d / det, -2 * c / det, -2 * bb / det, 2 * a / det
        W, H = im.size; full = im.transform(self.im.size, Image.AFFINE, (ia, ib, W / 2 - ia * px - ib * py, ic, id_, H / 2 - ic * px - id_ * py), Image.BICUBIC)
        self.im.alpha_composite(full); self.d = ImageDraw.Draw(self.im)

    def out(self, shadow=False):
        im = self.im
        if shadow:
            a = im.getchannel("A").filter(ImageFilter.GaussianBlur(5 * self.q)).point(lambda v: v * 100 // 255)
            base = Image.new("RGBA", im.size, (0, 0, 0, 0)); base.paste((0, 0, 0, 255), (0, 4 * self.q), a); im = Image.alpha_composite(base, im)
        # Shrunk with the colours weighted by how solid they are: no dark rim.
        v = np.asarray(im, dtype=np.float32) / 255; v = np.dstack([v[..., :3] * v[..., 3:], v[..., 3:]]); q = self.q
        v = v.reshape(self.h, q, self.w, q, 4).mean((1, 3)); a = np.maximum(v[..., 3:], 1e-4)
        return Image.fromarray((np.clip(np.dstack([v[..., :3] / a, v[..., 3:]]), 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


# ---------- shapes used more than once, around 0,0 ----------
def starp(n, inner, r, turn=-math.pi / 2):
    return [((r if i % 2 == 0 else r * inner) * math.cos(turn + i * math.pi / n), (r if i % 2 == 0 else r * inner) * math.sin(turn + i * math.pi / n)) for i in range(2 * n)]


def heart(r):
    return [(r / 17 * 16 * math.sin(t) ** 3, -r / 17 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) - r * 0.08) for t in np.linspace(0, TAU, 80)[:-1]]


def spark(r):
    return [(r * np.sign(math.cos(t)) * abs(math.cos(t)) ** 3, r * np.sign(math.sin(t)) * abs(math.sin(t)) ** 3) for t in np.linspace(0, TAU, 64)[:-1]]


def drop(r):
    return [(0, -r * 1.6)] + [(r * math.cos(t), r * math.sin(t)) for t in np.linspace(-0.5, math.pi + 0.5, 40)]


ARROW = [(-110, -34), (10, -34), (10, -84), (112, 0), (10, 84), (10, 34), (-110, 34)]
BOLT = [(18, -120), (-70, 18), (-8, 18), (-26, 120), (72, -34), (6, -34)]


def flame(r, w):
    pts = []
    for t in np.linspace(0, 1, 60):
        a = TAU * t; y = -math.cos(a); x = math.sin(a) * (1 - 0.55 * max(0, -y) ** 0.8) * 0.72
        pts.append((r * (x + 0.10 * math.sin(3 * y + w) * max(0, -y)), r * (y * (1.25 if y < 0 else 0.9))))
    return pts


def hand(p, fill=WHITE, edge=DARK):
    """A pointing hand, its fingertip at 0,0."""
    for x, y0, y1, w in ((0, 14, 90, 30), (27, 58, 96, 27), (52, 64, 98, 26), (75, 72, 100, 24)): p.line([(x, y0), (x, y1)], edge, w + 12)
    p.line([(-34, 92), (-14, 112)], edge, 36); p.box(-18, 78, 90, 158, 30, edge, edge, 6)
    for x, y0, y1, w in ((0, 14, 90, 30), (27, 58, 96, 27), (52, 64, 98, 26), (75, 72, 100, 24)): p.line([(x, y0), (x, y1)], fill, w)
    p.line([(-34, 92), (-14, 112)], fill, 24); p.box(-16, 82, 88, 156, 28, fill)


# ---------- animated stickers: f(pen, u) with u going 0..1 around the loop ----------
G = {}


def gif(name, frames=16, ms=60, w=300, h=300):
    def add(f): G[name] = (f, frames, ms, w, h); return f
    return add


rnd = np.random.default_rng(5)
R = rnd.random((40, 6))
wob = lambda u, n=1: math.sin(TAU * u * n)


@gif("g-tap")
def _(p, u):
    down = max(0, math.sin(TAU * u)) ** 2
    for k in (0, 0.28):
        v = (u + 0.72 - k) % 1
        if v < 0.6: p.at(130, 110).ring(0, 0, 14 + 80 * v / 0.6, YEL, 12 * (1 - v / 0.6) + 1)
    p.at(130, 118 + 14 - 14 * down, 1 - 0.06 * down, -14); hand(p)


@gif("g-arrow-right")
def _(p, u):
    p.at(150 + 24 * wob(u), 150).poly(ARROW, RED, WHITE, 10)


@gif("g-arrow-down")
def _(p, u):
    p.at(150, 150 + 24 * wob(u), 1, 90).poly(ARROW, YEL, DARK, 8)


@gif("g-arrows-run")
def _(p, u):
    for i in range(3):
        v = (u * 3 - i) % 3; on = v < 1.4
        p.at(70 + i * 80, 150, 1.08 if on else 0.92).line([(-28, -62), (30, 0), (-28, 62)], WHITE, 40); p.line([(-28, -62), (30, 0), (-28, 62)], "#f97316" if on else "#fdba74", 24)


@gif("g-swipe-up")
def _(p, u):
    for i in range(3):
        v = (u + i / 3) % 1; s = math.sin(math.pi * v)
        if s > 0.15: p.at(150, 190 - 130 * v, 0.6 + 0.5 * s).line([(-60, 34), (0, -26), (60, 34)], DARK, 36); p.line([(-60, 34), (0, -26), (60, 34)], WHITE, 22)
    p.at(150, 262).text(0, 0, "VUỐT LÊN", 40, WHITE, DARK, 4)


@gif("g-fire", 12, 70)
def _(p, u):
    a = TAU * u
    p.at(150, 170, 1, 0, 1 + 0.03 * math.sin(a), 1 + 0.06 * math.sin(a + 1)); p.poly(flame(112, a), "#ef2b16", WHITE, 7)
    p.at(150, 198, 0.72, 0, 0.74, 0.70 + 0.06 * math.sin(a + 2)); p.poly(flame(106, a + 1.6), "#ff8a1a")
    p.at(150, 222, 0.42, 0, 0.44, 0.40 + 0.05 * math.sin(a + 3)); p.poly(flame(106, a + 3), "#ffe14d")


@gif("g-sparkles")
def _(p, u):
    for x, y, r, f, c in ((120, 160, 96, 0, "#fff3b0"), (228, 84, 54, 0.35, WHITE), (232, 232, 44, 0.65, "#ffe066"), (60, 60, 36, 0.8, WHITE)):
        s = 0.35 + 0.65 * (0.5 + 0.5 * math.sin(TAU * (u + f))); p.at(x, y, s, 12 * wob(u + f)).poly(spark(r), c, "#f59e0b", 3)


@gif("g-hearts", 20)
def _(p, u):
    for i in range(6):
        v = (u + i / 6) % 1; s = min(1, v * 5) * min(1, (1 - v) * 3.2)
        if s > 0.1: p.at(70 + 160 * R[i][0] + 16 * math.sin(TAU * (v + R[i][1])), 285 - 250 * v, s * (0.55 + 0.5 * R[i][2]), 18 * math.sin(TAU * v + i)).poly(heart(40), [PINK, RED, "#fb7185"][i % 3], WHITE, 5)


@gif("g-heart-burst")
def _(p, u):
    s = 0.8 + 0.25 * abs(math.sin(math.pi * u)) ** 0.5
    for i in range(8):
        a = TAU * i / 8; r = 96 + 40 * u
        if u < 0.7: p.at(150 + r * math.cos(a), 150 + r * math.sin(a), 1 - u).oval(0, 0, 13, 13, YEL)
    p.at(150, 156, s).poly(heart(94), RED, WHITE, 9)


@gif("g-confetti", 20)
def _(p, u):
    for i in range(26):
        v = (u + R[i][0]) % 1
        p.at(300 * R[i][1] + 12 * math.sin(TAU * (v + R[i][2])), -14 + 328 * v, 1, 360 * (v + R[i][3]) * (1 if i % 2 else -1), 1, 0.25 + 0.75 * abs(math.cos(TAU * (v + R[i][4])))).poly([(-10, -7), (10, -7), (10, 7), (-10, 7)], [RED, YEL, GREEN, BLUE, PINK, PURPLE][i % 6])


@gif("g-coins", 18)
def _(p, u):
    for i in range(7):
        v = (u + i / 7) % 1; k = abs(math.cos(TAU * (v * 1.5 + R[i][1])))
        p.at(40 + 220 * R[i + 3][0], -34 + 368 * v, 1, 0, max(0.14, k), 1).oval(0, 0, 30, 30, "#b45309"); p.oval(0, 0, 26, 26, "#fbbf24"); p.oval(0, 0, 17, 17, "#fde68a")
        if k > 0.45: p.text(0, 0, "₫", 26, "#b45309")


@gif("g-bell")
def _(p, u):
    a = 20 * wob(u, 2) * (1 - u * 0.4); p.at(150, 50, 1, a)
    body = [(-18, 10), (18, 10), (58, 46), (66, 130), (92, 168), (-92, 168), (-66, 130), (-58, 46)]
    p.oval(0, 186, 24, 22, "#b45309", WHITE, 8); p.poly(body, "#fbbf24", WHITE, 9); p.line([(-90, 168), (90, 168)], "#f59e0b", 16); p.oval(0, 4, 15, 15, "#f59e0b")
    for s in (-1, 1):
        if abs(a) > 8: p.at(150, 130).ring(0, 0, 132, WHITE, 9, *(((-28, 10) if s > 0 else (170, 208))))


@gif("g-check-draw", 18)
def _(p, u):
    p.at(150, 150, back(min(1, u * 4)) if u < 0.9 else 1).oval(0, 0, 118, 118, GREEN, WHITE, 9)
    v = min(1, max(0, (u - 0.2) / 0.3)); pts = [(-56, 4), (-14, 46), (62, -42)]
    if v > 0:
        a, b = 59.4, 115.6; n = v * (a + b); out = [pts[0]]
        out.append(pts[1] if n > a else (pts[0][0] + 42 * n / a, pts[0][1] + 42 * n / a))
        if n > a: out.append((pts[1][0] + 76 * (n - a) / b, pts[1][1] - 88 * (n - a) / b))
        p.line(out, WHITE, 28)


@gif("g-cross-shake")
def _(p, u):
    p.at(150 + 12 * wob(u, 4) * (1 if u < 0.5 else 0), 150).oval(0, 0, 118, 118, RED, WHITE, 9); p.line([(-44, -44), (44, 44)], WHITE, 28); p.line([(44, -44), (-44, 44)], WHITE, 28)


@gif("g-star-spin")
def _(p, u):
    p.at(150, 150, 1, 72 * u).poly(starp(5, 0.5, 132), YEL, "#b45309", 8); p.at(150, 150, 0.62, 72 * u).poly(starp(5, 0.5, 120), "#fde68a")


@gif("g-excl")
def _(p, u):
    s = 1 + 0.12 * abs(wob(u)); p.at(150, 150, s, 7 * wob(u, 2)).poly([(-32, -126), (32, -126), (18, 40), (-18, 40)], RED, WHITE, 10); p.oval(0, 92, 25, 25, RED, WHITE, 10)


@gif("g-question")
def _(p, u):
    p.at(150, 150 - 10 * abs(wob(u)), 1, 9 * wob(u)).text(0, 0, "?", 250, YEL, DARK, 8)


@gif("g-circle-draw", 20, 60, 360, 240)
def _(p, u):
    v = ease(min(1, u / 0.5)); n = int(120 * v) + 2
    p.at(180, 120).line([((158 - 5 * t) * math.cos(t), (94 - 4 * t) * math.sin(t)) for t in np.linspace(-2.5, 4.2, 120)[:n]], RED, 13)


@gif("g-underline-draw", 20, 60, 420, 100)
def _(p, u):
    v = ease(min(1, u / 0.45)); n = int(80 * v) + 2
    p.at(0, 0).line([(24 + 372 * t, 46 + 14 * math.sin(t * 6)) for t in np.linspace(0, 1, 80)[:n]], YEL, 18)


@gif("g-bolt")
def _(p, u):
    on = u < 0.18 or 0.3 < u < 0.75
    p.at(150, 150, 1.06 if on else 0.94).poly(BOLT, "#fde047" if on else "#d9a400", WHITE if on else "#78350f", 9)


@gif("g-play")
def _(p, u):
    if u < 0.8: p.at(150, 150).ring(0, 0, 96 + 44 * u, RED, 14 * (1 - u))
    p.at(150, 150, 1 + 0.05 * wob(u)).oval(0, 0, 92, 92, RED, WHITE, 8); p.poly([(-26, -44), (50, 0), (-26, 44)], WHITE)


@gif("g-live", 12, 90, 300, 130)
def _(p, u):
    p.at(150, 65).box(-140, -50, 140, 50, 22, RED, WHITE, 6)
    if u < 0.55: p.oval(-92, 0, 20, 20, WHITE)
    p.text(32, 0, "LIVE", 70, WHITE)


@gif("g-sound", 12, 70)
def _(p, u):
    for i in range(7):
        k = 0.3 + 0.7 * abs(math.sin(TAU * (u + i * 0.17)) * math.cos(i)); x = 30 + i * 40; p.at(0, 0).line([(x, 150 - 100 * k), (x, 150 + 100 * k)], DARK, 30); p.line([(x, 150 - 100 * k), (x, 150 + 100 * k)], [CYAN, BLUE, PURPLE, PINK, PURPLE, BLUE, CYAN][i], 20)


@gif("g-clock", 24, 60)
def _(p, u):
    p.at(150, 150).oval(0, 0, 122, 122, WHITE, RED, 10)
    for i in range(12): a = TAU * i / 12; p.line([(98 * math.cos(a), 98 * math.sin(a)), (108 * math.cos(a), 108 * math.sin(a))], DARK, 8)
    a = TAU * u - math.pi / 2; p.line([(0, 0), (56 * math.cos(a / 12), 56 * math.sin(a / 12))], DARK, 14); p.line([(0, 0), (86 * math.cos(a), 86 * math.sin(a))], RED, 9); p.oval(0, 0, 11, 11, DARK)


@gif("g-count321", 30, 100)
def _(p, u):
    v = u * 3; n = 3 - int(v); f = v % 1
    p.at(150, 150).oval(0, 0, 126, 126, DARK, WHITE, 8); p.ring(0, 0, 108, YEL, 16, -90, -90 + 360 * (1 - f) + 1); p.at(150, 148, 1.25 - 0.25 * ease(f * 3)).text(0, 0, str(n), 150, WHITE)


def badge(name, text, fill, ink, kind, move):
    @gif(name, 16, 60, 320, 200 if kind != "burst" else 300)
    def f(p, u, text=text):
        h = p.h / 2; s = 1 + 0.07 * wob(u) if move == "pulse" else 1; r = 5 * wob(u, 2) if move == "shake" else (-6 if kind == "burst" else 0)
        press = max(0, wob(u)) if move == "press" else 0
        if kind == "burst": p.at(160, h, s, r + (4 * wob(u) if move == "pulse" else 0)).poly(starp(16, 0.84, 136), fill, WHITE, 6); p.text(0, 0, text, 74, ink, fit=190)
        elif kind == "button":
            p.at(160, h + 8).box(-142, -44, 142, 52, 46, "#00000055"); p.at(160, h + 7 * press, 1 - 0.04 * press).box(-142, -46, 142, 46, 46, fill, WHITE, 6); p.text(0, -2, text, 52, ink, fit=236)
        else: p.at(160, h, s, r).box(-142, -56, 142, 56, 20, fill, WHITE, 7); p.text(0, -2, text, 76, ink, fit=240)


for a in (("g-sale", "SALE", RED, WHITE, "burst", "pulse"), ("g-hot", "HOT", "#ea580c", WHITE, "burst", "shake"), ("g-new", "MỚI", GREEN, WHITE, "burst", "pulse"), ("g-freeship", "FREESHIP", "#0d9488", WHITE, "box", "pulse"),
          ("g-soc", "GIÁ SỐC", YEL, "#b91c1c", "box", "shake"), ("g-buy", "MUA NGAY", "#ea580c", WHITE, "button", "press"), ("g-follow", "+ THEO DÕI", "#fe2c55", WHITE, "button", "press"), ("g-cart", "XEM GIỎ HÀNG", "#f59e0b", DARK, "button", "press"),
          ("g-deal", "DEAL HỜI", PURPLE, WHITE, "box", "pulse"), ("g-last", "SẮP HẾT!", DARK, YEL, "box", "shake")): badge(*a)


@gif("g-like")
def _(p, u):
    k = max(0, wob(u)); p.at(150, 160 - 14 * k, 1 + 0.06 * k, -12 * k)
    p.box(-112, -10, -62, 96, 12, BLUE, WHITE, 8); body = [(-46, -4), (-8, -50), (-8, -110), (22, -118), (40, -86), (28, -28), (96, -28), (110, -4), (92, 90), (70, 104), (-46, 96)]; p.poly(body, "#fbbf24", WHITE, 8)
    for y in (12, 44, 74): p.line([(52, y), (92, y)], "#d97706", 6)


@gif("g-radar")
def _(p, u):
    for i in range(3):
        v = (u + i / 3) % 1; p.at(150, 150).ring(0, 0, 16 + 118 * v, CYAN, 2 + 12 * (1 - v))
    p.oval(0, 0, 18, 18, WHITE, "#0891b2", 7)


@gif("g-focus")
def _(p, u):
    r = 108 + 12 * abs(wob(u)); p.at(150, 150)
    for a in range(4): p.at(150, 150, 1, 90 * a).line([(-r, -r + 62), (-r, -r), (-r + 62, -r)], WHITE, 14)
    p.at(150, 150).oval(0, 0, 10, 10, RED)


@gif("g-flower", 20)
def _(p, u):
    for i in range(6): p.at(150, 150, 1, 60 * i + 60 * u).oval(0, -72, 40, 58, "#f9a8d4", WHITE, 5)
    p.at(150, 150).oval(0, 0, 40, 40, YEL, WHITE, 5)


@gif("g-loading", 12, 70)
def _(p, u):
    for i in range(12):
        k = ((i / 12 - u) % 1); c = int(255 - 190 * (1 - k)); p.at(150, 150, 1, 30 * i).line([(0, -64), (0, -112)], "#%02x%02x%02x" % (c, c, c), 18)


def save_gif(name):
    f, n, ms, w, h = G[name]; frames = []
    for i in range(n):
        p = Pen(w, h, 3); f(p, i / n); im = p.out(); v = np.asarray(im).copy(); solid = v[..., 3] >= 128
        v[~solid] = 0; frames.append((v[..., :3], solid))
    # One palette for all frames; the last index means see-through.
    strip = Image.fromarray(np.concatenate([np.where(s[..., None], c, c[s].mean(0).astype(np.uint8) if s.any() else 0) for c, s in frames]).astype(np.uint8), "RGB").quantize(63, dither=Image.Dither.NONE)
    out = []
    for c, s in frames:
        im = Image.fromarray(c, "RGB").quantize(palette=strip, dither=Image.Dither.NONE); v = np.asarray(im).copy(); v[~s] = 63
        g = Image.fromarray(v, "P"); g.putpalette((strip.getpalette() + [0] * 768)[:189] + [0, 0, 0] * 67); out.append(g)
    out[0].save(ROOT / "stickers" / f"{name}.gif", save_all=True, append_images=out[1:], duration=ms, loop=0, transparency=63, disposal=2, optimize=False)


# ---------- still stickers ----------
def stickers():
    def put(name, w, h, draw):
        p = Pen(w, h, 2); draw(p); p.out(True).save(ROOT / "stickers" / f"{name}.png", optimize=True)

    def label(text, fill, ink, kind):
        def f(p):
            if kind == "burst": p.at(256, 256, 1, -8).poly(starp(18, 0.87, 226), fill, WHITE, 8); p.text(0, 0, text, 140, ink, fit=330)
            elif kind == "tag": p.at(256, 120).poly([(-170, -88), (228, -88), (228, 88), (-170, 88), (-236, 0)], fill, WHITE, 8); p.oval(-176, 0, 15, 15, WHITE); p.text(34, -2, text, 110, ink, fit=340)
            elif kind == "stamp": p.at(256, 140, 1, -7).box(-224, -92, 224, 92, 16, "#ffffffee"); p.box(-214, -82, 214, 82, 12, fill); p.box(-204, -72, 204, 72, 8, "#ffffff"); p.text(0, -2, text, 100, fill, fit=380)
            else: p.at(256, 120).box(-232, -84, 232, 84, 84, fill, WHITE, 8); p.text(0, -3, text, 110, ink, fit=400)
        return f
    for n, text, fill, ink, kind in (("new", "MỚI", GREEN, WHITE, "burst"), ("hot", "HOT", ORANGE, WHITE, "burst"), ("off30", "-30%", RED, WHITE, "burst"), ("off50", "-50%", RED, YEL, "burst"), ("top1", "TOP 1", "#f59e0b", WHITE, "burst"),
                                     ("freeship", "FREESHIP", "#0d9488", WHITE, "tag"), ("gia", "GIÁ TỐT", YEL, "#b91c1c", "tag"), ("tang", "MUA 1 TẶNG 1", PINK, WHITE, "tag"), ("real", "CHÍNH HÃNG", "#b91c1c", WHITE, "stamp"), ("best", "BÁN CHẠY", "#1d4ed8", WHITE, "stamp"),
                                     ("okbuy", "NÊN MUA", "#15803d", WHITE, "stamp"), ("notbuy", "ĐỪNG MUA", "#b91c1c", WHITE, "stamp"), ("before", "TRƯỚC", "#475569", WHITE, "pill"), ("after", "SAU", GREEN, WHITE, "pill"), ("review", "REVIEW", PURPLE, WHITE, "pill"), ("unbox", "ĐẬP HỘP", ORANGE, WHITE, "pill"), ("tip", "MẸO HAY", BLUE, WHITE, "pill"), ("note", "LƯU Ý", YEL, DARK, "pill")):
        put(f"label-{n}", 512, 512 if kind == "burst" else 280 if kind == "stamp" else 240, label(text, fill, ink, kind))
    for i in range(1, 6): put(f"num-{i}", 320, 320, lambda p, i=i: (p.at(160, 160).oval(0, 0, 132, 132, [RED, ORANGE, "#eab308", GREEN, BLUE][i - 1], WHITE, 10), p.text(0, -4, str(i), 180, WHITE)))
    put("draw-crown", 400, 340, lambda p: (p.at(200, 170).poly([(-150, 110), (-160, -60), (-74, 16), (0, -120), (74, 16), (160, -60), (150, 110)], YEL, "#92400e", 9), p.line([(-140, 78), (140, 78)], "#f59e0b", 18), [p.oval(x, y, 17, 17, RED, WHITE, 4) for x, y in ((-158, -66), (0, -128), (158, -66))]))
    put("draw-bolt", 320, 320, lambda p: p.at(160, 160, 1.1).poly(BOLT, YEL, DARK, 9))
    put("draw-fire", 320, 380, lambda p: (p.at(160, 220).poly(flame(130, 0.5), "#ef2b16", WHITE, 8), p.at(160, 250, 0.72).poly(flame(124, 2), "#ff8a1a"), p.at(160, 278, 0.42).poly(flame(124, 3), "#ffe14d")))
    put("draw-drop", 260, 320, lambda p: (p.at(130, 200).poly(drop(90), "#38bdf8", WHITE, 8), p.oval(-28, 22, 14, 26, "#e0f2fe")))
    put("draw-marker", 700, 160, lambda p: p.at(350, 80).poly([(-330, -44), (326, -56), (334, 40), (-322, 54)], "#fde04799"))
    put("draw-tape", 600, 180, lambda p: p.at(300, 90, 1, -4).poly([(-270, -54), (270, -54), (258, -27), (270, 0), (258, 27), (270, 54), (-270, 54), (-258, 27), (-270, 0), (-258, -27)], "#fef3c7dd"))
    put("draw-splash", 500, 420, lambda p: (p.at(250, 210).poly([((150 + 60 * R[i % 40][0] * (1 if i % 2 else -0.6)) * math.cos(TAU * i / 26) * 1.2, (130 + 60 * R[i % 40][1] * (1 if i % 2 else -0.6)) * math.sin(TAU * i / 26)) for i in range(26)], PURPLE), [p.oval(x, y, r, r, PURPLE) for x, y, r in ((-214, -120, 20), (208, 130, 26), (190, -150, 14))]))
    put("draw-boom", 520, 460, lambda p: (p.at(260, 230).poly(starp(12, 0.66, 214, 0.1), RED, WHITE, 8), p.at(260, 230).poly(starp(12, 0.66, 158, 0.3), YEL), p.at(260, 230, 1, -10).text(0, 0, "BÙM!", 104, WHITE, DARK, 7)))
    put("draw-wow", 520, 400, lambda p: (p.at(260, 190).poly(starp(14, 0.78, 190, 0.1), CYAN, WHITE, 8), p.at(260, 190, 1, -8).text(0, 0, "WOW!", 110, YEL, DARK, 7)))
    put("draw-phone", 260, 460, lambda p: (p.at(130, 230).box(-104, -204, 104, 204, 34, DARK, WHITE, 8), p.box(-90, -176, 90, 176, 16, "#e2e8f0"), p.line([(-24, -190), (24, -190)], "#475569", 8)))
    put("draw-sun", 420, 420, lambda p: ([p.at(210, 210, 1, 45 * i).line([(0, -132), (0, -176)], "#f59e0b", 24) for i in range(8)], p.at(210, 210).oval(0, 0, 104, 104, YEL, WHITE, 8)))
    put("draw-cloud", 480, 320, lambda p: [[p.at(240, 180).oval(x, y, r + w, r + w, c) for x, y, r in ((-110, 30, 70), (0, -30, 100), (110, 26, 74), (0, 46, 66))] for w, c in ((8, "#94a3b8"), (0, WHITE))])
    put("draw-flower", 360, 360, lambda p: ([p.at(180, 180, 1, 72 * i).oval(0, -84, 52, 66, "#f9a8d4", WHITE, 6) for i in range(5)], p.at(180, 180).oval(0, 0, 46, 46, YEL, WHITE, 6)))
    put("draw-leaf", 320, 360, lambda p: (p.at(160, 170, 1, 24).poly([(86 * math.sin(t) * (1 if t < math.pi else 1) * abs(math.sin(t)) ** 0.2, -140 * math.cos(t)) for t in np.linspace(0, TAU, 70)[:-1]], GREEN, WHITE, 7), p.line([(0, -90), (0, 176)], "#14532d", 9)))


# ---------- sound ----------
SR = 44100
rng = np.random.default_rng(11)
T = lambda s: np.arange(int(SR * s)) / SR
noise = lambda s: rng.standard_normal(int(SR * s))
sine = lambda f, t, ph=0.0: np.sin(TAU * f * t + ph)
sweep = lambda f: np.sin(TAU * np.cumsum(f) / SR)


def band(x, lo, hi):
    f = np.fft.rfft(x, axis=0); q = np.fft.rfftfreq(len(x), 1 / SR); k = (1 / (1 + (lo / np.maximum(q, 1)) ** 4)) * (1 / (1 + (q / hi) ** 4))
    return np.fft.irfft(f * (k if x.ndim == 1 else k[:, None]), len(x), axis=0)


def mix(sec, *parts):
    """Sounds laid on one another: (start second, samples, loudness)."""
    o = np.zeros(int(SR * sec))
    for at, x, v in parts:
        i = int(at * SR); n = min(len(x), len(o) - i)
        if n > 0: o[i:i + n] += x[:n] * v
    return o


def bell(f, s=1.2, k=5, odd=(1, 2.76, 5.4, 8.9)):
    t = T(s); return sum(sine(f * m, t) * np.exp(-t * k * (1 + i * 0.7)) / (i + 1) for i, m in enumerate(odd))


def pluck(f, s=0.8, k=5, bright=6):
    t = T(s); return sum(sine(f * n, t) * np.exp(-t * k * (0.6 + 0.5 * n)) / n for n in range(1, bright))


def click(s=0.03, lo=1500, hi=9000, k=180): return band(noise(s), lo, hi) * np.exp(-T(s) * k)


def voice(f, t, forms=((700, 1.0), (1200, 0.6), (2600, 0.25))):
    """Buzz through a mouth-like filter."""
    ph = np.cumsum(np.broadcast_to(f, t.shape)) / SR; x = 2 * (ph % 1) - 1; s = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(s * sum(a / (1 + ((q - c) / 110) ** 2) for c, a in forms), len(x))


def sfx():
    o = {}
    t = T(0.6); u = t / 0.6; n = noise(0.6)
    o["whoosh-long"] = mix(1.2, (0, (band(noise(1.2), 200, 900) * (1 - T(1.2) / 1.2) + band(noise(1.2), 900, 5000) * T(1.2) / 1.2) * np.sin(math.pi * T(1.2) / 1.2) ** 2, 1))
    o["whoosh-low"] = band(noise(0.7), 80, 700) * np.sin(math.pi * T(0.7) / 0.7) ** 3
    o["zip"] = sweep(300 * 2 ** (np.minimum(1, T(0.28) / 0.28) * 4)) * np.exp(-T(0.28) * 4) * 0.8 + band(noise(0.28), 3000, 10000) * 0.3
    o["tear"] = band(noise(0.7), 900, 9000) * (0.4 + 0.6 * (rng.random(70).repeat(int(SR * 0.7) // 70 + 1)[:int(SR * 0.7)])) * np.minimum(1, T(0.7) * 30) * (1 - T(0.7) / 0.7) ** 0.5
    o["page"] = mix(0.55, (0, band(noise(0.35), 700, 6000) * np.sin(math.pi * T(0.35) / 0.35) ** 2, 0.8), (0.3, click(0.1, 300, 3000, 50), 0.9))
    o["glass"] = mix(1.5, (0, click(0.06, 1200, 12000, 60), 1.6), *[(0.02 + 0.5 * rng.random() ** 2, bell(2400 + 4200 * rng.random(), 0.5, 11), 0.22) for _ in range(26)])
    o["rewind"] = sweep(900 + 700 * np.sin(TAU * 7 * T(0.9)) + 900 * T(0.9) / 0.9) * 0.35 * np.sin(math.pi * T(0.9) / 0.9) + band(noise(0.9), 1500, 6000) * 0.3 * np.sin(math.pi * T(0.9) / 0.9)
    o["tape-stop"] = sum(sweep(f * np.maximum(0.02, 1 - T(0.9) / 0.85) ** 1.4) / k for f, k in ((220, 1), (330, 1.6), (440, 2))) * (1 - T(0.9) / 0.95)
    o["laser"] = sweep(2600 * np.exp(-T(0.35) * 8) + 160) * np.exp(-T(0.35) * 7)
    t = T(1.6); o["impact"] = sweep(34 + 120 * np.exp(-t * 20)) * np.exp(-t * 2.6) + band(noise(1.6), 60, 2400) * np.exp(-t * 9) * 0.8
    t = T(2.6); o["braam"] = np.tanh(sum((2 * ((f * t) % 1) - 1) for f in (55, 55.4, 82.4, 110.3)) * 0.8) * np.minimum(1, t * 14) * np.exp(-t * 1.1); o["braam"] = band(o["braam"], 30, 1100)
    t = T(2.2); o["suction"] = (band(noise(2.2), 400, 7000) * 0.6 + sweep(90 * 2 ** (t / 2.2 * 3)) * 0.35) * (t / 2.2) ** 3
    t = T(1.2); o["punch"] = sweep(50 + 200 * np.exp(-T(0.4) * 30)) * np.exp(-T(0.4) * 11) + click(0.4, 200, 3500, 45) * 0.9
    t = T(1.4); o["gong"] = bell(110, 1.4, 2.2, (1, 1.48, 2.1, 2.9, 3.7, 5.1))
    o["tada"] = mix(1.5, *[(at, sum(np.tanh(sine(f * m, T(d)) * 1.6) / m for m in (1, 2, 3)) * np.exp(-T(d) * k), 0.3) for at, d, k in ((0, 0.16, 6), (0.17, 1.3, 2.4)) for f in (523, 659, 784)])
    o["win"] = mix(1.3, *[(i * 0.09, pluck(f, 0.8, 4), 0.6) for i, f in enumerate((523, 659, 784, 1047, 1319))])
    o["fail"] = mix(1.5, *[(i * 0.32, voice(f * (1 - 0.03 * np.sin(TAU * 6 * T(d))), T(d), ((400, 1), (900, 0.4))) * np.exp(-T(d) * 1.6), 1) for i, (f, d) in enumerate(((233, 0.3), (220, 0.3), (208, 0.3), (196, 0.55)))])
    o["notify"] = mix(0.9, (0, bell(880, 0.6, 7), 0.7), (0.13, bell(1318, 0.75, 6), 0.7))
    o["message"] = mix(0.5, (0, sweep(500 + 500 * np.minimum(1, T(0.12) / 0.1)) * np.exp(-T(0.12) * 12), 0.8), (0.1, sweep(800 + 500 * np.minimum(1, T(0.16) / 0.1)) * np.exp(-T(0.16) * 14), 0.8))
    o["bubble"] = mix(0.7, *[(i * 0.11, sweep(350 * (1 + i * 0.25) * (1 + 1.6 * T(0.09) / 0.09)) * np.sin(math.pi * T(0.09) / 0.09), 0.8) for i in range(5)])
    o["cash"] = mix(1.3, (0, click(0.05, 1500, 8000, 60), 1), (0.09, click(0.05, 1500, 8000, 60), 1), (0.17, bell(2093, 1.0, 4), 0.6), (0.17, bell(2637, 1.0, 4), 0.5))
    o["bell-shop"] = mix(1.6, (0, bell(1568, 1.5, 3), 0.8), (0.22, bell(1318, 1.3, 3), 0.7))
    o["knock"] = mix(0.9, *[(at, sweep(150 + 160 * np.exp(-T(0.12) * 60)) * np.exp(-T(0.12) * 32) + click(0.12, 300, 2500, 70) * 0.6, 1) for at in (0, 0.2, 0.4)])
    o["clap"] = mix(0.5, *[(at, band(noise(0.16), 700, 4200) * np.exp(-T(0.16) * 34), 1) for at in (0, 0.011, 0.024)])
    ap = np.zeros(int(SR * 3)); hit = band(noise(0.12), 700, 4500) * np.exp(-T(0.12) * 50)
    for at in np.sort(rng.random(420)) * 2.8:
        i = int(at * SR); k = min(len(hit), len(ap) - i); ap[i:i + k] += hit[:k] * (0.4 + 0.6 * rng.random())
    o["applause"] = ap * np.minimum(1, T(3) * 3) * np.minimum(1, (3 - T(3)) * 1.2)
    o["footsteps"] = mix(1.9, *[(i * 0.45, sweep(70 + 60 * np.exp(-T(0.14) * 50)) * np.exp(-T(0.14) * 28) + click(0.14, 400, 3000, 60) * 0.35, 1) for i in range(4)])
    o["door"] = mix(1.3, (0, voice(95 + 60 * np.sin(TAU * 1.1 * T(0.7)) ** 2, T(0.7), ((900, 1), (1700, 0.7))) * 0.5 * np.sin(math.pi * T(0.7) / 0.7), 0.7), (0.75, sweep(60 + 90 * np.exp(-T(0.35) * 30)) * np.exp(-T(0.35) * 12) + click(0.35, 150, 1500, 22) * 0.9, 1))
    o["water"] = mix(1.0, *[(at, sweep(f * (1 + 1.8 * T(0.11) / 0.11)) * np.sin(math.pi * T(0.11) / 0.11) ** 2, 0.9) for at, f in ((0, 520), (0.3, 700), (0.62, 460))])
    o["boing"] = sweep(180 + 130 * np.sin(TAU * 11 * T(0.8)) * np.exp(-T(0.8) * 3.4) + 60) * np.exp(-T(0.8) * 4)
    o["slide-up"] = sweep(320 * 2 ** (T(0.5) / 0.5 * 2)) * np.sin(math.pi * T(0.5) / 0.5) ** 0.6 * 0.7
    o["slide-down"] = sweep(1280 * 2 ** (-T(0.6) / 0.6 * 2.2)) * np.sin(math.pi * T(0.6) / 0.6) ** 0.6 * 0.7
    o["quack"] = mix(0.5, *[(at, voice(290 - 420 * T(0.16), T(0.16), ((900, 1), (1500, 0.9), (2600, 0.4))) * np.sin(math.pi * T(0.16) / 0.16) ** 0.5, 1) for at in (0, 0.24)])
    o["drumroll"] = mix(2.2, *[(i * 0.045, (band(noise(0.07), 250, 5000) * np.exp(-T(0.07) * 45) + sweep(190 + 0 * T(0.07)) * np.exp(-T(0.07) * 60) * 0.5) * (0.35 + 0.65 * i / 40), 1) for i in range(40)], (1.85, band(noise(0.35), 1800, 12000) * np.exp(-T(0.35) * 8), 1.5))
    o["arcade"] = mix(0.6, *[(i * 0.07, np.sign(sine(f, T(0.1))) * np.exp(-T(0.1) * 9), 0.4) for i, f in enumerate((523, 784, 1047, 1568))])
    o["powerup"] = np.sign(sweep(220 * 2 ** (np.floor(T(0.7) / 0.07) / 10 * 2.2))) * 0.35 * (1 - T(0.7) / 0.75)
    o["wind"] = band(noise(4), 150, 900) * (0.55 + 0.45 * np.sin(TAU * 0.4 * T(4))) * np.minimum(1, T(4) * 1.5) * np.minimum(1, (4 - T(4)) * 1.5)
    drops = np.zeros(int(SR * 4))
    for at in rng.random(900) * 3.95: i = int(at * SR); x = click(0.012, 2500, 11000, 300); k = min(len(x), len(drops) - i); drops[i:i + k] += x[:k] * rng.random()
    o["rain"] = (band(noise(4), 900, 8000) * 0.22 + drops * 0.5) * np.minimum(1, T(4) * 2) * np.minimum(1, (4 - T(4)) * 2)
    o["fire"] = (band(noise(3.5), 100, 900) * 0.35 + mix(3.5, *[(rng.random() * 3.4, click(0.02, 900, 7000, 200), 1.2 * rng.random()) for _ in range(90)])) * np.minimum(1, T(3.5) * 3) * np.minimum(1, (3.5 - T(3.5)) * 2)
    t = T(3); o["birds"] = mix(3, *[(at, sweep(f + 900 * np.sin(TAU * 18 * T(0.16))) * np.sin(math.pi * T(0.16) / 0.16) ** 2, 0.5) for at, f in ((0.1, 3600), (0.32, 3900), (0.54, 3500), (1.3, 4300), (1.5, 4500), (2.2, 3700), (2.4, 4000), (2.6, 3600))])
    o["suspense"] = (sum(sine(f, T(3.5), i) for i, f in enumerate((73.4, 77.8, 110, 116.5))) * 0.3 + band(noise(3.5), 200, 1200) * 0.12) * (0.2 + 0.8 * T(3.5) / 3.5) * np.minimum(1, (3.5 - T(3.5)) * 3)
    write("sfx", o, 1)


def write(kind, sounds, channels):
    def one(item):
        name, x = item; x = np.asarray(x, dtype=np.float64); x = x / np.abs(x).max() * (0.8 if kind == "sfx" else 0.72)
        f = int(SR * (0.012 if kind == "sfx" else 1.2)); ramp = np.linspace(1, 0, f); x[-f:] *= ramp if x.ndim == 1 else ramp[:, None]
        tmp = ROOT / kind / f"{name}.wav"
        with wave.open(str(tmp), "wb") as w: w.setnchannels(channels); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype("<i2").tobytes())
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-b:a", "112k" if kind == "sfx" else "96k", str(tmp.with_suffix(".mp3"))], check=True); tmp.unlink()
    with ThreadPoolExecutor(3) as ex: list(ex.map(one, sounds.items()))


# ---------- music: chords, bass, drums and a tune, all by rule ----------
NOTE = lambda m: 440 * 2 ** ((m - 69) / 12)


def kick(k=26): t = T(0.4); return sweep(46 + 130 * np.exp(-t * k)) * np.exp(-t * 8)
def snare(): t = T(0.25); return band(noise(0.25), 500, 8000) * np.exp(-t * 18) * 0.8 + sweep(190 + 0 * t) * np.exp(-t * 26) * 0.6
def rim(): t = T(0.08); return sine(1700, t) * np.exp(-t * 70) + click(0.08, 1200, 6000, 90)
def hat(s=0.05): t = T(s); return band(noise(s), 6500, 15000) * np.exp(-t * 3 / s)
def shaker(): t = T(0.09); return band(noise(0.09), 4000, 11000) * np.sin(math.pi * t / 0.09) ** 2
def saw(f, t): return 2 * ((f * t) % 1) - 1


def pad(ms, s, hi=1400, kind="saw"):
    t = T(s); x = sum((saw(NOTE(m) * d, t + m * 0.013) if kind == "saw" else sine(NOTE(m) * d, t) + 0.3 * sine(2 * NOTE(m) * d, t)) for m in ms for d in (0.997, 1.003)); env = np.minimum(1, t * 3) * np.minimum(1, (s - t) * 4)
    return band(x, 90, hi) * env / len(ms)


def keys(m, s=1.1, k=3.2): t = T(s); f = NOTE(m); return (sine(f, t) + 0.45 * sine(2 * f, t) * np.exp(-t * 4) + 0.2 * sine(4 * f, t) * np.exp(-t * 9)) * np.exp(-t * k) * np.minimum(1, t * 300)
def lead(m, s, kind): t = T(s); f = NOTE(m) * (1 + 0.004 * np.sin(TAU * 5.2 * t) * np.minimum(1, t * 3)); x = np.sign(sweep(f)) * 0.5 if kind == "square" else sweep(f) + 0.3 * sweep(2 * f); return x * np.minimum(1, t * 60) * np.minimum(1, (s - t) * 18)
def bassn(m, s, kind="sine"): t = T(s); f = NOTE(m); x = np.tanh(2.2 * sine(f, t)) if kind == "sine" else band(saw(f, t), 30, 700) * 1.4; return x * np.minimum(1, t * 200) * np.minimum(1, (s - t) * 30) * np.exp(-t * 1.2)


C = {"pop": [(60, 64, 67), (55, 59, 62), (57, 60, 64), (53, 57, 60)], "sad": [(57, 60, 64), (53, 57, 60), (60, 64, 67), (55, 59, 62)], "jazz": [(62, 65, 69, 72), (55, 59, 65, 69), (60, 64, 67, 71), (57, 60, 64, 67)],
     "dark": [(57, 60, 64), (57, 60, 65), (56, 59, 64), (57, 60, 64)], "epic": [(57, 60, 64), (53, 57, 60), (60, 64, 67), (55, 59, 62)], "penta": [(60, 64, 67), (57, 60, 64), (62, 65, 69), (55, 59, 62)]}
PENTA = [0, 2, 4, 7, 9, 12, 14, 16]
MINOR = [0, 3, 5, 7, 10, 12, 15, 17]


def tune(chords, bars, seed, scale, dens, root=72):
    """A two bar phrase, answered and repeated: notes as (beat, note, length)."""
    g = np.random.default_rng(seed); out = []; phrase = []; i = 3
    for s in range(16):
        if s % 8 == 0 or g.random() < dens: i = int(np.clip(i + g.integers(-2, 3), 0, 7)); phrase.append((s / 2, i))
    for b in range(0, bars, 2):
        for n, (at, i) in enumerate(phrase):
            j = int(np.clip(i + (1 if (b // 2) % 2 and at >= 6 else 0), 0, 7)); nxt = phrase[n + 1][0] if n + 1 < len(phrase) else 8
            m = root + scale[j]; ch = chords[((b * 4 + int(at)) // 4) % len(chords)]
            if at % 4 == 0: m = min((c + 12 * k for c in ch for k in (0, 1, 2)), key=lambda v: abs(v - m))
            out.append((b * 4 + at, m, min(1.5, nxt - at)))
    return out


def song(bpm, bars, chords, drum, bass, pads, arp, mel, seed=1, swing=0.0, scale=PENTA, dens=0.5, lead_kind="sine", hi=1400, lofi=False):
    q = 60 / bpm; sec = bars * 4 * q + 1.2; L, Rr = np.zeros(int(SR * sec)), np.zeros(int(SR * sec)); duck = np.ones(len(L))
    def put(beat, x, v, pan=0.0):
        f = beat % 1; beat = beat + (swing * 0.5 if 0.4 < f < 0.6 or 0.2 < f % 0.5 < 0.3 else 0); i = int(beat * q * SR); n = min(len(x), len(L) - i)
        if n > 0: L[i:i + n] += x[:n] * v * (1 - max(0, pan)); Rr[i:i + n] += x[:n] * v * (1 + min(0, pan))
    K, S, H, Ho, Ri, Sh = kick(), snare(), hat(), hat(0.22), rim(), shaker(); cache = {}
    def c(key, f):
        if key not in cache: cache[key] = f()
        return cache[key]
    for b in range(bars):
        ch = chords[b % len(chords)]; full = b >= 2 or bars < 10
        if pads:
            for w in (-0.35, 0.35): put(b * 4, c(("p", ch, w), lambda: pad([m + (12 if w > 0 else 0) for m in ch], 4 * q + 0.15, hi, pads)), 0.17 if w < 0 else 0.10, w)
        root = ch[0] - 24 if ch[0] >= 57 else ch[0] - 12
        if full:
            for at, ln, up in {"root": [(0, 3.6, 0)], "pump": [(x + 0.5, 0.42, 0) for x in range(4)], "walk": [(0, 1.4, 0), (1.5, 0.9, 7), (2.5, 1.3, 0)], "eight": [(x / 2, 0.45, 12 if x == 5 else 0) for x in range(8)], "808": [(0, 1.6, 0), (1.75, 0.7, 0), (2.5, 1.2, -2 if b % 4 == 3 else 0)], "": []}[bass]: put(b * 4 + at, c(("b", root + up, ln), lambda: bassn(root + up, ln * q, "sine" if bass in ("root", "808", "walk") else "saw")), 0.42)
            for at, x, v, pn in {"four": [(i, K, 0.75, 0) for i in range(4)] + [(1, S, 0.35, 0), (3, S, 0.35, 0)] + [(i + 0.5, Ho, 0.18, 0.2) for i in range(4)] + [(i / 4, H, 0.07, -0.3) for i in range(16)],
                                 "pop": [(0, K, 0.75, 0), (2.5, K, 0.6, 0), (1, S, 0.45, 0), (3, S, 0.45, 0)] + [(i / 2, H, 0.14, 0.25) for i in range(8)], "lofi": [(0, K, 0.6, 0), (1.75, K, 0.35, 0), (2.5, K, 0.45, 0), (1, Ri, 0.3, 0.1), (3, Ri, 0.3, 0.1)] + [(i / 2, H, 0.08 + 0.04 * (i % 2), 0.3) for i in range(8)],
                                 "trap": [(0, K, 0.8, 0), (1.75, K, 0.5, 0), (2.5, K, 0.7, 0), (2, S, 0.6, 0)] + [(i / 4, H, 0.12 - 0.05 * (i % 2), 0.25) for i in range(16)] + [(3 + i / 8, H, 0.1, 0.25) for i in range(8) if b % 2], "epic": [(0, K, 0.95, 0), (1.5, K, 0.5, 0), (2, K, 0.8, 0), (3, K, 0.5, 0), (3.5, K, 0.6, 0), (2, S, 0.3, 0)],
                                 "soft": [(0, K, 0.4, 0), (2, K, 0.35, 0)] + [(i / 2, Sh, 0.16, 0.3 if i % 2 else -0.3) for i in range(8)], "tet": [(0, K, 0.7, 0), (1.5, K, 0.45, 0), (2, K, 0.6, 0), (1, S, 0.3, 0), (3, S, 0.35, 0), (3.5, S, 0.22, 0)] + [(i / 2, Ho, 0.14, 0.3) for i in (1, 3, 5, 7)], "": []}[drum]:
                put(b * 4 + at, x, v, pn)
                if x is K and drum == "four": i = int((b * 4 + at) * q * SR); n = min(int(q * 0.8 * SR), len(duck) - i); duck[i:i + n] = np.minimum(duck[i:i + n], 0.35 + 0.65 * (np.arange(n) / n) ** 0.6)
        if arp:
            step = {"8": 0.5, "16": 0.25, "4": 1}[arp[0]]; kind = arp[1]; seq = [0, 1, 2, 1] if len(ch) == 3 else [0, 2, 1, 3]
            for i in range(int(4 / step)):
                m = ch[seq[i % 4] % len(ch)] + 12 * (1 + (i // 4) % 2 * (kind != "chord")); x = c(("a", m, kind), lambda: pluck(NOTE(m), 0.7, 5) if kind == "pluck" else keys(m) if kind in ("keys", "chord") else bell(NOTE(m), 0.9, 5, (1, 2, 4.1)) if kind == "bell" else lead(m, 0.2, "square") * np.exp(-T(0.2) * 12))
                put(b * 4 + i * step, x, 0.15 * (1 if i % 2 == 0 else 0.7), 0.4 if i % 2 else -0.4)
    if mel:
        for at, m, ln in tune(chords, bars - (4 if bars > 12 else 0), seed, scale, dens):
            if bars > 12 and at < 16: continue
            x = keys(m, 1.4, 2.4) if mel == "keys" else pluck(NOTE(m), 1.0, 3.6, 8) if mel == "pluck" else bell(NOTE(m), 1.3, 3.4, (1, 2, 3)) if mel == "bell" else lead(m, ln * q * 0.95, lead_kind); put(at, x, 0.2); put(at + 0.75, x, 0.05, 0.6); put(at + 1.5, x, 0.03, -0.6)
    out = np.stack([L * duck, Rr * duck], 1)
    # A little room, then gentle limiting.
    wet = np.zeros_like(out)
    for d, v in ((0.031, 0.16), (0.047, 0.13), (0.071, 0.1), (0.113, 0.07)): k = int(d * SR); wet[k:, 0] += out[:-k, 1] * v; wet[k:, 1] += out[:-k, 0] * v
    out = out + band(wet, 250, 5000)
    if lofi: out = band(out, 60, 4200) * 1.2 + np.stack([band(noise(len(out) / SR), 2000, 9000)[:len(out)] * 0.006] * 2, 1)
    return np.tanh(out * 1.1)


SONGS = {
    "lofi-chieu": lambda: song(78, 16, C["jazz"], "lofi", "walk", "sine", ("4", "chord"), "keys", 3, 0.22, PENTA, 0.4, lofi=True),
    "vui-tuoi": lambda: song(118, 24, C["pop"], "pop", "eight", "", ("8", "pluck"), "bell", 5, dens=0.55),
    "nang-dong": lambda: song(126, 24, C["sad"], "four", "pump", "saw", ("16", "pluck"), "lead", 9, dens=0.45, hi=1900),
    "ban-hang": lambda: song(110, 20, C["penta"], "pop", "walk", "saw", ("8", "keys"), "pluck", 12, dens=0.5),
    "trap-dam": lambda: song(140, 24, C["dark"], "trap", "808", "sine", ("8", "bell"), "", 4, hi=900),
    "cam-dong": lambda: song(72, 12, C["sad"], "", "root", "saw", ("8", "keys"), "keys", 8, dens=0.35, hi=1100),
    "hung-trang": lambda: song(96, 16, C["epic"], "epic", "eight", "saw", ("16", "pluck"), "lead", 14, scale=PENTA, dens=0.35, lead_kind="sine", hi=2200),
    "hoi-hop": lambda: song(88, 14, C["dark"], "soft", "root", "saw", ("8", "bell"), "", 2, hi=700),
    "le-hoi": lambda: song(124, 24, C["penta"], "tet", "walk", "", ("8", "pluck"), "pluck", 21, dens=0.65),
    "game-8bit": lambda: song(132, 24, C["pop"], "pop", "eight", "", ("16", "chip"), "lead", 17, dens=0.6, lead_kind="square"),
    "thu-gian": lambda: song(66, 12, C["jazz"], "soft", "root", "sine", ("8", "pluck"), "bell", 30, dens=0.3, hi=1000),
    "cong-nghe": lambda: song(120, 24, C["epic"], "four", "pump", "saw", ("16", "chip"), "", 6, hi=1500),
}

if __name__ == "__main__":
    want = sys.argv[1:] or ["stickers", "gifs", "sfx", "music"]
    (ROOT / "music").mkdir(exist_ok=True)
    if "stickers" in want: stickers()
    if "gifs" in want:
        for n in G: save_gif(n)
    if "sfx" in want: sfx()
    if "music" in want:
        for n, f in SONGS.items():
            if len(want) == 1 or n in want: write("music", {n: f()}, 2)
