"""Batch version of render_gg_style.py for handheld all-in clips: one spec file drives every reel.
render_batch_gg.py <spec.json> <id|all>
Each clip: stabilized footage (stab_handheld.py output, already 1080x1920), plates stacked at the top, the
board bar at the bottom, a hook over the first seconds, the result stamp. Unlike the original, the deal is in
the footage, so each board card flips on the frame the dealer turns it (spec "flop"/"turn"/"river" seconds),
and the equity counts to the new street as it lands. The last frame is held under the stamp for "hold" s.
Spec per clip: src, stab, out, board (deal order), hands [[name, "Xx Yy"], ...], hook [line, ...], stamp,
flop/turn/river (s), end (s, cut before the camera wanders), optional start (s, trims dead preflop) and
handle/event/hold/hook_end/strip_at/stamp_at (stamp_at and hook_end in reel seconds)."""
import sys, os, json, subprocess, math, functools, itertools
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collections import Counter
import numpy as np, cv2
from PIL import Image, ImageDraw
from draw import font, BOLD, SEMI, MONO, SUIT, ease, put
APP = "/Users/felixseip/Developer/chip-story/apps/mobile"
W, H, FPS = 1080, 1920, 30
SAFE_L, SAFE_R = 64, 896
RED, INK = (214, 59, 46), (10, 10, 10)
BLACK, GRAY, REDA, WHITE, GREEN = (11, 11, 13), (150, 150, 160), (215, 38, 46), (255, 255, 255), (52, 210, 123)
FLIP, TICK, FLOP_GAP = 0.22, 0.35, 0.12
PLATE_Y, PLATE_STEP = 286, 140

# ---- exact heads-up equity (same enumeration as equity.py) ----
R = {r: i for i, r in enumerate("23456789TJQKA", 2)}
def rank5(cs):
    rs = sorted((R[c[0]] for c in cs), reverse=True); flush = len({c[1] for c in cs}) == 1
    u = sorted(set(rs), reverse=True); st = u[0] if len(u) == 5 and u[0] - u[4] == 4 else (5 if u == [14, 5, 4, 3, 2] else None)
    groups = sorted(Counter(rs).items(), key=lambda x: (x[1], x[0]), reverse=True)
    shape = [g[1] for g in groups]; ordered = [g[0] for g in groups]
    if st and flush: return (8, st)
    if shape == [4, 1]: return (7, *ordered)
    if shape == [3, 2]: return (6, *ordered)
    if flush: return (5, *rs)
    if st: return (4, st)
    return ({(3, 1, 1): 3, (2, 2, 1): 2, (2, 1, 1, 1): 1}.get(tuple(shape), 0), *ordered)
def best(cs): return max(rank5(c) for c in itertools.combinations(cs, 5))
def equities(hands, board):
    """Each hand's share of the pot over every runout (ties split), in percent, for a board prefix."""
    used = set(sum(hands, [])) | set(board); deck = [r + s for r in "23456789TJQKA" for s in "shdc" if r + s not in used]
    tot = [0.0] * len(hands); n = 0
    for run in itertools.combinations(deck, 5 - len(board)):
        b = board + list(run); sc = [best(h + b) for h in hands]; top = max(sc); win = [k for k, s in enumerate(sc) if s == top]
        for k in win: tot[k] += 1 / len(win)
        n += 1
    return [t / n * 100 for t in tot]
def rounded(eq):
    """Whole percents that still add to 100 (largest remainder)."""
    fl = [int(e) for e in eq]; rest = 100 - sum(fl)
    for k in sorted(range(len(eq)), key=lambda k: eq[k] - fl[k], reverse=True)[:rest]: fl[k] += 1
    return fl

# ---- graphics (render_gg_style.py) ----
def card(code, w, h):
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), int(w * 0.12), fill=(255, 255, 255, 255))
    fg = RED if code[1] in "hd" else INK
    d.text((w / 2, h * 0.36), "10" if code[0] == "T" else code[0], font=font(BOLD, int(h * 0.42)), fill=fg, anchor="mm")
    d.text((w / 2, h * 0.75), {"s": "♠", "h": "♥", "d": "♦", "c": "♣"}[code[1]], font=font(SUIT, int(h * 0.34)), fill=fg, anchor="mm")
    return im

@functools.lru_cache(maxsize=None)
def plate(name, cards, eq, lead, dead, won):
    w, h = 600, 128
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h), fill=BLACK + (235,)); d.rectangle((0, 0, 10, h), fill=REDA + (255,))
    for i, c in enumerate(cards): im.alpha_composite(card(c, 70, 98), (28 + i * 78, 15))
    d.text((200, 46), name.upper(), font=font(BOLD, 40), fill=WHITE, anchor="lm")
    d.text((200, 92), "GEWINNT" if won else "ALL IN", font=font(MONO, 24), fill=GREEN if won else GRAY, anchor="lm")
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

def hook_im(lines):
    f = font(BOLD, 66); lines = [l.upper() for l in lines]; lw = max(f.getlength(l) for l in lines)
    w, h = int(max(lw + 90, 880)), 70 * len(lines) + 74
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, w, h - 12), fill=BLACK + (240,)); d.rectangle((0, h - 12, w, h), fill=REDA + (255,))
    for k, l in enumerate(lines): d.text((w / 2, 31 + 70 * k + 35), l, font=f, fill=WHITE, anchor="mm")
    return im

def stamp_im(txt):
    f = font(BOLD, 54); tw = f.getlength(txt)
    im = Image.new("RGBA", (int(tw + 70), 96), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.polygon([(18, 0), (im.width, 0), (im.width - 18, 96), (0, 96)], fill=REDA + (255,))
    d.text((im.width / 2, 48), txt, font=f, fill=WHITE, anchor="mm")
    return im.rotate(-4, resample=Image.BICUBIC, expand=True)

def handle_im(txt):
    f = font(SEMI, 30); im = Image.new("RGBA", (int(f.getlength(txt) + 40), 54), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, im.width - 1, 53), 10, fill=BLACK + (200,))
    d.text((20, 27), txt, font=f, fill=WHITE, anchor="lm")
    return im

CW, CH, GAP = 104, 132, 14
BACK = back(CW, CH)

def render(c):
    board = c["board"].split(); hands = [(n, h.split()) for n, h in c["hands"]]
    t0 = c.get("start", 0.0)   # spec times are source seconds; the reel starts at t0
    flips = [c["flop"] - t0, c["flop"] - t0 + FLOP_GAP, c["flop"] - t0 + 2 * FLOP_GAP, c["turn"] - t0, c["river"] - t0]
    land = [0, flips[2] + FLIP, flips[3] + FLIP, flips[4] + FLIP]
    eq = [rounded(equities([h for _, h in hands], board[:k])) for k in (0, 3, 4, 5)]
    print(c["id"], "equity per street:", eq)
    face = {x: card(x, CW, CH) for x in board}
    hook_end = c.get("hook_end", min(3.0, c["flop"] - 0.5))
    strip_at = c.get("strip_at", hook_end)
    stamp_at = c.get("stamp_at", land[3] + 0.5)
    end, hold = c["end"] - t0, c.get("hold", 1.6)
    event = c.get("event", "King's Million · Super Main Event")
    H_IM, ST_IM = hook_im(c["hook"]), stamp_im(c["stamp"])
    HD_IM = handle_im(c["handle"]) if c.get("handle") else None

    def street(t):
        s = max(k for k in range(4) if t >= land[k])
        if s == 0: return eq[0], 0
        p = ease(min(1, (t - land[s]) / TICK))
        return [round(a + (b - a) * p) for a, b in zip(eq[s - 1], eq[s])], s

    def strip(t):
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        eqs, s = street(t); target = eq[s]
        for k, (name, cards) in enumerate(hands):
            lead = target[k] == max(target) and target.count(max(target)) == 1
            layer.alpha_composite(plate(name, tuple(cards), eqs[k], lead, s == 3 and target[k] == 0, s == 3 and target[k] == 100),
                                  (SAFE_L + 6, PLATE_Y + k * PLATE_STEP))
        bw, bh = 820, 196; bx = int((SAFE_L + SAFE_R) / 2 - bw / 2); by = 1590 - bh
        bar = Image.new("RGBA", (bw, bh), (0, 0, 0, 0)); d = ImageDraw.Draw(bar)
        d.rectangle((0, 0, bw, bh), fill=BLACK + (235,)); d.rectangle((0, 0, bw, 8), fill=REDA + (255,))
        d.text((24, 34), "✦", font=font(SUIT, 26), fill=REDA, anchor="lm")
        d.text((54, 34), "PokerCreator.ai", font=font(SEMI, 25), fill=WHITE, anchor="lm")
        d.text((bw - 24, 34), event.upper(), font=font(MONO, 22), fill=GRAY, anchor="rm")
        x0 = (bw - (5 * CW + 4 * GAP)) // 2
        for i, x in enumerate(board):
            p = (t - flips[i]) / FLIP
            im = BACK if p < 0.5 else face[x]
            if 0 < p < 1: im = im.resize((max(1, int(CW * abs(math.cos(math.pi * p)))), CH), Image.BICUBIC)
            lift = int(10 * math.sin(math.pi * p)) if 0 < p < 1 else 0
            bar.alpha_composite(im, (x0 + i * (CW + GAP) + (CW - im.width) // 2, 54 - lift))
        layer.alpha_composite(bar, (bx, by))
        return layer

    cap = cv2.VideoCapture(c["stab"]); n_src = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    end = min(end, (n_src - 1) / FPS - t0); dur = end + hold
    pos, f = -1, None
    def frame(i):
        """Frames are only ever asked for in order, so read forward instead of holding the clip in memory."""
        nonlocal pos, f
        while pos < i:
            ok, g = cap.read()
            if not ok: break
            f, pos = g, pos + 1
        return f
    out = c["out"]
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p", out + ".v.mp4"], stdin=subprocess.PIPE)
    for n in range(int(round(dur * FPS))):
        t = n / FPS
        base = Image.fromarray(cv2.cvtColor(frame(min(n_src - 1, round((min(t, end) + t0) * FPS))), cv2.COLOR_BGR2RGB)).convert("RGBA")
        ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        if HD_IM: ov.alpha_composite(HD_IM, (SAFE_L + 6, 196))
        if t < hook_end + 0.2:
            a = 1.0 if t < hook_end else max(0, 1 - (t - hook_end) / 0.2)
            put(ov, H_IM, (SAFE_L + SAFE_R) / 2 + 30, c.get("hook_y", 412), 0.92 + 0.08 * ease(t / 0.2), a)
        if t >= strip_at:
            a = min(1, (t - strip_at) / 0.25)
            S_IM = strip(t)
            ov.alpha_composite(S_IM if a >= 1 else Image.blend(Image.new("RGBA", S_IM.size, (0, 0, 0, 0)), S_IM, a),
                               (0, int(20 * (1 - ease((t - strip_at) / 0.25)))))
        if t >= stamp_at:
            p = t - stamp_at
            put(ov, ST_IM, SAFE_L + 6 + ST_IM.width / 2, PLATE_Y + len(hands) * PLATE_STEP + ST_IM.height / 2,
                1.4 - 0.4 * ease(p / 0.18), min(1, p / 0.1))
        base.alpha_composite(ov)
        ff.stdin.write(np.asarray(base.convert("RGB")).tobytes())
    ff.stdin.close(); ff.wait()
    # original audio (held tail filled with silence) + app SFX, a light grade, loudness for Reels
    sfx = [(0.05, "pop", 0.5), (strip_at, "whoosh", 0.45), (stamp_at, "crowd-ooh", 0.55)]
    sfx += [(t, ["card-flip", "card-flip-2", "card-flip-3"][i % 3], 0.5) for i, t in enumerate(flips)]
    ins = ["-i", out + ".v.mp4", "-i", c["src"]]
    parts = [f"[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim={t0:.3f}:{t0 + end:.3f},asetpts=PTS-STARTPTS,apad[bed]"]; mix = ["[bed]"]
    for k, (t, name, v) in enumerate(sfx):
        ins += ["-i", f"{APP}/assets/sfx/{name}.m4a"]; ms = int(t * 1000)
        parts.append(f"[{k + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume={v},adelay={ms}|{ms}[s{k}]"); mix.append(f"[s{k}]")
    parts.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first,atrim=0:{dur:.3f},"
                 f"afade=t=out:st={dur - 0.8:.2f}:d=0.8,loudnorm=I=-14:TP=-1.5:LRA=11[a]")
    parts.append("[0:v]eq=contrast=1.05:saturation=1.12:gamma=1.02,unsharp=5:5:0.5[v]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *ins, "-filter_complex", ";".join(parts), "-map", "[v]", "-map", "[a]", "-t", f"{dur:.3f}",
                    "-c:v", "libx264", "-profile:v", "high", "-crf", "17", "-preset", "slow", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-movflags", "+faststart", out], check=True)
    os.remove(out + ".v.mp4")
    print("->", out, f"{dur:.1f}s")

if __name__ == "__main__":
    spec = json.load(open(sys.argv[1]))
    for c in spec:
        if sys.argv[2] in ("all", c["id"]): render(c)
