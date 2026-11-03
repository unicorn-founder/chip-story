# API Portal

Code paths here (`src/…`, `scripts/…`, `npm run …`) are relative to `apps/backend/`.

The public, key-authenticated API that business customers call. The dashboard
where they manage keys is a **separate app** in `portal/`, deployed to its own
subdomain — see `apps/portal/README.md`.

## Four apps

| App | Subdomain | Contents | Heavy deps |
| --- | --- | --- | --- |
| `site/` | `chipsstory.com` | Landing page, privacy, terms, support | none |
| `backend/` | `api.chipsstory.com` | `/api/chips/*` (mobile app), `/api/v1/count` (public API), `/review` (internal tooling) | sharp, Roboflow, AI SDK, Tailwind |
| `portal/` | `portal.chipsstory.com` | Developer dashboard and API docs | none |
| `app/` | — | Expo mobile app | — |

Each is a standalone Next.js project with its own `package.json` and deploy.
`site/` and `portal/` carry no server-side dependencies beyond Next and (for the
portal) Supabase — only `backend/` needs the image and inference stack.

`/review` stays with `backend` because it calls `/api/chips/count` and
`/api/review/*` by relative path; separating them would mean giving internal
tooling a cross-origin API client and its own auth.

`GET /` on the API host returns a small JSON index pointing at the docs, rather
than the 404 it would otherwise serve now that the marketing pages have moved.

## Two Supabase projects

This backend talks to **two** Supabase projects. Which one a module reaches is
determined by which client it imports, and the names are the only thing keeping
them apart — there is no runtime guard.

| Project | Ref | Holds | Server client |
| --- | --- | --- | --- |
| Chip Story App | `tjadjjtogvjmjmaltyqd` | `events`, `event_chips`, `stack_snapshots`, `chip_test_cases`, image storage | `lib/supabase.ts` → `getSupabaseAdmin()` |
| Chip Story API Portal | `bapjasproxdorykaqxjq` | `api_organizations`, `api_keys`, `api_usage`, quotas | `lib/supabase-portal-admin.ts` → `getPortalAdmin()` |

This app holds the ONLY service-role key in the system, used solely by the
`api_gate` RPC. The `portal/` app has none: it reads through the signed-in
user's session so RLS enforces org isolation there.

## Environment

```
# App project — existing, unchanged
SUPABASE_URL=https://tjadjjtogvjmjmaltyqd.supabase.co
SUPABASE_SERVICE_ROLE_KEY=...

# Portal project — key verification only
PORTAL_SUPABASE_URL=https://bapjasproxdorykaqxjq.supabase.co
PORTAL_SUPABASE_SERVICE_ROLE_KEY=...              # secret — server only
```

The portal app's own env vars live in `apps/portal/.env.local` and are public
(`NEXT_PUBLIC_*`) by design — the publishable key is meant to reach the browser,
and RLS is what protects the data behind it.

## Routes

| Path | Auth | Notes |
| --- | --- | --- |
| `POST /api/v1/count` | API key | The public product. Multipart or JSON. |
| `/api/chips/*` | **None** | Mobile app endpoints. Still unauthenticated. |
| `/`, `/privacy`, `/terms`, `/support` | Public | Marketing site. |

There is no `proxy.ts` in this app — nothing here uses cookie sessions, and an
API-key request shouldn't pay for a session round trip. The portal app has its
own; see `apps/portal/src/proxy.ts`.

Dashboard routes (`/`, `/keys`, `/usage`, `/docs`, `/login`, `/signup`) live in
`portal/`.

## The gate

Every `/api/v1/*` request goes through `authenticateApiRequest()`, which calls
one `api_gate` RPC. That single statement authenticates the key, applies the
per-minute rate limit, reserves monthly quota, and stamps `last_used_at`. It has
to be one statement: a read-then-write from Node would let concurrent requests
race past both limits.

Quota is **reserved** at the gate and **refunded** on 5xx via
`api_refund_units()`. Customers are not billed for our failures.

Keys are stored as SHA-256 hashes. The plaintext exists only in the HTTP
response that creates it. Losing one means revoking and reissuing — there is no
recovery path, by design.

## Function privileges

Anything in the `public` schema is a REST endpoint under `/rest/v1/rpc/`, so
grants — not schema membership — are what actually restrict these:

| Function | Schema | Callable by |
| --- | --- | --- |
| `api_gate`, `api_refund_units`, `api_gc_rate_windows` | `public` | `service_role` only |
| `api_create_org` | `public` | `authenticated` only |
| `api_is_org_member`, `api_org_role` | `private` | `authenticated` (schema not REST-exposed) |

The RLS helpers live in `private` because policy expressions are evaluated with
the *querying user's* privileges — revoking EXECUTE from `authenticated` would
break every policy that calls them, so the surface had to be removed by moving
the schema rather than by removing the grant.

Two Supabase advisor warnings remain and are both intentional:
`api_rate_windows` has RLS on with zero policies (deny-all for everyone but
service_role), and `api_create_org` is callable by signed-in users, which is
precisely its job.

## Plans

Defaults live on `api_organizations` and can be changed per-org with plain SQL:

| Plan | Requests/month | Requests/minute |
| --- | --- | --- |
| `free` | 250 | 10 |

`pro` and `scale` are allowed by the check constraint but have no distinct
defaults yet — set `monthly_quota` and `rate_limit_per_minute` directly when you
sell one.

## Known gaps

- **No billing.** Metering is complete and `api_usage` is the table Stripe would
  meter against, but nothing charges anyone.
- **No team invites.** The schema supports multiple members per org with
  owner/admin/member roles; there is no UI to add a second person.
- **`api-keys.ts` is duplicated** between this app and `portal/`. `hashApiKey`
  and `KEY_PREFIXES` must stay identical or every key stops validating. A
  workspace package would fix it if the duplication ever grows.
- **No org switcher.** A user in multiple orgs sees the oldest one.
- **`api_usage` grows without bound.** One row per request, no retention policy.
  Add one before volume matters.
- **No URL input on `/api/v1/count`.** Upload only. Accepting a caller-supplied
  URL would need a private-IP filter applied at every redirect hop; until that
  exists, upload is the honest option.
