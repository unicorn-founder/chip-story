# Chip Story

Photograph a row of poker chip stacks, get back a chip count and a total value.
Sold two ways: a consumer mobile app, and a key-authenticated HTTP API for
business customers.

## Read this first

[`docs/STATUS.md`](docs/STATUS.md) — where things live and how to run them.
[`docs/pipeline.md`](docs/pipeline.md) — the counting pipeline, before any
computer-vision work.

## Sub-projects

| Directory | What it is |
|---|---|
| `apps/backend/` | The pipeline, the public API (`api.chipsstory.com`) and the internal `/eval` and `/review` tools. Next.js 16 |
| `apps/portal/` | Developer dashboard: API keys, usage, docs, playground (`portal.chipsstory.com`). Next.js 16 |
| `apps/landing/` | Marketing site, privacy, terms, support (`chipsstory.com`). Next.js 16 |
| `apps/mobile/` | The app. Expo + React Native |
| `supabase/` | Migrations, `app/` and `portal/` — one per Supabase project |
| `docs/` | Pipeline, eval harness, value errors, public API |
| `tools/` | Roboflow upload scripts, the Apple OAuth key generator |
| `marketing/` | App Store screenshots and onboarding shots |
