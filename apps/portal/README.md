# Chips Story API Portal

The developer dashboard, deployed to **portal.chipsstory.com**. Businesses sign
in here to issue API keys and watch their usage.

This app holds no product logic. It reads and writes the `api_*` tables in the
portal Supabase project and nothing else — no `sharp`, no Roboflow, no model
code. The public API it describes lives in `../backend` and deploys separately
to **api.chipsstory.com**.

```bash
npm install
cp .env.example .env.local   # fill in the anon key
npm run dev                  # http://localhost:3002
```

Port 3002, so it doesn't collide with the `backend` dev server on 3001.

## No service-role key here — deliberately

Every query runs through the signed-in user's session, so the RLS policies on
`api_organizations` / `api_keys` / `api_usage` are what enforce org isolation. A
mistake in a query returns nothing rather than another customer's keys.

The only service-role key in the system is in `backend`, used by the `api_gate`
RPC. If you ever find yourself wanting one in this app, that is a sign the
missing piece is an RLS policy.

## Key generation lives here

`src/lib/api-keys.ts` mints the secret and hashes it; only the hash is stored.
The plaintext is returned to the browser exactly once, in the server action's
result, and is unrecoverable afterwards.

That file is **duplicated** in `apps/backend/src/app/lib/api-keys.ts` — the portal
mints keys, the backend verifies them, and they are separate deploys with no
shared package. `hashApiKey` and `KEY_PREFIXES` must stay identical in both
copies. If they drift, every customer request starts returning 401 with nothing
in the logs to explain it.

## Auth

Supabase Auth, email + password and Google. Session refresh and route
protection both happen in `src/proxy.ts` (Next 16 renamed `middleware` to
`proxy`), because a Server Component cannot write the refreshed cookies.

Public routes: `/login`, `/signup`, `/docs`, `/auth/*`. Everything else
redirects to `/login?next=…`, and `next` is validated by
`src/lib/safe-redirect.ts` — `startsWith('/')` alone would let `//evil.com`
through as a protocol-relative URL.

### Enabling Google sign-in

The button is built; the provider is configuration you have to do yourself.

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials),
   open OAuth client `774922056849-…` (the one whose secret is at the repo root)
   and add an **Authorized redirect URI**:

   ```
   https://bapjasproxdorykaqxjq.supabase.co/auth/v1/callback
   ```

   That client currently authorizes only the *app* project's callback, which is
   why Google sign-in fails on the portal until this is added. Creating a
   separate OAuth client for the portal works equally well and keeps the consent
   screens distinct.

2. In [the portal project's auth providers](https://supabase.com/dashboard/project/bapjasproxdorykaqxjq/auth/providers),
   enable **Google** and paste the client ID and secret.

3. In [URL configuration](https://supabase.com/dashboard/project/bapjasproxdorykaqxjq/auth/url-configuration),
   set **Site URL** to `https://portal.chipsstory.com` and add these **Redirect
   URLs**:

   ```
   https://portal.chipsstory.com/auth/callback
   http://localhost:3002/auth/callback
   ```

   Both entries are exact URLs with no query string, which is deliberate — see
   `src/lib/next-cookie.ts`. No wildcards are needed.

   **Site URL is not cosmetic.** When Supabase is handed a `redirectTo` that
   isn't in the allow-list, it does not error — it silently redirects to Site
   URL instead. Leaving it at the factory default is why signing in on
   `portal.chipsstory.com` once landed the user on
   `http://localhost:3000/?code=…`: the code exchange had succeeded, but the
   browser was sent to a host that knows nothing about it.

   Without the localhost entry, Google sign-in works in production and fails
   the same silent way in development.
