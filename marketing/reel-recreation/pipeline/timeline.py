"""Everything the continuous version needs to know about the original's timeline, in
source seconds. The output is the source frame for frame (66.2 s); nothing is cut."""

INTRO_CUT = 0.73          # the original's own cut: wide table shot -> hands
TRANSITION = (4.0, 5.0)   # the original's blur transition into the table: passed through
TABLE = (5.0, 55.9)
FULLSCREEN = (55.9, 62.0) # full-screen cartoon: no footage under it; held clean plate instead
WIN = (62.0, 66.23)

# Partial cartoon overlays: (t0, t1, rect in global table px). The footage keeps running;
# only this area is filled from the clean plate.
CARTOONS = [
    (5.00, 6.50, (580, 760, 1080, 1920)),
    (9.15, 11.90, (240, 950, 1080, 1920)),
    (16.65, 19.15, (90, 850, 1080, 1920)),
    (22.75, 24.35, (140, 140, 990, 840)),
    (33.55, 36.70, (0, 1090, 1080, 1920)),
    (48.85, 54.05, (0, 1050, 1080, 1920)),
    (54.00, 55.90, (140, 0, 1080, 1010)),
]

# Clean plates (one Nano Banana repaint per stretch of the hand), crossfaded at the seams.
PLATES = [("flop", 5.0, 11.0), ("flopbet", 11.0, 16.0), ("turn", 16.0, 23.5), ("river", 23.5, 35.0),
          ("shove", 35.0, 43.5), ("call", 43.5, 66.3)]

TOP, LEFT, HERO_R = (280, 590, 1000, 810), (0, 590, 420, 1060), (90, 1080, 960, 1300)
# Text callouts to remove: (rect where they sit, t0, t1). Detected by colour, merged over the window.
CALLOUT_WINDOWS = [
    (TOP, 5.0, 6.7), (LEFT, 5.0, 6.7), ((90, 1080, 960, 1380), 5.0, 6.7),      # $200 x4
    (TOP, 8.9, 12.8), (LEFT, 8.9, 12.8),                                      # CHECK x3
    (HERO_R, 11.9, 15.6), (LEFT, 13.9, 16.0),                                 # BET $500, FOLDs
    (TOP, 15.8, 18.2),                                                        # CALL $500
    (TOP, 19.0, 21.6), (HERO_R, 20.3, 25.2),                                  # CHECK, BET $1,600
    (TOP, 24.3, 26.4), (TOP, 32.5, 34.2),                                     # CALL $1,600, CHECK
    (HERO_R, 35.3, 41.0),                                                     # ALL IN
    (TOP, 47.7, 49.6),                                                        # CALL $6,400
    ((240, 640, 820, 760), 51.3, 55.9),                                       # subtitle
    ((150, 850, 940, 1010), 62.6, 66.23),                                     # WIN
]
GHOSTS = [((270, 1110, 810, 1225), 24.3, 25.2),   # too faded to detect: known footprint
          ((250, 655, 830, 745), 51.3, 55.9)]      # thin subtitle with no outline
# Full-frame fills for cartoon areas: the turn repaint doubled the ladybug, so that stretch
# borrows the river repaint (same punched-in framing, same table).
FULL_FROM = {"turn": "river"}

# The slow-roll cut-ins: the original drew its hole-card graphic on top of these cartoons,
# so ours stands on top there too; in every other cut-in the cartoon covers the cards.
CARDS_OVER_CUTIN = (48.85, 54.05)
