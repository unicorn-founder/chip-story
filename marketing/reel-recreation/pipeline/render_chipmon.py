"""Chipmon version: the same continuous, stabilized, cleaned footage, drawn in the app's
Chipmon kit (assets/kits/chipmon) with original creature cut-ins on the original's beats.

Layers, bottom first: footage → kit board pinned on the felt (+ pot tab) → hero's / villain's
standing cards → creature cut-ins → kit bubbles at each seat, nameplates with HP bars, hook.
The full-screen beat (55.9–62.0) is a finishing-move sequence built from kit art."""
import sys, os, json, math, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFilter
import draw as D
from draw import font, card, flip, ease, at, BOLD, SEMI, MONO, SAFE_L, SAFE_R, SAFE_T

work, out = sys.argv[1], sys.argv[2]
src = sys.argv[3]
FPS, W, H = 30, 1080, 1920
KIT = f"{D.APP}/assets/kits/chipmon"
ART = f"{work}/chip"
kit = json.load(open(f"{KIT}/kit.json"))["pieces"]
INK, TEAL, GOLD, PURPLE, LIME = (27, 31, 75), (61, 224, 200), (255, 216, 74), (139, 92, 246), (163, 230, 53)
BAR = {"lead": (63, 207, 90), "mid": (242, 194, 48), "low": (232, 72, 59)}
meta = json.load(open(f"{work}/frames_meta.json"))

def load(path): return Image.open(path).convert("RGBA")
PIECE = {k: load(f"{KIT}/{k}.png") for k in ["board", "nameplate", "check", "bet", "allin", "cardBack", "cutaway", "endcard", "mascot"]}
STICK = {k: load(f"{KIT}/sticker-{k}.png") for k in ["joy", "heartbreak", "orb", "sparkle"]}
CREAT = {k: load(f"{ART}/{k}.png") for k in ["shocked", "powerup", "smug", "rival"]}
CREAT["mascot"] = PIECE["mascot"]

# ── the hand (the original's beats) ──────────────────────────────────
BOARD = ["3c", "3s", "2h", "Js", "3h"]
BOARD_AT = [6.9, 7.05, 7.2, 19.25, 29.8]
HERO, VILLAIN = ["Kc", "Jh"], ["5h", "5d"]
VILLAIN_SHOWN, FULL, WIN_AT, KO = 47.0, (55.9, 62.0), 62.8, 59.4
PINS = {"seatA": (130, 960), "seatB": (330, 735), "v": (760, 700), "h": (560, 1570)}
CALLOUTS = [
    (5.25, "seatA", "CALL $200", "bet", 1.1), (5.4, "seatB", "CALL $200", "bet", 1.0),
    (5.55, "v", "CALL $200", "bet", 1.0), (5.7, "h", "CALL $200", "bet", 1.0),
    (9.4, "seatA", "CHECK", "check", 2.4), (9.8, "seatB", "CHECK", "check", 2.0), (10.2, "v", "CHECK", "check", 1.6),
    (12.0, "h", "BET $500", "bet", 2.9), (14.2, "seatB", "FOLD", "check", 1.4), (14.6, "seatA", "FOLD", "check", 1.3),
    (16.1, "v", "CALL $500", "bet", 1.6), (19.6, "v", "CHECK", "check", 1.4), (21.0, "h", "BET $1,600", "bet", 3.2),
    (25.0, "v", "CALL $1,600", "bet", 1.4), (33.0, "v", "CHECK", "check", 3.2), (36.3, "h", "ALL IN $6,400", "allin", 3.6),
    (48.0, "v", "CALL $6,400", "bet", 1.5),
]
POT = [(0, 200), (5.25, 400), (5.4, 600), (5.55, 800), (5.7, 1000), (16.1, 2000), (25.0, 5200), (48.0, 18000)]
BOARD_QUAD = np.float32([[235, 786], [885, 786], [957, 1016], [163, 1016]])
HERO_CARDS_PIN, VILLAIN_CARDS_PIN = (670, 1404), (542, 600)

# ── kit drawing ──────────────────────────────────────────────────────
def boxpx(b, w, h): return int(b["x"] * w), int(b["y"] * h), int(b["w"] * w), int(b["h"] * h)

def face(code, w, h):
    """The kit's card face: white, rank over suit (kit-overlay.tsx Face)."""
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), int(min(w, h) * 0.12), fill=(255, 255, 255, 255), outline=(10, 10, 10, 64), width=2)
    fg = D.RED if code[1] in "hd" else D.INK
    size = int(min(h * 0.36, w * 0.55))
    d.text((w / 2, h * 0.34), "10" if code[0] == "T" else code[0], font=font(SEMI, size), fill=fg, anchor="mm")
    d.text((w / 2, h * 0.70), D.SUITS[code[1]], font=font(D.SUIT, size), fill=fg, anchor="mm")
    return im

def slot_card(code, sw, sh, p=1.0):
    """A card in a slot: the kit's card back until it's out, then it turns over."""
    ch = int(min(sh * 1.02, sw * 0.98 / (5 / 7))); cw = int(ch * 5 / 7)
    back = PIECE["cardBack"].resize((int(cw * 0.92), int(ch * 0.94)), Image.LANCZOS)
    if code is None or p <= 0: return back
    p = min(p, 1); sx = abs(math.cos(p * math.pi))
    im = back if p < 0.5 else face(code, int(cw * 0.92), int(ch * 0.94))
    nw = max(1, int(im.width * sx)); o = Image.new("RGBA", im.size, (0, 0, 0, 0))
    o.paste(im.resize((nw, im.height)), ((im.width - nw) // 2, 0)); return o

def board_flat(t, pot):
    b = PIECE["board"]; bw, bh = b.size; tab = 92
    im = Image.new("RGBA", (bw, bh + tab), (0, 0, 0, 0))
    # pot tab, in the kit's colours, sitting on the frame
    d = ImageDraw.Draw(im); tw = 360
    d.rounded_rectangle(((bw - tw) // 2, 6, (bw + tw) // 2, tab + 30), 34, fill=INK + (255,), outline=TEAL + (255,), width=6)
    d.text((bw / 2, tab / 2 + 8), f"POT {D.money(pot)}", font=font(BOLD, 50), fill=GOLD, anchor="mm")
    im.alpha_composite(b, (0, tab))
    for i, s in enumerate(kit["board"]["slots"][:5]):
        x, y, w, h = boxpx(s, bw, bh)
        c = slot_card(BOARD[i], w, h, (t - BOARD_AT[i]) / 0.32)
        lift = int(14 * math.sin(min(max((t - BOARD_AT[i]) / 0.32, 0), 1) * math.pi))
        im.alpha_composite(c, (x + (w - c.width) // 2, tab + y + (h - c.height) // 2 - lift))
    return im

def bubble(kind, text, width):
    p = PIECE[kind]; s = width / p.width; w, h = int(p.width * s), int(p.height * s)
    im = p.resize((w, h), Image.LANCZOS); d = ImageDraw.Draw(im)
    x, y, bw, bh = boxpx(kit[kind]["text"], w, h)
    words = text   # callers pass the case they want ("3s" stays lower)
    if len(words) <= 9 or " " not in words: lines = [words]
    elif "$" in words: lines = list(words.rsplit(" ", 1))      # "ALL IN" / "$6,400"
    else:
        cut = min((abs(i - len(words) / 2), i) for i, ch in enumerate(words) if ch == " ")[1]
        lines = [words[:cut], words[cut + 1:]]
    size = int(min(bh / (len(lines) * 1.1), bw / (max(len(l) for l in lines) * 0.6)))
    f = font(BOLD, size); light = kind == "check"
    fill = INK if light else (GOLD if kind == "allin" else (255, 255, 255))
    for k, line in enumerate(lines):
        cy = y + bh / 2 + (k - (len(lines) - 1) / 2) * size * 1.05
        if not light:
            for dx, dy in [(-3, 0), (3, 0), (0, -3), (0, 3), (-2, -2), (2, 2), (-2, 2), (2, -2)]:
                d.text((x + bw / 2 + dx, cy + dy), line, font=f, fill=(10, 12, 40), anchor="mm")
        d.text((x + bw / 2, cy), line, font=f, fill=fill, anchor="mm")
    return im

def plates(canvas, t):
    p = PIECE["nameplate"]; pw = 440; s = pw / p.width; ph = int(p.height * s)
    plate = p.resize((pw, ph), Image.LANCZOS)
    x0 = SAFE_L + 6; y0 = SAFE_T   # stacked at the top, left, so villain's bubbles have room beside them
    for k, (name, cards, seen, who) in enumerate([("Villain", VILLAIN, VILLAIN_SHOWN, "v"), ("Hero", HERO, 2.4, "h")]):
        y = y0 + k * (ph + 10); im = plate.copy(); d = ImageDraw.Draw(im)
        for i, sl in enumerate(kit["nameplate"]["slots"][:2]):
            x, yy, w, h = boxpx(sl, pw, ph)
            c = slot_card(cards[i], w, h, (t - seen - i * 0.08) / 0.3)
            im.alpha_composite(c, (x + (w - c.width) // 2, yy + (h - c.height) // 2))
        nx, ny, nw, nh = boxpx(kit["nameplate"]["name"], pw, ph)
        d.text((nx + 8, ny + nh / 2), name, font=font(BOLD, int(nh * 0.8)), fill=INK, anchor="lm")
        bx, by, bw, bh = boxpx(kit["nameplate"]["bar"], pw, ph)
        # HP: both full until the finishing move knocks villain out
        if who == "v": hp = 1.0 if t < KO else max(0.0, 1 - (t - KO) / 0.8)
        else: hp = 1.0
        tone = BAR["lead"] if hp > 0.5 else BAR["mid"] if hp > 0.22 else BAR["low"]
        fw = int(bw * 0.96 * hp)
        if fw > 2: d.rounded_rectangle((bx + int(bw * 0.02), by + int(bh * 0.14), bx + int(bw * 0.02) + fw, by + int(bh * 0.86)), bh, fill=tone)
        label = f"{round(hp * 100)}%" if t >= VILLAIN_SHOWN else "HP"
        f = font(BOLD, int(bh * 0.95))
        for dx, dy in [(-2, 0), (2, 0), (0, -2), (0, 2)]: d.text((bx + bw - 10 + dx, by + bh / 2 + dy), label, font=f, fill=(10, 12, 40), anchor="rm")
        d.text((bx + bw - 10, by + bh / 2), label, font=f, fill=(255, 255, 255), anchor="rm")
        if who == "v" and t >= KO + 0.8: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.55)))
        canvas.alpha_composite(im, (x0, y))

# ── sprites ──────────────────────────────────────────────────────────
_cache = {}
def sprite(name, height, src=None):
    key = (name, int(height))
    if key not in _cache:
        im = (src or CREAT.get(name) or STICK.get(name) or PIECE[name])
        s = height / im.height; im = im.resize((max(1, int(im.width * s)), int(height)), Image.LANCZOS)
        # white rim + soft shadow, so it pops off the footage like a sticker
        a = im.getchannel("A"); pad = 24
        base = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
        sh = Image.new("RGBA", base.size, (0, 0, 0, 0)); sh.putalpha(Image.new("L", base.size, 0))
        shadow = Image.new("L", base.size, 0); shadow.paste(a, (pad + 8, pad + 14)); shadow = shadow.filter(ImageFilter.GaussianBlur(12)).point(lambda v: int(v * 0.5))
        base.paste((0, 0, 0, 255), (0, 0), shadow)
        base.alpha_composite(im, (pad, pad))
        if len(_cache) > 80: _cache.clear()
        _cache[key] = base
    return _cache[key]

def place(canvas, im, cx, cy, scale=1.0, rot=0.0, alpha=1.0):
    if scale != 1.0: im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.BILINEAR)
    if rot: im = im.rotate(rot, resample=Image.BICUBIC, expand=True)
    if alpha < 1: im = im.copy(); im.putalpha(im.getchannel("A").point(lambda v: int(v * alpha)))
    canvas.alpha_composite(im, (int(cx - im.width / 2), int(cy - im.height / 2)))

def back_ease(p):  # overshoot
    p = min(max(p, 0), 1); c1 = 1.70158; c3 = c1 + 1
    return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2

def panel(canvas, cy, height, side, p_in, p_out):
    """A slanted holo band with speed lines behind a cut-in creature."""
    band = Image.new("RGBA", (W + 400, int(height)), (0, 0, 0, 0)); d = ImageDraw.Draw(band)
    for x in range(band.width):
        u = x / band.width
        col = tuple(int(TEAL[i] * (1 - u) + PURPLE[i] * u) for i in range(3))
        d.line([(x, 0), (x, band.height)], fill=col + (175,))
    rng = np.random.default_rng(int(cy))
    for _ in range(26):
        y = int(rng.uniform(0, band.height)); x = int(rng.uniform(0, band.width)); L = int(rng.uniform(120, 420))
        d.line([(x, y), (x + L, y)], fill=(255, 255, 255, int(rng.uniform(80, 200))), width=int(rng.uniform(2, 6)))
    d.rectangle((0, 0, band.width, 6), fill=(255, 255, 255, 230)); d.rectangle((0, band.height - 6, band.width, band.height), fill=(255, 255, 255, 230))
    band = band.rotate(-8 if side == "right" else 8, resample=Image.BICUBIC, expand=True)
    off = (1 - ease(p_in / 0.18)) + ease(p_out / 0.18)
    dx = off * (W + 600) * (1 if side == "right" else -1)
    place(canvas, band, W / 2 + dx, cy)

# Creature cut-ins on the original's slots: (t0, t1, creature, side, x, y, height, extra)
CUTINS = [
    (5.00, 6.50, "mascot", "right", 790, 1360, 640, None),
    (9.15, 11.90, "rival", "right", 790, 1400, 680, None),
    (16.65, 19.15, "smug", "right", 760, 1440, 720, None),
    (22.75, 24.35, "rival", "left", 300, 1230, 560, "nervous"),
    (33.55, 36.70, "powerup", "bottom", 540, 1460, 860, "sparkles"),
    (54.00, 55.90, "rival", "left", 300, 1160, 600, "heartbreak"),
]
SLOWROLL = (48.85, 54.05)

def cutins(canvas, t):
    for t0, t1, name, side, x, y, hgt, extra in CUTINS:
        if not (t0 <= t < t1): continue
        p_in, p_out = t - t0, max(0, t - (t1 - 0.22))
        k_in = back_ease(p_in / 0.3); k_out = ease(p_out / 0.22)
        bob = math.sin((t - t0) * 6) * 10
        if side == "bottom":
            px, py = x, y + (1 - k_in) * 1100 + k_out * 1100
        else:
            sgn = 1 if side == "right" else -1
            px, py = x + sgn * ((1 - k_in) * 900 + k_out * 900), y
        panel(canvas, py, hgt * 0.62, "right" if side != "left" else "left", p_in, p_out)
        rot = 0
        if extra == "nervous" or extra == "heartbreak": px += math.sin((t - t0) * 40) * 7; rot = math.sin((t - t0) * 9) * 3
        place(canvas, sprite(name, hgt), px, py + bob, rot=rot)
        if extra == "sparkles":
            for k in range(5):
                a = (t - t0) * 2.2 + k * 2 * math.pi / 5
                place(canvas, sprite("sparkle", 150), px + math.cos(a) * hgt * 0.55, py + math.sin(a) * hgt * 0.4 + bob, alpha=0.9)
        if extra == "heartbreak" and t - t0 > 0.5:
            q = t - t0 - 0.5
            place(canvas, sprite("heartbreak", 300), px + 200, py - 330 - 30 * ease(q / 0.3), scale=0.5 + 0.5 * back_ease(q / 0.3))
    a, b = SLOWROLL
    if a <= t < b:
        # a giant holo card rises, shimmers, and turns over to show the hand
        p_in, p_out = t - a, max(0, t - (b - 0.25))
        cy = 1450 + (1 - back_ease(p_in / 0.45)) * 1200 + ease(p_out / 0.25) * 1300
        hgt = 940; flip_p = (t - (a + 2.2)) / 0.5
        if flip_p < 0.5:
            im = sprite("cardBack", hgt)
        else:
            if "slowroll_face" not in _cache:
                c = PIECE["cutaway"].copy(); cw, chh = c.size; d = ImageDraw.Draw(c)
                x, y, w, h = boxpx(kit["cutaway"]["title"], cw, chh)
                d.text((x + w / 2, y + h / 2), "FULL HOUSE", font=font(BOLD, int(h * 0.85)), fill=INK, anchor="mm")
                x, y, w, h = boxpx(kit["cutaway"]["art"], cw, chh)
                art = CREAT["powerup"].copy(); art.thumbnail((w, h), Image.LANCZOS)
                bg = Image.new("RGBA", (w, h), (0, 0, 0, 0)); ImageDraw.Draw(bg).rectangle((0, 0, w, h), fill=(255, 240, 200, 255))
                bg.alpha_composite(art, ((w - art.width) // 2, (h - art.height) // 2)); c.alpha_composite(bg, (x, y))
                x, y, w, h = boxpx(kit["cutaway"]["body"], cw, chh)
                for k, line in enumerate(["K♣ J♥", "3s full of Jacks"]):
                    d.text((x + w / 2, y + h * (0.32 + 0.38 * k)), line, font=font(D.SUIT if k == 0 else BOLD, int(h * 0.26)), fill=INK, anchor="mm")
                _cache["slowroll_face"] = c
            im = sprite("slowroll", hgt, _cache["slowroll_face"])
        sx = abs(math.cos(min(max(flip_p, 0), 1) * math.pi)) if 0 <= flip_p <= 1 else 1.0
        sway = math.sin((t - a) * 2.5) * 3
        im2 = im.resize((max(1, int(im.width * sx)), im.height)) if sx < 1 else im
        place(canvas, im2, 540, cy, rot=sway)
        if flip_p >= 0.5:
            for k in range(6):
                ang = (t - a) * 1.6 + k * math.pi / 3
                place(canvas, sprite("sparkle", 120), 540 + math.cos(ang) * 470, cy + math.sin(ang) * 520, alpha=0.85)

def finisher(t):
    """55.9–62.0: the finishing move, all kit art over a holo burst."""
    q = t - FULL[0]
    burst = PIECE["endcard"]; s = max(W / burst.width, H / burst.height) * 1.25
    bg = burst.resize((int(burst.width * s), int(burst.height * s)), Image.LANCZOS)
    cv = Image.new("RGBA", (W, H), (20, 18, 60, 255))
    zoom = 1 + 0.06 * q
    bg2 = bg.resize((int(bg.width * zoom), int(bg.height * zoom)), Image.BILINEAR)
    cv.alpha_composite(bg2, (int(W / 2 - bg2.width * 0.42), int(H / 2 - bg2.height * 0.42)))
    # rotating rays
    rays = Image.new("RGBA", (W * 2, W * 2), (0, 0, 0, 0)); d = ImageDraw.Draw(rays); c = W
    for k in range(18):
        a0 = k * 20 + q * 25; a1 = a0 + 9
        d.pieslice((0, 0, 2 * c, 2 * c), a0, a1, fill=(255, 255, 255, 38))
    place(cv, rays, W / 2, 980)
    if q < 4.3:
        k = back_ease((q - 0.3) / 0.6) if q > 0.3 else 0
        pulse = 1 + 0.03 * math.sin(q * 9)
        if k > 0: place(cv, sprite("powerup", 1000), W / 2, 1060, scale=max(0.05, k * pulse))
    else:
        k = back_ease((q - 4.3) / 0.4)
        place(cv, sprite("joy", 960), W / 2, 1060 - abs(math.sin((q - 4.3) * 7)) * 40, scale=max(0.05, k))
        for j in range(8):
            ang = j * math.pi / 4 + q * 2
            place(cv, sprite("sparkle", 160), W / 2 + math.cos(ang) * 470, 1060 + math.sin(ang) * 560, alpha=0.9)
    if 2.7 <= q < 4.6:
        r = q - 2.7
        place(cv, sprite("rival", 380), 830 + math.sin(r * 40) * 8, 380, rot=math.sin(r * 8) * 6, alpha=max(0, 1 - max(0, r - 1.2) / 0.5))
        if r > 0.8: place(cv, sprite("heartbreak", 280), 830, 330, scale=0.5 + 0.5 * back_ease((r - 0.8) / 0.3), alpha=max(0, 1 - max(0, r - 1.5) / 0.4))
    if 1.1 <= q < 5.4:
        r = q - 1.1
        place(cv, bubble("allin", "3s full of Jacks", 860), W / 2, 1700, scale=0.6 + 0.4 * back_ease(r / 0.3))
    if q < 0.25: cv = Image.blend(cv, Image.new("RGBA", (W, H), (255, 255, 255, 255)), 1 - q / 0.25)
    if q > 5.55: cv = Image.blend(cv, Image.new("RGBA", (W, H), (255, 255, 255, 255)), min(1, (q - 5.55) / 0.45))
    return cv

def hook(canvas, text, t):
    f = font(BOLD, 74); tw = f.getlength(text)
    im = Image.new("RGBA", (int(tw + 140), 180), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((10, 10, tw + 130, 170), 46, fill=INK + (255,), outline=TEAL + (255,), width=8)
    d.text((70 + tw / 2, 92), text, font=f, fill=GOLD, anchor="mm")
    place(canvas, im, (SAFE_L + SAFE_R) / 2, 800, scale=0.85 + 0.15 * ease(t / 0.25), alpha=min(1, t / 0.15))

# ── render ───────────────────────────────────────────────────────────
cap = cv2.VideoCapture(f"{work}/clean_continuous.mp4")
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", f"{work}/chipmon_video.mp4"], stdin=subprocess.PIPE)
Hb = None; flat_cache = {}; sfx, fired = [], set()
for n, m in enumerate(meta):
    fr = cap.read()[1]; t, kind = m["t"], m["kind"]; tout = n / FPS
    def fire(key, t0, name, vol):
        if key not in fired and t >= t0 and t - t0 < 0.5: fired.add(key); sfx.append((tout, name, vol))
    if kind == "held":
        cv = finisher(t)   # no UI over the finishing move, like the original's full-screen beat
        ff.stdin.write(np.asarray(cv.convert("RGB")).tobytes())
        fire("fin", FULL[0], "sound-impact", 0.8); fire("fin2", FULL[0] + 1.1, "sound-pop", 0.6)
        fire("ko", KO - 0.6, "sound-impact", 0.7); fire("ko2", KO, "sound-lose", 0.6); fire("joy", FULL[0] + 4.3, "sound-win", 0.7)
        fire("out", FULL[0] + 5.55, "sound-whoosh", 0.6)
        continue
    base = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    low = Image.new("RGBA", (W, H), (0, 0, 0, 0)); mid = Image.new("RGBA", (W, H), (0, 0, 0, 0)); top = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if kind == "table":
        C = np.array(m["C"]); s = math.hypot(C[0, 0], C[1, 0])
        pin = lambda x, y: tuple((C @ np.array([x, y, 1.0]))[:2])
        pot = at(POT, t); flips = tuple(min(max(int((t - b) / 0.32 * 10), -1), 10) for b in BOARD_AT)
        key = (pot, flips)
        if key not in flat_cache: flat_cache.clear(); flat_cache[key] = board_flat(t, pot)
        flat = flat_cache[key]
        if Hb is None:
            fw, fh = flat.size
            Hb = cv2.getPerspectiveTransform(np.float32([[0, 0], [fw, 0], [fw, fh], [0, fh]]), BOARD_QUAD + np.float32([[0, -40], [0, -40], [0, 0], [0, 0]]))
        layer = D.warp_rgba(flat, C @ Hb)
        sh = cv2.GaussianBlur(layer[..., 3], (0, 0), 16)
        sh = np.roll(np.roll(sh, int(26 * s), 0), -int(8 * s), 1)[..., None] * 0.5
        base = D.comp_premul(base * (1 - sh), layer)
        for cards, (px, py), cwg, chg, show, start in [(HERO, HERO_CARDS_PIN, 118, 162, True, -1), (VILLAIN, VILLAIN_CARDS_PIN, 74, 102, VILLAIN_SHOWN <= t, VILLAIN_SHOWN)]:
            if not show: continue
            hx, hy = pin(px, py); cw, ch = int(cwg * s), int(chg * s)
            for i, c in enumerate(cards):
                im = card(c, cw, ch, ring=(GOLD + (230,)) if t >= WIN_AT else None) if start < 0 else flip(c, cw, ch, (t - start - i * 0.1) / 0.3)
                im = im.rotate((-5, 5)[i], resample=Image.BICUBIC, expand=True)
                low.alpha_composite(im, (int(hx + (i - 0.5) * (cw + 12 * s) - im.width / 2), int(hy - ch / 2 - im.height / 2)))
        for ct, who, text, kind_b, dur in CALLOUTS:
            if ct <= t < ct + dur:
                p = t - ct; sc = back_ease(p / 0.22) if p < 0.22 else 1.0
                al = 1.0 if p < dur - 0.2 else max(0, (ct + dur - t) / 0.2)
                x, y = pin(*PINS[who]); width = (380 if who in ("v", "h") else 250) * (1.25 if kind_b == "allin" else 1)
                half = width * s / 2 + 12; x = min(max(x, half), W - half)   # keep it in frame
                place(top, bubble(kind_b, text, width), x, y, max(0.05, sc) * s, alpha=al)
                fire(f"c{ct}", ct, "sound-pop", 0.55)
        for i, b in enumerate(BOARD_AT): fire(f"b{i}", b, "sound-card", 0.75)
        fire("vs", VILLAIN_SHOWN, "sound-card-2", 0.75)
        if t >= WIN_AT:
            p = t - WIN_AT; x, y = pin(520, 1585)
            place(top, bubble("allin", "+$9,300", 560), x, y, max(0.05, back_ease(p / 0.3)) * s)
            place(top, sprite("joy", 300), x + 300 * s, y - 230 * s + math.sin(p * 6) * 12, scale=max(0.05, back_ease((p - 0.2) / 0.3)))
            fire("win", WIN_AT, "sound-win", 0.7)
        cutins(mid, t)
        for t0, t1, *_ in CUTINS: fire(f"in{t0}", t0, "sound-whoosh", 0.6)
        fire("sr", SLOWROLL[0], "sound-whoosh", 0.6); fire("sr2", SLOWROLL[0] + 0.4, "sound-riser", 0.55); fire("sr3", SLOWROLL[0] + 2.45, "sound-impact", 0.6)
    if kind == "intro":
        hook(top, "Full house vs full house", t)
    fire("hero", 2.4, "sound-card", 0.6)
    plates(top, t)
    for layer_img in (low, mid, top):
        ov = np.asarray(layer_img).astype(np.float32) / 255.0
        base = base * (1 - ov[..., 3:4]) + ov[..., :3] * ov[..., 3:4]
    ff.stdin.write((np.clip(base, 0, 1) * 255).astype(np.uint8).tobytes())
ff.stdin.close(); ff.wait()

# audio: the original table sound, ducked under the creature cut-ins, silent under the finisher
duck = "+".join(f"between(t,{a},{b})" for a, b, *_ in CUTINS) + f"+between(t,{SLOWROLL[0]},{SLOWROLL[1]})"
vol = f"volume='if(between(t,{FULL[0]},{FULL[1]}),0,if({duck},0.25,1))':eval=frame"
parts = [f"[0:a]aformat=sample_rates=44100:channel_layouts=stereo,{vol}[bed]"]; ins = ["-i", src]; mix = ["[bed]"]
for k, (tout, name, v) in enumerate(sfx):
    ins += ["-i", f"{KIT}/{name}.m4a"]; ms = int(tout * 1000)
    parts.append(f"[{k + 1}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,alimiter=limit=0.95[aout]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", f"{work}/chipmon_audio.m4a"], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{work}/chipmon_video.mp4", "-i", f"{work}/chipmon_audio.m4a", "-map", "0:v", "-map", "1:a",
                "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out], check=True)
print(f"{len(meta)} frames, {len(sfx)} sfx ->", out)
