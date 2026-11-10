"""Hand reels in eight looks, laid out so the graphics stay off the real cards.
render_styles.py <spec.json> <id|all>

The five built-in reel styles of the app (lib/hand/style.ts PRESETS: Poker Creator, Stream, Midnight, Paper, Felt),
the GG-style broadcast look (render_gg_style.py), the soccer look (render_soccer.py) and Neon. A spec entry picks
one with "style"; everything else is the spec render_batch_gg.py reads, plus "boxes": the card boxes from the
backend read (RunoutRead.cardBoxes, source-frame fractions).

Layout: the footage stays full frame, and every graphic sits on an edge of Instagram Reels' safe area (platforms.ts:
below the 220 px header, above the 1500 px caption, left of the button column): the players on the top or bottom
edge, the board on the other edge, stacked with the players, or as a column down a side; the hook and the stamp
against the inner side of those. Of those spots the one covering the least card area over its time on screen wins,
the default (players top, board bottom) breaking ties. Equity comes from the app's own equity.ts (via node), in about a
second per hand."""
import sys, os, json, subprocess, math, functools, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from render_batch_gg import card, rounded

ROOT = "/Users/felixseip/Developer/chip-story"
APP = f"{ROOT}/apps/mobile"
FD = f"{APP}/node_modules/@expo-google-fonts"
F = {
    "reg": f"{FD}/schibsted-grotesk/400Regular/SchibstedGrotesk_400Regular.ttf",
    "semi": f"{FD}/schibsted-grotesk/600SemiBold/SchibstedGrotesk_600SemiBold.ttf",
    "bold": f"{FD}/schibsted-grotesk/700Bold/SchibstedGrotesk_700Bold.ttf",
    "xbold": f"{FD}/schibsted-grotesk/800ExtraBold/SchibstedGrotesk_800ExtraBold.ttf",
    "black": f"{FD}/schibsted-grotesk/900Black/SchibstedGrotesk_900Black.ttf",
    "blacki": f"{FD}/schibsted-grotesk/900Black_Italic/SchibstedGrotesk_900Black_Italic.ttf",
    "serif": f"{FD}/instrument-serif/400Regular/InstrumentSerif_400Regular.ttf",
    "serifi": f"{FD}/instrument-serif/400Regular_Italic/InstrumentSerif_400Regular_Italic.ttf",
    "mono": f"{FD}/geist-mono/500Medium/GeistMono_500Medium.ttf",
    "monob": f"{FD}/geist-mono/700Bold/GeistMono_700Bold.ttf",
    "monox": f"{FD}/geist-mono/900Black/GeistMono_900Black.ttf",
    "marker": "/System/Library/Fonts/MarkerFelt.ttc",
    "suit": "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    "emoji": "/System/Library/Fonts/Apple Color Emoji.ttc",
}
@functools.lru_cache(maxsize=None)
def font(k, size): return ImageFont.truetype(F[k], size)
SFX_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "max-batch", "sfx")
W, H, FPS = 1080, 1920, 30
SAFE = (64, 228, 932, 1492)          # IG Reels: header above 220, caption below 1500 (platforms.ts), 8 px margin
RAIL = (932, 900)                    # the button column: x > 940 from y 900
STAB_SCALE = max(1080 / 576, 1920 / 1024) * 1.10   # stab_handheld.py's fixed zoom about the centre
BOX_PAD = 24
FLIP, TICK, FLOP_GAP = 0.22, 0.35, 0.12

def hexc(h, a=None):
    h = h.lstrip("#"); c = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return c if a is None else c + (int(a * 255),)
def ease(p): return 1 - (1 - min(max(p, 0), 1)) ** 3

# ---------------------------------------------------------------- equity (the app's equity.ts)
def street_equities(hands, board):
    js = f"""import {{ equityMulti, handName, cardId }} from '{ROOT}/apps/backend/src/app/lib/runout/equity.ts';
const [hands, board] = JSON.parse(process.argv[1]);
console.log(JSON.stringify({{ eq: [0, 3, 4, 5].map((k) => equityMulti(hands, board.slice(0, k)).pct),
  names: hands.map((h) => handName([...h, ...board].map(cardId))) }}));"""
    out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", js, json.dumps([hands, board])], capture_output=True, text=True, check=True)
    r = json.loads(out.stdout)
    return [rounded(e) for e in r["eq"]], [HAND_DE.get(n, n) for n in r["names"]]
HAND_DE = {"High card": "Höchste Karte", "One pair": "Ein Paar", "Two pair": "Zwei Paare", "Three of a kind": "Drilling",
           "Straight": "Straße", "Flush": "Flush", "Full house": "Full House", "Four of a kind": "Vierling", "Straight flush": "Straight Flush"}

# ---------------------------------------------------------------- where the cards are, on the output frame
def card_timeline(c, t0, dur):
    """[(from, to, [rect...])] in reel seconds and output pixels: each read frame's boxes held until the next."""
    entries = sorted(c.get("boxes", []), key=lambda e: e["t"])
    def px(b):
        x0, y0, x1, y1 = [(b[0] * 576 - 288) * STAB_SCALE + 540, (b[1] * 1024 - 512) * STAB_SCALE + 960,
                          (b[2] * 576 - 288) * STAB_SCALE + 540, (b[3] * 1024 - 512) * STAB_SCALE + 960]
        return (x0 - BOX_PAD, y0 - BOX_PAD, x1 + BOX_PAD, y1 + BOX_PAD)
    segs = []; hands, brd = [], None
    for k, e in enumerate(entries):
        a = e["t"] - t0 if k else -1e9
        b = entries[k + 1]["t"] - t0 if k + 1 < len(entries) else 1e9
        # the verify pass boxes only the board, so each kind is held from its own last box; the model also skips
        # hands on some frames, so the next frame's boxes count from here too
        hands = e["hands"] or hands; brd = e["board"] or brd
        nxt_h = next((x["hands"] for x in entries[k + 1:] if x["hands"]), [])
        nxt_b = next((x["board"] for x in entries[k + 1:] if x["board"]), None)
        rects = [px(h) for h in hands + nxt_h] + [px(x) for x in (brd, nxt_b) if x]
        a, b = max(a, 0), min(b, dur)
        if b > a and rects: segs.append((a, b, rects))
    return segs

def inter(a, b): return max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))

def cover(r, window, segs):
    """Card area under r, in px², averaged over the window."""
    c = sum(inter(r, cr) * (min(b, window[1]) - max(a, window[0])) for a, b, rects in segs if b > window[0] and a < window[1] for cr in rects)
    return c / max(0.1, window[1] - window[0])

GAP_EDGE = 14
def edge(w, h, sc, side, align, stack=None):
    """A rect on one edge of the safe area: top/bottom (aligned left, center or right) or left/right (aligned top,
    middle or bottom). `stack` is what already sits on that edge; the rect then goes on its inner side."""
    L, T, R, B = SAFE; ww, hh = int(w * sc), int(h * sc)
    if side in ("top", "bottom"):
        x = {"left": L, "center": (L + R - ww) // 2, "right": R - ww}[align]
        y = (T if stack is None else stack[3] + GAP_EDGE) if side == "top" else (B - hh if stack is None else stack[1] - GAP_EDGE - hh)
    else:
        x = L if side == "left" else R - ww
        y = {"top": T if stack is None else stack[3] + GAP_EDGE, "middle": (T + B - hh) // 2,
             "bottom": B - hh if stack is None else stack[1] - GAP_EDGE - hh}[align]
    return (x, y, x + ww, y + hh)

def inside(r): return r[0] >= SAFE[0] and r[1] >= SAFE[1] and r[2] <= SAFE[2] and r[3] <= SAFE[3]

SCALES = (1.0, 0.92, 0.84)    # below this the plates and board stop being readable on a phone
def layout(segs, top, bar, bar_v, window, top_c=None):
    """Players on the top or bottom edge; the board on the other edge, stacked with the players, or as a column
    down one side. Least card area covered wins; the default (players top, board bottom, centred) breaks ties."""
    best = None
    for compact, tim in ((False, top), (True, top_c)):
      if tim is None: continue
      for psc in SCALES:
        for pside in ("top", "bottom"):
            for pal in ("center", "left", "right"):
                pr = edge(tim.width, tim.height, psc, pside, pal)
                if not inside(pr): continue
                pcov = cover(pr, window, segs)
                pcost = pcov + (0 if pside == "top" else 4000) + (0 if pal == "center" else 1500) + (1 - psc) * 40000 + (6000 if compact else 0)
                for bsc in SCALES:
                    opts = [("h", bs, ba, edge(bar.width, bar.height, bsc, bs, ba, pr if bs == pside else None),
                             (0 if bs == "bottom" else 3000) + (2000 if bs == pside else 0) + (0 if ba == "center" else 1500))
                            for bs in ("bottom", "top") for ba in ("center", "left", "right")]
                    opts += [("v", bs, ba, edge(bar_v.width, bar_v.height, bsc, bs, ba, pr if ba == pside else None), 5000)
                             for bs in ("left", "right") for ba in ("top", "middle", "bottom")]
                    for kind, bs, ba, br, pen in opts:
                        if not inside(br) or inter(br, pr): continue
                        bcov = cover(br, window, segs)
                        cost = pcost + bcov + pen + (1 - bsc) * 40000
                        if best is None or cost < best[0]:
                            best = (cost, dict(plates=(pr, psc, pside, pcov, compact), board=(br, bsc, bs, bcov, kind)))
    return best[1]

def attach(name, im, window, segs, blocks, card_weight=1.0, scales=(1.0, 0.9, 0.8, 0.75), over=None):
    """The hook or the stamp, against the inner side of the top or bottom stack (or the bare edge when nothing
    else is on screen then), never over another graphic."""
    best = None
    for sc in scales:
        for side in ("top", "bottom"):
            live = [r for r, sd, win in blocks if sd == side and win[0] < window[1] and window[0] < win[1]]
            stack = max(live, key=lambda r: r[3]) if side == "top" and live else min(live, key=lambda r: r[1]) if live else None
            for al in ("center", "left", "right"):
                r = edge(im.width, im.height, sc, side, al, stack)
                if not inside(r) or any(inter(r, b) for b, sd, win in blocks if win[0] < window[1] and window[0] < win[1]): continue
                cv = cover(r, window, segs)
                cost = cv * card_weight + (0 if side == "top" else 600) + (0 if al == "center" else 400) + (1 - sc) * 20000
                if best is None or cost < best[0]: best = (cost, r, sc, cv)
    if over is not None:
        # slapped across the players' lower edge, like a result stamp on a scoreboard
        for sc in scales:
            ww, hh = int(im.width * sc), int(im.height * sc)
            for x in (over[2] - ww - 24, (over[0] + over[2] - ww) // 2):
                r = (x, over[3] - hh * 2 // 3, x + ww, over[3] + hh // 3)
                if not inside(r) or any(inter(r, b) for b, sd, win in blocks if b != over and win[0] < window[1] and window[0] < win[1]): continue
                cv = cover(r, window, segs)
                cost = cv * card_weight + 50000 + (1 - sc) * 20000   # a last resort: it hides part of the players
                if best is None or cost < best[0]: best = (cost, r, sc, cv)
    if best is None: raise RuntimeError(f"no room for {name}")
    print(f"  {name:6s} at y={best[1][1]:4d} scale={best[2]:.2f} covers {best[3]:.0f} px² of cards on average")
    return best[1], best[2]

# ---------------------------------------------------------------- styles
class Preset:
    """The app's reel styles (lib/hand/style.ts): row plates, a board strip with the street label, hook, stamp."""
    name = "preset"
    phases = ["PREFLOP", "FLOP", "TURN", "RIVER"]
    def __init__(self, p): self.p = p
    def tok(self, k, a=None): return hexc(self.p[k], a)

    def row(self, k, name, cards, eq, lead, won, lost, sub):
        p = self.p; w, h = 868, 120
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((0, 0, w - 1, h - 1), p["radius"], fill=self.tok("bg", p["opacity"]),
                            outline=self.tok("accent") if won else None, width=4)
        for i, c in enumerate(cards): im.alpha_composite(card(c, 66, 92), (18 + i * 74, 14))
        d.text((186, 44), name, font=font("bold", 40), fill=self.tok("text"), anchor="lm")
        d.text((186, 88), sub, font=font("semi", 25), fill=self.tok("accent") if won else self.tok("muted"), anchor="lm")
        d.text((w - 28, h / 2), f"{eq}%", font=font("monob", 56), fill=self.tok("win") if lead else self.tok("text"), anchor="rm")
        if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.55)))
        return im

    compact_ok = True
    def row_compact(self, k, name, cards, eq, lead, won, lost, sub):
        p = self.p; w, h = 520, 100
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((0, 0, w - 1, h - 1), p["radius"], fill=self.tok("bg", p["opacity"]),
                            outline=self.tok("accent") if won else None, width=4)
        for i, c in enumerate(cards): im.alpha_composite(card(c, 56, 78), (14 + i * 62, 11))
        d.text((150, 38), name, font=font("bold", 32), fill=self.tok("text"), anchor="lm")
        d.text((150, 72), sub, font=font("semi", 20), fill=self.tok("accent") if won else self.tok("muted"), anchor="lm")
        d.text((w - 20, h / 2), f"{eq}%", font=font("monob", 44), fill=self.tok("win") if lead else self.tok("text"), anchor="rm")
        if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.55)))
        return im
    def top_compact(self, rows):
        ims = [self.row_compact(*r) for r in rows]; gap = 8
        im = Image.new("RGBA", (520, sum(i.height for i in ims) + gap * (len(ims) - 1)), (0, 0, 0, 0))
        for k, r in enumerate(ims): im.alpha_composite(r, (0, k * (r.height + gap)))
        return im

    def top(self, rows):
        ims = [self.row(*r) for r in rows]; gap = 10
        im = Image.new("RGBA", (868, sum(i.height for i in ims) + gap * (len(ims) - 1)), (0, 0, 0, 0))
        for k, r in enumerate(ims): im.alpha_composite(r, (0, k * (r.height + gap)))
        return im

    def board(self, faces, ps, phase, event):
        p = self.p; w, h = 868, 236; cw, ch, gap = 116, 148, 14
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((0, 0, w - 1, h - 1), p["radius"], fill=self.tok("bg", p["opacity"]))
        d.text((26, 38), phase, font=font("monob", 26), fill=self.tok("accent"), anchor="lm")
        d.text((w - 26, 38), event, font=font("mono", 22), fill=self.tok("muted"), anchor="rm")
        x0 = (w - (5 * cw + 4 * gap)) // 2
        for i, (face, pr) in enumerate(zip(faces, ps)):
            c = self.back(cw, ch) if pr < 0.5 else card(face, cw, ch)
            if 0 < pr < 1: c = c.resize((max(1, int(cw * abs(math.cos(math.pi * pr)))), ch), Image.BICUBIC)
            lift = int(12 * math.sin(math.pi * pr)) if 0 < pr < 1 else 0
            im.alpha_composite(c, (x0 + i * (cw + gap) + (cw - c.width) // 2, 70 - lift))
        return im

    @functools.lru_cache(maxsize=None)
    def back(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = int(w * 0.12)
        d.rounded_rectangle((0, 0, w - 1, h - 1), r, fill=(255, 255, 255, 255))
        d.rounded_rectangle((6, 6, w - 7, h - 7), r - 4, fill=self.tok("accent"))
        d.text((w / 2, h / 2), "✦", font=font("suit", int(h * 0.28)), fill=hexc(onc(self.p["accent"])), anchor="mm")
        return im

    def board_v(self, faces, ps, phase, event):
        """The board as a column, for a side of the frame."""
        cw, ch, gap = 84, 106, 10; w, h = cw + 36, 58 + 5 * ch + 4 * gap + 18   # small enough to fit beside a hand
        im = self.side_panel(w, h); d = ImageDraw.Draw(im)
        d.text((w / 2, 33), phase, font=font("monob", 17), fill=self.label_color(), anchor="mm")
        for i, (face, pr) in enumerate(zip(faces, ps)):
            c = self.back(cw, ch) if pr < 0.5 else card(face, cw, ch)
            if 0 < pr < 1: c = c.resize((max(1, int(cw * abs(math.cos(math.pi * pr)))), ch), Image.BICUBIC)
            im.alpha_composite(c, ((w - c.width) // 2, 58 + i * (ch + gap)))
        return im
    def side_panel(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ImageDraw.Draw(im).rounded_rectangle((0, 0, w - 1, h - 1), self.p["radius"], fill=self.tok("bg", self.p["opacity"]))
        return im
    def label_color(self): return self.tok("accent")

    def hook(self, lines):
        hk = self.p["hook"]; fk, size = {"grotesk": ("bold", 64), "bold": ("black", 66), "serif": ("serif", 86),
                                         "marker": ("marker", 72), "mono": ("monob", 58)}[hk["font"]]
        f = font(fk, size); lines = [l.upper() for l in lines] if hk["caps"] else lines
        lw = max(f.getlength(l) for l in lines); lh = int(size * 1.12)
        w, h = int(min(868, max(lw + 80, 600))), lh * len(lines) + 56
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        if hk["bg"]: d.rounded_rectangle((0, 0, w - 1, h - 1), 22, fill=hexc(hk["bg"], hk["bgOpacity"]))
        else:
            sh = Image.new("RGBA", (w, h), (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
            for k, l in enumerate(lines): sd.text((w / 2, 28 + lh * k + lh / 2 + 3), l, font=f, fill=(0, 0, 0, 200), anchor="mm")
            im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(8)))
        for k, l in enumerate(lines): d.text((w / 2, 28 + lh * k + lh / 2), l, font=f, fill=hexc(hk["color"]), anchor="mm")
        return im

    def stamp(self, txt, sub):
        st = self.p["stamp"]; f = font("black", 70); txt = txt.upper()
        w = int(f.getlength(txt) + 90); h = 118
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((0, 0, w - 1, h - 1), 26, fill=hexc(st["bg"])); d.text((w / 2, h / 2), txt, font=f, fill=hexc(st["color"]), anchor="mm")
        return im.rotate(6, resample=Image.BICUBIC, expand=True)

    def effects(self, base, t, goal): return base
    def zoom(self, g): return 1.0
    def sfx(self, ctx):
        return [(0.05, "pop", 0.5), (ctx["strip_at"], "whoosh", 0.4), (ctx["goal"], self.p.get("goal_sfx", "ding"), 0.55),
                (ctx["goal"] + 0.1, self.p.get("goal_sfx2", "win-jingle"), 0.45)]

def onc(hex_):
    r, g, b = hexc(hex_); return "#0A0A0A" if (0.299 * r + 0.587 * g + 0.114 * b) > 150 else "#FFFFFF"

BASE = dict(radius=20, bg="#0A0A0A", opacity=0.86, text="#F3F3FA", muted="#8B8EA8", accent="#7C5CFF", win="#34D27B",
            hook=dict(font="grotesk", color="#FFFFFF", bg="#7C5CFF", bgOpacity=1, caps=False),
            stamp=dict(bg="#7C5CFF", color="#FFFFFF"))
def preset(**k):
    p = {**BASE, **{x: v for x, v in k.items() if x not in ("hook", "stamp")}}
    p["hook"] = {**BASE["hook"], **k.get("hook", {})}; p["stamp"] = {**BASE["stamp"], **k.get("stamp", {})}
    return p
PRESETS = {
    "creator": preset(),
    "stream": preset(bg="#14161A", opacity=0.82, accent="#D4E815", win="#D4E815", radius=12,
                     hook=dict(font="bold", bg="#F26B1D", caps=True), stamp=dict(bg="#F26B1D"), goal_sfx="airhorn", goal_sfx2="crowd-cheer"),
    "midnight": preset(bg="#000000", opacity=0.7, muted="#9A9A9A", accent="#FFFFFF", win="#FFFFFF", radius=8,
                       hook=dict(font="serif", bg=None), stamp=dict(bg="#FFFFFF", color="#000000"), goal_sfx="dramatic-sting", goal_sfx2="crowd-ooh"),
    "paper": preset(bg="#FFFFFF", opacity=0.94, text="#11142A", muted="#6B7088", accent="#5D3BE7", win="#16A34A", radius=16,
                    hook=dict(color="#11142A", bg="#FFFFFF", bgOpacity=0.92), stamp=dict(bg="#11142A"), goal_sfx="ding", goal_sfx2="applause"),
    "felt": preset(bg="#0F2A1E", opacity=0.88, muted="#9FB8A8", accent="#D4E815", win="#D4E815",
                   hook=dict(font="marker", color="#0A0A0A", bg="#D4E815"), stamp=dict(bg="#D4E815", color="#0A0A0A"), goal_sfx="chip-splash", goal_sfx2="cha-ching"),
}

class Stream(Preset):
    def effects(self, base, t, goal):
        g = t - goal
        return Image.blend(base, Image.new("RGB", base.size, (255, 255, 255)), 0.5 * (1 - g / 0.18)) if 0 <= g < 0.18 else base

class GG(Preset):
    """Broadcast look: black panels, red edge and leader block, bold white caps (render_gg_style.py)."""
    compact_ok = False
    BLACK, GRAY, RED = (11, 11, 13), (150, 150, 160), (215, 38, 46)
    def __init__(self): super().__init__(preset())
    def row(self, k, name, cards, eq, lead, won, lost, sub):
        w, h = 868, 124; im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, h), fill=self.BLACK + (235,)); d.rectangle((0, 0, 10, h), fill=self.RED + (255,))
        for i, c in enumerate(cards): im.alpha_composite(card(c, 68, 96), (28, 14) if i == 0 else (104, 14))
        d.text((200, 46), name.upper(), font=font("bold", 40), fill=(255, 255, 255), anchor="lm")
        d.text((200, 92), sub.upper(), font=font("mono", 24), fill=self.GRAY, anchor="lm")
        if lead: d.rectangle((w - 170, 0, w, h), fill=self.RED + (255,))
        d.text((w - 85, h / 2), f"{eq}%", font=font("bold", 54), fill=(255, 255, 255) if lead else self.GRAY, anchor="mm")
        if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.6)))
        return im
    def board(self, faces, ps, phase, event):
        w, h = 868, 214; cw, ch, gap = 108, 138, 14
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, h), fill=self.BLACK + (235,)); d.rectangle((0, 0, w, 8), fill=self.RED + (255,))
        d.text((24, 38), "✦", font=font("suit", 26), fill=self.RED, anchor="lm")
        d.text((54, 38), "PokerCreator.ai", font=font("semi", 25), fill=(255, 255, 255), anchor="lm")
        d.text((w - 24, 38), event.upper(), font=font("mono", 22), fill=self.GRAY, anchor="rm")
        x0 = (w - (5 * cw + 4 * gap)) // 2
        for i, (face, pr) in enumerate(zip(faces, ps)):
            c = self.back(cw, ch) if pr < 0.5 else card(face, cw, ch)
            if 0 < pr < 1: c = c.resize((max(1, int(cw * abs(math.cos(math.pi * pr)))), ch), Image.BICUBIC)
            im.alpha_composite(c, (x0 + i * (cw + gap) + (cw - c.width) // 2, 62 - (int(10 * math.sin(math.pi * pr)) if 0 < pr < 1 else 0)))
        return im
    @functools.lru_cache(maxsize=None)
    def back(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = int(w * 0.12)
        d.rounded_rectangle((0, 0, w - 1, h - 1), r, fill=(255, 255, 255, 255))
        d.rounded_rectangle((6, 6, w - 7, h - 7), r - 4, fill=self.RED + (255,), outline=(150, 20, 28, 255), width=3)
        d.text((w / 2, h / 2), "✦", font=font("suit", int(h * 0.3)), fill=(255, 255, 255), anchor="mm")
        return im
    def hook(self, lines):
        f = font("bold", 64); lines = [l.upper() for l in lines]; lw = max(f.getlength(l) for l in lines)
        w, h = int(min(868, max(lw + 80, 700))), 70 * len(lines) + 74
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, h - 12), fill=self.BLACK + (240,)); d.rectangle((0, h - 12, w, h), fill=self.RED + (255,))
        for k, l in enumerate(lines): d.text((w / 2, 31 + 70 * k + 35), l, font=f, fill=(255, 255, 255), anchor="mm")
        return im
    def stamp(self, txt, sub):
        f = font("bold", 60); txt = txt.upper(); tw = f.getlength(txt)
        im = Image.new("RGBA", (int(tw + 80), 104), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.polygon([(20, 0), (im.width, 0), (im.width - 20, 104), (0, 104)], fill=self.RED + (255,))
        d.text((im.width / 2, 52), txt, font=f, fill=(255, 255, 255), anchor="mm")
        return im.rotate(-4, resample=Image.BICUBIC, expand=True)
    def side_panel(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, h), fill=self.BLACK + (235,)); d.rectangle((0, 0, w, 8), fill=self.RED + (255,)); return im
    def label_color(self): return (255, 255, 255)
    def sfx(self, ctx): return [(0.05, "pop", 0.5), (ctx["strip_at"], "whoosh", 0.45), (ctx["goal"], "crowd-ooh", 0.55), (ctx["goal"], "impact-2", 0.4)]

@functools.lru_cache(maxsize=None)
def emoji(ch, size):
    im = Image.new("RGBA", (180, 180), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((10, 10), ch, font=ImageFont.truetype(F["emoji"], 160), embedded_color=True)
    return im.crop(im.getbbox()).resize((size, size), Image.LANCZOS)

class Soccer(Preset):
    """TV score bug, the board on a pitch, match phases, a goal on the deciding card (render_soccer.py)."""
    compact_ok = False
    NAVY, NAVY2, YEL, P1, P2, LINE, LIVE, MUT = (12, 20, 34), (22, 34, 54), (255, 212, 0), (34, 132, 64), (28, 118, 56), (240, 248, 240), (230, 40, 40), (150, 162, 182)
    KITS = [(226, 36, 44), (32, 108, 232)]
    phases = ["ANPFIFF", "1. HALBZEIT", "2. HALBZEIT", "ABPFIFF"]
    def __init__(self): super().__init__(preset())
    def pitch(self, w, h, stripe):
        im = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(im)
        for i, x in enumerate(range(0, w, stripe)): d.rectangle((x, 0, x + stripe, h), fill=(self.P1 if i % 2 == 0 else self.P2) + (255,))
        return im
    def top(self, rows):
        w = 868; hd = Image.new("RGBA", (w, 50)); d = ImageDraw.Draw(hd)
        d.rectangle((0, 0, w, 50), fill=self.NAVY + (235,)); d.rectangle((0, 0, 104, 50), fill=self.LIVE + (255,))
        d.ellipse((16, 18, 30, 32), fill=(255, 255, 255)); d.text((38, 25), "LIVE", font=font("xbold", 26), fill=(255, 255, 255), anchor="lm")
        d.text((124, 25), self._phase, font=font("xbold", 26), fill=self.YEL, anchor="lm")
        ims = [self.row(*r) for r in rows]
        im = Image.new("RGBA", (w, 50 + 8 + sum(i.height + 8 for i in ims) - 8), (0, 0, 0, 0)); im.alpha_composite(hd, (0, 0))
        for k, r in enumerate(ims): im.alpha_composite(r, (0, 58 + k * (r.height + 8)))
        return im
    def row(self, k, name, cards, eq, lead, won, lost, sub):
        w, h = 868, 118; im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, h), fill=self.NAVY2 + (238,)); d.rectangle((0, 0, 14, h), fill=self.KITS[k] + (255,))
        for i, c in enumerate(cards): im.alpha_composite(card(c, 64, 90), (30 + i * 72, 14))
        d.text((190, 44), name.upper(), font=font("black", 40), fill=(255, 255, 255), anchor="lm")
        if won: im.alpha_composite(emoji("⚽", 28), (190, 72)); d.text((228, 86), "SIEG", font=font("xbold", 25), fill=self.YEL, anchor="lm")
        elif lost:
            rc = Image.new("RGBA", (24, 32)); ImageDraw.Draw(rc).rounded_rectangle((0, 0, 23, 31), 4, fill=(226, 36, 44, 255), outline=(255, 255, 255, 255), width=2)
            im.alpha_composite(rc.rotate(12, expand=True), (190, 70)); d.text((228, 86), "AUS", font=font("xbold", 25), fill=self.MUT, anchor="lm")
        else: d.text((190, 86), "ALL IN", font=font("xbold", 25), fill=self.MUT, anchor="lm")
        d.rectangle((w - 180, 0, w, h), fill=(self.YEL if lead else self.NAVY) + (255,))
        d.text((w - 90, h / 2), f"{eq}%", font=font("monob", 54), fill=self.NAVY if lead else (255, 255, 255), anchor="mm")
        if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.7)))
        return im
    def board(self, faces, ps, phase, event):
        w, h = 868, 220; cw, ch, gap = 110, 140, 14
        im = self.pitch(w, h, 58); d = ImageDraw.Draw(im)
        d.rectangle((0, 0, w, 48), fill=self.NAVY + (240,)); im.alpha_composite(emoji("⚽", 26), (18, 11))
        d.text((54, 24), "PokerCreator.ai", font=font("semi", 25), fill=(255, 255, 255), anchor="lm")
        d.text((w - 18, 24), event.upper(), font=font("monob", 20), fill=self.MUT, anchor="rm")
        cy = (60 + h - 12) / 2; L = self.LINE + (220,)
        d.rectangle((12, 60, w - 13, h - 12), outline=L, width=4); d.line((w / 2, 60, w / 2, h - 12), fill=L, width=4)
        d.ellipse((w / 2 - 66, cy - 66, w / 2 + 66, cy + 66), outline=L, width=4)
        x0 = (w - (5 * cw + 4 * gap)) // 2
        for i, (face, pr) in enumerate(zip(faces, ps)):
            c = self.back(cw, ch) if pr < 0.5 else card(face, cw, ch)
            if 0 < pr < 1: c = c.resize((max(1, int(cw * abs(math.cos(math.pi * pr)))), ch), Image.BICUBIC)
            im.alpha_composite(c, (x0 + i * (cw + gap) + (cw - c.width) // 2, 66 - (int(12 * math.sin(math.pi * pr)) if 0 < pr < 1 else 0)))
        return im
    @functools.lru_cache(maxsize=None)
    def back(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); r = int(w * 0.12)
        m = Image.new("L", (w, h), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
        p = self.pitch(w, h, 18); d = ImageDraw.Draw(p)
        d.rectangle((7, 7, w - 8, h - 8), outline=self.LINE, width=3); d.line((7, h / 2, w - 8, h / 2), fill=self.LINE, width=3)
        d.ellipse((w / 2 - 17, h / 2 - 17, w / 2 + 17, h / 2 + 17), outline=self.LINE, width=3)
        im.paste(p, (0, 0), m); ImageDraw.Draw(im).rounded_rectangle((0, 0, w - 1, h - 1), r, outline=(255, 255, 255, 255), width=4)
        return im
    def hook(self, lines):
        f = font("black", 64); lines = [l.upper() for l in lines]; lw = max(f.getlength(l) for l in lines)
        w, h = int(min(868, max(lw + 100, 700))), 70 * len(lines) + 66
        im = Image.new("RGBA", (w, h + 26), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rectangle((0, 26, w, h + 12), fill=self.NAVY + (242,)); im.alpha_composite(self.pitch(w, 14, 40), (0, h + 12))
        for k, l in enumerate(lines): d.text((w / 2, 26 + 30 + 70 * k + 35), l, font=f, fill=(255, 255, 255), anchor="mm")
        im.alpha_composite(emoji("⚽", 58), (w - 50, 0))
        return im
    def stamp(self, txt, sub):
        f = font("blacki", 140); w, h = int(f.getlength(txt) + 110), 290
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.text((w / 2, 104), txt, font=f, fill=self.YEL, anchor="mm", stroke_width=10, stroke_fill=self.NAVY)
        if sub:
            sf = font("black", 42); sw = sf.getlength(sub.upper()) + 56
            d.rectangle((w / 2 - sw / 2, 194, w / 2 + sw / 2, 258), fill=self.NAVY + (245,)); d.text((w / 2, 226), sub.upper(), font=sf, fill=(255, 255, 255), anchor="mm")
        return im.rotate(5, resample=Image.BICUBIC, expand=True)
    def side_panel(self, w, h):
        im = self.pitch(w, h, 30); d = ImageDraw.Draw(im); L = self.LINE + (220,)
        d.rectangle((0, 0, w, 50), fill=self.NAVY + (240,))
        d.rectangle((8, 56, w - 9, h - 8), outline=L, width=3); d.line((8, (56 + h - 8) / 2, w - 9, (56 + h - 8) / 2), fill=L, width=3)
        return im
    def label_color(self): return self.YEL
    def zoom(self, g): return 1 + 0.06 * math.sin(math.pi * min(1, g / 0.6)) if 0 <= g < 0.6 else 1.0
    def effects(self, base, t, goal):
        g = t - goal
        if 0 <= g < 0.25: base = Image.blend(base, Image.new("RGB", base.size, (255, 255, 255)), 0.59 * (1 - g / 0.25))
        if 0 <= g < 3.0:
            d = ImageDraw.Draw(base, "RGBA"); rnd = random.Random(7); a = int(255 * min(1, (3.0 - g) / 0.6))
            for _ in range(140):
                x, y, vx, vy, ph, sp = rnd.uniform(0, W), rnd.uniform(-300, 200), rnd.uniform(-160, 160), rnd.uniform(280, 620), rnd.uniform(0, 6.28), rnd.uniform(4, 10)
                col, s = rnd.choice([self.YEL, (255, 255, 255)] + self.KITS + [(60, 200, 90)]), rnd.uniform(10, 22)
                px, py = x + vx * g, y + vy * g + 120 * g * g; ang = ph + sp * g; c, sn = math.cos(ang), math.sin(ang)
                hw, hh = s * 0.5, s * 0.3 * abs(math.cos(ang * 1.7)) + 2
                d.polygon([(px + dx * c - dy * sn, py + dx * sn + dy * c) for dx, dy in [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]], fill=col + (a,))
        return base
    def sfx(self, ctx):
        return [(0.1, f"{SFX_DIR}/whistle.m4a", 0.55), (ctx["strip_at"], "whoosh", 0.4), (max(0, ctx["river"] - 1.4), "drum-roll", 0.45),
                (ctx["goal"], "crowd-cheer", 0.75), (ctx["goal"], "airhorn", 0.35), (ctx["dur"] - 1.6, f"{SFX_DIR}/whistle-end.m4a", 0.5)]

class Neon(Preset):
    """Arcade neon: deep purple glass, magenta and cyan glow, mono caps, a glitch on the stamp."""
    compact_ok = False
    MAG, CYAN, BG = (255, 43, 214), (34, 240, 255), (14, 6, 26)
    def __init__(self): super().__init__(preset(bg="#0E061A", opacity=0.84, text="#FFFFFF", muted="#A99BC8", accent="#FF2BD6", win="#22F0FF", radius=18))
    def glow(self, im, col, r=10):
        a = im.getchannel("A"); g = Image.new("RGBA", im.size, col + (0,)); g.putalpha(a.filter(ImageFilter.GaussianBlur(r)))
        out = Image.new("RGBA", im.size); out.alpha_composite(g); out.alpha_composite(g); out.alpha_composite(im); return out
    def frame(self, w, h, col):
        im = Image.new("RGBA", (w + 40, h + 40), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        d.rounded_rectangle((20, 20, w + 19, h + 19), 18, fill=self.BG + (215,))
        ring = Image.new("RGBA", im.size); ImageDraw.Draw(ring).rounded_rectangle((20, 20, w + 19, h + 19), 18, outline=col + (255,), width=4)
        im.alpha_composite(self.glow(ring, col, 9)); return im
    def row(self, k, name, cards, eq, lead, won, lost, sub):
        col = [self.MAG, self.CYAN][k]; w, h = 828, 108
        im = self.frame(w, h, col); d = ImageDraw.Draw(im)
        for i, c in enumerate(cards): im.alpha_composite(card(c, 62, 86), (38 + i * 70, 31))
        d.text((206, 62), name.upper(), font=font("monox", 36), fill=(255, 255, 255), anchor="lm")
        d.text((206, 102), sub.upper(), font=font("monob", 22), fill=col, anchor="lm")
        t = Image.new("RGBA", im.size); ImageDraw.Draw(t).text((w + 2, 20 + h / 2), f"{eq}%", font=font("monox", 56), fill=(self.CYAN if lead else (200, 190, 220)) + (255,), anchor="rm")
        im.alpha_composite(self.glow(t, self.CYAN, 8) if lead else t)
        if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.5)))
        return im
    def top(self, rows):
        ims = [self.row(*r) for r in rows]
        im = Image.new("RGBA", (868, sum(i.height for i in ims) - 24), (0, 0, 0, 0))
        for k, r in enumerate(ims): im.alpha_composite(r, (0, k * (r.height - 24)))
        return im
    def board(self, faces, ps, phase, event):
        w, h = 828, 200; cw, ch, gap = 106, 134, 14
        im = self.frame(w, h, self.MAG); d = ImageDraw.Draw(im)
        d.text((44, 52), phase, font=font("monox", 24), fill=self.CYAN, anchor="lm")
        d.text((w - 4, 52), event.upper(), font=font("monob", 20), fill=(169, 155, 200), anchor="rm")
        x0 = 20 + (w - (5 * cw + 4 * gap)) // 2
        for i, (face, pr) in enumerate(zip(faces, ps)):
            c = self.back(cw, ch) if pr < 0.5 else card(face, cw, ch)
            if 0 < pr < 1: c = c.resize((max(1, int(cw * abs(math.cos(math.pi * pr)))), ch), Image.BICUBIC)
            im.alpha_composite(c, (x0 + i * (cw + gap) + (cw - c.width) // 2, 76 - (int(10 * math.sin(math.pi * pr)) if 0 < pr < 1 else 0)))
        return im
    @functools.lru_cache(maxsize=None)
    def back(self, w, h):
        im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = int(w * 0.12)
        d.rounded_rectangle((0, 0, w - 1, h - 1), r, fill=self.BG + (255,), outline=self.MAG + (255,), width=4)
        d.text((w / 2, h / 2), "✦", font=font("suit", int(h * 0.3)), fill=self.CYAN, anchor="mm")
        return im
    def side_panel(self, w, h):
        im = self.frame(w - 40, h - 40, self.MAG); return im
    def label_color(self): return self.CYAN
    def hook(self, lines):
        f = font("monox", 62); lines = [l.upper() for l in lines]; lw = max(f.getlength(l) for l in lines)
        w, h = int(min(868, lw + 60)), 72 * len(lines) + 40
        t = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(t)
        for k, l in enumerate(lines): d.text((w / 2, 20 + 72 * k + 36), l, font=f, fill=(255, 255, 255, 255), anchor="mm")
        return self.glow(t, self.MAG, 12)
    def stamp(self, txt, sub):
        f = font("monox", 92); txt = txt.upper(); w, h = int(f.getlength(txt) + 80), 150
        t = Image.new("RGBA", (w, h)); ImageDraw.Draw(t).text((w / 2, h / 2), txt, font=f, fill=(255, 255, 255, 255), anchor="mm")
        cy = self.glow(t, self.CYAN, 14); mg = self.glow(t, self.MAG, 14)
        im = Image.new("RGBA", (w + 16, h)); im.alpha_composite(mg, (0, 0)); im.alpha_composite(cy, (16, 0))
        return im.rotate(-5, resample=Image.BICUBIC, expand=True)
    def effects(self, base, t, goal):
        g = t - goal
        if 0 <= g < 0.35 and int(g * 30) % 2 == 0:   # RGB split glitch on alternate frames
            a = np.asarray(base).copy(); s = 14
            a[:, s:, 0] = a[:, :-s, 0]; a[:, :-s, 2] = a[:, s:, 2]
            return Image.fromarray(a)
        return base
    def sfx(self, ctx): return [(0.05, "glitch", 0.45), (ctx["strip_at"], "zoom-whoosh", 0.4), (ctx["goal"], "bass-drop", 0.5), (ctx["goal"], "level-up", 0.4)]

def style_for(name):
    if name == "gg": return GG()
    if name == "soccer": return Soccer()
    if name == "neon": return Neon()
    if name == "stream": return Stream(PRESETS["stream"])
    return Preset(PRESETS[name])

# ---------------------------------------------------------------- render
def render(c):
    S = style_for(c["style"]); print(c["id"], c["style"])
    board = c["board"].split(); hands = [(n, h.split()) for n, h in c["hands"]]
    t0 = c.get("start", 0.0)
    flips = [c["flop"] - t0, c["flop"] - t0 + FLOP_GAP, c["flop"] - t0 + 2 * FLOP_GAP, c["turn"] - t0, c["river"] - t0]
    land = [0, flips[2] + FLIP, flips[3] + FLIP, flips[4] + FLIP]
    eq, names = street_equities([h for _, h in hands], board)
    print("  equity per street:", eq, names)
    hook_end = c.get("hook_end", min(3.0, c["flop"] - t0 - 0.5))
    strip_at = c.get("strip_at", hook_end)
    goal = c.get("stamp_at", land[3] + 0.15)
    event = c.get("event", "WSOP Super Circuit · Main Event")
    cap = cv2.VideoCapture(c["stab"]); n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    end = min(c["end"] - t0, (n_src - 1) / FPS - t0); hold = c.get("hold", 1.8); dur = end + hold

    def street(t):
        s = max(k for k in range(4) if t >= land[k])
        if s == 0: return eq[0], 0
        p = ease((t - land[s]) / TICK)
        return [round(a + (b - a) * p) for a, b in zip(eq[s - 1], eq[s])], s
    def rows(t):
        eqs, s = street(t); target = eq[s]; out = []
        for k, (name, cards) in enumerate(hands):
            lead = target[k] == max(target) and target.count(max(target)) == 1
            won, lost = s == 3 and target[k] == 100, s == 3 and target[k] == 0
            sub = ("SIEG · " if won else "") + names[k] if s == 3 else "ALL IN"
            out.append((k, name, tuple(cards), eqs[k], lead, won, lost, sub))
        return tuple(out), s
    top_cache, bar_cache = {}, {}
    def top_im(t):
        r, s = rows(t)
        if (r, s) not in top_cache:
            S._phase = S.phases[s]; top_cache[(r, s)] = top_fn(r)
        return top_cache[(r, s)]
    def bar_im(t):
        ps = tuple(round(min(1.0, max(0.0, (t - flips[i]) / FLIP)), 3) for i in range(5))
        s = max(k for k in range(4) if t >= land[k]); key = (ps, s)
        if key not in bar_cache: bar_cache[key] = board_fn(board, ps, S.phases[s], event)
        return bar_cache[key]

    # layout: players and board on the edges of Instagram's safe area, then the hook and the stamp against them
    segs = card_timeline(c, t0, dur)
    S._phase = S.phases[0]
    TOP0 = S.top(rows(0)[0])
    BAR0, BARV0 = S.board(board, (0,) * 5, S.phases[0], event), S.board_v(board, (0,) * 5, S.phases[0], event)
    L = layout(segs, TOP0, BAR0, BARV0, (strip_at, dur), S.top_compact(rows(0)[0]) if S.compact_ok else None)
    top_r, top_s, top_side, pcov, compact = L["plates"]; bar_r, bar_s, bar_side, bcov, bar_kind = L["board"]
    top_fn = S.top_compact if compact else S.top
    print(f"  plates {top_side:6s} y={top_r[1]:4d} scale={top_s:.2f}{' compact' if compact else ''} covers {pcov:.0f} px² of cards on average")
    print(f"  board  {bar_side:6s} y={bar_r[1]:4d} scale={bar_s:.2f} covers {bcov:.0f} px² of cards on average")
    board_fn = S.board if bar_kind == "h" else S.board_v
    HOOK, STAMP = S.hook(c["hook"]), S.stamp(c["stamp_txt"], c.get("stamp_sub"))
    blocks = [(top_r, top_side, (strip_at, dur)), (bar_r, bar_side if bar_kind == "h" else "side", (strip_at, dur))]
    hook_r, hook_s = attach("hook", HOOK, (0, hook_end), segs, blocks)
    st_r, st_s = attach("stamp", STAMP, (goal, dur), segs, blocks, card_weight=3.0, over=top_r)

    def scaled(im, sc): return im if sc == 1.0 else im.resize((int(im.width * sc), int(im.height * sc)), Image.LANCZOS)
    scaled_cache = {}
    def sc_get(kind, im, sc):
        k = (kind, id(im))
        if k not in scaled_cache: scaled_cache[k] = scaled(im, sc)
        return scaled_cache[k]
    def faded(im, a):
        if a >= 1: return im
        im = im.copy(); im.putalpha(im.getchannel("A").point(lambda v: int(v * a))); return im
    def paste_c(base, im, cx, cy):
        base.paste(im, (int(cx - im.width / 2), int(cy - im.height / 2)), im)

    pos, fr = -1, None
    def frame(i):
        nonlocal pos, fr
        while pos < i:
            ok, g = cap.read()
            if not ok: break
            fr, pos = g, pos + 1
        return fr
    ctx = dict(strip_at=strip_at, goal=goal, river=flips[4], dur=dur)
    sfx = S.sfx(ctx) + [(t, ["card-flip", "card-flip-2", "card-flip-3"][i % 3], 0.5) for i, t in enumerate(flips)]
    ins = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", c["src"]]
    parts = [f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim={t0:.3f}:{t0 + end:.3f},asetpts=PTS-STARTPTS,apad[bed]"]; mix = ["[bed]"]
    for k, (t, nm, v) in enumerate(sfx):
        ins += ["-i", nm if nm.startswith("/") else f"{APP}/assets/sfx/{nm}.m4a"]; ms = int(max(0, t) * 1000)
        parts.append(f"[{k + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
    parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,atrim=0:{dur:.3f},afade=t=out:st={dur - 0.5:.2f}:d=0.5,loudnorm=I=-14:TP=-1.5:LRA=11[a]")
    parts.append("[0:v]eq=contrast=1.05:saturation=1.12:gamma=1.02,unsharp=5:5:0.5,format=yuv420p[v]")
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}",
                           "-c:v", "libx264", "-profile:v", "high", "-crf", "17", "-preset", "medium",
                           "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-movflags", "+faststart", c["out"]], stdin=subprocess.PIPE)
    for n in range(int(round(dur * FPS))):
        t = n / FPS; g = t - goal
        src = frame(min(n_src - 1, round((min(t, end) + t0) * FPS)))
        z = S.zoom(g)
        if z != 1.0: src = cv2.warpAffine(src, cv2.getRotationMatrix2D((W / 2, H / 2), 0, z), (W, H), borderMode=cv2.BORDER_REFLECT)
        base = Image.fromarray(cv2.cvtColor(src, cv2.COLOR_BGR2RGB))
        if t < hook_end + 0.2:
            a = 1.0 if t < hook_end else max(0, 1 - (t - hook_end) / 0.2)
            im = sc_get("hook", HOOK, hook_s)
            if t < 0.25: im = im.resize((max(1, int(im.width * (0.9 + 0.1 * ease(t / 0.25)))), max(1, int(im.height * (0.9 + 0.1 * ease(t / 0.25))))), Image.LANCZOS)
            paste_c(base, faded(im, a), (hook_r[0] + hook_r[2]) / 2, (hook_r[1] + hook_r[3]) / 2)
        if t >= strip_at:
            a = min(1, (t - strip_at) / 0.25); dy = int(20 * (1 - ease((t - strip_at) / 0.25)))
            T = faded(sc_get("top", top_im(t), top_s), a); B = faded(sc_get("bar", bar_im(t), bar_s), a)
            base.paste(T, (top_r[0], top_r[1] + dy), T); base.paste(B, (bar_r[0], bar_r[1] + dy), B)
        base = S.effects(base, t, goal)
        if g >= 0:
            im = sc_get("stamp", STAMP, st_s)
            if g < 0.22: k = 1.5 - 0.5 * ease(g / 0.22); im = im.resize((int(im.width * k), int(im.height * k)), Image.LANCZOS)
            paste_c(base, faded(im, min(1, g / 0.08)), (st_r[0] + st_r[2]) / 2, (st_r[1] + st_r[3]) / 2)
        ff.stdin.write(base.tobytes())
    ff.stdin.close(); ff.wait()
    print("  ->", c["out"], f"{dur:.1f}s")

if __name__ == "__main__":
    spec = json.load(open(sys.argv[1]))
    for c in spec:
        if sys.argv[2] in ("all", c["id"]): render(c)
