"""Continuous render: the cleaned original timeline (clean_continuous.mp4 + frames_meta.json)
with the runout drawn on top, every beat at the moment the original showed it."""
import sys, os, json, math, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
import draw as D
from timeline import CARDS_OVER_CUTIN
from draw import font, card, flip, pill, put, ease, money, at, BOLD, SEMI, MONO, ACCENT, WIN, TEXT, MUTED, INK, SAFE_L, SAFE_R, SAFE_T

work, src, out = sys.argv[1], sys.argv[2], sys.argv[3]
FPS, W, H = 30, 1080, 1920
meta = json.load(open(f"{work}/frames_meta.json"))

BOARD = ["3c", "3s", "2h", "Js", "3h"]
BOARD_AT = [6.9, 7.05, 7.2, 19.25, 29.8]
HERO, VILLAIN = ["Kc", "Jh"], ["5h", "5d"]
VILLAIN_SHOWN, SHOWDOWN, HELD, WIN_AT = 47.0, 48.9, (55.9, 62.0), 62.8
PINS = {"seatA": (120, 900), "seatB": (300, 690), "v": (600, 680), "h": (560, 1150)}
CALLOUTS = [  # (t, seat, text, tone, seconds) — the original's own beats
    (5.25, "seatA", "CALL $200", "accent", 1.1), (5.4, "seatB", "CALL $200", "accent", 1.0),
    (5.55, "v", "CALL $200", "accent", 1.0), (5.7, "h", "CALL $200", "accent", 1.0),
    (9.4, "seatA", "CHECK", "neutral", 2.4), (9.8, "seatB", "CHECK", "neutral", 2.0), (10.2, "v", "CHECK", "neutral", 1.6),
    (12.0, "h", "BET $500", "accent", 2.9),
    (14.2, "seatB", "FOLD", "neutral", 1.4), (14.6, "seatA", "FOLD", "neutral", 1.3),
    (16.1, "v", "CALL $500", "accent", 1.6),
    (19.6, "v", "CHECK", "neutral", 1.4), (21.0, "h", "BET $1,600", "accent", 3.2),
    (25.0, "v", "CALL $1,600", "accent", 1.4),
    (33.0, "v", "CHECK", "neutral", 3.2),
    (36.3, "h", "ALL IN $6,400", "accent", 3.6),
    (48.0, "v", "CALL $6,400", "accent", 1.5),
]
POT = [(0, 200), (5.25, 400), (5.4, 600), (5.55, 800), (5.7, 1000), (16.1, 2000), (25.0, 5200), (48.0, 18000)]
HERO_HAND = [(0, "King high"), (6.9, "Pair of 3s"), (19.25, "Two pair, Js & 3s"), (29.8, "Boat, 3s full of Js")]
BOARD_QUAD = np.float32([[235, 786], [885, 786], [957, 1016], [163, 1016]])
HERO_CARDS_PIN, VILLAIN_CARDS_PIN, POT_PIN = (670, 1404), (542, 600), (560, 1120)
STREET_STARTS = [BOARD_AT[0], BOARD_AT[3], BOARD_AT[4]]

def street_at(t):
    if t >= SHOWDOWN: return "SHOWDOWN"
    return "RIVER" if t >= BOARD_AT[4] else "TURN" if t >= BOARD_AT[3] else "FLOP" if t >= BOARD_AT[0] else "PREFLOP"

def chip_text(t, who):
    start = max([0] + [b for b in STREET_STARTS if b <= t]); last = None
    for ct, w, text, tone, dur in CALLOUTS:
        if w == who and start <= ct <= t: last = (text, tone)
    return last

def board_flat(t, street, pot):
    W2, H2 = 1200, 470
    im = Image.new("RGBA", (W2, H2), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, W2 - 1, H2 - 1), 58, fill=(10, 10, 10, 214), outline=(255, 255, 255, 36), width=4)
    d.text((70, 62), street, font=font(MONO, 44), fill=ACCENT, anchor="lm")
    d.text((W2 - 70, 62), money(pot), font=font(MONO, 56), fill=TEXT, anchor="rm")
    d.text((W2 - 70 - font(MONO, 56).getlength(money(pot)) - 22, 64), "POT", font=font(MONO, 34), fill=MUTED, anchor="rm")
    cw, ch, gap = 196, 272, 22; x0 = (W2 - (5 * cw + 4 * gap)) // 2
    for i, code in enumerate(BOARD):
        p = (t - BOARD_AT[i]) / 0.32
        tile = D.slot(cw, ch) if p < 0 else flip(code, cw, ch, p)
        lift = int(18 * math.sin(min(max(p, 0), 1) * math.pi))
        im.alpha_composite(tile, (x0 + i * (cw + gap) - 8, 116 - 8 - lift))
    return im

def plates(canvas, t, held_p):
    d = ImageDraw.Draw(canvas)
    x0, x1, y = SAFE_L + 6, SAFE_R - 6, SAFE_T; rh, pad, gap = 128, 16, 12
    d.rounded_rectangle((x0, y, x1, y + 2 * pad + 2 * rh + gap), 56, fill=(10, 10, 10, 220), outline=(255, 255, 255, 30), width=3)
    won = t >= HELD[0] + 0.4
    rows = [("Villain", VILLAIN, VILLAIN_SHOWN, "v", "Boat, 3s full of 5s" if t >= VILLAIN_SHOWN else "Cards hidden"),
            ("Hero", HERO, 2.4, "h", at(HERO_HAND, t))]
    for k, (name, cards, seen, who, line) in enumerate(rows):
        ry = y + pad + k * (rh + gap); me = who == "h"; lose = won and not me
        d.rounded_rectangle((x0 + pad, ry, x1 - pad, ry + rh), 40, fill=(255, 255, 255, 16),
                            outline=ACCENT + (255,) if me else (255, 255, 255, 22), width=4 if me else 2)
        for i, c in enumerate(cards):
            p = (t - seen - i * 0.08) / 0.3
            im = card(c, 64, 88, face=False) if p < 0 else flip(c, 64, 88, p)
            if lose: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.45)))
            canvas.alpha_composite(im, (x0 + pad + 18 + i * 72 - 8, ry + 20 - 8))
        tx = x0 + pad + 18 + 2 * 72 + 22
        d.text((tx, ry + 44), name, font=font(SEMI, 40), fill=MUTED if lose else TEXT, anchor="lm")
        d.text((tx, ry + 92), line, font=font(MONO, 28), fill=(178, 181, 200), anchor="lm")
        if me and t >= WIN_AT: chip = ("WON +$9,300", "win")
        elif me and won: chip = ("WINS", "win")
        elif me and SHOWDOWN <= t < HELD[0]: chip = ("SLOW ROLL…", "neutral")
        else: chip = chip_text(t, who)
        if chip:
            text, tone = chip; f = font(MONO, 26); tw = f.getlength(text)
            bx1 = x1 - pad - 20; bx0 = bx1 - tw - 30
            bg = {"accent": ACCENT + (255,), "neutral": (0, 0, 0, 0), "win": WIN + (60,)}[tone]
            fg = {"accent": (255, 255, 255), "neutral": TEXT, "win": WIN}[tone]
            d.rounded_rectangle((bx0, ry + 44, bx1, ry + 86), 14, fill=bg, outline=(255, 255, 255, 70) if tone == "neutral" else None, width=2)
            d.text(((bx0 + bx1) / 2, ry + 66), text, font=f, fill=fg, anchor="mm")

cap = cv2.VideoCapture(f"{work}/clean_continuous.mp4")
cin_rgb, cin_a = cv2.VideoCapture(f"{work}/cutin_rgb.mp4"), cv2.VideoCapture(f"{work}/cutin_alpha.mp4")
plain = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", f"{work}/plain2_video.mp4"], stdin=subprocess.PIPE)
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", f"{work}/overlay2_video.mp4"], stdin=subprocess.PIPE)
flat_cache, sfx, fired = {}, [], set()
Hq = cv2.getPerspectiveTransform(np.float32([[0, 0], [1200, 0], [1200, 470], [0, 470]]), BOARD_QUAD)
for n, m in enumerate(meta):
    ok, fr = cap.read()
    t, kind = m["t"], m["kind"]; tout = n / FPS
    ci = cv2.cvtColor(cin_rgb.read()[1], cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    ca = cin_a.read()[1][..., :1].astype(np.float32) / 255.0
    base = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    plain_fr = base * (1 - ca) + ci * ca
    plain.stdin.write((np.clip(plain_fr, 0, 1) * 255).astype(np.uint8).tobytes())
    if kind == "held":   # the original's full-screen cutaway, untouched
        ff.stdin.write((np.clip(ci, 0, 1) * 255).astype(np.uint8).tobytes()); continue
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))     # above the cut-ins: pills, plates, hook
    low = Image.new("RGBA", (W, H), (0, 0, 0, 0))        # below them: cards standing on the table
    held_p = None
    if kind in ("table", "held"):
        C = np.array(m["C"]); s = math.hypot(C[0, 0], C[1, 0])
        pin = lambda x, y: tuple((C @ np.array([x, y, 1.0]))[:2])
        street, pot = street_at(t), at(POT, t)
        flips = tuple(min(max(int((t - b) / 0.32 * 10), -1), 10) for b in BOARD_AT)
        key = (street, pot, flips)
        if key not in flat_cache: flat_cache.clear(); flat_cache[key] = board_flat(t, street, pot)
        layer = D.warp_rgba(flat_cache[key], C @ Hq)
        sh = cv2.GaussianBlur(layer[..., 3], (0, 0), 16)
        sh = np.roll(np.roll(sh, int(26 * s), 0), -int(8 * s), 1)[..., None] * 0.55
        base = D.comp_premul(base * (1 - sh), layer)
        won = t >= HELD[0] + 0.4
        # hero's cards standing on his real ones; villain's once shown, in front of him
        for cards, (px, py), cwg, chg, ring, show in [(HERO, HERO_CARDS_PIN, 118, 162, WIN + (230,) if won else None, True),
                                                      (VILLAIN, VILLAIN_CARDS_PIN, 74, 102, None, VILLAIN_SHOWN <= t < 62.0)]:
            if not show: continue
            hx, hy = pin(px, py); cw, ch = int(cwg * s), int(chg * s)
            for i, c in enumerate(cards):
                p = (t - VILLAIN_SHOWN - i * 0.1) / 0.3 if cards is VILLAIN else 1
                im = flip(c, cw, ch, p, ring) if cards is VILLAIN else card(c, cw, ch, ring=ring)
                if cards is VILLAIN and won: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.5)))
                im = im.rotate((-5, 5)[i], resample=Image.BICUBIC, expand=True)
                shd = Image.new("RGBA", im.size, (0, 0, 0, 0)); shd.putalpha(im.getchannel("A").point(lambda v: int(v * 0.45)))
                ox = int(hx + (i - 0.5) * (cw + 12 * s) - im.width / 2); oy = int(hy - ch / 2 - im.height / 2)
                layer_for = canvas if (cards is HERO and CARDS_OVER_CUTIN[0] <= t < CARDS_OVER_CUTIN[1]) else low
                layer_for.alpha_composite(shd.filter(ImageFilter.GaussianBlur(10)), (ox + 6, oy + 12))
                layer_for.alpha_composite(im, (ox, oy))
        for ct, who, text, tone, dur in CALLOUTS:
            if ct <= t < ct + dur:
                p = t - ct
                sc = (0.55 + 0.55 * ease(p / 0.14) - 0.1 * ease((p - 0.14) / 0.12)) if p < 0.26 else 1.0
                al = 1.0 if p < dur - 0.2 else max(0, (ct + dur - t) / 0.2)
                x, y = pin(*PINS[who])
                put(canvas, pill(text, tone, 60 if who in ("v", "h") else 48), x, y, sc * s, al)
        if t >= WIN_AT:
            p = t - WIN_AT
            sc = (0.55 + 0.6 * ease(p / 0.16) - 0.15 * ease((p - 0.16) / 0.14)) if p < 0.3 else 1.0
            x, y = pin(*POT_PIN); put(canvas, pill("+$9,300", "win", 96), x, y, sc * s)
    if held_p is not None and held_p > 0.4:
        p = held_p - 0.4
        put(canvas, pill("3s FULL OF JACKS", "win", 84), (SAFE_L + SAFE_R) / 2, 1130, 0.6 + 0.4 * ease(p / 0.2), min(1, p / 0.12))
        if p > 0.5:
            ImageDraw.Draw(canvas).text(((SAFE_L + SAFE_R) / 2, 1238), "beats 3s full of 5s", font=font(SEMI, 46),
                                        fill=TEXT + (int(255 * min(1, (p - 0.5) / 0.2)),), anchor="mm")
    if kind == "intro":
        D.hook(canvas, "Full house vs full house", t)
    plates(canvas, t, held_p)
    lo = np.asarray(low).astype(np.float32) / 255.0
    base = base * (1 - lo[..., 3:4]) + lo[..., :3] * lo[..., 3:4]
    base = base * (1 - ca) + ci * ca                      # the original's cartoon cut-ins
    ov = np.asarray(canvas).astype(np.float32) / 255.0
    base = base * (1 - ov[..., 3:4]) + ov[..., :3] * ov[..., 3:4]
    ff.stdin.write((np.clip(base, 0, 1) * 255).astype(np.uint8).tobytes())
    def fire(key, t0, name, vol):
        if key not in fired and t >= t0 and t - t0 < 0.5: fired.add(key); sfx.append((tout, name, vol))
    fire("hero", 2.4, "card-peel", 0.6)
    for i, b in enumerate(BOARD_AT): fire(f"b{i}", b, "card-flip", 0.75)
    for ct, who, text, tone, dur in CALLOUTS:
        if text == "CHECK": fire(f"c{ct}", ct, "table-knock", 0.6)
        elif text != "FOLD": fire(f"c{ct}", ct, "pop", 0.5); fire(f"k{ct}", ct + 0.05, "chips", 0.4)
    fire("vs", VILLAIN_SHOWN, "card-flip-2", 0.75)
    fire("roll", SHOWDOWN + 0.6, "drum-roll", 0.45)
    fire("win", WIN_AT, "cha-ching", 0.6); fire("cheer", WIN_AT + 0.1, "crowd-cheer", 0.35)
ff.stdin.close(); ff.wait(); plain.stdin.close(); plain.wait()

# Audio: the original track, continuous, muted over the full-screen cutaway (its sound
# belongs to the cartoon), plus the app's SFX.
a0, a1 = HELD
parts = ["[0:a]aformat=sample_rates=44100:channel_layouts=stereo[bed]"]; ins = ["-i", src]; mix = ["[bed]"]
for k, (tout, name, v) in enumerate(sfx):
    ins += ["-i", f"{D.APP}/assets/sfx/{name}.m4a"]; ms = int(tout * 1000)
    parts.append(f"[{k + 1}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,alimiter=limit=0.95[aout]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", f"{work}/overlay2_audio.m4a"], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{work}/overlay2_video.mp4", "-i", f"{work}/overlay2_audio.m4a", "-map", "0:v", "-map", "1:a",
                "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{work}/plain2_video.mp4", "-i", src, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out.replace("recreated-reel-continuous", "clean-no-overlay-continuous")], check=True)
print(f"{len(meta)} frames ({len(meta) / FPS:.1f}s), {len(sfx)} sfx ->", out)
