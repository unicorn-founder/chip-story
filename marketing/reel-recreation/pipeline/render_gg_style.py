"""Super-simple reel in a GG-style broadcast look (black panels, red accent, bold white type; no GGPoker
logo or name). Same footage, hook and stamp as render_pc_strip.py, but the runout is dealt: the board
bar comes in with five face-down cards, then flips the flop, turn and river a few seconds apart while
each plate's equity counts to the new street's number and the red block follows the leader. The whole
board is already on the felt when the clip starts, so there is no live deal in the footage to sync to."""
import sys, os, subprocess, math, functools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, cv2
from PIL import Image, ImageDraw
from draw import font, BOLD, SEMI, MONO, SUIT, ease, put
FD = "/Users/felixseip/Developer/chip-story/apps/mobile/node_modules/@expo-google-fonts"
REG = f"{FD}/schibsted-grotesk/400Regular/SchibstedGrotesk_400Regular.ttf"
APP = "/Users/felixseip/Developer/chip-story/apps/mobile"
src, out = sys.argv[1], sys.argv[2]
W, H, FPS = 1080, 1920, 30
# DEFAULT_STYLE ("Poker Creator") tokens, lib/hand/style.ts
BG, TEXT, MUTED, ACCENT, WIN = (10, 10, 10), (243, 243, 250), (139, 142, 168), (124, 92, 255), (52, 210, 123)
RED, INK = (214, 59, 46), (10, 10, 10)
SAFE_L, SAFE_R = 64, 896

BOARD = ["9c", "6s", "Qd", "Tc", "4c"]   # deal order: flop 9c 6s Qd, turn Tc, river 4c
HANDS = [("Dominik", ["Qc", "Qh"], 0), ("Opponent", ["Kc", "Jc"], 100)]   # name, cards, final equity
EVENT = "King's Million · Day 2"
HOOK = ["Set of queens on Day 2…", "into a turned straight"]
STAMP = "BAD BEAT"
PREFLOP = 68   # Dominik preflop, QQ vs KcJc: 68.2% (equity.py)
HOOK_END, STRIP_AT = 4.25, 4.25   # the original caption runs to 4.2 s
BOARD_AT = [5.3, 5.42, 5.54, 8.3, 11.3]   # when each board card flips: the flop one after another, turn, river
FLIP, TICK = 0.22, 0.35                   # card flip, equity count-up
STAMP_AT = 12.0
EQ = [(PREFLOP, 100 - PREFLOP), (84, 16), (23, 77), (0, 100)]   # Dominik / opponent per street, equity.py

U = 2.44   # canvas units → px: 3× export, strip placed at 0.81 scale to fit the safe area

BLACK, GRAY, REDA, WHITE = (11, 11, 13), (150, 150, 160), (215, 38, 46), (255, 255, 255)

def card(code, w, h):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), int(w * 0.12), fill=(255, 255, 255, 255))
    fg = RED if code[1] in "hd" else INK
    d.text((w / 2, h * 0.36), "10" if code[0] == "T" else code[0], font=font(BOLD, int(h * 0.42)), fill=fg, anchor="mm")
    d.text((w / 2, h * 0.75), {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}[code[1]], font=font(SUIT, int(h * 0.34)), fill=fg, anchor="mm")
    return im

@functools.lru_cache(maxsize=None)
def plate(name, cards, eq, lead, dead):
    """A player plate: black, red edge, cards, name, and the equity in a red block for the leader."""
    w, h = 600, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h), fill=BLACK + (235,)); d.rectangle((0, 0, 10, h), fill=REDA + (255,))
    for i, c in enumerate(cards): im.alpha_composite(card(c, 70, 98), (28 + i * 78, 15))
    d.text((200, 46), name.upper(), font=font(BOLD, 40), fill=WHITE, anchor="lm")
    d.text((200, 92), "ALL IN", font=font(MONO, 24), fill=GRAY, anchor="lm")
    ew = 150
    if lead: d.rectangle((w - ew, 0, w, h), fill=REDA + (255,))
    d.text((w - ew / 2, h / 2), f"{eq}%", font=font(BOLD, 52), fill=WHITE if lead else GRAY, anchor="mm")
    if dead: im.putalpha(im.getchannel("A").point(lambda v: int(v * 0.6)))
    return im

def back(w, h):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im); r = int(w * 0.12)
    d.rounded_rectangle((0, 0, w - 1, h - 1), r, fill=WHITE + (255,))
    d.rounded_rectangle((6, 6, w - 7, h - 7), r - 4, fill=REDA + (255,), outline=(150, 20, 28, 255), width=3)
    d.text((w / 2, h / 2), "✦", font=font(SUIT, int(h * 0.3)), fill=WHITE, anchor="mm")
    return im

CW, CH, GAP = 104, 132, 14
FACE, BACK = {c: card(c, CW, CH) for c in BOARD}, back(CW, CH)
LAND = [0, BOARD_AT[2] + FLIP, BOARD_AT[3] + FLIP, BOARD_AT[4] + FLIP]   # equity moves to street s here

def street(t):
    """(equity shown, street index): counts from the last street's number to this one's after each card lands."""
    s = max(k for k in range(4) if t >= LAND[k])
    if s == 0: return EQ[0], 0
    hero = round(EQ[s - 1][0] + (EQ[s][0] - EQ[s - 1][0]) * ease(min(1, (t - LAND[s]) / TICK)))
    return (hero, 100 - hero), s

def strip(t):
    """Plates stacked at the top (the app's default placement) and the board bar at the bottom, as one layer."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    eqs, s = street(t); target = EQ[s]
    for k, (name, cards, _) in enumerate(HANDS):
        lead = target[k] == max(target) and target[k] != min(target)
        layer.alpha_composite(plate(name, tuple(cards), eqs[k], lead, s == 3 and target[k] == 0), (SAFE_L + 6, 286 + k * 140))
    bw, bh = 820, 196; bx = int((SAFE_L + SAFE_R) / 2 - bw / 2); by = 1590 - bh
    bar = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); d = ImageDraw.Draw(bar)
    d.rectangle((0, 0, bw, bh), fill=BLACK + (235,)); d.rectangle((0, 0, bw, 8), fill=REDA + (255,))
    # brand top-left, event top-right
    d.text((24, 34), "✦", font=font(SUIT, 26), fill=REDA, anchor="lm")
    d.text((54, 34), "PokerCreator.ai", font=font(SEMI, 25), fill=WHITE, anchor="lm")
    d.text((bw - 24, 34), EVENT.upper(), font=font(MONO, 22), fill=GRAY, anchor="rm")
    x0 = (bw - (5 * CW + 4 * GAP)) // 2
    for i, c in enumerate(BOARD):
        p = (t - BOARD_AT[i]) / FLIP
        im = BACK if p < 0.5 else FACE[c]
        if 0 < p < 1: im = im.resize((max(1, int(CW * abs(math.cos(math.pi * p)))), CH), Image.BICUBIC)
        lift = int(10 * math.sin(math.pi * p)) if 0 < p < 1 else 0
        bar.alpha_composite(im, (x0 + i * (CW + GAP) + (CW - im.width) // 2, 54 - lift))
    layer.alpha_composite(bar, (bx, by))
    return layer

def hook():
    """Black box, red underline, bold white caps; covers the original caption."""
    f = font(BOLD, 66); lines = [l.upper() for l in HOOK]; lw = max(f.getlength(l) for l in lines)
    w, h = int(max(lw + 90, 880)), 70 * len(lines) + 74
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h - 12), fill=BLACK + (240,)); d.rectangle((0, h - 12, w, h), fill=REDA + (255,))
    for k, l in enumerate(lines): d.text((w / 2, 31 + 70 * k + 35), l, font=f, fill=WHITE, anchor="mm")
    return im

def stamp():
    f = font(BOLD, 54); txt = STAMP; tw = f.getlength(txt)
    im = Image.new("RGBA", (int(tw + 70), 96), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.polygon([(18, 0), (im.width, 0), (im.width - 18, 96), (0, 96)], fill=REDA + (255,))
    d.text((im.width / 2, 48), txt, font=f, fill=WHITE, anchor="mm")
    return im.rotate(-4, resample=Image.BICUBIC, expand=True)

H_IM, ST_IM = hook(), stamp()
cap = cv2.VideoCapture(src); sfps = cap.get(cv2.CAP_PROP_FPS); n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
dur = n_src / sfps
ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                       "-c:v", "libx264", "-crf", "16", "-preset", "medium", "-pix_fmt", "yuv420p", out + ".v.mp4"], stdin=subprocess.PIPE)
for n in range(int(dur * FPS)):
    t = n / FPS
    cap.set(cv2.CAP_PROP_POS_FRAMES, min(n_src - 1, round(t * sfps))); ok, f = cap.read()
    base = Image.fromarray(cv2.cvtColor(cv2.resize(f, (W, H), interpolation=cv2.INTER_CUBIC), cv2.COLOR_BGR2RGB)).convert("RGBA")
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if t < HOOK_END + 0.2:
        a = 1.0 if t < HOOK_END else max(0, 1 - (t - HOOK_END) / 0.2)
        put(ov, H_IM, (SAFE_L + SAFE_R) / 2 + 30, 412, 0.92 + 0.08 * ease(t / 0.2), a)
    if t >= STRIP_AT:
        a = min(1, (t - STRIP_AT) / 0.25)
        S_IM = strip(t)
        ov.alpha_composite(S_IM if a >= 1 else Image.blend(Image.new("RGBA", S_IM.size, (0, 0, 0, 0)), S_IM, a), (0, int(20 * (1 - ease((t - STRIP_AT) / 0.25)))))
    if t >= STAMP_AT:
        p = t - STAMP_AT
        # just under the plate stack, so it never covers a name or an equity
        put(ov, ST_IM, SAFE_L + 6 + ST_IM.width / 2, 286 + 2 * 140 + ST_IM.height / 2, 1.4 - 0.4 * ease(p / 0.18), min(1, p / 0.1))
    base.alpha_composite(ov)
    ff.stdin.write(np.asarray(base.convert("RGB")).tobytes())
ff.stdin.close(); ff.wait()
# original audio + app SFX: pop on the hook, whoosh as the strip comes in, a flip per board card, a gasp on the stamp
sfx = [(0.05, "pop", 0.5), (STRIP_AT, "whoosh", 0.45), (STAMP_AT, "crowd-ooh", 0.55)]
sfx += [(t, ["card-flip", "card-flip-2", "card-flip-3"][i % 3], 0.5) for i, t in enumerate(BOARD_AT)]
ins = ["-i", out + ".v.mp4", "-i", src]; parts = ["[1:a]aformat=sample_rates=44100:channel_layouts=stereo[bed]"]; mix = ["[bed]"]
for k, (t, name, v) in enumerate(sfx):
    ins += ["-i", f"{APP}/assets/sfx/{name}.m4a"]; ms = int(t * 1000)
    parts.append(f"[{k + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,afade=t=out:st={dur - 1.0:.2f}:d=1.0,alimiter=limit=0.95[a]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "0:v", "-map", "[a]",
                "-c:v", "libx264", "-profile:v", "high", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out], check=True)
os.remove(out + ".v.mp4")
print("->", out, f"{dur:.1f}s")
