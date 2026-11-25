# Chip Story — status

Last updated 2026-11-03. **Read this first in a new session**, then the root
`CLAUDE.md` (the two Supabase projects, operational gotchas).

## Where things live

| What | Where |
|---|---|
| Repo | `~/Developer/chip-story` |
| Backend | `apps/backend` — the counting pipeline (`src/app/lib/count-pipeline.ts`), `/api/v1/count` (public, key-authenticated), `/api/chips/*` (internal, used by the app), `/eval` and `/review`. Scripts in `scripts/`, run with `npm run eval*`. Deploys to `api.chipsstory.com`. |
| Portal | `apps/portal` — API keys, usage, docs, playground. Deploys to `portal.chipsstory.com`. |
| Landing page | `apps/landing` — marketing, privacy, terms, support. Deploys to `chipsstory.com`. |
| Mobile app | `apps/mobile` — Expo / React Native, Expo Router (`app/`). |
| Web app | `apps/web` — the creator studio in a browser (Studio, reels and the editor with in-browser rendering, tournaments, brand kit, settings, sign-up and checkout), designed first on the Figma page "Web app — Studio (draft)". Same Supabase project and accounts as the phone, gated on the RevenueCat entitlement. Needs `supabase/app/migrations/20261110120000_web_studio.sql` and, for the end card editor (`/end-card`), `20261111090000_end_card_design.sql` applied; a tournament's Post from today card (and the strip on Home's live card), Home's Last 7 days and the Reels library's images all read the Stack stories and Stack updates made from tournaments from `20261124120000_event_stills.sql` (table, private `stills` bucket, account deletion; applied 2026-11-24, the upload-to-library flow not yet tried on a real account). Feature flags in `src/lib/flags.ts` (templates, direct posting, send to phone, tournament recaps: all off). Live at `app.pokercreator.ai` (Vercel); setup in `apps/web/README.md`. |
| Supabase | **Chip Story App** `tjadjjtogvjmjmaltyqd` (migrations `supabase/app/migrations`) and **Chip Story API Portal** `bapjasproxdorykaqxjq` (migrations `supabase/portal/migrations`). |
| Docs | `docs/pipeline.md`, `docs/value-errors.md`, `docs/eval.md`, `docs/api-portal.md` (code paths in them are relative to `apps/backend/`). |
| Tools | `tools/roboflow` (training-set uploads), `tools/generate-apple-oauth-key.rb`. |
| Marketing | `marketing/app-store` — the current Poker Creator listing screenshots (`screenshots-2026-11-23`, 6.9", 6.5" and 6.3", with how they were made), the iOS 27 header and search result assets (`creative-assets-2026-11-24`), the older Chips Story set and on-device onboarding shots from 2026-10-25, with the scripts that made them. |

## How to run

- `npm run dev --prefix apps/backend` (3001), `--prefix apps/portal` (3002),
  `--prefix apps/landing` (3000), `--prefix apps/web` (3003); the same four are
  in `.claude/launch.json`.
- Mobile: from `apps/mobile`, `npx expo run:ios`.

## Layout change, 2026-11-03

The projects moved from the root into `apps/` (`backend/` → `apps/backend/`,
`portal/` → `apps/portal/`, `site/` → `apps/landing/`, `app/` → `apps/mobile/`),
`backend/docs/` into `docs/`, `backend/supabase/migrations/` split into
`supabase/app/` and `supabase/portal/`, and `roboflow/` into `tools/`. Each
Vercel project's Root Directory has to point at its new `apps/…` folder.

## Open: bring the app in line with the site

The landing page (`apps/landing`) was redesigned on 2026-11-03 for the rebrand to
**Poker Creator**. The app hasn't followed yet. When it does, change:

- **Palette:** drop the green-tinted "night felt" colours for the site's
  neutral ones, with lime as the only accent. In
  `apps/mobile/constants/design.ts`: canvas `#0A0A0A`, sunken `#050505`,
  surface `#121212`, raised `#1A1A1A`, text `#F5F5F5`, secondary `#A3A3A3`,
  tertiary `#6E6E6E`, lime `#D4E815` unchanged. Also drop the felt and lamp
  gradients. Source of truth: `apps/landing/src/app/globals.css`.
- **Type:** Schibsted Grotesk for headings and text instead of Instrument Serif
  and Geist; Geist Mono stays for numbers.
- **Name:** "Chips Story" → "Poker Creator" in the app, the store listing, and
  the overlay of generated hand reels (the sample reel on the site still shows
  "Chips Story").

## In flight: sync between the phone and the web studio

The same account sees the same brand kit, saved styles and hand reels on
both, with Supabase as the source of truth. Step 1 is in: the migration
`supabase/app/migrations/20261117120000_sync.sql` (applied; without it the
web keeps saved styles in the browser and the phone skips them), the web's saved
styles in `reel_styles` (`apps/web/src/components/editor/my-styles.ts`), and the
phone's profile and styles syncing through `apps/mobile/lib/sync/brand.ts`
(ships in the build after 11). Step 3, the reel library: the phone pushes its
drafts to `reel_drafts` in its own model (`doc_format` 'mobile-1') and its
exports to `reel-exports` (`apps/mobile/lib/sync/reels.ts`); both apps list
every reel; deletes are tombstones (`deleted_at`). Step 4, editing either way:
each app converts the other's reels (`apps/web/src/lib/reel/from-mobile.ts`,
`apps/mobile/lib/sync/from-web.ts`) and saving makes the row its own format.
Converted layers carry a `peer` fingerprint and each side keeps the other's
base, so an untouched round trip is lossless and only edited layers are laid
out again. The web refuses a save if the phone changed the reel after it was
opened; the phone keeps its edits as a copy only when it really edited (a
content fingerprint, not housekeeping like clip uploads). Tombstones are purged
after 30 days by a pg_cron job (`20261117180000_purge_sync_tombstones.sql`,
applied); a phone that hasn't synced for 25 days compares with the live rows. The
phone honours the web brand kit's end card and badge switches. Agreed choices: full
two-way sync, the phone uploads every export, deleting a reel keeps its clip,
and a brand that differs on the first sync is asked about in the app.

## In flight: table replays ("Tell the hand"), web first

A hand reel without a clip (Figma page "Table replay — tell a hand (draft)").
On the web: the Studio home's new-reel card has a "Tell the hand" tab; the
backend reads the words into only what was said (`/api/hand/replay`), and
`apps/web/src/lib/reel/replay.ts` fills in and lists every assumption, plays
the hand and draws the table where render.ts would draw the clip (stage,
preview and server export alike; `replay.ts` is in the renderer sync list).
A replay is the action only: the coach (Review mode, a note per street and a
verdict card) was removed on 2026-11-23, with `/api/hand/coach`; replays saved
in Review mode now play as the action alone. The Table tool (a replay's Style and
Players tools) changes the felt, rail, room, plates, colours, cards, names and
each moment's sound; felts, rooms and card backs can be drawn with Nano Banana
(`/api/hand/image` looks felt, cardback, room) or taken from a style kit.
Reading a hand costs one Ask message; a drawing is a drawing.

On the phone: Add sheet → Tell a hand (`app/hand/tell.tsx`: type it, or hold
the mic and it's written down by `/api/voice/transcribe`), Check the hand
(`app/hand/told.tsx`, every assumption with Change), then Make the replay
opens it in the same hand editor as a filmed reel (`app/hand/editor.tsx`):
texts, stickers, sounds, voice-overs with subtitles, the end card, Ask and
the export all work on it. A replay is a hand draft whose clip is virtual
(`lib/replay/draft.ts`: `HandDraft.replay`, no file, the replay's length);
the preview draws the table where the clip would play, with a generated copy
of the web's replay and renderer modules (`apps/mobile/lib/replay/web/`) in a
WebView (`components/replay/replay-table.tsx`, `lib/replay/player-html.ts`)
that follows the playhead. Its own tools replace the read-based ones: Hand
(back to Check the hand), Table, Players, and the table's sounds on one track
row. The table's sounds are ordinary sound layers (`replay-…`) laid out again
from the replay whenever it changes. Export has
the backend render the table alone (`/api/reel/render`, `tableDoc`), then
lays the reel over it on the phone as for any clip. Sync carries the replay
in the row's `doc.replay` both ways (a 'mobile-1' row from the phone, the
web's `from-mobile.ts` lays its sounds out the web's way), so phone, web and
export draw the same frames.
Edit the web files, then run `npm run sync:replay` in apps/mobile.

Not done yet: saving a table look as a style (and syncing it to the phone),
photos on seats, drawn sound packs, Ask knowing
about replays, and the table drawn in the phone's language (it's English, as
the web's renderer draws it).

## In flight: voice-overs in your own voice, with subtitles (web first)

Audio → In your voice in the web editor (`components/editor/VoicePanel.tsx`).
The creator reads a short passage once and ticks "This is my own voice"; the
backend keeps the WAV privately (`voice-samples/{user}/sample.wav` plus
`consent.json`, service role only) and every voice-over is cloned from it on
the spot by Mistral's Voxtral TTS through the AI Gateway (`refAudio`; nothing
kept or trained at Mistral). `expressiveness` must be set (3; 2 sounded robotic on a real voice): without it the
clone ignores the sample's voice. ElevenLabs Scribe then times every word, and
the words ride on the audio layer (`sound.words`), drawn as subtitles by
render.ts `drawCaptions` (stage, preview and export) and dragged like text.
"Write it for me" writes the script from the hand (`/api/voice/script`, an Ask);
a voice-over is a drawing (`/api/voice/speak`); Add subtitles on any recorded
voice-over is an Ask (`/api/voice/captions`). Disclosed under "Your voice" in
the privacy policy.

Needs `supabase/app/migrations/20261123120000_voice.sql` applied for account
deletion to take the voice and voice-overs (the backend makes the bucket
itself). Not done yet: the phone app, editing subtitle words, syncing a
replay's voice-over to its streets.

## Open: one subscription across web and app

Web checkout (RevenueCat Web Billing) is built and half set up: the Poker Creator
Stripe account is linked, and the web products (`poker_creator_pro_yearly` $79.99
with a one-month trial, `poker_creator_pro_monthly` $9.99) sit in `chips_story_pro`
and the `default` offering, and the purchase link is in `.env.local` (one link,
`?package_id=` picks the plan). Still open: its success redirect to
`https://app.pokercreator.ai/welcome`, the same three `NEXT_PUBLIC_RC_*` variables
on Vercel, and a sandbox test purchase. Before it ships,
the mobile app needs three small changes so web subscribers can use it: manage the
subscription through `customerInfo.managementURL`, name the right store in the
cancel copy, and a plain "Already subscribed on the web? Sign in" on the paywall.
Setup that must hold (same RevenueCat project and entitlement, signed-in checkout
only, Apple Services ID grouped with the app's App ID) and the reasoning are in
`apps/web/README.md` → "One subscription on the web and in the app".
