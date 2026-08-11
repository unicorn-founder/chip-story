// services/config.ts
//
// Every external host the app talks to, in one place.
//
// These used to be string literals scattered across seven files, all pointing
// at a single Vercel deployment that has since been split into three apps and
// taken down. Because this app has no expo-updates, a stale URL here can only
// be corrected by a rebuild and a store release — so it must be configuration,
// not source.
//
// EXPO_PUBLIC_* is inlined at build time. Reading them into named constants
// here means a missing value fails loudly at startup rather than producing
// requests to `undefined/api/...`.

function required(name: string, value: string | undefined, example: string): string {
    if (!value) {
        throw new Error(`Missing ${name} (e.g. ${example}). Set it in app/.env before building.`);
    }
    // A trailing slash would produce `//api/...` once a path is appended.
    return value.replace(/\/+$/, '');
}

/** The API host — the `backend/` Next.js app. Serves /api/chips/* and /api/v1/*. */
export const API_BASE_URL = required(
    'EXPO_PUBLIC_API_BASE_URL',
    process.env.EXPO_PUBLIC_API_BASE_URL,
    'https://api.chipsstory.com'
);

/** The marketing site — the `site/` Next.js app. Serves /terms and /privacy.
 *  A different host from the API since the split; opening these against the API
 *  host now returns a JSON index, not a legal page. */
export const SITE_BASE_URL = required(
    'EXPO_PUBLIC_SITE_BASE_URL',
    process.env.EXPO_PUBLIC_SITE_BASE_URL,
    'https://chipsstory.com'
);

export const TERMS_URL = `${SITE_BASE_URL}/terms`;
export const PRIVACY_URL = `${SITE_BASE_URL}/privacy`;
