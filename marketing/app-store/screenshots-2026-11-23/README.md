# App Store screenshots, 2026-11-23

Seven listing screenshots in the Poker Creator look (dark canvas, violet glow,
Schibsted Grotesk), replacing the 2026-10-25 Chips Story set. They lead with
hand reels and keep stack tracking as the last one.

| # | File | Overline | Headline | Screen |
|---|---|---|---|---|
| 1 | `01-reel.png` | AI hand reels | Film the hand. / AI makes the reel. | Hand reel editor, Poker Creator preset (plates and board), on the flop |
| 2 | `02-read.png` | Reads your clip | Every card, read / from the video. | Check the read (9/9 cards) |
| 3 | `03-style.png` | Your style | Make every reel / look like you. | Style → Presets, Poker Creator picked |
| 4 | `04-replay.png` | Table replays | No clip? Just / tell the hand. | Table replay in the editor, river |
| 5 | `05-check.png` | Nothing hidden | It fills the gaps. / You check them. | Check the hand (the built-in example, villain K♣10♣) |
| 6 | `06-brand.png` | Your brand | Every reel ends / on your channel. | End card editor, no kit, violet button |
| 7 | `07-stack.png` | Stack tracking | Snap your stack / at every break. | Live, stats tab (demo WSOP event) |

- `listing-6.9in/` 1320x2868, `listing-6.5in/` 1284x2778 and `listing-6.3in/`
  1206x2622, RGB PNG, all composed from the same captures. No iPad set: the app
  has `supportsTablet: true`, so the listing still needs 13" iPad shots.
- `raw-iphone17promax/` the simulator captures; `extra-tell-hand.png` (Tell the
  hand with the example typed in) is spare.
- Copy and order live in `listing.json`. No copy mentions vlogs, Instagram or
  TikTok.

## Making them again

1. A screenshot-mode bundle: `mobile-screenshots` in `.claude/launch.json`
   (Metro on 8082), or `mobile-screenshots-8083` when another session holds
   8082. On a second simulator, point the dev build at it with
   `xcrun simctl spawn <udid> defaults write com.chipstory.app RCT_jsLocation localhost:8083`.
2. These were taken on the iPhone 17 Pro Max simulator (iOS 26.4) with the dev
   build copied from the iPhone 17 Pro one, plus that simulator's documents,
   caches and AsyncStorage (the hand drafts and their clip frames). The copy
   was then signed out (the Supabase token removed from AsyncStorage) so no
   edit could sync back to the test account. The creator profile and the
   drafts' badges were set to `@yourhandle` with a "YH" avatar and the brand
   colours to violet, and the test style "Q" renamed "My style". The reel uses
   the Poker Creator preset with no kit, its overlay separated into player
   plates and a board. Never the Chipmon kit: Felix finds it ugly (2026-11-23).
3. Reels open with `chipstory://hand/editor` after writing a draft id to
   `Documents/hand-drafts/current`; everything else is a screenshot-mode deep
   link (`apps/mobile/services/screenshot-mode.ts`) and a few taps. Capture
   with `xcrun simctl io <udid> screenshot --type=png <file>`.
4. Compose:

   ```bash
   python3 -I compose.py listing.json raw-iphone17promax . <dir with SchibstedGrotesk_700Bold.ttf and GeistMono_500Medium.ttf>
   ```

   Both fonts are in `apps/mobile/node_modules/@expo-google-fonts/`. The
   status bar (9:41) and the Dynamic Island are drawn on; the captures have
   none.

Avoided on purpose: clips whose felt shows a casino's logo (the King's clips),
clips with another creator's handle burned in, and the screenshot-mode stack
photo (`assets/images/onboarding-stacks.jpg`, King's felt), which rules out
the camera, story and timeline screens until there's a clean demo photo.
