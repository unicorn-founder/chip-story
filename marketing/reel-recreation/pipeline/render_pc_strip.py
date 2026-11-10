"""Super-simple reel in the app's default "Poker Creator" style: the strip from
components/hand/reel-overlay.tsx (board + both hands with equity in one row, brand and event on
top) centred at the bottom of the safe area, the hook pill, and the result stamp. Static states
with a fade/pop, over the original video and audio."""
import sys, os, subprocess, math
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
HOOK_END, STRIP_AT, STAMP_AT = 4.25, 4.25, 5.1   # the original caption runs to 4.2 s

U = 2.44   # canvas units → px: 3× export, strip placed at 0.81 scale to fit the safe area

def xs_card(code):
    """PlayingCard size 'xs' (16×22, rank 10, suit 9, radius 3)."""
    w, h = int(16 * U), int(22 * U)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), int(3 * U), fill=(255, 255, 255, 255), outline=(200, 200, 210, 255), width=1)
    fg = RED if code[1] in "hd" else INK
    d.text((w / 2, h * 0.36), "10" if code[0] == "T" else code[0], font=font(SEMI, int(10 * U)), fill=fg, anchor="mm")
    d.text((w / 2, h * 0.74), {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}[code[1]], font=font(SUIT, int(9 * U)), fill=fg, anchor="mm")
    return im

def strip():
    gap2, pad_h = int(2 * U), int(9 * U)
    cw, ch = int(16 * U), int(22 * U)
    board_w = 5 * cw + 4 * gap2
    hand_w = []
    f_eq, f_name = font(MONO, int(13 * U)), font(REG, int(8.5 * U))
    for name, cards, eq in HANDS:
        hand_w.append(2 * cw + gap2 + int(5 * U) + max(int(30 * U), int(max(f_eq.getlength(f"{eq}%"), f_name.getlength(name)))))
    row_w = board_w + sum(hand_w) + int(8 * U) * 2
    w = row_w + 2 * pad_h; head_h = int(14 * U); h = int(7 * U) + head_h + int(6 * U) + ch + int(8 * U)
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), int(16 * U), fill=BG + (int(255 * 0.86),), outline=(243, 243, 250, 31), width=2)
    # head: brand left, event right
    y = int(7 * U) + head_h / 2
    d.text((pad_h, y), "✦", font=font(SUIT, int(11.5 * U)), fill=ACCENT, anchor="lm")
    d.text((pad_h + int(16 * U), y), "PokerCreator.ai", font=font(SEMI, int(10.5 * U)), fill=TEXT, anchor="lm")
    d.text((w - pad_h, y), EVENT.upper(), font=font(MONO, int(8 * U)), fill=MUTED, anchor="rm")
    # row: board, then each hand (cards, equity, name); the leader's equity in the win colour, a dead hand faded
    ry = int(7 * U) + head_h + int(6 * U); x = pad_h
    for c in BOARD:
        im.alpha_composite(xs_card(c), (x, ry)); x += cw + gap2
    x += int(8 * U) - gap2
    best = max(eq for _, _, eq in HANDS)
    for (name, cards, eq), hw in zip(HANDS, hand_w):
        hand = Image.new("RGBA", (hw, ch), (0, 0, 0, 0)); hd = ImageDraw.Draw(hand); hx = 0
        for c in cards: hand.alpha_composite(xs_card(c), (hx, 0)); hx += cw + gap2
        hx += int(5 * U) - gap2
        hd.text((hx, ch * 0.34), f"{eq}%", font=f_eq, fill=WIN if eq == best and eq > 0 else TEXT, anchor="lm")
        hd.text((hx, ch * 0.80), name, font=f_name, fill=MUTED, anchor="lm")
        if eq == 0: hand.putalpha(hand.getchannel("A").point(lambda v: int(v * 0.4)))
        im.alpha_composite(hand, (x, ry)); x += hw + int(8 * U)
    return im

def hook():
    """The hook pill: Schibsted Bold, white on the accent (style.hook), two lines; covers the original caption."""
    f = font(BOLD, 74); lw = max(f.getlength(l) for l in HOOK)
    w, h = int(max(lw + 100, 860)), 74 * len(HOOK) + 70
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), 30, fill=ACCENT + (255,))
    for k, l in enumerate(HOOK): d.text((w / 2, 35 + 74 * k + 37), l, font=f, fill=(255, 255, 255), anchor="mm")
    return im

def stamp():
    f = font(BOLD, int(15 * U)); tw = f.getlength(STAMP)
    im = Image.new("RGBA", (int(tw + 24 * U), int(15 * U + 12 * U)), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, im.width - 1, im.height - 1), int(10 * U), fill=ACCENT + (255,))
    d.text((im.width / 2, im.height / 2), STAMP, font=f, fill=(255, 255, 255), anchor="mm")
    return im.rotate(6, resample=Image.BICUBIC, expand=True)

S_IM, H_IM, ST_IM = strip(), hook(), stamp()
sx = int((SAFE_L + SAFE_R) / 2 - S_IM.width / 2); sy = 1560 - S_IM.height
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
        ov.alpha_composite(S_IM if a >= 1 else Image.blend(Image.new("RGBA", S_IM.size, (0, 0, 0, 0)), S_IM, a), (sx, sy + int(20 * (1 - ease((t - STRIP_AT) / 0.25)))))
    if t >= STAMP_AT:
        p = t - STAMP_AT
        put(ov, ST_IM, sx + S_IM.width - ST_IM.width / 2 - 20, sy - ST_IM.height * 0.25, 1.4 - 0.4 * ease(p / 0.18), min(1, p / 0.1))
    base.alpha_composite(ov)
    ff.stdin.write(np.asarray(base.convert("RGB")).tobytes())
ff.stdin.close(); ff.wait()
# original audio + app SFX: pop on the hook, whoosh as the strip comes in, a gasp on the stamp
sfx = [(0.05, "pop", 0.5), (STRIP_AT, "whoosh", 0.45), (STAMP_AT, "crowd-ooh", 0.55)]
ins = ["-i", out + ".v.mp4", "-i", src]; parts = ["[1:a]aformat=sample_rates=44100:channel_layouts=stereo[bed]"]; mix = ["[bed]"]
for k, (t, name, v) in enumerate(sfx):
    ins += ["-i", f"{APP}/assets/sfx/{name}.m4a"]; ms = int(t * 1000)
    parts.append(f"[{k + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,afade=t=out:st={dur - 1.0:.2f}:d=1.0,alimiter=limit=0.95[a]")
subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "0:v", "-map", "[a]",
                "-c:v", "libx264", "-profile:v", "high", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out], check=True)
os.remove(out + ".v.mp4")
print("->", out, f"{dur:.1f}s")
