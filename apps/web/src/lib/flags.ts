// src/lib/flags.ts
//
// Feature flags. Each has a default here and can be switched per environment
// with an env var (FEATURE_<NAME>=1 or =0), so turning one on in Vercel is a
// variable change and a redeploy, not a code change.
//
// Read on the server only; pages pass the values down to client components
// that need them (the sidebar, for one).

import 'server-only';

const DEFAULTS = {
    /** The Templates page and every link to it (sidebar, Studio's first run). */
    templates: false,
    /**
     * Posting straight to TikTok, YouTube and Instagram, and Settings → Connected
     * accounts. Needs developer apps and OAuth with each platform, which don't
     * exist yet; off, Ready to post downloads the reel and opens each platform's
     * own upload page with the caption copied.
     */
    directPosting: false,
    /**
     * Ready to post's "Send to my phone". Needs the mobile app to open a reel it
     * didn't make (its notification handler only opens local drafts); off until
     * the app can.
     */
    sendToPhone: false,
    /** A tournament's Day recap and Day vlog reels. Need a montage renderer; the Stack story poster works without it. */
    tournamentRecaps: false,
} as const;

export type Flag = keyof typeof DEFAULTS;
export type Flags = Record<Flag, boolean>;

function fromEnv(name: Flag): boolean | null {
    const raw = process.env[`FEATURE_${name.toUpperCase()}`]?.trim().toLowerCase();
    if (raw === '1' || raw === 'true' || raw === 'on') return true;
    if (raw === '0' || raw === 'false' || raw === 'off') return false;
    return null;
}

export function isEnabled(name: Flag): boolean {
    return fromEnv(name) ?? DEFAULTS[name];
}

export function allFlags(): Flags {
    return Object.fromEntries((Object.keys(DEFAULTS) as Flag[]).map((k) => [k, isEnabled(k)])) as Flags;
}
