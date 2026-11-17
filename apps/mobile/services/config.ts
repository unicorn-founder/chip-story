// services/config.ts
//
// Every external host the app talks to, in one place.
//
// These used to be string literals scattered across seven files, all pointing
// at a single Vercel deployment that has since been split into three apps and
// taken down. A stale host here can only be corrected by a rebuild and a store
// release, so it must be configuration, not source.
//
// WHY THIS FALLS BACK INSTEAD OF THROWING
//
// The first version threw at module scope when a variable was missing. That was
// wrong twice over. This module is imported by login and profile, which are in
// the initial route tree, so a missing value crashed the app at launch rather
// than degrading — and Expo inlines EXPO_PUBLIC_* at BUNDLE time, so a Metro
// cache created before the variables existed inlines `undefined` and triggers
// it even when .env is perfectly correct. Clearing the cache fixes that, but
// "works only after you clear the cache" is not a property worth having.
//
// The real hazard was never a missing variable — it was silently falling back
// to a RELATIVE url and issuing requests to nowhere. Defaulting to the correct
// production hosts removes that hazard outright: unset means production, which
// is what a release build wants anyway. Local overrides still work, and a
// missing value is surfaced loudly in development instead of fatally.

import Constants from 'expo-constants';

/** Production hosts. Used when nothing is configured — see the note above. */
const DEFAULT_API_BASE_URL = 'https://api.chipsstory.com';
const DEFAULT_SITE_BASE_URL = 'https://chipsstory.com';

function hostFrom(name: string, value: string | undefined, fallback: string): string {
    const raw = (value ?? '').trim();

    if (!raw) {
        if (__DEV__) {
            console.warn(
                `[config] ${name} is not set — falling back to ${fallback}.\n` +
                    'If you meant to point at a local backend, add it to apps/mobile/.env and restart ' +
                    'Metro with `npx expo start -c` (EXPO_PUBLIC_* is inlined at bundle time, ' +
                    'so a warm cache will not pick it up).'
            );
        }
        return fallback;
    }

    // A trailing slash would produce `//api/...` once a path is appended.
    return raw.replace(/\/+$/, '');
}

/**
 * A local backend as the phone can reach it. In a development build on a phone,
 * "localhost" is the phone itself, so a read sent there never left it; point it
 * at the Mac the dev server runs on instead (the host Metro was loaded from).
 * The simulator shares the Mac's network, so it keeps localhost.
 */
function reachableFromDevice(url: string): string {
    if (!__DEV__ || !/^https?:\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/.test(url)) return url;
    const devHost = (Constants.expoConfig?.hostUri ?? '').split(':')[0];
    if (!devHost || devHost === 'localhost' || devHost === '127.0.0.1') return url;
    return url.replace(/\/\/(localhost|127\.0\.0\.1)/, `//${devHost}`);
}

/** The API host — the `backend/` Next.js app. Serves /api/chips/* and /api/v1/*. */
export const API_BASE_URL = reachableFromDevice(hostFrom(
    'EXPO_PUBLIC_API_BASE_URL',
    process.env.EXPO_PUBLIC_API_BASE_URL,
    DEFAULT_API_BASE_URL
));

/** The marketing site — the `site/` Next.js app. Serves /terms and /privacy.
 *  A different host from the API since the split; these paths on the API host
 *  return a JSON index, not a legal page. */
export const SITE_BASE_URL = hostFrom(
    'EXPO_PUBLIC_SITE_BASE_URL',
    process.env.EXPO_PUBLIC_SITE_BASE_URL,
    DEFAULT_SITE_BASE_URL
);

/** The web studio — the `apps/web` Next.js app. Serves the built-in sounds a web reel plays (/audio/…), which a
 *  reel made there and edited on the phone downloads. Falls back quietly: nothing else depends on it. */
export const STUDIO_BASE_URL = (process.env.EXPO_PUBLIC_STUDIO_BASE_URL ?? '').trim().replace(/\/+$/, '') || 'https://app.pokercreator.ai';

export const TERMS_URL = `${SITE_BASE_URL}/terms`;
export const PRIVACY_URL = `${SITE_BASE_URL}/privacy`;
