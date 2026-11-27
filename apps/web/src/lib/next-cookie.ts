// src/lib/next-cookie.ts
//
// Carries the post-login destination across an OAuth round trip WITHOUT putting
// it in the `redirectTo` query string.
//
// Why not `?next=/events` on redirectTo: Supabase only honours a redirect target
// that matches its Redirect URLs allow-list, and falls back to the project's
// Site URL when it doesn't. An entry for `.../auth/callback` is not reliably
// treated as covering `.../auth/callback?next=/events`, so adding the query string
// risked a silent fallback to Site URL — which is precisely the bug where
// signing in on the portal once landed on localhost:3000/?code=…. Copied from
// apps/portal/src/lib/next-cookie.ts with its own cookie name.
//
// Keeping redirectTo a bare, exact URL means the allow-list entry is exact too,
// and there is no glob semantics to get wrong.
//
// SameSite=Lax is the important bit: the return leg from Supabase is a
// cross-site TOP-LEVEL GET navigation, which Lax permits. `Strict` would drop
// the cookie exactly when we need it.

export const NEXT_COOKIE = 'web_next';

const MAX_AGE_SECONDS = 600; // one sign-in attempt, not a durable preference

/** Browser-side: remember where to land, just before handing off to the IdP. */
export function rememberNextPath(path: string): void {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie =
        `${NEXT_COOKIE}=${encodeURIComponent(path)}` +
        `; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
}

/** Serialised cookie that clears it, for the callback response. */
export function clearNextCookie(): string {
    return `${NEXT_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

// A guest (app/try) linking Apple or Google to make their account permanent
// goes out through the same OAuth round trip as a sign-in. This cookie, beside
// the destination, tells /auth/callback that it was a guest's sign-up — their
// work came along — and which provider, for the `Sign Up` event. Same lifetime.
export const GUEST_LINK_COOKIE = 'web_guest_link';

/** Browser-side: mark the OAuth round trip that is about to start as a guest linking `provider`. */
export function rememberGuestLink(provider: 'apple' | 'google'): void {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${GUEST_LINK_COOKIE}=${provider}; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
}

/** Serialised cookie that clears it, for the callback response. */
export function clearGuestLinkCookie(): string {
    return `${GUEST_LINK_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}
