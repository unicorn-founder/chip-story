# Source time ranges (seconds) kept from the reel: every stretch with no cartoon cutaway.
SEGMENTS = [
    ("intro", 0.30, 3.90),
    ("flop", 6.70, 8.80),
    ("flopbet", 11.90, 14.30),
    ("turn", 19.00, 22.20),
    ("river", 24.40, 33.30),
    ("shove", 36.75, 41.00),
    ("call", 44.50, 48.80),
    ("win", 62.00, 66.20),
]
FPS = 30
W, H = 1080, 1920

# Locked output framing per segment, in global (table reference) pixels: x0, y0, width.
# Height is width * 16/9. "wide" is covered by every frame of those segments; turn and
# river were punched in by the original editor, so they only cover the tighter window.
WIDE = (45, 80, 985)
TIGHT = (123, 216, 834)
FRAMING = {"flop": WIDE, "flopbet": WIDE, "turn": TIGHT, "river": TIGHT, "shove": WIDE, "call": WIDE, "win": WIDE}

def crop_matrix(framing):
    import numpy as np
    x0, y0, w = framing
    s = W / w
    return np.array([[s, 0, -x0 * s], [0, s, -y0 * s], [0, 0, 1.0]])

# Baked-in graphics of the original edit, in global pixels.
BOARD_POLY = [(70, 1095), (215, 830), (590, 715), (630, 715), (1000, 820), (912, 972), (600, 948), (278, 1068)]
HOLE_BOX = (526, 1233, 804, 1418)  # cards plus their dark backing and shadow
SHOWN_BOX = (440, 475, 645, 630)         # villain's 5-5 graphic, from SHOWN_FROM on
SHOWN_FROM = 46.9
# Text callouts: (segment, region x0,y0,x1,y1, t0, t1). Detection runs only inside these.
LABELS = [
    ("flopbet", (280, 590, 1000, 810), 11.9, 12.8),
    ("flopbet", (0, 590, 420, 980), 11.9, 12.8),
    ("flopbet", (90, 1080, 960, 1300), 11.9, 15.6),
    ("flopbet", (0, 640, 330, 1070), 13.9, 15.6),
    ("turn", (280, 590, 1000, 810), 19.0, 21.6),
    ("turn", (90, 1080, 960, 1300), 20.3, 22.4),
    ("river", (280, 590, 1000, 810), 24.0, 26.2),
    ("river", (90, 1080, 960, 1300), 24.0, 25.0),
    ("river", (280, 590, 1000, 810), 32.5, 33.3),
    ("shove", (90, 1080, 960, 1300), 36.75, 41.0),
    ("call", (280, 590, 1000, 810), 47.7, 48.8),
    ("win", (150, 850, 940, 1010), 62.6, 66.2),
]

# The hole-card graphic's shadow and dark backing reach this far past HOLE_BOX: the AI patch
# covers it all, so its blend border sits on unshadowed felt.
HOLE_MARGIN = 26

# Callouts too faded to detect on any frame: paint out their known footprint (segment, rect, t0, t1).
GHOSTS = [("river", (270, 1110, 810, 1225), 24.4, 25.2)]
