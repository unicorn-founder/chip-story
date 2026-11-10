# Reel recreation pipeline (prototype, 2026-11-06)

Run in order, each takes `<source.mp4> <workdir>` (or just `<workdir>`):

1. `stab.py` – per-segment LK tracking; median plate per segment.
2. `globalreg.py` – register every segment plate onto one table reference (SIFT).
3. `framereg.py` – register every frame directly to that reference. This alone undoes the
   original editor's snap zooms; the raw footage barely moves (~0.1 px/frame).
4. `fitshadow.py` – fit the baked-in board's drop shadow (offset/blur/strength) as a gain.
5. `aiplate.py` – bring Nano Banana clean stills (one per segment, made from `ai/in_<seg>.jpg`)
   back into table coordinates via SIFT outside the repainted areas.
6. `clean.py` – undo shadow, Poisson-blend the AI plate into each segment, inpaint text
   callouts (union of detections over each callout's lifetime), keep moving hands in front
   of the hole-card patch, crop to the locked framing.
7. `intro.py` – smooth-path stabilization for the handheld intro.
8. `export_clean.py` – no-overlay cut with frame-accurate source audio.
9. `render.py` – story edit + app-style runout overlay (board pinned on the felt, standing
   hero cards, action pills, stacked plates) + app SFX.

`segments.py` holds every hand-tuned number: kept time ranges, framings, masks, callout windows.

## Continuous version (matches the original frame for frame)

`reg_all.py` → `clean_all.py` → `cutins.py` → `render2.py`, with every timeline number in `timeline.py`.
Nothing is cut: partial cartoons are filled from the clean plates while the footage keeps
playing, snap-zoom frames are crossfaded, the camera zoom eases in and out (never jumps), and
`cutins.py` then puts the original's cartoon cut-ins back: matte = where the original frame
differs from the table just before/after the cut-in, layered between our board/cards and our
pills/plates (cards go on top during the slow roll, as the original's graphic did). The
full-screen cutaway plays untouched; audio is the original track throughout.

## Chipmon version

`render_chipmon.py` draws the same continuous footage in the app's Chipmon kit: the kit board
pinned on the felt (with a pot tab), nameplates with HP bars, kit bubbles at each seat, original
creature cut-ins on the original's beats (art in `../chipmon-art/`, cut out with `keyart.py`),
a holo card flip for the slow roll, a finishing-move sequence for the full-screen beat, and the
kit's own sound pack. All art is the app's own or new and original.

## Handheld all-in clips (clip1-chipmon.mp4)

`stab_handheld.py` (smoothed path, split at camera switches, correction clamped to a 10% zoom) →
`equity.py` (exact equity per street) → `render_clip_chipmon.py` (screen-space Chipmon overlay:
nameplates with counting equity at the top, kit board at the bottom, creature cut-ins on the equity
swings, DRAWING DEAD on the turn, ELIMINATED stamp, kit sounds). Cut before the camera pans away,
last sharp frame frozen 2.5 s.

## Super-simple Poker Creator reel (heinzelmann-qq-pokercreator.mp4)

Hand read with the backend (`npm run runout:read -- clip.mp4` in apps/backend, dev server on 3001),
hole cards confirmed from zoomed frames, then `render_pc_strip.py`: the app's default strip
(`reel-overlay.tsx` Strip, DEFAULT_STYLE tokens) at the bottom of the safe area, a hook pill that
covers the original caption, the result stamp, original audio + app SFX.
`render_gg_style.py` is the same reel in a GG-style broadcast look (black panels, red accent, bold
white caps): plates stacked at the top, the board bar at the bottom with the PokerCreator.ai mark
top-left. The runout is dealt rather than shown at once: five face-down cards, then the flop, turn
and river flip 3 s apart while each plate's equity counts to the new street (68 → 84 → 23 → 0) and
the red block follows the leader. The board is already on the felt when the clip starts, so the
deal is timed for pacing, not synced to the footage. Deliberately no GGPoker logo or name. Board order fixed to the deal order 9c 6s Qd | Tc | 4c (flop 84% → turn 23% → river 0%).
