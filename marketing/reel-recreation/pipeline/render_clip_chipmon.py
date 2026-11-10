"""A handheld all-in clip in the Chipmon kit: screen-space overlay (nameplates with equity at the
top, the kit board at the bottom), original creature cut-ins on the equity swings, a stamp, and
the kit's sounds. Usage: render_clip_chipmon.py <clipdir> <out.mp4>"""
import sys, os, json, math, subprocess
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
clip, out = sys.argv[1], sys.argv[2]
os.environ.setdefault("CHIP_WORK", "/private/tmp/claude-501/-Users-felixseip-Developer-chip-story/b61c55ae-ac78-42d4-99d5-902500d8a2d4/scratchpad/work")
import numpy as np, cv2
from PIL import Image, ImageDraw
import chipkit as K
from draw import font, ease, BOLD, MONO, SAFE_L, SAFE_R, SAFE_T, SUIT
W, H, FPS = 1080, 1920, 30
times = json.load(open(f"{clip}/stab_meta.json"))

# ── the hand ──
HERO, VILL = ["9c", "9s"], ["Ac", "Jc"]
HERO_SHOWN, VILL_SHOWN = 2.85, 6.35
BOARD = ["Td", "Kc", "4s", "Qs", "Qh"]
BOARD_AT = [11.1, 11.35, 11.6, 15.2, 19.3]
EQ = [(0, None), (VILL_SHOWN, 52.9), (BOARD_AT[2], 57.6), (BOARD_AT[3], 0.0)]   # hero's equity (exact)
STAMP_AT, SELFIE = 19.9, 24.0
HOOK = ("Pocket ", "NINES", " vs ace-jack")
CUTINS = [  # (t0, t1, creature, side, x, y, height, extra) — on the swings
    (2.95, 4.40, "smug", "right", 780, 990, 560, None),          # hero shows nines
    (6.45, 7.90, "rival", "left", 300, 990, 560, None),          # villain shows ace-jack suited
    (11.70, 13.0, "mascot", "right", 790, 990, 520, None),       # flop: nines still ahead
    (15.30, 17.40, "shocked", "right", 760, 990, 600, "heartbreak"),  # turn: broadway, drawing dead
    (19.40, 20.90, "rival", "left", 300, 990, 560, None),        # river: no help
]

def at(table, t):
    v = table[0][1]
    for k, x in table:
        if t >= k: v = x
    return v

def hero_eq(t):
    """Equity counts from the previous value to the new one over 0.5 s, as the app's equity text does."""
    prev, cur, t0 = None, None, 0
    for k, x in EQ:
        if t >= k: prev, cur, t0 = cur, x, k
    if cur is None: return None
    if prev is None: return cur
    p = ease((t - t0) / 0.5); return prev + (cur - prev) * p

def plates(canvas, t, alpha):
    p = K.PIECE["nameplate"]; pw = 440; s = pw / p.width; ph = int(p.height * s)
    plate = p.resize((pw, ph), Image.LANCZOS); x0, y0 = SAFE_L + 6, SAFE_T
    he = hero_eq(t)
    for k, (name, cards, seen, mine) in enumerate([("Villain", VILL, VILL_SHOWN, False), ("Hero", HERO, HERO_SHOWN, True)]):
        im = plate.copy(); d = ImageDraw.Draw(im)
        for i, sl in enumerate(K.kit["nameplate"]["slots"][:2]):
            x, y, w, h = K.boxpx(sl, pw, ph)
            c = K.slot_card(cards[i], w, h, (t - seen - i * 0.08) / 0.3)
            im.alpha_composite(c, (x + (w - c.width) // 2, y + (h - c.height) // 2))
        nx, ny, nw, nh = K.boxpx(K.kit["nameplate"]["name"], pw, ph)
        d.text((nx + 8, ny + nh / 2), name, font=font(BOLD, int(nh * 0.8)), fill=K.INK, anchor="lm")
        bx, by, bw, bh = K.boxpx(K.kit["nameplate"]["bar"], pw, ph)
        eq = None if he is None else (he if mine else 100 - he)
        if eq is not None:
            lead = eq >= 50
            tone = K.BAR["lead"] if lead else K.BAR["mid"] if eq >= 25 else K.BAR["low"]
            fw = int(bw * 0.96 * eq / 100)
            if fw > 2: d.rounded_rectangle((bx + int(bw * 0.02), by + int(bh * 0.14), bx + int(bw * 0.02) + fw, by + int(bh * 0.86)), bh, fill=tone)
        label = "—" if eq is None else f"{eq:.0f}%"
        f = font(BOLD, int(bh * 0.95))
        for dx, dy in [(-2, 0), (2, 0), (0, -2), (0, 2)]: d.text((bx + bw - 10 + dx, by + bh / 2 + dy), label, font=f, fill=(10, 12, 40), anchor="rm")
        d.text((bx + bw - 10, by + bh / 2), label, font=f, fill=(255, 255, 255), anchor="rm")
        dim = 0.5 if (mine and t >= STAMP_AT) else 1.0
        im.putalpha(im.getchannel("A").point(lambda v: int(v * alpha * dim)))
        canvas.alpha_composite(im, (x0, y0 + k * (ph + 10)))
    return x0, y0 + ph + 10, pw, ph   # where the hero plate is, for the stamp

def board(canvas, t, alpha):
    b = K.PIECE["board"]; bw = 820; s = bw / b.width; bh = int(b.height * s); tab = 74
    im = Image.new("RGBA", (bw, bh + tab), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    street = "RIVER" if t >= BOARD_AT[4] else "TURN" if t >= BOARD_AT[3] else "FLOP" if t >= BOARD_AT[2] else "PREFLOP"
    tw = 300; d.rounded_rectangle(((bw - tw) // 2, 4, (bw + tw) // 2, tab + 26), 30, fill=K.INK + (255,), outline=K.TEAL + (255,), width=5)
    d.text((bw / 2, tab / 2 + 6), street, font=font(BOLD, 42), fill=K.GOLD, anchor="mm")
    im.alpha_composite(b.resize((bw, bh), Image.LANCZOS), (0, tab))
    for i, sl in enumerate(K.kit["board"]["slots"][:5]):
        x, y, w, h = K.boxpx(sl, bw, bh)
        p = (t - BOARD_AT[i]) / 0.32
        c = K.slot_card(BOARD[i], w, h, p)
        lift = int(12 * math.sin(min(max(p, 0), 1) * math.pi))
        im.alpha_composite(c, (x + (w - c.width) // 2, tab + y + (h - c.height) // 2 - lift))
    if alpha < 1: im.putalpha(im.getchannel("A").point(lambda v: int(v * alpha)))
    canvas.alpha_composite(im, (int((SAFE_L + SAFE_R) / 2 - bw / 2), 1590 - bh - tab))

def hook(canvas, t):
    if t > 3.0: return
    a = min(1, t / 0.15) * (1 if t < 2.75 else max(0, (3.0 - t) / 0.25))
    f = font(BOLD, 70); parts = HOOK; ws = [f.getlength(p) for p in parts]; tw = sum(ws)
    im = Image.new("RGBA", (int(tw + 150), 190), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((10, 10, tw + 140, 180), 48, fill=K.INK + (255,), outline=K.TEAL + (255,), width=8)
    x = 75
    for p, w in zip(parts, ws):
        if p == HOOK[1]:
            d.rounded_rectangle((x - 10, 48, x + w + 10, 136), 22, fill=K.PURPLE + (255,))
            d.text((x, 95), p, font=f, fill=K.GOLD, anchor="lm")
        else:
            d.text((x, 95), p, font=f, fill=(255, 255, 255), anchor="lm")
        x += w
    K.place(canvas, im, (SAFE_L + SAFE_R) / 2, 760, scale=0.85 + 0.15 * ease(t / 0.25), alpha=a)

def stamp(canvas, t, hp):
    if t < STAMP_AT: return
    p = t - STAMP_AT
    a = 1.0 if t < SELFIE + 2.0 else max(0, 1 - (t - SELFIE - 2.0) / 0.4)
    if a <= 0: return
    f = font(BOLD, 78); txt = "ELIMINATED"; tw = f.getlength(txt)
    im = Image.new("RGBA", (int(tw + 120), 170), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((10, 10, tw + 110, 160), 30, fill=K.BAR["low"] + (255,), outline=(255, 255, 255, 255), width=8)
    d.rounded_rectangle((4, 4, tw + 116, 166), 34, outline=K.INK + (255,), width=5)
    d.text((60 + tw / 2, 86), txt, font=f, fill=(255, 255, 255), anchor="mm")
    x, y, w, h = hp
    cx, cy = (x + w * 0.55, y + h * 0.55) if t < SELFIE else ((SAFE_L + SAFE_R) / 2, 400)
    K.place(canvas, im, cx, cy, scale=max(0.05, 0.62 * (1.6 - 0.6 * K.back_ease(p / 0.25))), rot=8, alpha=a)

def cutins(canvas, t):
    for t0, t1, name, side, x, y, hgt, extra in CUTINS:
        if not (t0 <= t < t1): continue
        p_in, p_out = t - t0, max(0, t - (t1 - 0.22))
        k_in = K.back_ease(p_in / 0.3); k_out = ease(p_out / 0.22); bob = math.sin((t - t0) * 6) * 10
        sgn = 1 if side == "right" else -1
        px = x + sgn * ((1 - k_in) * 900 + k_out * 900); py = y
        K.panel(canvas, py, hgt * 0.62, side, p_in, p_out)
        rot = 0
        if extra == "heartbreak": px += math.sin((t - t0) * 40) * 7; rot = math.sin((t - t0) * 9) * 3
        K.place(canvas, K.sprite(name, hgt), px, py + bob, rot=rot)
        if extra == "heartbreak" and t - t0 > 0.35:
            q = t - t0 - 0.35
            K.place(canvas, K.sprite("heartbreak", 260), px + 190, py - 300 - 30 * ease(q / 0.3), scale=max(0.05, 0.5 + 0.5 * K.back_ease(q / 0.3)))
            K.place(canvas, K.bubble("allin", "DRAWING DEAD", 520), 300, 760, scale=max(0.05, K.back_ease(q / 0.3)))

# ── render ──
cap = cv2.VideoCapture(f"{clip}/stab.mp4")
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-pix_fmt", "yuv420p", f"{clip}/chip_video.mp4"], stdin=subprocess.PIPE)
sfx, fired = [], set()
for n, t in enumerate(times):
    ok, fr = cap.read()
    if not ok: break
    tout = n / FPS
    def fire(key, t0, name, vol):
        if key not in fired and t >= t0 and t - t0 < 0.4: fired.add(key); sfx.append((tout, name, vol))
    base = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    mid = Image.new("RGBA", (W, H), (0, 0, 0, 0)); top = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ui = 1.0 if t < SELFIE else max(0, 1 - (t - SELFIE) / 0.3)
    cutins(mid, t)
    if ui > 0:
        board(top, t, ui)
    hp = plates(top, t, ui) if ui > 0 else (SAFE_L + 6, SAFE_T + 176, 440, 166)
    hook(top, t); stamp(top, t, hp)
    if t >= SELFIE + 1.5:   # a little heartbreak in the corner during the reaction, off his face
        q = t - SELFIE - 1.5
        K.place(top, K.sprite("heartbreak", 200), 860, 1560 + math.sin(q * 4) * 10, scale=max(0.05, K.back_ease(q / 0.3)))
    for layer in (mid, top):
        ov = np.asarray(layer).astype(np.float32) / 255.0
        base = base * (1 - ov[..., 3:4]) + ov[..., :3] * ov[..., 3:4]
    ff.stdin.write((np.clip(base, 0, 1) * 255).astype(np.uint8).tobytes())
    fire("hook", 0.0, "sound-pop", 0.5)
    fire("hs", HERO_SHOWN, "sound-card", 0.7); fire("vs", VILL_SHOWN, "sound-card-2", 0.7)
    for i, b in enumerate(BOARD_AT): fire(f"b{i}", b, "sound-card", 0.7)
    for t0, *_ in CUTINS: fire(f"c{t0}", t0, "sound-whoosh", 0.55)
    fire("turnhit", BOARD_AT[3] + 0.15, "sound-impact", 0.75)
    fire("stamp", STAMP_AT, "sound-lose", 0.7)
ff.stdin.close(); ff.wait()

duck = "+".join(f"between(t,{a},{b})" for a, b, *_ in CUTINS)
parts = [f"[0:a]aformat=sample_rates=44100:channel_layouts=stereo,volume='if({duck},0.6,1)':eval=frame[bed]"]; ins = ["-i", f"{clip}/raw.mp4"]; mix = ["[bed]"]
for k, (tout, name, v) in enumerate(sfx):
    ins += ["-i", f"{K.KIT}/{name}.m4a"]; ms = int(tout * 1000)
    parts.append(f"[{k + 1}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,afade=t=out:st={len(times) / FPS - 1.2:.2f}:d=1.2,alimiter=limit=0.95[aout]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[aout]", "-c:a", "aac", "-b:a", "192k", f"{clip}/chip_audio.m4a"], check=True)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{clip}/chip_video.mp4", "-i", f"{clip}/chip_audio.m4a", "-map", "0:v", "-map", "1:a",
                "-c:v", "libx264", "-profile:v", "high", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "copy", "-shortest", "-movflags", "+faststart", out], check=True)
print(len(times), "frames,", len(sfx), "sfx ->", out)
