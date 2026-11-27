# Poker Creator — web app

The consumer app in a browser, at **app.pokercreator.ai**. It signs into the same
Supabase project as the mobile app (**Chip Story App**, `tjadjjtogvjmjmaltyqd`), so a
phone account, its events and its stacks show up here unchanged, and it honours a
subscription bought in the App Store or Google Play.

PokerCreator.ai as a desktop creator studio: drop a hand clip, the backend reads the
cards, you edit the reel, export it and post it. Tournaments, the brand kit and
Settings sit beside it. Designed first in Figma (app file `SY30VNCWo7EDiNa6essBGt`,
page "Web app — Studio (draft)"); the screens cite their node ids.

Next.js 16 with `@supabase/ssr`, the same stack and versions as `apps/portal`, and no
other dependencies. Reading a hand and counting a stack are the backend's job;
rendering a reel happens in the browser.

```bash
npm install
npm run dev                          # http://localhost:3003
WEB_DEMO=1 NEXT_DIST_DIR=.next-demo npx next dev --port 3004  # every page on fixtures, no sign-in (dev only); its own build folder, so it runs next to the real one
```

Copy `.env.example` to `.env.local`. The Supabase URL and anon key are the same
public values as `EXPO_PUBLIC_SUPABASE_*` in `apps/mobile/.env`.

**Before it works against real data, apply
`supabase/app/migrations/20261110120000_web_studio.sql`** to the Chip Story App
project (reel_drafts, creator_profiles, the reel-exports bucket, QuickTime and WebM
in hand-clips). Until then reel pages are empty and the brand kit can't save.

## Pages

| Route | What |
| --- | --- |
| `/` | Studio: drop a clip, the live tournament, reads waiting for a check, posting rhythm, recent reels |
| `/reels` | The library: filters, multi-select, bulk download / move / duplicate / delete |
| `/reels/[id]/edit` | The editor: the tool rail (Hand, Action, Players, Text, Overlay, Media, Audio, Stamp, End card, Style, Auto, Safe area), the canvas preview where every element drags, the inspector, the timeline, Ask and export; the panels resize from their edges |
| `/reels/[id]/ready` | Ready to post: the export, captions per platform, download, share link |
| `/tournaments`, `/tournaments/[id]` | Results and lifetime numbers; one tournament's chart, timeline, chips, stack-photo count |
| `/tournaments/new`, `…/[id]/stack`, `…/[id]/finish` | Start one, log or edit a stack, record the result |
| `/brand` | Brand kit: handle, colours, reel style and kits, end card, sound |
| `/end-card` | The end card editor: the card as a short reel of its own — layouts, each part's animation and place, texts and pictures, the background and how it moves, music and sound effects, a style kit, Ask. From Brand kit it edits every reel's card; from a reel (`?reel=<id>`) every reel's or just that one's |
| `/settings` | Plan & billing, account and sign-in methods, notifications, reel defaults, danger zone |
| `/templates` | Behind the `templates` flag (off) |
| `/login`, `/auth/*` | Apple, Google, email; check your email; password reset; the OAuth callback. There is no free sign-up: `/signup` goes to `/try` |
| `/try` | Makes a new visitor a guest (the Free plan, no account) and opens the studio; the proxy sends them here from `/` and `/checkout` |
| `/checkout`, `/welcome` | Plans and RevenueCat Web Billing (for a guest, making the account comes first); after the purchase. A partner's promo code (POKERBASE) is typed into "Have a promo code?" under the plans and checked on the server (`checkout/actions.ts`; known codes: `CODES` in `checkout/revenuecat.ts`), so nobody sees a code they didn't type |

## Feature flags

`src/lib/flags.ts`, each switchable per environment with `FEATURE_<NAME>=1|0`:

| Flag | Default | Why it's off |
| --- | --- | --- |
| `templates` | off | Asked to ship without the Templates page for now |
| `directPosting` | off | Posting to TikTok, YouTube and Instagram needs a developer app and OAuth with each. Off, the Ready page only downloads the reel |
| `tournamentRecaps` | off | Day recap and Day vlog need a montage renderer; the Stack story poster works without it |

## How it fits together

- **`src/proxy.ts`** refreshes the Supabase session on every request and sends
  signed-out visitors to `/login` — except a new visitor at the home page or
  checkout, who goes to `/try` and becomes a guest (below).
- **Guests are the Free plan** (`src/app/try`): a Supabase anonymous user, with
  everything Free has and no account, sign-in or sign-up prompts. Every Go Pro
  leads to `/checkout`, whose first step for a guest makes the account
  (`checkout/AccountStep.tsx`): the email (`updateUser`) or Apple/Google
  (`linkIdentity`, which needs "Allow manual linking") goes onto the guest's own
  account, so the user id and every reel stay, and the subscription is the
  account's. There are no paying guests, so a guest is never looked up in
  RevenueCat. A quiet Sign in (sidebar, `/try`, Settings) is for people who
  already have Pro. The backend gives guests Free's limits plus daily caps on
  all guests' reads and drawings (apps/backend `app/lib/usage.ts`).
  `supabase/app/migrations/20261127130000_web_guests.sql` and
  `20261127150000_web_guests_free.sql` keep guests' uploads to their own
  places, count the caps, and delete guests unused for 90 days. Their files in
  storage stay for now.
- **The first reel** (Figma "First reel with a sample hand", 401:6764): on the
  first run the Studio home offers the sample hand (`lib/reel/sample-hand.ts`,
  its clip and poster in the public `chip-photos/samples/`). "Open the sample"
  makes a copy as the viewer's own reel, clip included (`app/(studio)/sample-actions.ts`),
  with no read spent, and the editor walks them through it once
  (`components/editor/Tour.tsx`: the cards, Style, Export; done is
  `tour_done` in the user's metadata). Exporting it is an ordinary export.
- **`src/app/(studio)/layout.tsx`** and **`src/app/(editor)/layout.tsx`** gate on the
  plan: no Pro → `/checkout`.
- **`src/lib/subscription.ts`** asks RevenueCat's REST API about the entitlement
  `chips_story_pro`, for every store at once (see the section below). Without
  `REVENUECAT_SECRET_API_KEY`, development lets every signed-in user in and production
  lets nobody in.
- **The backend has no CORS**, so the browser never calls `api.chipsstory.com`.
  `src/app/api/backend/[...path]/route.ts` forwards an allow-list of routes (read,
  Ask, brand chat, kits, images, stack scan) with the user's Supabase token, exactly
  as the phone sends it, and streams the NDJSON back.
- **Reading a hand** (`src/lib/reel/read-pipeline.ts`): the clip goes to `hand-clips`,
  the browser samples frames into the same mosaic the phone builds
  (`apps/mobile/lib/hand/video.ts`), uploads it to `chip-photos/runouts/`, and streams
  `runout/read`; a dropped stream falls back to polling `runout_reads`.
- **Rendering** (`src/lib/reel/render.ts`): one canvas renderer draws the editor's
  preview and the export, so what you see is what you get. Export records it in real
  time with `MediaRecorder` (MP4 where the browser can, else WebM) into `reel-exports`.
  Pictures from the Media tool go to `chip-photos/reel-media/<user>/` (public, unlisted
  links: the canvas has to draw them and still export).
- **Data** goes through the user's session (`src/lib/data/*`), so RLS scopes every
  row exactly as for the phone. There is deliberately no service-role key here.
- **Demo mode** (`src/lib/demo.ts`): `WEB_DEMO=1` in development serves fixtures and
  skips sign-in, like the phone's screenshot mode. It cannot switch on in production.
- No host is hard-coded. OAuth and email links return to the origin the request
  came from, so one build serves localhost, Vercel previews and the real domain.

## One subscription on the web and in the app

Not built yet; written down 2026-11-10 for when web checkout (RevenueCat Web
Billing) goes in. The design is in Figma: "Web app — Studio (draft)" → Web · Checkout.

**Why it mostly works already.** The mobile app uses the Supabase user id as the
RevenueCat app user id (`apps/mobile/services/purchases.ts`), and entitlements
belong to the RevenueCat customer, not to a store. A web subscriber who installs
the app and taps Sign in (onboarding's Welcome has it) gets `Purchases.logIn(userId)`
→ `chips_story_pro` active → straight in. The other direction is already live here:
`src/lib/subscription.ts` asks RevenueCat's REST API about the same user id, so App
Store and Play subscribers get into the web app.

**Must hold, or it breaks silently:**

- The Web Billing app lives in the *same* RevenueCat project as the iOS and Android
  apps, and its products are attached to the entitlement `chips_story_pro`.
- Web checkout only runs signed in, with purchases-js configured with the Supabase
  user id. Never anonymous: an anonymous web purchase lands on a random RevenueCat
  id the app never looks up.
- The same sign-in has to give the same Supabase user. Email and Google do. Apple
  only does if the web Services ID `com.chipstory.app.service` is grouped with the
  app's primary App ID in the Apple Developer portal; otherwise Apple returns a
  different `sub` and Supabase makes a second account. Check once: Sign in with
  Apple on the web and on the phone, one row in `auth.users`.

**The mobile app needs, before launch:**

- Profile → Manage (`openSubscriptionManagement()`) opens the App Store's sheet or
  URL, which knows nothing of a web subscription. Open `customerInfo.managementURL`
  instead; RevenueCat points it at the right store, Web Billing included.
- Copy that says "Cancel it in your App Store account settings" (delete-account
  note, trial terms) should name where they subscribed — the active entitlement's
  `store`.
- The paywall, reached signed out from onboarding, should say "Already subscribed
  on the web? Sign in" plainly, or a web subscriber can buy a second time in the
  App Store.
- App Store rule: unlocking a subscription bought elsewhere is allowed while it's
  also sold as an in-app purchase (it is). Linking from the app to the web checkout
  is a separate, stricter, per-storefront rule — check it before adding one.
- The landing page's "Pro is subscribed in the iPhone app" changes too.

## Deploying to app.pokercreator.ai

Nothing here is set up yet. In order:

1. **Vercel project.** New project from this repo, **Root Directory `apps/web`**
   (framework Next.js is detected; no `vercel.json` needed).
2. **Environment variables** (Production and Preview):
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `REVENUECAT_SECRET_API_KEY` (RevenueCat → Project settings → API keys → a
   secret key; server-side only), and for web checkout
   `NEXT_PUBLIC_RC_PURCHASE_LINK_YEARLY` / `_MONTHLY` (Web Billing purchase links;
   set the success URL to `https://app.pokercreator.ai/welcome`; both can be the
   default offering's link with `?package_id=` picking the plan) and optionally
   `NEXT_PUBLIC_RC_TRIAL_DAYS`. `BACKEND_URL` defaults to `https://api.chipsstory.com`.
   `MIXPANEL_TOKEN` (the "Chips Story" project token, the same as the backend's)
   sends sign-ins to Mixpanel (`src/lib/mixpanel-server.ts`); unset, nothing is sent.
   `TEAM_PRO_USER_IDS` (Supabase user ids, separated by commas or spaces) makes
   those accounts Pro without paying; a RevenueCat grant alone only counts on the
   phone. Set the same list on the backend, or the studio shows Pro while the
   backend applies Free limits.
3. **Domain.** Vercel → the project → Settings → Domains → add
   `app.pokercreator.ai`. At the DNS host for `pokercreator.ai`, add the record
   Vercel shows (a `CNAME` for `app` to Vercel's target).
4. **Supabase redirect URLs.** Chip Story App → Authentication → URL
   Configuration → Redirect URLs, add:
   - `https://app.pokercreator.ai/auth/callback`
   - `http://localhost:3003/auth/callback`
   - optionally `https://*-<team>.vercel.app/auth/callback` for previews

   Without the entry, Supabase silently falls back to the project's Site URL after
   Apple or Google sign-in (see `src/lib/next-cookie.ts`). Leave the Site URL as it
   is; the mobile app's links depend on it.
5. **Apple and Google providers.** Both go through Supabase's own callback
   (`https://tjadjjtogvjmjmaltyqd.supabase.co/auth/v1/callback`), which the
   providers should already allow. Check that the Apple provider in Supabase
   has the Services ID `com.chipstory.app.service` and a client secret that has
   not expired: the JWT from `tools/generate-apple-oauth-key.rb` lasts 180 days.
