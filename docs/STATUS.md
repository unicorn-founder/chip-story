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
| Supabase | **Chip Story App** `tjadjjtogvjmjmaltyqd` (migrations `supabase/app/migrations`) and **Chip Story API Portal** `bapjasproxdorykaqxjq` (migrations `supabase/portal/migrations`). |
| Docs | `docs/pipeline.md`, `docs/value-errors.md`, `docs/eval.md`, `docs/api-portal.md` (code paths in them are relative to `apps/backend/`). |
| Tools | `tools/roboflow` (training-set uploads), `tools/generate-apple-oauth-key.rb`. |
| Marketing | `marketing/app-store` — the 2026-10-25 listing screenshots and on-device onboarding shots, with the scripts that made them. |

## How to run

- `npm run dev --prefix apps/backend` (3001), `--prefix apps/portal` (3002),
  `--prefix apps/landing` (3000); the same three are in `.claude/launch.json`.
- Mobile: from `apps/mobile`, `npx expo run:ios`.

## Layout change, 2026-11-03

The projects moved from the root into `apps/` (`backend/` → `apps/backend/`,
`portal/` → `apps/portal/`, `site/` → `apps/landing/`, `app/` → `apps/mobile/`),
`backend/docs/` into `docs/`, `backend/supabase/migrations/` split into
`supabase/app/` and `supabase/portal/`, and `roboflow/` into `tools/`. Each
Vercel project's Root Directory has to point at its new `apps/…` folder.
