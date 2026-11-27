@AGENTS.md

# backend

The pipeline, the public API, and the internal tooling. See the repo root
`CLAUDE.md` for how the five projects fit together and which of the two Supabase
projects you are talking to.

Before touching counting or denominations, read **`../../docs/pipeline.md`** — it
records the current measured accuracy, why each tuned constant holds its value,
and which hypotheses have already been tested and killed. Several plausible
theories about the failure modes are wrong, and re-deriving that is expensive.

- `../../docs/pipeline.md` — the CV pipeline: architecture, constants, measured state
- `../../docs/value-errors.md` — the catastrophic totals: why ~1 photo in 8 comes back
  wildly wrong, and why it is a denomination problem rather than a counting one
- `../../docs/eval.md` — the eval harness: labelling, sweeps, reading the numbers
- `../../docs/api-portal.md` — public API, key auth, metering, quotas

Never change a tuned constant without an eval run. `npm run eval` scores the
labelled set; `npm run eval:sweep` sweeps the segmentation threshold.

## The MP4 export

`/api/reel/render` renders the web editor's exports to MP4 (`src/app/lib/reel-export.ts`):
ffmpeg decodes the clip, the web app's own renderer draws every frame on a Skia
canvas (`@napi-rs/canvas`), ffmpeg (`@ffmpeg-installer/ffmpeg`) encodes and mixes
the sound, and the file goes to `reel-exports`. The renderer in
`src/app/lib/reel-render/` is a **generated copy** of `apps/web/src/lib/reel/`:
edit the web files, then run `npm run sync:renderer` here (`npm run check:renderer`
fails if the copy is stale). The native binaries and fonts reach the function only
through `outputFileTracingIncludes` in `next.config.ts`.

The phone's table replays render their table here too, as a **job** (`job` in the
body): the render outlives the request, because iOS drops the app's connection
as soon as it goes to the background, and its state, video and cancel mark live in
`reel-exports/{uid}/render-jobs/` (`src/app/lib/render-jobs.ts`; `GET ?job=` to
collect, `DELETE ?job=` to cancel). The bucket only takes that JSON once
`supabase/app/migrations/20261125120000_reel_exports_render_jobs.sql` is applied;
without it the render still works while the app stays open, but can't be
collected after the app went away.

## Plans and usage limits

Every AI route and the MP4 export take a use from `ai_usage` (`src/app/lib/usage.ts`)
against the caller's plan (`src/app/lib/plan.ts`). The web studio's server proxy
sends `x-pc-client: web`; anything without it is the phone. Pro is a paid
RevenueCat subscription on either client; on the phone the `chips_story_pro`
entitlement from any source (the free launch grant included) is Pro too.
Everyone else is Free: 2 hand reads and 1 export per account ever (watermarked),
15 Ask messages a day, 2 drawings ever, no new styles. A free user's 429 carries
`upgrade: true`; `POST /api/usage` returns the plan and what's left.

Guests — the web studio's Free plan without an account, Supabase anonymous
users (`isGuest` in `src/app/lib/user-auth.ts`) — are on the `guest` plan: Free's
limits, never looked up in RevenueCat (going Pro makes the account first, so a
guest can't have paid). Outside `usage.ts` they're `free`: `/api/usage` and the
429s say so. All guests together also get `GUEST_READS_PER_DAY` reads and
`GUEST_DRAWINGS_PER_DAY` drawings, counted by `public.guest_reads_today()` and
`public.guest_drawings_today()` (`supabase/app/migrations/20261127130000_web_guests.sql`,
`20261127150000_web_guests_free.sql`); at a cap, or when it can't be counted, a
guest is told Free is paused for today.

Env vars:

- `REVENUECAT_SECRET_API_KEY` — **required in production**: a RevenueCat v1 secret
  key (same as apps/web). Without it, or when RevenueCat is down, everyone is Pro
  (with a warning in the logs), so a missing key silently lifts the free limits.
- `TEAM_PRO_USER_IDS` — Supabase user ids (commas or spaces) that are Pro on both
  clients without paying. Same list as apps/web; a RevenueCat grant alone only
  counts on the phone.
- `FREE_READS` (2), `FREE_EXPORTS` (1), `FREE_ASKS_PER_DAY` (15), `FREE_DRAWINGS`
  (2), `FREE_STYLES` (0) — the Free limits.
- `GUEST_READS_PER_DAY` (200), `GUEST_DRAWINGS_PER_DAY` (200) — what all guests
  together may use in a day; otherwise guests have the Free limits.
- `LIMIT_STYLES_PER_MONTH` (3), `LIMIT_DRAWINGS_PER_MONTH` (30), `LIMIT_ASKS_PER_DAY`
  (200), `LIMIT_REELS_PER_MONTH` (20) — the Pro limits; exports are unlimited.
  The web shows the reel cap as `PRO_REELS_PER_MONTH` in
  `apps/web/src/components/ui/Upgrade.tsx`; change both together.
- `MIXPANEL_TOKEN` — the "Chips Story" project token (the app's
  `EXPO_PUBLIC_MIXPANEL_TOKEN`). Unset, `src/app/lib/mixpanel.ts` sends nothing:
  no reads, exports, Ask, drawings, styles or limits reach Mixpanel.
- `VOICE_MODEL` (`mistral/voxtral-mini-tts-3`), `CAPTION_MODEL` (`elevenlabs/scribe-v2`),
  `VOICE_EXPRESSIVENESS` (3) — voice-overs in the creator's voice (`src/app/lib/voice.ts`).
  A voice-over counts as a drawing; subtitles and a written script as Ask messages.

The `export` kind needs `supabase/app/migrations/20261111150000_ai_usage_export_kind.sql`.
