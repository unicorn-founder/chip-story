#!/usr/bin/env python3
"""Hand replay video: 66 in the BB vs a HJ open at 15bb effective.

    python3 render.py                 # writes 66-bb-vs-hj.mp4 next to this file
    python3 render.py --stills 9 30   # PNG stills at those seconds, for checking

A 9-max portrait table in the Poker Creator base palette (purple felt, black
rail, dark overlay panels, #7C5CFF accent, #34D27B win), Schibsted Grotesk +
Geist Mono from the mobile app, SFX from apps/mobile/assets/sfx.

The hand text gives no blinds, open size or villain cards, so this assumes
1,000/2,000 with a 2,000 BB ante, a 2bb open, HJ on exactly 15bb (hero covers),
and leaves villain's cards unknown. Equity numbers come from range_equity.py.
"""
import os, sys, math, subprocess
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "../.."))
FD = f"{REPO}/apps/mobile/node_modules/@expo-google-fonts"
BOLD = f"{FD}/schibsted-grotesk/700Bold/SchibstedGrotesk_700Bold.ttf"
SEMI = f"{FD}/schibsted-grotesk/600SemiBold/SchibstedGrotesk_600SemiBold.ttf"
MED = f"{FD}/schibsted-grotesk/500Medium/SchibstedGrotesk_500Medium.ttf"
MONO = f"{FD}/geist-mono/500Medium/GeistMono_500Medium.ttf"
SUITF = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"  # the brand fonts have no suit glyphs
SFX = f"{REPO}/apps/mobile/assets/sfx"
OUT = f"{HERE}/66-bb-vs-hj.mp4"

W, H, FPS = 1080, 1920, 30

# ── Palette (lib/reel/style.ts "Poker Creator" preset + globals.css) ──
BG0, BG1 = (12, 12, 22), (24, 19, 52)
FELT_HI, FELT_LO = (118, 88, 250), (78, 46, 206)
RAIL = (11, 11, 14)
ACCENT, WIN, TEXT, MUTED = (124, 92, 255), (52, 210, 123), (243, 243, 250), (139, 142, 168)
AMBER, NEG = (240, 140, 0), (229, 72, 77)
INK, INK2, INK3 = (17, 20, 42), (86, 91, 115), (142, 147, 168)
PANEL = (10, 10, 10)
CARD_RED, CARD_BLACK = (214, 59, 46), (17, 17, 20)
SUITS = {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}


@lru_cache(None)
def F(path, size):
    return ImageFont.truetype(path, size)


def ease_out(x):
    x = max(0.0, min(1.0, x)); return 1 - (1 - x) ** 3


def ease_in_out(x):
    x = max(0.0, min(1.0, x)); return 3 * x * x - 2 * x * x * x


def ease_back(x):
    x = max(0.0, min(1.0, x)); c = 1.9; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2


def lerp(a, b, k):
    return a + (b - a) * k


def fmt(n):
    return f"{n:,}"


def with_alpha(img, a):
    if a >= 0.999: return img
    r, g, b, al = img.split()
    al = al.point(lambda v: int(v * max(0.0, a)))
    return Image.merge("RGBA", (r, g, b, al))


_fade_cache = {}


def faded(key, img, a):
    q = round(max(0.0, min(1.0, a)) * 24) / 24
    if q >= 1: return img
    k = (key, q)
    if k not in _fade_cache: _fade_cache[k] = with_alpha(img, q)
    return _fade_cache[k]


def paste(frame, img, cx, cy, alpha=1.0, scale=1.0, sx=1.0, key=None):
    """Composite img centred on (cx, cy)."""
    if alpha <= 0.01 or scale <= 0.01 or sx <= 0.01: return
    if scale != 1.0 or sx != 1.0:
        w = max(1, int(img.width * scale * sx)); h = max(1, int(img.height * scale))
        img = img.resize((w, h), Image.BILINEAR)
        key = None
    if alpha < 0.999:
        img = faded(key, img, alpha) if key else with_alpha(img, alpha)
    x, y = int(round(cx - img.width / 2)), int(round(cy - img.height / 2))
    # clip to the frame
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(W, x + img.width), min(H, y + img.height)
    if x1 <= x0 or y1 <= y0: return
    if (x0, y0, x1, y1) != (x, y, x + img.width, y + img.height):
        img = img.crop((x0 - x, y0 - y, x1 - x, y1 - y))
    frame.alpha_composite(img, (x0, y0))


def text_w(font, s):
    return font.getlength(s)


def wrap(s, font, maxw):
    words, lines, cur = s.split(), [], ""
    for wd in words:
        t = (cur + " " + wd).strip()
        if text_w(font, t) <= maxw: cur = t
        else: lines.append(cur); cur = wd
    if cur: lines.append(cur)
    return lines


def soft_shadow(w, h, radius, blur, alpha, pad):
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle([pad, pad, pad + w, pad + h], radius, fill=(0, 0, 0, int(255 * alpha)))
    return im.filter(ImageFilter.GaussianBlur(blur))


# ── Geometry ──────────────────────────────────────────────────────────
TCX, TCY = 540, 852
RAIL_BOX = (190, 292, 890, 1412)            # stadium: radius = half the width
FELT_IN, LINE_IN = 36, 104
BOARD_Y, CARD_W, CARD_H, CARD_GAP = 852, 92, 128, 9
POT_XY = (540, 1000)
DECK = (540, 852)

#            label    plate centre   bet spot       pill spot (None = right of plate)
SEATS = [
    ("BB",    (540, 1440), (540, 1166), None),
    ("UTG",   (150, 1226), (300, 1150), (150, 1300)),
    ("UTG+1", (128, 906),  (290, 1010), (128, 980)),
    ("MP",    (150, 586),  (300, 690),  (150, 660)),
    ("LJ",    (360, 332),  (400, 540),  (360, 406)),
    ("HJ",    (720, 332),  (690, 540),  (720, 406)),
    ("CO",    (930, 586),  (780, 690),  (930, 660)),
    ("BTN",   (952, 906),  (790, 1010), (952, 980)),
    ("SB",    (930, 1226), (790, 1146), (930, 1300)),
]
HERO, VILLAIN = 0, 5
AV_DY = -76          # avatar centre relative to plate centre
START = [46000, 52000, 38000, 62000, 44000, 30000, 58000, 42000, 36000]
BB = 2000
HERO_CARDS = ["6h", "6c"]
BOARD = ["As", "7d", "2c", "Jh", "Qd"]


def av_xy(s):
    x, y = SEATS[s][1]; return (x, y + AV_DY)


def card_slot(s, k):
    ax, ay = av_xy(s)
    if s == HERO: return (ax + (-39 if k == 0 else 39), ay - 8)
    return (ax + (-26 if k == 0 else 26), ay - 6)


def pill_xy(s, w=0):
    p = SEATS[s][3]
    if p: return p
    x, y = SEATS[s][1]
    return (x + 104 + 16 + w / 2, y)


def board_xy(i):
    total = 5 * CARD_W + 4 * CARD_GAP
    return (TCX - total / 2 + CARD_W / 2 + i * (CARD_W + CARD_GAP), BOARD_Y)


# ── Sprites ───────────────────────────────────────────────────────────
SS = 3


@lru_cache(None)
def card_face(code, w, h):
    pad = 10
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    im.alpha_composite(soft_shadow(w, h, int(w * 0.12), 5, 0.35, pad), (0, 3))
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], int(w * 0.12) * SS, fill=(255, 255, 255, 255),
                        outline=(214, 216, 226, 255), width=SS * 2)
    if code == "??":
        d.text((w * SS / 2, h * SS / 2), "?", font=F(BOLD, int(h * 0.55) * SS), fill=INK3, anchor="mm")
    else:
        rank, suit = code[0], code[1]
        col = CARD_RED if suit in "hd" else CARD_BLACK
        d.text((w * SS / 2, h * SS * 0.27), rank, font=F(BOLD, int(h * 0.40) * SS), fill=col, anchor="mm")
        d.text((w * SS / 2, h * SS * 0.71), SUITS[suit], font=F(SUITF, int(h * 0.40) * SS), fill=col, anchor="mm")
    im.alpha_composite(c.resize((w, h), Image.LANCZOS), (pad, pad))
    return im


@lru_cache(None)
def card_back(w, h):
    pad = 10
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    im.alpha_composite(soft_shadow(w, h, int(w * 0.12), 5, 0.4, pad), (0, 3))
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    r = int(w * 0.12) * SS
    d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], r, fill=(255, 255, 255, 255))
    ins = int(w * 0.09) * SS
    inner = [ins, ins, w * SS - 1 - ins, h * SS - 1 - ins]
    d.rounded_rectangle(inner, max(1, r - ins), fill=(93, 59, 231, 255))
    # diamond lattice, clipped to the inner panel
    lat = Image.new("RGBA", c.size, (0, 0, 0, 0)); dl = ImageDraw.Draw(lat)
    step = int(w * 0.16) * SS
    for k in range(-h * SS, w * SS + h * SS, step):
        dl.line([(k, 0), (k + h * SS, h * SS)], fill=(150, 125, 255, 255), width=SS)
        dl.line([(k, h * SS), (k + h * SS, 0)], fill=(150, 125, 255, 255), width=SS)
    m = Image.new("L", c.size, 0); ImageDraw.Draw(m).rounded_rectangle(inner, max(1, r - ins), fill=255)
    c.paste(lat, (0, 0), ImageChops.multiply(lat.split()[3], m))
    im.alpha_composite(c.resize((w, h), Image.LANCZOS), (pad, pad))
    return im


@lru_cache(None)
def avatar(ring, ring_w, d_px=124):
    D = d_px * SS
    im = Image.new("RGBA", (D, D), (0, 0, 0, 0)); dr = ImageDraw.Draw(im)
    dr.ellipse([0, 0, D - 1, D - 1], fill=ring + (255,))
    i = ring_w * SS
    mask = Image.new("L", (D, D), 0); ImageDraw.Draw(mask).ellipse([i, i, D - 1 - i, D - 1 - i], fill=255)
    inner = Image.new("RGBA", (D, D), (233, 234, 240, 255))
    sil = Image.new("L", (D, D), 0); ds = ImageDraw.Draw(sil)
    ds.ellipse([D * 0.355, D * 0.19, D * 0.645, D * 0.50], fill=255)
    ds.ellipse([D * 0.17, D * 0.56, D * 0.83, D * 1.2], fill=255)
    inner.paste((204, 207, 218, 255), (0, 0), sil)
    im.paste(inner, (0, 0), mask)
    out = Image.new("RGBA", (d_px + 24, d_px + 24), (0, 0, 0, 0))
    sh = Image.new("RGBA", out.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([12, 16, 12 + d_px, 16 + d_px], fill=(0, 0, 0, 110))
    out.alpha_composite(sh.filter(ImageFilter.GaussianBlur(6)))
    out.alpha_composite(im.resize((d_px, d_px), Image.LANCZOS), (12, 12))
    return out


@lru_cache(None)
def glow_ring(color, d_px=124):
    size = d_px + 60
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(im).ellipse([22, 22, size - 22, size - 22], outline=color + (255,), width=10)
    return im.filter(ImageFilter.GaussianBlur(7))


PLATE_W, PLATE_H = 208, 88


@lru_cache(None)
def plate(seat, stack):
    w, h = PLATE_W, PLATE_H
    pad = 14
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    im.alpha_composite(soft_shadow(w, h, 14, 7, 0.35, pad), (0, 4))
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    border, bw = (217, 218, 224), 3
    if seat == HERO: border, bw = AMBER, 7
    elif seat == VILLAIN: border, bw = ACCENT, 6
    d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], 14 * SS, fill=(255, 255, 255, 255), outline=border + (255,), width=bw * SS)
    label = SEATS[seat][0]
    if seat in (HERO, VILLAIN):
        txt = "HERO · BB" if seat == HERO else "VILLAIN · HJ"
        f = F(BOLD, 19 * SS)
        tw = text_w(f, txt); pw, ph = tw + 26 * SS, 30 * SS
        x0, y0 = (w * SS - pw) / 2, 11 * SS
        d.rounded_rectangle([x0, y0, x0 + pw, y0 + ph], ph / 2, fill=(AMBER if seat == HERO else ACCENT) + (255,))
        d.text((w * SS / 2, y0 + ph / 2 + SS), txt, font=f, fill=(255, 255, 255), anchor="mm")
    else:
        d.text((w * SS / 2, 26 * SS), label, font=F(SEMI, 24 * SS), fill=INK2, anchor="mm")
    fs, fb = F(BOLD, 31 * SS), F(MED, 21 * SS)
    bbs = round(stack / BB, 1)
    s1, s2 = fmt(stack), (f"{bbs:.0f}bb" if bbs == int(bbs) else f"{bbs:.1f}bb")
    if stack == 0: s1, s2 = "ALL IN", ""
    g = 8 * SS
    tw = text_w(fs, s1) + g + text_w(fb, s2)
    x = (w * SS - tw) / 2
    d.text((x, 62 * SS), s1, font=fs, fill=INK, anchor="lm")
    d.text((x + text_w(fs, s1) + g, 63 * SS), s2, font=fb, fill=INK3, anchor="lm")
    im.alpha_composite(c.resize((w, h), Image.LANCZOS), (pad, pad))
    return im


@lru_cache(None)
def seat_group(s, stack):
    """Avatar and plate in one sprite, centred on the plate centre (for folded seats)."""
    ring, rw = seat_ring(s)
    av, pl = avatar(ring, rw), plate(s, stack)
    w = max(av.width, pl.width); h = 2 * max(pl.height / 2, -AV_DY + av.height / 2) + 4
    w, h = int(w), int(h)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    cx, cy = w / 2, h / 2
    im.alpha_composite(av, (int(cx - av.width / 2), int(cy + AV_DY - av.height / 2)))
    im.alpha_composite(pl, (int(cx - pl.width / 2), int(cy - pl.height / 2)))
    return im


def seat_ring(s):
    if s == HERO: return AMBER, 8
    if s == VILLAIN: return ACCENT, 7
    return (236, 237, 242), 5


PILL_STYLE = {
    "fold": ((44, 45, 58), (190, 193, 210)),
    "check": ((255, 255, 255), INK),
    "call": (WIN, (8, 30, 18)),
    "bet": (ACCENT, (255, 255, 255)),
    "allin": (NEG, (255, 255, 255)),
    "post": (PANEL, TEXT),
    "hand": ((255, 255, 255), INK),
    "unknown": (PANEL, MUTED),
}


@lru_cache(None)
def pill(text, kind, size=27):
    bg, fg = PILL_STYLE[kind]
    f = F(BOLD, size * SS)
    tw = text_w(f, text)
    h = int(size * 1.75); w = int(tw / SS + size * 1.3)
    pad = 12
    im = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    im.alpha_composite(soft_shadow(w, h, h // 2, 6, 0.45, pad), (0, 4))
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    a = 235 if kind in ("post", "unknown", "fold") else 255
    d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], h * SS / 2, fill=bg + (a,))
    d.text((w * SS / 2, h * SS / 2 + SS), text, font=f, fill=fg, anchor="mm")
    im.alpha_composite(c.resize((w, h), Image.LANCZOS), (pad, pad))
    return im


DENOMS = [(25000, (226, 92, 214), (255, 255, 255)), (5000, (40, 84, 214), (255, 255, 255)),
          (1000, (247, 196, 38), (255, 255, 255)), (250, (232, 70, 70), (255, 255, 255))]


@lru_cache(None)
def chips(amount):
    cols, left = [], amount
    for v, col, stripe in DENOMS:
        n = left // v; left -= n * v
        if n: cols.append((min(n, 7), col, stripe))
    if not cols: cols = [(1, DENOMS[-1][1], DENOMS[-1][2])]
    cw, ch, th, gap = 40, 16, 6, 6
    maxn = max(n for n, _, _ in cols)
    w = len(cols) * cw + (len(cols) - 1) * gap + 8
    h = ch + th * maxn + 10
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    for ci, (n, col, stripe) in enumerate(cols):
        x0 = (4 + ci * (cw + gap)) * SS; x1 = x0 + cw * SS
        base = (h - 4) * SS
        dark = tuple(int(v * 0.72) for v in col)
        d.ellipse([x0, base - ch * SS, x1, base], fill=(0, 0, 0, 70))
        for i in range(n):
            yb = base - i * th * SS - 2 * SS
            yt = yb - ch * SS
            # side band
            d.ellipse([x0, yt + th * SS, x1, yb], fill=dark + (255,))
            d.rectangle([x0, yt + ch * SS / 2, x1, yt + ch * SS / 2 + th * SS], fill=dark + (255,))
            for sx in (0.12, 0.42, 0.72):
                xs = x0 + cw * SS * sx
                d.rectangle([xs, yt + ch * SS / 2 + SS, xs + cw * SS * 0.14, yt + ch * SS / 2 + th * SS - SS], fill=stripe + (230,))
            # top face
            d.ellipse([x0, yt, x1, yt + ch * SS], fill=col + (255,))
            d.ellipse([x0 + cw * SS * 0.2, yt + ch * SS * 0.2, x1 - cw * SS * 0.2, yt + ch * SS * 0.8],
                      outline=stripe + (200,), width=int(1.6 * SS))
    return c.resize((w, h), Image.LANCZOS)


@lru_cache(None)
def amount_tag(text, prefix=None):
    fb = F(BOLD, 25 * SS); fp = F(SEMI, 18 * SS)
    tw = text_w(fb, text) + (text_w(fp, prefix) + 10 * SS if prefix else 0)
    w, h = int(tw / SS + 26), 38
    c = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.rounded_rectangle([0, 0, w * SS - 1, h * SS - 1], 12 * SS, fill=(22, 14, 64, 225))
    x = 13 * SS
    if prefix:
        d.text((x, h * SS / 2 + SS), prefix, font=fp, fill=(190, 178, 255), anchor="lm"); x += text_w(fp, prefix) + 10 * SS
    d.text((x, h * SS / 2 + SS), text, font=fb, fill=(255, 255, 255), anchor="lm")
    return c.resize((w, h), Image.LANCZOS)


@lru_cache(None)
def chip_pile(amount, pot=False):
    """Chips with the amount under them; the sprite's centre is the pile's centre."""
    ch = chips(amount); tag = amount_tag(fmt(amount), "POT" if pot else None)
    w = max(ch.width, tag.width); h = ch.height + 4 + tag.height
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    im.alpha_composite(ch, ((w - ch.width) // 2, 0))
    im.alpha_composite(tag, ((w - tag.width) // 2, ch.height + 4))
    return im


@lru_cache(None)
def dealer_button():
    D = 52
    c = Image.new("RGBA", (D * SS, D * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.ellipse([0, 0, D * SS - 1, D * SS - 1], fill=(255, 255, 255, 255), outline=(206, 208, 218, 255), width=2 * SS)
    d.text((D * SS / 2, D * SS / 2 + SS), "D", font=F(BOLD, 28 * SS), fill=INK, anchor="mm")
    im = Image.new("RGBA", (D + 20, D + 20), (0, 0, 0, 0))
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).ellipse([10, 13, 10 + D, 13 + D], fill=(0, 0, 0, 120))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4)))
    im.alpha_composite(c.resize((D, D), Image.LANCZOS), (10, 10))
    return im


# ── Static background ─────────────────────────────────────────────────
def stadium_mask(box, inset, scale=SS):
    x0, y0, x1, y1 = [v * scale for v in box]
    i = inset * scale
    m = Image.new("L", (W * scale, H * scale), 0)
    r = (x1 - x0 - 2 * i) / 2
    ImageDraw.Draw(m).rounded_rectangle([x0 + i, y0 + i, x1 - i, y1 - i], r, fill=255)
    return m


def build_background():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    k = (yy / H)[..., None]
    bg = np.array(BG0, np.float32) * (1 - k) + np.array(BG1, np.float32) * k
    glow = np.exp(-(((xx - TCX) / 520) ** 2 + ((yy - TCY) / 760) ** 2))[..., None]
    bg = bg + glow * np.array([40, 22, 90], np.float32) * 0.55
    frame = Image.fromarray(np.clip(bg, 0, 255).astype(np.uint8), "RGB").convert("RGBA")

    def down(m): return m.resize((W, H), Image.LANCZOS)

    rail = down(stadium_mask(RAIL_BOX, 0))
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shadow.putalpha(rail.point(lambda v: int(v * 0.75)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    frame.alpha_composite(shadow, (0, 22))
    frame.paste(RAIL + (255,), (0, 0), rail)
    # a faint highlight round the rail's outer edge
    edge = ImageChops.subtract(rail, down(stadium_mask(RAIL_BOX, 3)))
    frame.paste((52, 52, 66, 255), (0, 0), edge)

    felt_m = down(stadium_mask(RAIL_BOX, FELT_IN))
    d = np.sqrt(((xx - TCX) / 330) ** 2 + ((yy - (TCY - 60)) / 560) ** 2)
    kk = np.clip(d, 0, 1)[..., None] ** 1.4
    felt = np.array(FELT_HI, np.float32) * (1 - kk) + np.array(FELT_LO, np.float32) * kk
    felt_img = Image.fromarray(np.clip(felt, 0, 255).astype(np.uint8), "RGB").convert("RGBA")
    frame.paste(felt_img, (0, 0), felt_m)
    # inner shadow where the felt meets the rail
    inner = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ring = ImageChops.subtract(Image.new("L", (W, H), 255), felt_m).filter(ImageFilter.GaussianBlur(16))
    inner.putalpha(ImageChops.multiply(ring, felt_m).point(lambda v: int(v * 0.8)))
    frame.alpha_composite(inner)
    # the racetrack line
    lm = ImageChops.subtract(stadium_mask(RAIL_BOX, LINE_IN), stadium_mask(RAIL_BOX, LINE_IN + 1.2))
    frame.paste((255, 255, 255, 255), (0, 0), down(lm).point(lambda v: int(v * 0.7)))

    d2 = ImageDraw.Draw(frame)
    d2.text((TCX, 668), "TOURNAMENT  ·  9-MAX", font=F(SEMI, 25), fill=(235, 230, 255), anchor="mm")
    d2.text((TCX, 708), "1,000/2,000  ·  BB ANTE 2,000", font=F(MED, 25), fill=(205, 196, 255), anchor="mm")

    # header: the reel's hook pill and the spot
    hook = "Hand review: 66 in the BB"
    f = F(BOLD, 42 * SS); tw = text_w(f, hook)
    pw, ph = int(tw / SS + 60), 76
    hc = Image.new("RGBA", (pw * SS, ph * SS), (0, 0, 0, 0))
    ImageDraw.Draw(hc).rounded_rectangle([0, 0, pw * SS - 1, ph * SS - 1], 22 * SS, fill=ACCENT + (255,))
    ImageDraw.Draw(hc).text((pw * SS / 2, ph * SS / 2 + SS), hook, font=f, fill=(255, 255, 255), anchor="mm")
    frame.alpha_composite(hc.resize((pw, ph), Image.LANCZOS), ((W - pw) // 2, 44))
    d2.text((TCX, 152), "Tournament  ·  HJ opens  ·  15bb effective", font=F(MED, 27), fill=MUTED, anchor="mm")

    bx, by = 838, 1010
    frame.alpha_composite(dealer_button(), (bx - dealer_button().width // 2, by - dealer_button().height // 2))
    return frame


# ── The hand, as a timeline ───────────────────────────────────────────
stack = list(START)
stack_ev = [[(0.0, START[s])] for s in range(9)]
bet = [0] * 9
bet_piles = []                 # [seat, amount, t0, t1]
open_pile = {}
pot_ev = [(0.0, 0)]
chip_moves = []                # (t0, dur, amount, src, dst)
pills = []                     # (seat, text, kind, t0, t1)
glows = []                     # (seat, t0, t1)
folds = {}
sfx = []                       # (t, file, volume)
deal_at = {}                   # (seat, k) -> arrival time
DEAL_DUR = 0.26


def pot_add(amount, t):
    pot_ev.append((t, pot_ev[-1][1] + amount))


def put_chips(seat, add, t, to_pot=False):
    stack[seat] -= add; stack_ev[seat].append((t, stack[seat]))
    px, py = SEATS[seat][1]; bx, by = SEATS[seat][2]
    dl = math.hypot(bx - px, by - py) or 1
    src = (px + (bx - px) / dl * 60, py + (by - py) / dl * 60)
    if to_pot:
        chip_moves.append((t, 0.45, add, src, POT_XY)); pot_add(add, t + 0.45); return
    dst = SEATS[seat][2]
    chip_moves.append((t, 0.36, add, src, dst))
    arrive = t + 0.36
    if seat in open_pile: bet_piles[open_pile[seat]][3] = arrive
    bet[seat] += add
    bet_piles.append([seat, bet[seat], arrive, None]); open_pile[seat] = len(bet_piles) - 1
    sfx.append((t + 0.15, "chips.m4a", 0.55))


def collect(t):
    total = 0
    for seat, i in open_pile.items():
        bet_piles[i][3] = t
        chip_moves.append((t, 0.5, bet[seat], SEATS[seat][2], POT_XY))
        total += bet[seat]; bet[seat] = 0
    open_pile.clear()
    pot_add(total, t + 0.5)
    sfx.append((t + 0.3, "chip-splash.m4a", 0.5))


def say(seat, text, kind, t, hold):
    pills.append((seat, text, kind, t, t + hold))
    if kind not in ("fold", "post"): glows.append((seat, t, t + hold))


def fold(seat, t):
    say(seat, "FOLD", "fold", t, 0.85); folds[seat] = t


def act(seat, kind, t, to=None, hold=1.5):
    if kind == "check":
        say(seat, "CHECK", "check", t, hold); sfx.append((t, "pop-2.m4a", 0.45)); return
    add = to - bet[seat]
    label = {"raise": f"RAISE {fmt(to)}", "bet": f"BET {fmt(to)}", "call": f"CALL {fmt(add)}", "allin": f"ALL IN {fmt(to)}"}[kind]
    say(seat, label, {"raise": "bet", "bet": "bet", "call": "call", "allin": "allin"}[kind], t, hold)
    put_chips(seat, add, t + 0.12)
    if kind == "allin": sfx.append((t, "impact-2.m4a", 0.55))


board_at = {}


def deal_board(i, t):
    board_at[i] = t
    sfx.append((t, "card-flip.m4a", 0.8))


# Panel content per street: (t0, title, quote, coach, stats, verdict(text, kind), t_coach)
HAND_TEXT = ("Tournament hand: HJ opens at 15bb effective and I call 66 in the BB. Flop A72 rainbow, I check, HJ bets "
             "3/4 pot, I call. Turn J, I check, HJ jams and I call. River is Q.")
panels = []

T = 0.0
# Blinds and ante
T = 1.3
say(8, "SB 1,000", "post", T, 1.4); put_chips(8, 1000, T)
T = 1.75
say(HERO, "BB + ANTE", "post", T, 1.4); put_chips(HERO, 2000, T); put_chips(HERO, 2000, T + 0.1, to_pot=True)
# Deal, starting left of the button
T = 2.6
order = [8, 0, 1, 2, 3, 4, 5, 6, 7]
for k in range(2):
    for j, s in enumerate(order):
        t0 = T + (k * 9 + j) * 0.055
        deal_at[(s, k)] = t0 + DEAL_DUR
sfx.append((T, "whoosh-2.m4a", 0.35)); sfx.append((T + 0.5, "whoosh-2.m4a", 0.3))
HERO_FLIP = T + 18 * 0.055 + DEAL_DUR + 0.25
sfx.append((HERO_FLIP, "card-flip-2.m4a", 0.8))

panels.append(dict(t0=0.0, title="THE HAND", quote=HAND_TEXT, coach=None, stats=None, verdict=None, t_coach=None))

# Preflop
T = 5.6
panels.append(dict(t0=T - 0.4, title="PREFLOP", quote="HJ opens at 15bb effective, you call 66 in the BB.",
                   coach="Calling is fine: with the ante you get 4.5-to-1. But at 15bb a 3-bet jam with 66 is at least as "
                         "good, and it skips tricky spots out of position.",
                   stats="Pot odds 18%  ·  Effective 15bb", verdict=("CALL OK", "call"), t_coach=None))
for s in (1, 2, 3, 4):
    fold(s, T); T += 0.42
T += 0.15
act(VILLAIN, "raise", T, to=4000, hold=1.6); T += 1.35
for s in (6, 7, 8):
    fold(s, T); T += 0.42
T += 0.25
act(HERO, "call", T, to=4000, hold=1.7); T += 1.0
panels[-1]["t_coach"] = T
T += 5.2
collect(T); T += 0.9

# Flop
panels.append(dict(t0=T, title="FLOP", quote="A72 rainbow. You check, HJ bets 3/4 pot, you call.",
                   coach="Check is right: the ace hits HJ's range far harder than yours. You need 30%, and 66 has about "
                         "33% if HJ also bets his broadway misses. Thin, but a fine call.",
                   stats="Need 30%  ·  66 has ~33%", verdict=("FINE", "call"), t_coach=None))
for i in range(3): deal_board(i, T + i * 0.16)
T += 1.2
act(HERO, "check", T, hold=1.3); T += 0.95
act(VILLAIN, "bet", T, to=8250, hold=1.7); T += 1.3
act(HERO, "call", T, to=8250, hold=1.7); T += 1.0
panels[-1]["t_coach"] = T
T += 5.6
collect(T); T += 0.9

# Turn
panels.append(dict(t0=T, title="TURN", quote="J. You check, HJ jams, you call.",
                   coach="The mistake. The J turns KJ, QJ and JT into hands that beat you. You need 28%, but even if HJ "
                         "jams every hand he bet on the flop, 66 has only about 22%. Fold.",
                   stats="Need 28%  ·  66 has ~22%  ·  Call loses ~2bb", verdict=("FOLD", "allin"), t_coach=None))
deal_board(3, T)
T += 1.1
act(HERO, "check", T, hold=1.3); T += 0.95
act(VILLAIN, "allin", T, to=17750, hold=2.6); T += 1.9
act(HERO, "call", T, to=17750, hold=2.0); T += 1.0
panels[-1]["t_coach"] = T
T += 6.6
collect(T); T += 0.9

# River and showdown
panels.append(dict(t0=T, title="RIVER", quote="Q. Showdown.",
                   coach="No decision left, you're all in. A pair of 6s only beats pure bluffs, and the Q even gives KQ "
                         "a pair and KT a straight.",
                   stats="Villain's cards weren't in the hand text", verdict=("ALL IN", "unknown"), t_coach=None))
deal_board(4, T)
SHOWDOWN = T + 1.0
say(HERO, "PAIR OF 6s", "hand", SHOWDOWN, 6.0)
say(VILLAIN, "HAND NOT GIVEN", "unknown", SHOWDOWN, 6.0)
sfx.append((SHOWDOWN, "card-flip-2.m4a", 0.7))
panels[-1]["t_coach"] = SHOWDOWN + 0.4
T = SHOWDOWN + 5.6
SUMMARY = T
sfx.append((SUMMARY, "level-up.m4a", 0.35))
DURATION = SUMMARY + 8.0


def value_at(events, t):
    v = events[0][1]
    for te, x in events:
        if te <= t: v = x
        else: break
    return v


# ── Panels ────────────────────────────────────────────────────────────
PANEL_BOX = (32, 1512, 1048, 1890)


@lru_cache(None)
def panel_sprite(i, with_coach):
    p = panels[i]
    x0, y0, x1, y1 = PANEL_BOX
    w, h = x1 - x0, y1 - y0
    S = 2
    c = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.rounded_rectangle([0, 0, w * S - 1, h * S - 1], 26 * S, fill=PANEL + (int(255 * 0.88),),
                        outline=(255, 255, 255, 22), width=2 * S)
    px = 36
    d.text((px * S, 44 * S), p["title"], font=F(MONO, 25 * S), fill=ACCENT, anchor="lm")
    if with_coach and p["verdict"]:
        txt, kind = p["verdict"]
        bg, fg = PILL_STYLE[kind]
        if kind == "unknown": bg, fg = (44, 45, 58), (200, 203, 220)
        fv = F(BOLD, 22 * S); tw = text_w(fv, txt)
        pw, ph = tw + 30 * S, 40 * S
        bx1 = (w - px) * S
        d.rounded_rectangle([bx1 - pw, 24 * S, bx1, 24 * S + ph], ph / 2, fill=bg + (255,))
        d.text((bx1 - pw / 2, 24 * S + ph / 2 + S), txt, font=fv, fill=fg, anchor="mm")
    maxw = (w - 2 * px) * S
    y = 78
    if p["coach"] is None:      # the intro: the hand text as typed
        fq = F(MED, 31 * S)
        for line in wrap("“" + p["quote"] + "”", fq, maxw):
            d.text((px * S, y * S), line, font=fq, fill=TEXT, anchor="lt"); y += 44
    else:
        fq = F(MED, 28 * S)
        for line in wrap(p["quote"], fq, maxw):
            d.text((px * S, y * S), line, font=fq, fill=MUTED, anchor="lt"); y += 38
        y += 14
        if with_coach:
            d.line([(px * S, y * S), ((w - px) * S, y * S)], fill=(255, 255, 255, 30), width=S)
            y += 18
            fc = F(SEMI, 30 * S)
            for line in wrap(p["coach"], fc, maxw):
                d.text((px * S, y * S), line, font=fc, fill=TEXT, anchor="lt"); y += 41
            d.text((px * S, (h - 34) * S), p["stats"], font=F(MONO, 23 * S), fill=(176, 164, 255), anchor="lm")
        else:
            d.text((px * S, y * S + 10 * S), "Coach note after the action…", font=F(MED, 26 * S), fill=(90, 92, 112), anchor="lt")
    return c.resize((w, h), Image.LANCZOS)


# ── Summary card ──────────────────────────────────────────────────────
ROWS = [
    ("PREFLOP", "CALL OK", "call", "Jamming is at least as good at 15bb."),
    ("FLOP", "FINE", "call", "Check-call: ~33% equity vs 30% needed."),
    ("TURN", "FOLD", "allin", "~22% equity vs 28% needed. Costs ~2bb."),
    ("RIVER", "ALL IN", "unknown", "Pair of 6s; villain's cards unknown."),
]


@lru_cache(None)
def summary_sprite():
    w, h = 960, 930
    S = 2
    c = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0)); d = ImageDraw.Draw(c)
    d.rounded_rectangle([0, 0, w * S - 1, h * S - 1], 30 * S, fill=(14, 13, 24, 248), outline=(124, 92, 255, 120), width=3 * S)
    px = 48
    d.text((px * S, 70 * S), "Hand verdict", font=F(BOLD, 54 * S), fill=TEXT, anchor="lm")
    d.text((px * S, 124 * S), "66 in the BB vs a HJ open  ·  15bb effective", font=F(MED, 27 * S), fill=MUTED, anchor="lm")
    y = 178
    for street, chip, kind, line in ROWS:
        d.line([(px * S, y * S), ((w - px) * S, y * S)], fill=(255, 255, 255, 26), width=S)
        cy = y + 54
        d.text((px * S, cy * S), street, font=F(MONO, 24 * S), fill=ACCENT, anchor="lm")
        bg, fg = PILL_STYLE[kind]
        if kind == "unknown": bg, fg = (44, 45, 58), (200, 203, 220)
        fv = F(BOLD, 21 * S); tw = text_w(fv, chip); pw, ph = tw + 28 * S, 40 * S
        cx0 = 190 * S
        d.rounded_rectangle([cx0, cy * S - ph / 2, cx0 + pw, cy * S + ph / 2], ph / 2, fill=bg + (255,))
        d.text((cx0 + pw / 2, cy * S + S), chip, font=fv, fill=fg, anchor="mm")
        d.text((345 * S, cy * S), line, font=F(SEMI, 27 * S), fill=TEXT, anchor="lm")
        y += 108
    d.line([(px * S, y * S), ((w - px) * S, y * S)], fill=(255, 255, 255, 26), width=S)
    y += 30
    bh = 146
    d.rounded_rectangle([px * S, y * S, (w - px) * S, (y + bh) * S], 20 * S, fill=(124, 92, 255, 48), outline=(124, 92, 255, 140), width=2 * S)
    d.text(((px + 28) * S, (y + 38) * S), "THE LESSON", font=F(MONO, 22 * S), fill=(190, 178, 255), anchor="lm")
    fl = F(BOLD, 33 * S)
    ly = y + 70
    for line in wrap("At 15bb, jam 66 preflop, or let it go when the J lands.", fl, (w - 2 * px - 56) * S):
        d.text(((px + 28) * S, ly * S), line, font=fl, fill=TEXT, anchor="lt"); ly += 42
    y += bh + 30
    fn = F(MED, 21 * S)
    for line in wrap("Assumed: blinds 1,000/2,000 with a 2,000 BB ante, a 2bb open, HJ on 15bb. "
                     "Equity is 66 against estimated HJ ranges.", fn, (w - 2 * px) * S):
        d.text((px * S, y * S), line, font=fn, fill=(110, 113, 136), anchor="lt"); y += 30
    return c.resize((w, h), Image.LANCZOS)


# ── One frame ─────────────────────────────────────────────────────────
BG = None


def seat_alpha(s, t):
    if s in folds and t > folds[s]: return lerp(1.0, 0.42, ease_out((t - folds[s] - 0.15) / 0.35))
    return 1.0


def render(t):
    global BG
    if BG is None: BG = build_background()
    frame = BG.copy()

    # pot
    pv = value_at(pot_ev, t)
    if pv > 0:
        last = max(te for te, _ in pot_ev if te <= t)
        pop = 1 + 0.08 * (1 - ease_out((t - last) / 0.3))
        paste(frame, chip_pile(pv, True), POT_XY[0], POT_XY[1] + 22, scale=pop)

    # bets in front of players
    for seat, amount, t0, t1 in bet_piles:
        if t0 <= t and (t1 is None or t < t1):
            x, y = SEATS[seat][2]
            paste(frame, chip_pile(amount), x, y + 22)

    # board
    for i, code in enumerate(BOARD):
        if i not in board_at: continue
        ta = board_at[i]
        x, y = board_xy(i)
        if t < ta - 0.18: continue
        if t < ta:
            k = ease_out((t - (ta - 0.18)) / 0.18)
            paste(frame, card_back(CARD_W, CARD_H), x, y - 30 * (1 - k), alpha=k, key="bb")
            continue
        f = (t - ta) / 0.3
        if f < 0.5: paste(frame, card_back(CARD_W, CARD_H), x, y, sx=max(0.02, 1 - 2 * f))
        elif f < 1: paste(frame, card_face(code, CARD_W, CARD_H), x, y, sx=max(0.02, 2 * f - 1), scale=1 + 0.06 * math.sin(math.pi * (f - 0.5) * 2))
        else: paste(frame, card_face(code, CARD_W, CARD_H), x, y)

    # seats: avatar, cards, plate
    intro = lambda s: ease_back((t - 0.15 - s * 0.06) / 0.4)
    for s in range(9):
        sa = seat_alpha(s, t)
        sc = intro(s)
        if sc <= 0.01: continue
        ax, ay = av_xy(s)
        for g_s, g0, g1 in glows:
            if g_s == s and g0 <= t < g1:
                a = min(1, (t - g0) / 0.15, (g1 - t) / 0.25) * (0.75 + 0.25 * math.sin((t - g0) * 9))
                paste(frame, glow_ring((255, 255, 255)), ax, ay, alpha=a)
        px, py = SEATS[s][1]
        st = value_at(stack_ev[s], t)
        folded = s in folds and t > folds[s]
        if folded:
            paste(frame, seat_group(s, st), px, py, alpha=sa, key=("grp", s, st))
        else:
            paste(frame, avatar(*seat_ring(s)), ax, ay, scale=sc, key=("av", s))
        # hole cards
        for k in range(2):
            ta = deal_at.get((s, k))
            if ta is None or t < ta: continue
            cx, cy = card_slot(s, k)
            if s == HERO:
                cw, chh = 76, 106
                if t < HERO_FLIP: paste(frame, card_back(cw, chh), cx, cy)
                elif t < HERO_FLIP + 0.3:
                    f = (t - HERO_FLIP) / 0.3
                    if f < 0.5: paste(frame, card_back(cw, chh), cx, cy, sx=max(0.02, 1 - 2 * f))
                    else: paste(frame, card_face(HERO_CARDS[k], cw, chh), cx, cy, sx=max(0.02, 2 * f - 1))
                else: paste(frame, card_face(HERO_CARDS[k], cw, chh), cx, cy)
            else:
                cw, chh = 54, 76
                if s in folds and t > folds[s] + 0.1:
                    f = ease_in_out((t - folds[s] - 0.1) / 0.45)
                    if f >= 1: continue
                    paste(frame, card_back(cw, chh), lerp(cx, DECK[0], f), lerp(cy, DECK[1], f), alpha=1 - f, scale=1 - 0.4 * f)
                elif s == VILLAIN and t >= SHOWDOWN:
                    f = (t - SHOWDOWN) / 0.3
                    if f < 0.5: paste(frame, card_back(cw, chh), cx, cy, sx=max(0.02, 1 - 2 * f))
                    else: paste(frame, card_face("??", cw, chh), cx, cy, sx=max(0.02, min(1, 2 * f - 1)))
                else:
                    paste(frame, card_back(cw, chh), cx, cy)
        if not folded:
            paste(frame, plate(s, st), px, py, scale=sc, key=("pl", s, st))

    # cards in flight (the deal)
    for (s, k), ta in deal_at.items():
        t0 = ta - DEAL_DUR
        if t0 <= t < ta:
            f = ease_out((t - t0) / DEAL_DUR)
            cx, cy = card_slot(s, k)
            size = (76, 106) if s == HERO else (54, 76)
            paste(frame, card_back(*size), lerp(DECK[0], cx, f), lerp(DECK[1], cy, f), scale=lerp(0.7, 1, f))

    # chips in flight
    for t0, dur, amount, src, dst in chip_moves:
        if t0 <= t < t0 + dur:
            f = ease_in_out((t - t0) / dur)
            paste(frame, chips(amount), lerp(src[0], dst[0], f), lerp(src[1], dst[1], f) + 6)

    # action pills
    for s, text, kind, t0, t1 in pills:
        if t0 <= t < t1:
            sp = pill(text, kind)
            x, y = pill_xy(s, sp.width - 24)
            a = min(1.0, (t1 - t) / 0.25)
            paste(frame, sp, x, y, alpha=a, scale=ease_back((t - t0) / 0.22) if t - t0 < 0.22 else 1.0, key=("pill", text))

    # panel
    x0, y0, x1, y1 = PANEL_BOX
    cur = max(i for i, p in enumerate(panels) if p["t0"] <= t)
    p = panels[cur]
    coach_on = p["t_coach"] is not None and t >= p["t_coach"]
    pa = ease_out((t - 0.2) / 0.5)
    spr = panel_sprite(cur, coach_on)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    paste(frame, spr, cx, cy + 40 * (1 - pa), alpha=pa, key=("panel", cur, coach_on))
    # crossfades: previous street into this one, and this street's quote into its coach note
    if cur > 0 and t - p["t0"] < 0.3:
        paste(frame, panel_sprite(cur - 1, panels[cur - 1]["t_coach"] is not None), cx, cy,
              alpha=1 - (t - p["t0"]) / 0.3, key=("panel", cur - 1, True))
    if coach_on and t - p["t_coach"] < 0.35:
        paste(frame, panel_sprite(cur, False), cx, cy, alpha=1 - (t - p["t_coach"]) / 0.35, key=("panel", cur, False))

    # summary
    if t >= SUMMARY:
        k = ease_out((t - SUMMARY) / 0.5)
        dim = Image.new("RGBA", (W, H), (6, 6, 12, int(205 * k)))
        frame.alpha_composite(dim)
        paste(frame, summary_sprite(), W / 2, 980 + 60 * (1 - k), alpha=k, key="sum")

    # fade in / out
    fade = min(1.0, t / 0.45, (DURATION - t) / 0.5)
    if fade < 1:
        frame.alpha_composite(Image.new("RGBA", (W, H), BG0 + (int(255 * (1 - fade)),)))
    return frame.convert("RGB")


# ── Output ────────────────────────────────────────────────────────────
def mix_audio(video_silent, out):
    inputs, filters = [], []
    for i, (t, name, vol) in enumerate(sorted(sfx)):
        inputs += ["-i", f"{SFX}/{name}"]
        ms = int(t * 1000)
        filters.append(f"[{i + 1}:a]adelay={ms}|{ms},volume={vol}[a{i}]")
    mix = "".join(f"[a{i}]" for i in range(len(sfx)))
    filters.append(f"{mix}amix=inputs={len(sfx)}:normalize=0,apad,atrim=0:{DURATION:.3f}[aout]")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", video_silent] + inputs + [
        "-filter_complex", ";".join(filters), "-map", "0:v", "-map", "[aout]",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", out]
    subprocess.run(cmd, check=True)


def main():
    if "--stills" in sys.argv:
        ts = [float(x) for x in sys.argv[sys.argv.index("--stills") + 1:]]
        os.makedirs(f"{HERE}/stills", exist_ok=True)
        for t in ts:
            render(t).save(f"{HERE}/stills/t{t:05.1f}.png")
        print("timeline:", {p["title"]: (round(p["t0"], 2), p["t_coach"] and round(p["t_coach"], 2)) for p in panels},
              "summary", round(SUMMARY, 2), "duration", round(DURATION, 2))
        return
    silent = f"{HERE}/.silent.mp4"
    n = int(DURATION * FPS)
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium",
                           "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", silent], stdin=subprocess.PIPE)
    for i in range(n):
        ff.stdin.write(render(i / FPS).tobytes())
        if i % 150 == 0: print(f"frame {i}/{n}", flush=True)
    ff.stdin.close(); ff.wait()
    mix_audio(silent, OUT)
    os.remove(silent)
    print("wrote", OUT, f"{DURATION:.1f}s")


if __name__ == "__main__":
    main()
