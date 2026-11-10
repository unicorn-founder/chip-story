"""Cut the cleaned footage into the story and draw the runout on top, in the app's reel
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

work, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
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

# ── Frames of the story ──────────────────────────────────────────────
kept = {n: json.load(open(f"{work}/kept_{n}.json")) for n in ["intro", "flop", "flopbet", "turn", "river", "shove", "call", "win"]}
plan = []   # (segment, index in its clean clip, story time)
for seg, a, b in EDIT:
    if seg == "freeze":
        last = plan[-1]
        for i in range(round(FREEZE[1] * FPS)): plan.append((last[0], last[1], FREEZE[0] + i / FPS))
        continue
    for i, t in enumerate(kept[seg]):
        if a <= t < b: plan.append((seg, i, t))

caps = {}
def frame_of(seg, idx, cache={}):
    key = (seg, idx)
    if key in cache: return cache[key]
    if seg not in caps: caps[seg] = [cv2.VideoCapture(f"{work}/clean_{seg}.mp4"), -1]
    cap, pos = caps[seg]
    if idx != pos + 1: cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
    ok, f = cap.read(); caps[seg][1] = idx
    cache.clear(); cache[key] = f
    return f

flat_cache = {}
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", f"{work}/overlay_video.mp4"], stdin=subprocess.PIPE)
events_out = []  # (output seconds, sfx, volume)
fired = set()
for n, (seg, idx, t) in enumerate(plan):
    tout = n / FPS
    base = cv2.cvtColor(frame_of(seg, idx), cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    showdown = t >= FREEZE[0]
    won = t >= WIN_AT
    freeze = FREEZE[0] <= t < FREEZE[0] + FREEZE[1]
    if freeze:
        base *= 0.62  # dim the held frame so the result reads
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if seg != "intro":
        C = crop_matrix(FRAMING[seg]); s = C[0, 0]
        pin = lambda x, y: (C[0, 0] * x + C[0, 2], C[1, 1] * y + C[1, 2])
        # board on the felt
        street = "SHOWDOWN" if showdown else ("RIVER" if t >= BOARD_AT[4] else "TURN" if t >= BOARD_AT[3] else "FLOP")
        flips = tuple(min(max(int((t - b) / 0.32 * 10), -1), 10) for b in BOARD_AT)
        key = (street, at(POT, t), flips)
        if key not in flat_cache:
            flat_cache.clear(); flat_cache[key] = board_flat(t, street, at(POT, t))
        flat = flat_cache[key]
        Hq = cv2.getPerspectiveTransform(np.float32([[0, 0], [1200, 0], [1200, 470], [0, 470]]), BOARD_QUAD)
        layer = warp_rgba(flat, C @ Hq)
        shadow = cv2.GaussianBlur(layer[..., 3], (0, 0), 16)
        shadow = np.roll(np.roll(shadow, int(26 * s), 0), -int(8 * s), 1)[..., None] * 0.55
        base = base * (1 - shadow)
        base = comp_premul(base, layer)
        # hero's cards standing on his real ones
        hx, hy = pin(*HERO_CARDS_PIN)
        cw, ch = int(118 * s), int(162 * s)
        for i, c in enumerate(HERO):
            im = card(c, cw, ch, ring=WIN + (230,) if showdown else None).rotate((-5, 5)[i], resample=Image.BICUBIC, expand=True)
            sh = Image.new("RGBA", im.size, (0, 0, 0, 0)); sh.putalpha(im.getchannel("A").point(lambda v: int(v * 0.45)))
            canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)), (int(hx + (i - 0.5) * (cw + 14) - im.width / 2 + 6), int(hy - ch / 2 - im.height / 2 + 12)))
            canvas.alpha_composite(im, (int(hx + (i - 0.5) * (cw + 14) - im.width / 2), int(hy - ch / 2 - im.height / 2)))
        # action pills next to whoever acted
        for ct, who, text, tone, dur in CALLOUTS:
            if ct <= t < ct + dur:
                p = t - ct
                sc = 0.55 + 0.55 * ease(p / 0.14) - 0.1 * ease((p - 0.14) / 0.12) if p < 0.26 else 1.0
                al = 1.0 if p < dur - 0.2 else max(0, (ct + dur - t) / 0.2)
                x, y = pin(*(VILLAIN_PIN if who == "v" else HERO_PIN))
                put(canvas, pill(text, tone, 60), x, y, sc * s, al)
        if won:
            p = t - WIN_AT
            sc = 0.55 + 0.6 * ease(p / 0.16) - 0.15 * ease((p - 0.16) / 0.14) if p < 0.3 else 1.0
            x, y = pin(*POT_PIN)
            put(canvas, pill("+$9,300", "win", 96), x, y, sc * s)
    if freeze:
        p = t - FREEZE[0]
        f1, f2 = font(MONO, 34), font(BOLD, 92)
        put(canvas, pill("3s FULL OF JACKS", "win", 84), (SAFE_L + SAFE_R) / 2, 1130, 0.6 + 0.4 * ease(p / 0.2), min(1, p / 0.12))
        d = ImageDraw.Draw(canvas)
        if p > 0.35:
            d.text(((SAFE_L + SAFE_R) / 2, 1238), "beats 3s full of 5s", font=font(SEMI, 46), fill=TEXT + (int(255 * min(1, (p - 0.35) / 0.2)),), anchor="mm")
    if seg == "intro":
        hook(canvas, "Full house vs full house", t - kept["intro"][0])
    plates(canvas, t, showdown, won)
    ov = np.asarray(canvas).astype(np.float32) / 255.0
    base = base * (1 - ov[..., 3:4]) + ov[..., :3] * ov[..., 3:4]
    ff.stdin.write((np.clip(base, 0, 1) * 255).astype(np.uint8).tobytes())
    # SFX
    def fire(key, t0, sfx, vol):
        if key not in fired and t >= t0 and (t - t0) < 0.5:
            fired.add(key); events_out.append((tout, sfx, vol))
    fire("hero", HERO_SEEN, "card-peel", 0.7)
    for i, b in enumerate(BOARD_AT): fire(f"b{i}", b, "card-flip", 0.75)
    for ct, who, text, tone, dur in CALLOUTS:
        fire(f"c{ct}", ct, "pop", 0.55)
        if tone == "accent": fire(f"k{ct}", ct + 0.05, "chips", 0.45)
    fire("vs", VILLAIN_SHOWN, "card-flip-2", 0.75)
    fire("sd", FREEZE[0], "dramatic-sting", 0.6)
    fire("win", WIN_AT, "cha-ching", 0.6)
    fire("cheer", WIN_AT + 0.1, "crowd-cheer", 0.35)
ff.stdin.close(); ff.wait()

# ── Audio: source audio of the frames used (held frame is silent), plus SFX ──
runs, prev = [], None
for n, (seg, idx, t) in enumerate(plan):
    hold = FREEZE[0] <= t < FREEZE[0] + FREEZE[1]
    st = None if hold else t
    if prev is not None and st is not None and runs and runs[-1][0] == "src" and abs(st - prev - 1 / FPS) < 0.5 / FPS:
        runs[-1][2] = st + 1 / FPS
    elif st is None and runs and runs[-1][0] == "sil":
        runs[-1][2] += 1 / FPS
    else:
        runs.append(["src", st, st + 1 / FPS] if st is not None else ["sil", 0, 1 / FPS])
    prev = st
parts, labels = [], []
for i, (kind, a, b) in enumerate(runs):
    if kind == "src":
        parts.append(f"[0:a]atrim={a:.4f}:{b:.4f},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, b - a - 0.02):.4f}:d=0.02[r{i}]")
    else:
        parts.append(f"anullsrc=r=44100:cl=stereo,atrim=0:{b:.4f}[r{i}]")
    labels.append(f"[r{i}]")
parts.append("".join(labels) + f"concat=n={len(runs)}:v=0:a=1,aformat=sample_rates=44100:channel_layouts=stereo,volume=0.45[bed]")
inputs = ["-i", src]
mix = ["[bed]"]
for k, (tout, sfx, vol) in enumerate(events_out):
    inputs += ["-i", f"{APP}/assets/sfx/{sfx}.m4a"]
    ms = int(tout * 1000)
    parts.append(f"[{k + 1}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={vol},adelay={ms}|{ms}[s{k}]")
    mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,alimiter=limit=0.95[aout]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(parts), "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", f"{work}/overlay_audio.m4a"], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{work}/overlay_video.mp4", "-i", f"{work}/overlay_audio.m4a", "-map", "0:v", "-map", "1:a",
                "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out], check=True)
print(f"{len(plan)} frames ({len(plan) / FPS:.1f}s), {len(events_out)} sfx ->", out)
