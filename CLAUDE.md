# Chip Story

Photograph a row of poker chip stacks, get back a chip count and a total value.
Sold two ways: a consumer mobile app, and a key-authenticated HTTP API for
business customers (casinos, tournament organisers, streamers).

The hard part is the computer vision, and it lives in exactly one place —
`apps/backend/src/app/lib/count-pipeline.ts`. Read `docs/pipeline.md` before
changing anything about counting or denominations; it records what has been
measured and, more usefully, what has already been ruled out.

## Layout

Five independent apps under `apps/`, plus shared docs, migrations, tools and
marketing at the root. No shared package, no monorepo tooling — each app has its
own `package.json` and deploys separately.

| Dir | What | Deploy |
| --- | --- | --- |
| `apps/backend/` | The pipeline, the public API, and internal tooling | `api.chipsstory.com` |
| `apps/portal/` | Developer dashboard: API keys, usage, docs, playground | `portal.chipsstory.com` |
| `apps/landing/` | Marketing, privacy, terms, support | `chipsstory.com` |
| `apps/mobile/` | Expo/React Native mobile app | App Store / Play |
| `apps/web/` | The creator studio in a browser: hand reels, editor, export, tournaments, brand kit | `app.pokercreator.ai` |
| `docs/` | Pipeline, eval, value-error and API docs; `STATUS.md` | — |
| `supabase/app/`, `supabase/portal/` | Migrations, one folder per Supabase project (below) | applied by hand |
| `tools/` | `roboflow/` training-set upload scripts, the Apple OAuth key generator | not deployed |
| `marketing/` | App Store screenshots and the on-device onboarding shots | — |

Two folders are generated copies of the web's reel renderer
(`apps/web/src/lib/reel/`), checked in because there is no shared package:
`apps/backend/src/app/lib/reel-render/` (`npm run sync:renderer` there) for the
MP4 export, and `apps/mobile/lib/replay/web/` with the WebView player
`apps/mobile/lib/replay/player-html.ts` (`npm run sync:replay` there) for table
replays on the phone. Edit the web files, then run both.

`apps/backend/` is the only one with heavy dependencies (sharp, Roboflow, the AI
SDK). `apps/landing/`, `apps/portal/` and `apps/web/` carry nothing beyond Next and Supabase —
keep it that way; the split exists so the marketing site does not drag an image
stack behind it. The one exception is `@vercel/analytics` in `apps/landing/` and
`apps/web/` (visitor counts and custom events, no dependencies of its own;
disclosed under "Website visits" in the privacy policy, which lists every
studio event, so add new ones there). The studio's events are one typed list in
`apps/web/src/lib/analytics.ts`.

## Two Supabase projects — the thing that bites

There are **two**, and which one you reach is decided purely by which client you
import. Nothing in the type system stops you crossing them.

| Client | Project | Holds |
| --- | --- | --- |
| `lib/supabase.ts` → `getSupabaseAdmin()` | **Chip Story App** (`tjadjjtogvjmjmaltyqd`) | `events`, `event_chips`, `stack_snapshots`, `chip_test_cases`, `eval_*` |
| `lib/supabase-portal-admin.ts` | **Chip Story API Portal** (`bapjasproxdorykaqxjq`) | `api_organizations`, `api_keys`, `api_usage`, quotas |

Both use the service-role key and bypass RLS, so they are server-only. Never
import either into a client component.

## Where the docs are

- `docs/pipeline.md` — the counting pipeline, its tuned constants, the
  current measured accuracy, and the hypotheses that have already been tested
  and killed. **Start here for any CV work.**
- `docs/eval.md` — the evaluation harness: how to label images, run
  sweeps, and read the numbers without fooling yourself.
- `docs/api-portal.md` — the public API, key auth, metering, quotas.
- `docs/value-errors.md` — why about one photo in eight comes back with a wildly
  wrong total.
- `docs/STATUS.md` — where things live and what's in flight.
- `apps/backend/AGENTS.md` — Next.js 16 warning. It is not the Next.js you know; read
  `node_modules/next/dist/docs/` before writing route or page code.

## Commands

All from `apps/backend/`:

```bash
npm run dev            # the only server anything else talks to
npm run eval           # sweep the labelled image set, score it
npm run eval:framing   # measure the strict framing gate
npm run eval:sweep     # sweep the segmentation confidence threshold
```

Internal surfaces, both gated by a shared secret in the `x-eval-key` /
`x-review-key` header:

- `/eval` — the measurement harness (label images, run sweeps, read diagnostics)
- `/review` — operator triage of live snapshots from the mobile app

## Operational gotchas

**`REVIEW_SECRET` in `apps/backend/.env.local` has an unbalanced opening quote.** The
`"` is part of the value. dotenv only strips a quote pair when the value both
opens and closes with one, so the server reads it with the quote included and
anything authenticating against it must too. `scripts/eval-run.mjs` replicates
this rule deliberately — do not "fix" it in one place only.

**A failing AI Gateway looks like a well-behaved pipeline.** OCR runs through
Vercel's AI Gateway; when its credit runs out every call returns HTTP 402. That
used to be swallowed into a `null` indistinguishable from "the model declined to
read", so every stack fell through to colour matching and the response looked
normal while accuracy quietly collapsed. Now `CountResult.ocr` reports
`{attempted, read, abstained, failed}`, the server logs a `DEGRADED` line, and
`/api/v1/count` returns a `degraded` block. **If denomination accuracy ever falls
off a cliff, check `ocr.failed` first.**

**`/api/chips/count` is internal and unauthenticated.** It takes an `eventId` and
reads denominations from `event_chips`. `/api/v1/count` is the public one: API
key, inline denominations, metered, and it applies the strict framing check.

**Images must live in our own Supabase Storage.** Both count routes reject any
other host.

## Repo hygiene

`AuthKey_*.p8` and `client_secret_*.json` sit in the repo root and are
gitignored (`.gitignore:121`, `:124`). They are real credentials — do not commit
them and do not paste their contents anywhere.

Lint is not clean repo-wide. In `apps/backend/src/app/`, `lib/referenceColor.ts`,
`api/chips/analysis/*`, `api/chips/count/test/` and
`api/chips/stacks/[snapshotId]/counts` carry pre-existing errors. New code
should lint clean; do not treat existing noise as a regression you caused.

`/review` and `/eval` both emit a React hydration warning in dev. It predates
the eval tooling and reproduces on `/review`, which has not been touched.
