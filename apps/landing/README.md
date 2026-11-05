# PokerCreator.ai — marketing site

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

Tailwind stayed behind in `apps/backend/`, where `/review` actually uses it. The
landing page styles itself with a CSS module (`src/app/home.module.css`), the
nav and footer with `src/components/chrome.module.css`, and the legal and
support pages with inline style objects.

## Design

The colours are the app's ("night felt, lime spots, lamp light",
`apps/mobile/constants/design.ts`), as CSS variables in `globals.css`. The type
is Schibsted Grotesk for headings and text and Geist Mono for code and the
numbers inside product mockups, both self-hosted via `next/font/google` in the
root layout. Reference them as `var(--display)`, `var(--sans)` and
`var(--mono)`: `next/font` generates hashed family names, so a literal family
name would silently fall through to the next one in the stack.

There is a light mode (the default, whatever the visitor's system setting) and
a dark mode, chosen with the toggle in the nav. The choice is stored in
`localStorage` and applied before first paint by an inline `next/script` in the
root layout.
Everything themes through the CSS variables, the legal pages included. Lime
stays the fill colour in both modes, while lime used as text or a thin line goes
through `--accent-ink`, which is olive on white. The product mockups (hand
editor, reel, code sample) carry the global `dark-island` class and stay dark in
both modes.

Headings are single-weight, sentence-case grotesk. The page deliberately avoids
serif headlines with a coloured italic phrase and mono uppercase labels over
every section; those read as a generated template.

The phone screens in `public/screens/` are the App Store screenshots
(`marketing/app-store/screenshots-2026-10-25/raw-iphone13pro`), resized to
1200px tall JPEGs; `stacks.jpg` is the chip stacks cropped out of
`29-story.png` without its overlays. The hand editor and runout frames are
drawn in HTML. Only AI hook and caption ideas are marked "Coming soon".

## Share card

`src/app/opengraph-image.jpg` and `twitter-image.jpg` (with `.alt.txt` files)
are the 1200×630 preview WhatsApp, iMessage, Slack and X show for every page.
It's the light brand with the turn from the sample hand reel; the reel's
"Chips Story" overlay label is covered with "PokerCreator.ai". `metadataBase` in
the root layout makes the image URL absolute (`https://chipsstory.com/…`), which
messaging apps require; in `next dev` it points at localhost instead. WhatsApp
caches previews per URL, so a changed image can take a while to show.

## Structure

| Route | Type | Notes |
| --- | --- | --- |
| `/` | Server | Landing page. Scroll reveals are CSS scroll-driven animations; the hand reel and the theme toggle are the only client components. |
| `/privacy` | Server | Static prose. |
| `/terms` | Server | Static prose. |
| `/support` | Client | Holds form state, so its `metadata` lives in `support/layout.tsx`. |

Internal navigation uses `next/link`; the pages previously used raw `<a href="/">`,
which forced a full document reload on every legal-page hop.

`react/no-unescaped-entities` is switched off in `eslint.config.mjs` — these are
prose pages full of apostrophes and quoted phrases, React escapes them correctly
at render time, and the alternative is ~30 `&rsquo;` entities in copy that
non-engineers edit.
