# App Store header and search result assets, 2026-11-24

The two creative assets iOS 27 and iPadOS 27 show on the App Store: the
product page header and the search results card. Same look as the 2026-11-23
screenshots (dark canvas, violet glow, Schibsted Grotesk) and the plain Poker
Creator reel style, never Chipmon.

| File | Placement | Size | Text |
|---|---|---|---|
| `header-3840x1646.png` | Product page header | 3840x1646 (21:9) | AI hand reels / Every hand, ready to post. |
| `search-results-3840x2560.png` | Search results | 3840x2560 (3:2) | AI hand reels / Film the hand. AI makes the reel. |

Both are RGB PNG with no alpha channel. The key art is a fan of three real reel
frames from the app: the hook ("Down to 7% and still won it"), the flop with both
hands and their equity, and a table replay. Blurred reel frames and glows fill
the canvas outside the safe area. `preview-safe-areas.png` shows both with the
safe area outlined in red.

## Apple's specs

From App Store Connect Help, "Creative assets specifications", and Apple's
"App Store asset best practices", read 2026-11-24:

- Header: 21:9, exactly 3840x1646, PNG only. Art safe area 1646x661 at (1097, 493).
- Search results: 3:2, 1920x1280 to 3840x2560, JPEG or PNG. Art safe area (at
  3840x2560) 2168x1030 at (836, 765).
- Universal (one image for both): 16:9, 5244x2950, PNG, safe area 1402x962 at
  (1921, 660). Not made; the two separate assets above replace it.
- No alpha or transparency. Key characters, text and talent stay inside the
  safe area; background art may run to the edges.
- Content: a short phrase, localised; no logos of other platforms or stores, no
  prices, discounts, URLs, awards or Apple recognitions.
- Shown on iOS 27 and iPadOS 27 and later. A tracker said App Store Connect
  still marked them "Coming soon" in late September 2026, so check that the
  upload fields are there.

## Making them again

```bash
python3 -I compose.py reel-frames . <dir with SchibstedGrotesk_700Bold.ttf and GeistMono_500Medium.ttf>
```

Add `--guides` (and another output dir) for the safe-area outlines.
`reel-frames/` holds 9:16 crops of the reel preview from
`../screenshots-2026-11-23/raw-iphone17promax/`: `hook.png` from
`03-style-kit.png`, `flop.png` from `01-reel-editor.png`, `replay.png` from
`04-replay.png` (all at (252, 342)–(1068, 1794)), and `endcard.png` from
`06-end-card.png` (used blurred in the background only). Copy and safe areas
are at the top of `compose.py`.

English only for now: Apple asks for the text to be localised for every
language the listing supports.
