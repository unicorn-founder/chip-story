"""Soccer-themed version of render_batch_gg.py, for Max Kruse's reels. Same spec file and timing; different look:
render_soccer.py <spec.json> <id|all>
- a TV score bug at the top: a header with LIVE and the match phase (ANPFIFF, 1. HALBZEIT, 2. HALBZEIT, ABPFIFF
  for preflop, flop, turn, river), then one row per player in a kit colour, the equity as the score, yellow for
  the leader; at the end the winner gets a ball and SIEG, the loser a red card
- the board laid out on a striped pitch with touchlines and a halfway line; card backs are little pitches
- the hook as a stadium banner; on the river a goal: TOOOR!-style stamp (spec "stamp", "stamp_sub"), a flash,
  confetti in kit colours
- a referee's whistle at kick-off and three at full time, drum roll into the river, crowd cheer and airhorn on
  the goal (whistles in ../max-batch/sfx, made with ffmpeg; the rest are the app's SFX)
No club, league or broadcaster marks."""
import sys, os, json, subprocess, math, functools, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
from draw import font, SUIT, ease, put
from render_batch_gg import equities, rounded, card
APP = "/Users/felixseip/Developer/chip-story/apps/mobile"
FD = f"{APP}/node_modules/@expo-google-fonts"
BLACK_ = f"{FD}/schibsted-grotesk/900Black/SchibstedGrotesk_900Black.ttf"
BLACKI = f"{FD}/schibsted-grotesk/900Black_Italic/SchibstedGrotesk_900Black_Italic.ttf"
XBOLD = f"{FD}/schibsted-grotesk/800ExtraBold/SchibstedGrotesk_800ExtraBold.ttf"
SEMI = f"{FD}/schibsted-grotesk/600SemiBold/SchibstedGrotesk_600SemiBold.ttf"
MONOB = f"{FD}/geist-mono/700Bold/GeistMono_700Bold.ttf"
EMOJI = "/System/Library/Fonts/Apple Color Emoji.ttc"
SFX_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "max-batch", "sfx")
W, H, FPS = 1080, 1920, 30
SAFE_L, SAFE_R = 64, 1016
NAVY, NAVY2, WHITE, MUTED = (12, 20, 34), (22, 34, 54), (255, 255, 255), (150, 162, 182)
YELLOW, PITCH, PITCH2, LINE = (255, 212, 0), (34, 132, 64), (28, 118, 56), (240, 248, 240)
REDCARD, LIVE = (226, 36, 44), (230, 40, 40)
KITS = [(226, 36, 44), (32, 108, 232)]   # first player red, second blue
PHASES = ["ANPFIFF", "1. HALBZEIT", "2. HALBZEIT", "ABPFIFF"]
FLIP, TICK, FLOP_GAP = 0.22, 0.35, 0.12
HDR_Y, ROW_Y, ROW_H, ROW_GAP = 200, 262, 124, 8
BW, BH = 900, 222
BY = 1600 - BH

@functools.lru_cache(maxsize=None)
def emoji(ch, size):
    im = Image.new("RGBA", (180, 180), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((10, 10), ch, font=ImageFont.truetype(EMOJI, 160), embedded_color=True)
    im = im.crop(im.getbbox())
    return im.resize((size, size), Image.LANCZOS)

def red_card(h):
    w = int(h * 0.72); im = Image.new("RGBA", (w + 8, h + 8), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((4, 4, w + 3, h + 3), 5, fill=REDCARD + (255,), outline=(255, 255, 255, 255), width=2)
    return im.rotate(12, resample=Image.BICUBIC, expand=True)

def header(phase, handle):
    w, h = SAFE_R - SAFE_L, 52
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h), fill=NAVY + (235,))
    d.rectangle((0, 0, 104, h), fill=LIVE + (255,))
    d.ellipse((16, 19, 30, 33), fill=WHITE); d.text((38, h / 2), "LIVE", font=font(XBOLD, 26), fill=WHITE, anchor="lm")
    d.text((124, h / 2), phase, font=font(XBOLD, 26), fill=YELLOW, anchor="lm")
    if handle: d.text((w - 18, h / 2), handle, font=font(SEMI, 26), fill=WHITE, anchor="rm")
    return im

@functools.lru_cache(maxsize=None)
def row(k, name, cards, eq, lead, won, lost):
    w, h = SAFE_R - SAFE_L, ROW_H
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h), fill=NAVY2 + (238,))
    d.rectangle((0, 0, 14, h), fill=KITS[k] + (255,))
    for i, c in enumerate(cards): im.alpha_composite(card(c, 68, 94), (32 + i * 76, 15))
    d.text((200, 46), name.upper(), font=font(BLACK_, 42), fill=WHITE, anchor="lm")
    x = 200
    if won:
        im.alpha_composite(emoji("⚽", 30), (x, 74)); d.text((x + 40, 90), "SIEG", font=font(XBOLD, 26), fill=YELLOW, anchor="lm")
    elif lost:
        rc = red_card(30); im.alpha_composite(rc, (x - 2, 70)); d.text((x + 40, 90), "AUS", font=font(XBOLD, 26), fill=MUTED, anchor="lm")
    else:
        d.text((x, 90), "ALL IN", font=font(XBOLD, 26), fill=MUTED, anchor="lm")
    sw = 190
    if lead: d.rectangle((w - sw, 0, w, h), fill=YELLOW + (255,))
    else: d.rectangle((w - sw, 0, w, h), fill=NAVY + (255,))
    d.text((w - sw / 2, h / 2), f"{eq}%", font=font(MONOB, 58), fill=NAVY if lead else WHITE, anchor="mm")
    if lost: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.7)))
    return im

def pitch_bg(w, h, stripe):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    for i, x in enumerate(range(0, w, stripe)): d.rectangle((x, 0, x + stripe, h), fill=(PITCH if i % 2 == 0 else PITCH2) + (255,))
    return im

def back(w, h):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); r = int(w * 0.12)
    mask = Image.new("L", (w, h), 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255)
    p = pitch_bg(w, h, 18); d = ImageDraw.Draw(p)
    d.rectangle((7, 7, w - 8, h - 8), outline=LINE, width=3); d.line((7, h / 2, w - 8, h / 2), fill=LINE, width=3)
    d.ellipse((w / 2 - 18, h / 2 - 18, w / 2 + 18, h / 2 + 18), outline=LINE, width=3)
    im.paste(p, (0, 0), mask)
    ImageDraw.Draw(im).rounded_rectangle((0, 0, w - 1, h - 1), r, outline=(255, 255, 255, 255), width=4)
    return im

def board_base(event):
    im = pitch_bg(BW, BH, 60); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, BW, 50), fill=NAVY + (240,))
    im.alpha_composite(emoji("⚽", 28), (20, 11))
    d.text((58, 25), "PokerCreator.ai", font=font(SEMI, 26), fill=WHITE, anchor="lm")
    d.text((BW - 20, 25), event.upper(), font=font(MONOB, 21), fill=MUTED, anchor="rm")
    # touchlines, halfway line, centre circle
    d.rectangle((12, 62, BW - 13, BH - 12), outline=LINE + (220,), width=4)
    d.line((BW / 2, 62, BW / 2, BH - 12), fill=LINE + (220,), width=4)
    cy = (62 + BH - 12) / 2; d.ellipse((BW / 2 - 70, cy - 70, BW / 2 + 70, cy + 70), outline=LINE + (220,), width=4)
    for x0, x1 in [(12, 72), (BW - 73, BW - 13)]: d.rectangle((x0, cy - 55, x1, cy + 55), outline=LINE + (220,), width=4)
    return im

def banner(lines):
    f = font(BLACK_, 66); lines = [l.upper() for l in lines]; lw = max(f.getlength(l) for l in lines)
    w, h = int(max(lw + 110, 880)), 72 * len(lines) + 70
    im = Image.new("RGBA", (w, h + 30), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 30, w, h + 30 - 14), fill=NAVY + (242,))
    stripe = pitch_bg(w, 14, 40); im.alpha_composite(stripe, (0, h + 30 - 14))
    for k, l in enumerate(lines): d.text((w / 2, 30 + 30 + 72 * k + 36), l, font=f, fill=WHITE, anchor="mm")
    im.alpha_composite(emoji("⚽", 64), (w - 52, 0))
    return im

def stamp(txt, sub):
    f = font(BLACKI, 150); tw = f.getlength(txt)
    w, h = int(tw + 120), 300
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.text((w / 2, 110), txt, font=f, fill=YELLOW, anchor="mm", stroke_width=10, stroke_fill=NAVY)
    if sub:
        sf = font(BLACK_, 44); sw = sf.getlength(sub.upper()) + 60
        d.rectangle((w / 2 - sw / 2, 200, w / 2 + sw / 2, 268), fill=NAVY + (245,))
        d.text((w / 2, 234), sub.upper(), font=sf, fill=WHITE, anchor="mm")
    return im.rotate(5, resample=Image.BICUBIC, expand=True)

class Confetti:
    def __init__(self, t0, n=140, seed=7):
        rnd = random.Random(seed); cols = [YELLOW, WHITE, KITS[0], KITS[1], (60, 200, 90)]
        self.t0 = t0
        self.p = [(rnd.uniform(0, W), rnd.uniform(-300, 200), rnd.uniform(-160, 160), rnd.uniform(280, 620), rnd.uniform(0, 6.28),
                   rnd.uniform(4, 10), rnd.choice(cols), rnd.uniform(10, 22)) for _ in range(n)]
    def draw(self, ov, t):
        dt = t - self.t0
        if dt < 0 or dt > 3.0: return
        d = ImageDraw.Draw(ov, "RGBA"); a = int(255 * min(1, (3.0 - dt) / 0.6))
        for x, y, vx, vy, ph, spin, col, s in self.p:
            px, py = x + vx * dt, y + vy * dt + 120 * dt * dt
            ang = ph + spin * dt; c, sn = math.cos(ang), math.sin(ang)
            hw, hh = s * 0.5, s * 0.3 * abs(math.cos(ang * 1.7)) + 2   # flutter: the paper's width shrinks as it turns
            d.polygon([(px + dx * c - dy * sn, py + dx * sn + dy * c) for dx, dy in [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]], fill=col + (a,))

CW, CH, GAP = 112, 142, 16
BACK = back(CW, CH)

EQ_CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "max-batch", "equity-cache.json")
def street_equities(hands, board):
    """Equity per street. The preflop number alone enumerates ~1.7M boards in pure Python (minutes), and it never
    changes for a given deal, so every result is kept in equity-cache.json."""
    key = " | ".join(" ".join(h) for h in hands) + " / " + " ".join(board)
    cache = json.load(open(EQ_CACHE)) if os.path.exists(EQ_CACHE) else {}
    if key not in cache:
        cache = json.load(open(EQ_CACHE)) if os.path.exists(EQ_CACHE) else {}   # parallel renders may have written meanwhile
        cache[key] = [rounded(equities(hands, board[:k])) for k in (0, 3, 4, 5)]
        json.dump(cache, open(EQ_CACHE, "w"), indent=1)
    return cache[key]

def render(c):
    board = c["board"].split(); hands = [(n, h.split()) for n, h in c["hands"]]
    t0 = c.get("start", 0.0)
    flips = [c["flop"] - t0, c["flop"] - t0 + FLOP_GAP, c["flop"] - t0 + 2 * FLOP_GAP, c["turn"] - t0, c["river"] - t0]
    land = [0, flips[2] + FLIP, flips[3] + FLIP, flips[4] + FLIP]
    eq = street_equities([h for _, h in hands], board)
    print(c["id"], "equity per street:", eq)
    face = {x: card(x, CW, CH) for x in board}
    hook_end = c.get("hook_end", min(3.0, c["flop"] - t0 - 0.5))
    strip_at = c.get("strip_at", hook_end)
    goal_at = c.get("stamp_at", land[3] + 0.15)
    end, hold = c["end"] - t0, c.get("hold", 1.8)
    event = c.get("event", "King's Million · Super Main Event")
    BAN, ST = banner(c["hook"]), stamp(c.get("soccer_stamp", "TOOOR!"), c.get("stamp_sub", c.get("stamp")))
    BASE = board_base(event); conf = Confetti(goal_at)
    HDRS = {p: header(p, c.get("handle")) for p in PHASES}

    def street(t):
        s = max(k for k in range(4) if t >= land[k])
        if s == 0: return eq[0], 0
        p = ease(min(1, (t - land[s]) / TICK))
        return [round(a + (b - a) * p) for a, b in zip(eq[s - 1], eq[s])], s

    # the overlay only changes when a card flips or a score ticks, so build each state once and paste just its area
    top_cache, bar_cache = {}, {}
    def top_block(t):
        eqs, s = street(t); target = eq[s]
        key = (s, tuple(eqs))
        if key not in top_cache:
            im = Image.new("RGBA", (SAFE_R - SAFE_L, ROW_Y - HDR_Y + 2 * ROW_H + ROW_GAP), (0, 0, 0, 0))
            im.alpha_composite(HDRS[PHASES[s]], (0, 0))
            for k, (name, cards) in enumerate(hands):
                lead = target[k] == max(target) and target.count(max(target)) == 1
                done = s == 3
                im.alpha_composite(row(k, name, tuple(cards), eqs[k], lead, done and target[k] == 100, done and target[k] == 0),
                                   (0, ROW_Y - HDR_Y + k * (ROW_H + ROW_GAP)))
            top_cache[key] = im
        return top_cache[key]
    def board_bar(t):
        ps = tuple(round(min(1.0, max(0.0, (t - flips[i]) / FLIP)), 3) for i in range(5))
        if ps not in bar_cache:
            bar = BASE.copy(); x0 = (BW - (5 * CW + 4 * GAP)) // 2
            for i, (x, p) in enumerate(zip(board, ps)):
                im = BACK if p < 0.5 else face[x]
                if 0 < p < 1: im = im.resize((max(1, int(CW * abs(math.cos(math.pi * p)))), CH), Image.BICUBIC)
                lift = int(12 * math.sin(math.pi * p)) if 0 < p < 1 else 0
                bar.alpha_composite(im, (x0 + i * (CW + GAP) + (CW - im.width) // 2, 66 - lift))
            bar_cache[ps] = bar
        return bar_cache[ps]
    def faded(im, a):
        if a >= 1: return im
        im = im.copy(); im.putalpha(im.getchannel("A").point(lambda v: int(v * a))); return im
    def paste(base, im, cx, cy, scale=1.0, alpha=1.0):
        """draw.put for an RGB frame: paste with the image's own alpha as the mask."""
        if scale != 1.0: im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)
        im = faded(im, alpha); base.paste(im, (int(cx - im.width / 2), int(cy - im.height / 2)), im)

    cap = cv2.VideoCapture(c["stab"]); n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    end = min(end, (n_src - 1) / FPS - t0); dur = end + hold
    pos, f = -1, None
    def frame(i):
        nonlocal pos, f
        while pos < i:
            ok, g = cap.read()
            if not ok: break
            f, pos = g, pos + 1
        return f
    # one ffmpeg pass: frames on stdin, original audio + SFX mixed, grade, encode
    river = flips[4]
    sfx = [(0.1, f"{SFX_DIR}/whistle.m4a", 0.55), (strip_at, "whoosh", 0.4), (max(0, river - 1.4), "drum-roll", 0.45),
           (goal_at, "crowd-cheer", 0.75), (goal_at, "airhorn", 0.35), (dur - 1.6, f"{SFX_DIR}/whistle-end.m4a", 0.5)]
    sfx += [(t, ["card-flip", "card-flip-2", "card-flip-3"][i % 3], 0.5) for i, t in enumerate(flips)]
    ins = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-i", c["src"]]
    parts = [f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim={t0:.3f}:{t0 + end:.3f},asetpts=PTS-STARTPTS,apad[bed]"]; mix = ["[bed]"]
    for k, (t, name, v) in enumerate(sfx):
        ins += ["-i", name if name.startswith("/") else f"{APP}/assets/sfx/{name}.m4a"]; ms = int(t * 1000)
        parts.append(f"[{k + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
    parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,atrim=0:{dur:.3f},"
                 f"afade=t=out:st={dur - 0.5:.2f}:d=0.5,loudnorm=I=-14:TP=-1.5:LRA=11[a]")
    parts.append("[0:v]eq=contrast=1.05:saturation=1.12:gamma=1.02,unsharp=5:5:0.5,format=yuv420p[v]")
    out = c["out"]
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}",
                           "-c:v", "libx264", "-profile:v", "high", "-crf", "17", "-preset", "medium",
                           "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
    WHITE_IM = Image.new("RGB", (W, H), WHITE)
    for n in range(int(round(dur * FPS))):
        t = n / FPS
        src = frame(min(n_src - 1, round((min(t, end) + t0) * FPS)))
        # a little zoom punch on the goal
        g = t - goal_at
        if 0 <= g < 0.6:
            z = 1 + 0.06 * math.sin(math.pi * min(1, g / 0.6))
            M = cv2.getRotationMatrix2D((W / 2, H / 2), 0, z); src = cv2.warpAffine(src, M, (W, H), borderMode=cv2.BORDER_REFLECT)
        base = Image.fromarray(cv2.cvtColor(src, cv2.COLOR_BGR2RGB))
        if t < hook_end + 0.2:
            a = 1.0 if t < hook_end else max(0, 1 - (t - hook_end) / 0.2)
            paste(base, BAN, W / 2, c.get("hook_y", 430), 0.9 + 0.1 * ease(t / 0.25) if t < 0.25 else 1.0, a)
        if t >= strip_at:
            a = min(1, (t - strip_at) / 0.25); dy = int(20 * (1 - ease((t - strip_at) / 0.25)))
            T, B = faded(top_block(t), a), faded(board_bar(t), a)
            base.paste(T, (SAFE_L, HDR_Y + dy), T); base.paste(B, ((W - BW) // 2, BY + dy), B)
        if 0 <= g < 0.25: base = Image.blend(base, WHITE_IM, 0.59 * (1 - g / 0.25))
        conf.draw(base, t)
        if g >= 0:
            paste(base, ST, W / 2, 900, 1.6 - 0.6 * ease(g / 0.22) if g < 0.22 else 1.0, min(1, g / 0.08))
        ff.stdin.write(base.tobytes())
    ff.stdin.close(); ff.wait()
    print("->", out, f"{dur:.1f}s")

if __name__ == "__main__":
    spec = json.load(open(sys.argv[1]))
    for c in spec:
        if sys.argv[2] in ("all", c["id"]):
            c = dict(c, out=c["out"].replace(".mp4", "-soccer.mp4"))
            render(c)
