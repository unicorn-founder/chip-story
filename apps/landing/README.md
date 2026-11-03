# Chips Story — marketing site

The public landing page plus privacy, terms and support. Deploys to
**chipsstory.com**.

```bash
npm install
npm run dev      # http://localhost:3000
```

Port 3000, alongside `apps/backend` on 3001 and `apps/portal` on 3002.

## What's deliberately absent

No Supabase, no environment variables, no API routes, no Tailwind. Four static
pages that render the same HTML for everyone. That is the whole point of pulling
them out of `apps/backend/`: this app cannot take the API down, and it can be
redeployed mid-tournament without touching anything that counts chips.

Tailwind stayed behind in `apps/backend/`, where `/review` actually uses it — these
pages style themselves with inline style objects (one `className` across all
four, and it's a local prop).

## Fonts

Outfit is self-hosted via `next/font/google` in the root layout. Previously each
of the four pages injected its own `<link>` to Google Fonts, so a visitor moving
between them paid a render-blocking third-party request every time.

Because `next/font` generates a hashed family name, the inline styles reference
`var(--font-outfit)` rather than the literal `'Outfit'` — a plain `'Outfit'`
would silently fall through to the next family in the stack.

## Structure

| Route | Type | Notes |
| --- | --- | --- |
| `/` | Server + client islands | Landing page. Scroll-reveal sections are client components. |
| `/privacy` | Server | Static prose. |
| `/terms` | Server | Static prose. |
| `/support` | Client | Holds form state, so its `metadata` lives in `support/layout.tsx`. |

Internal navigation uses `next/link`; the pages previously used raw `<a href="/">`,
which forced a full document reload on every legal-page hop.

`react/no-unescaped-entities` is switched off in `eslint.config.mjs` — these are
prose pages full of apostrophes and quoted phrases, React escapes them correctly
at render time, and the alternative is ~30 `&rsquo;` entities in copy that
non-engineers edit.
