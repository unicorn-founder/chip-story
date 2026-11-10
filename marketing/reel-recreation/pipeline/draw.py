"""Drawing helpers shared by the renderers. (Originally: cut the cleaned footage into the story and draw the runout on top, in the app's reel
style (lib/hand/style.ts "Poker Creator" preset, Schibsted Grotesk + Geist Mono).

  - the board lies on the felt in perspective, pinned to the table (drawn in global table
    coordinates, then through the segment's locked framing), with a soft shadow;
  - hero's cards stand on his real cards, pinned the same way;
  - action pills pop up next to whoever acted, pinned near their seat;
  - both players' plates sit stacked at the top of the safe area (the app's default);
  - SFX from the app's own library land on each moment.
"""
import sys, os, json, math, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from segments import *

APP = "/Users/felixseip/Developer/chip-story/apps/mobile"
FD = f"{APP}/node_modules/@expo-google-fonts"
def font(path, size): return ImageFont.truetype(path, size)
BOLD = f"{FD}/schibsted-grotesk/700Bold/SchibstedGrotesk_700Bold.ttf"
SEMI = f"{FD}/schibsted-grotesk/600SemiBold/SchibstedGrotesk_600SemiBold.ttf"
MONO = f"{FD}/geist-mono/500Medium/GeistMono_500Medium.ttf"
SUIT = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"   # the brand fonts have no suit glyphs

ACCENT, WIN, TEXT, MUTED = (124, 92, 255), (52, 210, 123), (243, 243, 250), (139, 142, 168)
RED, INK = (214, 59, 46), (10, 10, 10)
SAFE_L, SAFE_R, SAFE_T = 64, 896, 286
SUITS = {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}

# ── The hand ─────────────────────────────────────────────────────────
BOARD = ["3c", "3s", "2h", "Js", "3h"]
BOARD_AT = [6.85, 7.0, 7.15, 19.2, 29.8]
HERO, VILLAIN = ["Kc", "Jh"], ["5h", "5d"]
HERO_SEEN, VILLAIN_SHOWN = 2.4, 47.0
FREEZE = (48.8, 1.9)               # hold the last call frame, story seconds
CALLOUTS = [  # (t, who, text, tone, seconds)
    (7.9, "v", "CHECK", "neutral", 1.2), (12.05, "h", "BET $500", "accent", 1.3), (13.4, "v", "CALL $500", "accent", 0.85),
    (19.6, "v", "CHECK", "neutral", 1.1), (20.9, "h", "BET $1,600", "accent", 1.25), (24.6, "v", "CALL $1,600", "accent", 1.5),
    (32.4, "v", "CHECK", "neutral", 0.9), (36.7, "h", "ALL IN $6,400", "accent", 2.6), (47.9, "v", "CALL $6,400", "accent", 0.9),
]
POT = [(0, 1000), (13.4, 2000), (24.6, 5200), (47.9, 18000)]
HERO_HAND = [(0, "King high"), (6.85, "Pair of 3s"), (19.2, "Two pair, Js & 3s"), (29.8, "Boat, 3s full of Js")]
EDIT = [("intro", 0.77, 3.90), ("flop", 6.70, 8.80), ("flopbet", 11.90, 14.30), ("turn", 19.00, 22.20),
        ("river", 24.40, 26.40), ("river", 28.80, 30.80), ("river", 32.20, 33.30),
        ("shove", 36.75, 39.80), ("call", 45.30, 48.80), ("freeze", 0, 0), ("win", 62.00, 66.20)]
WIN_AT = 62.35
# Pins, in global table pixels.
BOARD_QUAD = np.float32([[235, 786], [885, 786], [957, 1016], [163, 1016]])
VILLAIN_PIN, HERO_PIN, POT_PIN = (600, 680), (560, 1150), (560, 1120)
HERO_CARDS_PIN = (670, 1404)   # bottom centre of the standing cards

def at(table, t):
    v = table[0][1]
    for k, x in table:
        if t >= k: v = x
    return v
def money(n): return f"${n:,}"
def ease(p): return 1 - (1 - min(max(p, 0), 1)) ** 3

# ── Drawing ──────────────────────────────────────────────────────────
def card(code, w, h, face=True, ring=None):
    im = Image.new("RGBA", (w + 16, h + 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    r = int(w * 0.17)
    if ring: d.rounded_rectangle((0, 0, w + 15, h + 15), r + 8, fill=ring)
    box = (8, 8, 8 + w - 1, 8 + h - 1)
    if face:
        d.rounded_rectangle(box, r, fill=(255, 255, 255, 255), outline=(208, 208, 216, 255), width=max(1, w // 60))
        fg = RED if code[1] in "hd" else INK
        rank = "10" if code[0] == "T" else code[0]
        fr, fs = font(SEMI, int(h * 0.42)), font(SUIT, int(h * 0.34))
        cx = 8 + w / 2
        d.text((cx, 8 + h * 0.33), rank, font=fr, fill=fg, anchor="mm")
        d.text((cx, 8 + h * 0.70), SUITS[code[1]], font=fs, fill=fg, anchor="mm")
    else:
        d.rounded_rectangle(box, r, fill=(42, 44, 58, 255), outline=(255, 255, 255, 60), width=max(1, w // 50))
        d.rounded_rectangle((8 + w * 0.14, 8 + h * 0.1, 8 + w * 0.86, 8 + h * 0.9), int(r * 0.6), outline=ACCENT + (150,), width=max(1, w // 40))
    return im

def flip(code, w, h, p, ring=None):
    """A card turning over: back narrows to nothing, face widens from nothing."""
    p = min(max(p, 0), 1)
    face = p >= 0.5
    sx = abs(math.cos(p * math.pi))
    im = card(code, w, h, face, ring)
    nw = max(1, int(im.width * sx))
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im.resize((nw, im.height), Image.LANCZOS), ((im.width - nw) // 2, 0))
    return out

def slot(w, h):
    im = Image.new("RGBA", (w + 16, h + 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((8, 8, 8 + w - 1, 8 + h - 1), int(w * 0.17), fill=(255, 255, 255, 16), outline=(255, 255, 255, 70), width=3)
    return im

def board_flat(t, street, pot):
    W2, H2 = 1200, 470
    im = Image.new("RGBA", (W2, H2), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, W2 - 1, H2 - 1), 58, fill=(10, 10, 10, 214), outline=(255, 255, 255, 36), width=4)
    d.text((70, 62), street, font=font(MONO, 44), fill=ACCENT, anchor="lm")
    d.text((W2 - 70, 62), money(pot), font=font(MONO, 56), fill=TEXT, anchor="rm")
    d.text((W2 - 70 - font(MONO, 56).getlength(money(pot)) - 22, 64), "POT", font=font(MONO, 34), fill=MUTED, anchor="rm")
    cw, ch, gap = 196, 272, 22
    x0 = (W2 - (5 * cw + 4 * gap)) // 2
    for i, code in enumerate(BOARD):
        p = (t - BOARD_AT[i]) / 0.32
        tile = slot(cw, ch) if p < 0 else flip(code, cw, ch, p)
        lift = int(18 * math.sin(min(max(p, 0), 1) * math.pi))
        im.alpha_composite(tile, (x0 + i * (cw + gap) - 8, 116 - 8 - lift))
    return im

def pill(text, tone, size):
    f = font(BOLD, size)
    bg, fg = {"accent": (ACCENT + (255,), (255, 255, 255)), "neutral": ((10, 10, 10, 225), TEXT),
              "win": (WIN + (255,), INK)}[tone]
    tw = int(f.getlength(text)); px, py = int(size * 0.5), int(size * 0.28)
    im = Image.new("RGBA", (tw + 2 * px + 40, size + 2 * py + 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).rounded_rectangle((20, 26, 20 + tw + 2 * px, 26 + size + 2 * py), 999, fill=(0, 0, 0, 120))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(9)))
    d.rounded_rectangle((20, 20, 20 + tw + 2 * px, 20 + size + 2 * py), 999, fill=bg,
                        outline=(255, 255, 255, 40) if tone == "neutral" else None, width=2)
    d.text((20 + px + tw / 2, 20 + py + size * 0.52), text, font=f, fill=fg, anchor="mm")
    return im

def put(canvas, im, cx, cy, scale=1.0, alpha=1.0):
    if scale != 1.0: im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)
    if alpha < 1.0:
        a = im.getchannel("A").point(lambda v: int(v * alpha)); im = im.copy(); im.putalpha(a)
    canvas.alpha_composite(im, (int(cx - im.width / 2), int(cy - im.height / 2)))

def chip_text(t, who):
    """The player's last action this street, for their plate."""
    street_start = max([0] + [b for b in (BOARD_AT[0], BOARD_AT[3], BOARD_AT[4]) if b <= t])
    last = None
    for ct, w, text, tone, dur in CALLOUTS:
        if w == who and street_start <= ct <= t: last = (text, tone)
    return last

def plates(canvas, t, showdown, won):
    d = ImageDraw.Draw(canvas)
    x0, x1, y = SAFE_L + 6, SAFE_R - 6, SAFE_T
    rh, pad, gap = 128, 16, 12
    d.rounded_rectangle((x0, y, x1, y + 2 * pad + 2 * rh + gap), 56, fill=(10, 10, 10, 220), outline=(255, 255, 255, 30), width=3)
    rows = [("Villain", VILLAIN, VILLAIN_SHOWN, "v",
             "Boat, 3s full of 5s" if t >= VILLAIN_SHOWN else "Cards hidden"),
            ("Hero", HERO, HERO_SEEN, "h", at(HERO_HAND, t))]
    for k, (name, cards, seen, who, line) in enumerate(rows):
        ry = y + pad + k * (rh + gap)
        me = who == "h"
        d.rounded_rectangle((x0 + pad, ry, x1 - pad, ry + rh), 40, fill=(255, 255, 255, 16),
                            outline=ACCENT + (255,) if me else (255, 255, 255, 22), width=4 if me else 2)
        lose = showdown and who == "v"
        for i, c in enumerate(cards):
            p = (t - seen - i * 0.08) / 0.3
            im = card(c, 64, 88, face=False) if p < 0 else flip(c, 64, 88, p)
            if lose: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.45)))
            canvas.alpha_composite(im, (x0 + pad + 18 + i * 72 - 8, ry + 20 - 8))
        tx = x0 + pad + 18 + 2 * 72 + 22
        d.text((tx, ry + 44), name, font=font(SEMI, 40), fill=TEXT if not lose else MUTED, anchor="lm")
        d.text((tx, ry + 92), line, font=font(MONO, 28), fill=(178, 181, 200), anchor="lm")
        chip = ("WINS +$9,300", "win") if (won and me) else chip_text(t, who)
        if showdown and me and not won: chip = ("BEST HAND", "win")
        if chip:
            text, tone = chip
            f = font(MONO, 26); tw = f.getlength(text)
            bx1 = x1 - pad - 20; bx0 = bx1 - tw - 30
            bg = {"accent": ACCENT + (255,), "neutral": (0, 0, 0, 0), "win": WIN + (60,)}[tone]
            fg = {"accent": (255, 255, 255), "neutral": TEXT, "win": WIN}[tone]
            d.rounded_rectangle((bx0, ry + 44, bx1, ry + 86), 14, fill=bg, outline=(255, 255, 255, 70) if tone == "neutral" else None, width=2)
            d.text(((bx0 + bx1) / 2, ry + 66), text, font=f, fill=fg, anchor="mm")

def hook(canvas, text, p):
    f = font(BOLD, 78); tw = f.getlength(text)
    s = 0.85 + 0.15 * ease(p / 0.25)
    im = Image.new("RGBA", (int(tw + 120), 170), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((10, 10, tw + 110, 160), 34, fill=ACCENT + (255,))
    d.text((60 + tw / 2, 86), text, font=f, fill=(255, 255, 255), anchor="mm")
    put(canvas, im, (SAFE_L + SAFE_R) / 2, 760, s, min(1, p / 0.15))

def warp_rgba(im, Hm):
    a = np.asarray(im).astype(np.float32) / 255.0
    pre = a.copy(); pre[..., :3] *= pre[..., 3:4]
    w = cv2.warpPerspective(pre, Hm, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)
    return w  # premultiplied RGBA float

def comp_premul(base, layer):  # base float RGB 0..1, layer premultiplied RGBA
    return base * (1 - layer[..., 3:4]) + layer[..., :3]

